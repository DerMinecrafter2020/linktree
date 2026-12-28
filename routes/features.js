'use strict';

// Unter /api/admin eingebunden, nach requireAdminSession.
const router = require('express').Router();
const db = require('../lib/db');
const features = require('../lib/site-features');
const audit = require('../lib/audit');
const v = require('../lib/validators');
const integrations = require('../lib/integrations');

function endpoint(handler) {
  return async (req, res, next) => {
    try {
      const data = await handler(req, res);
      if (!res.headersSent) res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  };
}
function reject(res, error, status = 400) {
  res.status(status).json({ ok: false, error });
}

router.get('/features', endpoint(() => features.getOptions()));

router.patch('/features', endpoint(async (req, res) => {
  const patch = features.validatePatch(req.body);
  if (!patch) return reject(res, 'Ungültige Einstellungen.');
  const saved = await db.transaction(async client => {
    const next = { ...await features.getOptions(client, true), ...patch };
    if (next.day_start === next.night_start) return null;
    await client.query('UPDATE site_features SET options = options || $1::jsonb WHERE id = 1', [JSON.stringify(patch)]);
    return next;
  });
  if (!saved) return reject(res, 'Tag und Nacht müssen zu unterschiedlichen Zeiten beginnen.');
  if ('private_until' in patch) features.invalidateMusicState();
  if ('private_until' in patch || 'discord_live' in patch || 'discord_recent' in patch) {
    require('../lib/discord').settingsChanged();
  }
  if ('private_until' in patch) {
    require('../lib/element').settingsChanged();
  }
  await audit.log(req, 'features_update', 'profile', 1, { fields: Object.keys(patch) });
  return saved;
}));

router.put('/features/wallpaper', endpoint(async (req, res) => {
  let image = null;
  if (req.body?.image !== null) {
    const data = v.validateAvatarUrl(req.body?.image);
    if (!data || !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(data)) return reject(res, 'Bitte ein WebP-Bild bis 512 KB wählen.');
    image = Buffer.from(data.split(',')[1], 'base64');
    if (image.length < 20 || image.toString('ascii', 0, 4) !== 'RIFF' || image.toString('ascii', 8, 12) !== 'WEBP') {
      return reject(res, 'Ungültiges Bild.');
    }
  }
  await db.query('UPDATE site_features SET wallpaper = $1, wallpaper_version = CASE WHEN $1::bytea IS NULL THEN NULL ELSE gen_random_uuid() END WHERE id = 1', [image]);
  await audit.log(req, 'wallpaper_update', 'profile', 1);
  return features.getOptions();
}));

router.get('/music/recap', endpoint(async (req, res) => {
  const year = Number(req.query.year);
  if (!Number.isInteger(year) || year < 2000 || year > new Date().getUTCFullYear() + 1) return reject(res, 'Ungültiges Jahr.');
  return features.recap(year);
}));

router.get('/music/requests', endpoint(async () => {
  const { rows } = await db.query(`
    SELECT id, title, artist, state, created_at FROM song_requests
    ORDER BY (state = 'pending') DESC, created_at DESC LIMIT 150`);
  return rows;
}));

router.param('id', (req, res, next, id) => {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return reject(res, 'Ungültige ID.');
  next();
});

router.patch('/music/requests/:id', endpoint(async (req, res) => {
  const state = req.body?.state;
  if (!['accepted', 'rejected'].includes(state)) return reject(res, 'Ungültige Entscheidung.');
  const result = await db.query("UPDATE song_requests SET state = $1, decided_at = NOW() WHERE id = $2 AND state = 'pending'", [state, req.params.id]);
  if (!result.rowCount) return reject(res, 'Dieser Wunsch ist nicht mehr offen.', 409);
  await audit.log(req, 'song_request_' + state, 'song_request', req.params.id);
  return { state };
}));

router.get('/integrations', endpoint(async () => {
  const [services, delivery, elementDelivery, links] = await Promise.all([
    integrations.snapshot(),
    db.query('SELECT title, artist, sent_at, state, attempt, detail, retry_at FROM discord_delivery ORDER BY id DESC LIMIT 50'),
    db.query('SELECT title, artist, sent_at, state, attempt, detail, retry_at FROM element_delivery ORDER BY id DESC LIMIT 50'),
    db.query(`SELECT l.title, h.checked_at, h.status, h.status_code, h.failures, h.notified
      FROM link_health h JOIN links l ON l.id = h.link_id WHERE l.deleted_at IS NULL
      ORDER BY h.failures DESC, h.checked_at DESC`),
  ]);
  return { services, delivery: delivery.rows, elementDelivery: elementDelivery.rows, links: links.rows };
}));

router.get('/trash', endpoint(async () => {
  const { rows } = await db.query(`
    SELECT id, title, 'link' AS kind, deleted_at FROM links WHERE deleted_at > NOW() - INTERVAL '30 days'
    UNION ALL
    SELECT id, name, 'category', deleted_at FROM category_trash WHERE deleted_at > NOW() - INTERVAL '30 days'
    ORDER BY deleted_at DESC`);
  return rows;
}));

router.post('/trash/:id/restore', endpoint(async (req, res) => {
  const { id } = req.params;
  const kind = req.body?.kind;
  if (!['category', 'link'].includes(kind)) return reject(res, 'Ungültiger Eintrag.');
  const restored = await db.transaction(async client => {
    if (kind === 'link') {
      const result = await client.query("UPDATE links SET deleted_at = NULL WHERE id = $1 AND deleted_at > NOW() - INTERVAL '30 days'", [id]);
      return result.rowCount;
    }
    const { rows } = await client.query("DELETE FROM category_trash WHERE id = $1 AND deleted_at > NOW() - INTERVAL '30 days' RETURNING *", [id]);
    const old = rows[0];
    if (!old) return 0;
    await client.query('INSERT INTO link_categories (id, name, position) VALUES ($1, $2, $3)', [id, old.name, old.position]);
    await client.query('UPDATE links SET category_id = $1 WHERE id = ANY($2::uuid[]) AND category_id IS NULL', [id, old.link_ids]);
    return 1;
  });
  if (!restored) return reject(res, 'Dieser Eintrag ist nicht mehr im Papierkorb.', 404);
  await audit.log(req, 'restore', kind, id);
  return { id };
}));

module.exports = router;

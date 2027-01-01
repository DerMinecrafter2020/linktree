'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Die Tests laufen ohne Datenbank, Zugangsdaten, echten Webhook oder Nutzerdateien.
function stub(name, exports) {
  const id = require.resolve('../lib/' + name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const db = {};
stub('db', db);
stub('alert', {});
const features = require('../lib/site-features');
const { isLinkVisible } = require('../lib/visibility');
const { probe } = require('../lib/link-monitor');

test('Profil und Zeitplan unterstützen dieselben vier Designs', () => {
  const { validateTheme } = require('../lib/validators');
  for (const theme of ['dark', 'midnight', 'sunset', 'light']) {
    assert.equal(validateTheme(theme), theme);
    const patch = { day_theme: theme, night_theme: theme };
    assert.deepEqual(features.validatePatch(patch), patch);
  }
  for (const theme of ['win11', 'glass']) {
    assert.equal(validateTheme(theme), 'dark');
    assert.equal(features.validatePatch({ day_theme: theme }), null);
    assert.equal(features.validatePatch({ night_theme: theme }), null);
  }
});

test('Nur erlaubte Einstellungen und Wertebereiche akzeptieren', () => {
  for (const body of [null, [], {}, { day_start: -1 }, { auto_theme: 1 }, { night_theme: 'invalid' },
    { wallpaper_opacity: 105 }, { privacy_minutes: 2 }, { private_until: 'forever' }, { admin: true }]) {
    assert.equal(features.validatePatch(body), null);
  }
  assert.deepEqual(features.validatePatch({ bento: true, status: '  Test  ' }), { bento: true, status: 'Test' });
  const pub = features.publicOptions({ status: 'Hi', discord_live: true, link_monitor: true, private_until: 'forever' });
  assert.equal(pub.status, 'Hi');
  for (const k of ['discord_live', 'link_monitor', 'private_until']) assert.ok(!(k in pub));
});

test('Privatmodus gilt dauerhaft, zeitlich begrenzt und bis zum Ablauf', () => {
  assert.equal(features.isPrivate(features.validatePatch({ privacy_minutes: -1 })), true);
  assert.equal(features.isPrivate(features.validatePatch({ privacy_minutes: 60 })), true);
  assert.equal(features.isPrivate(features.validatePatch({ privacy_minutes: 0 })), false);
  assert.equal(features.isPrivate({ private_until: '2020-05-01T10:00:00Z' }), false);
});

test('Privatmodus während des Abrufs unterdrückt die noch ausstehende Antwort', async () => {
  let options = {};
  db.query = async () => ({ rows: [{ options, is_public: true }] });
  features.invalidateMusicState();
  stub('musicassistant', { getNowPlaying: async () => {
    options = { private_until: 'forever' };
    features.invalidateMusicState();
    return { playing: true, title: 'Privater Titel' };
  } });
  for (const source of ['spotify', 'navidrome']) stub(source, { getNowPlaying: async () => null });
  const { getActiveTrack } = require('../lib/nowplaying');
  assert.deepEqual(await getActiveTrack(), { playing: false, music_hidden: true });
  assert.equal(await features.musicHidden({ session: { userId: 1 } }), true);
  features.invalidateMusicState();
});

test('Die letzten fünf Titel überspringen nur den gerade laufenden Eintrag', async () => {
  const songs = ['A', 'B', 'C', 'A', 'D', 'E'].map(title => ({ title, artist: 'Band' }));
  db.query = async () => ({ rows: songs.slice() });
  assert.deepEqual(await features.recentTracks(songs[0]), songs.slice(1));
  assert.deepEqual(await features.recentTracks({ title: 'A', artist: 'Andere Band' }), songs.slice(0, 5));
  assert.deepEqual(await features.recentTracks(null), songs.slice(0, 5));
});

test('Papierkorb sperrt auch aktive Links und Kurzlinks für den Admin', () => {
  const link = { is_active: true, expires_at: null, visible_from: null, visible_until: null,
    visible_weekdays: null, admin_only: false, deleted_at: null };
  assert.ok(isLinkVisible(link));
  link.deleted_at = new Date();
  for (const isAdmin of [false, true]) assert.equal(isLinkVisible(link, undefined, { isAdmin }), false);
  delete link.deleted_at;
  assert.throws(() => isLinkVisible(link), /deleted_at/);
});

test('Automatische Prüfung überspringt interne und ungeeignete Ziele', async () => {
  for (const url of ['mailto:user@example.test', 'http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/',
    'http://192.168.9.9', 'https://169.254.169.254/', 'https://example.test:8097/', 'https://name@example.test']) {
    assert.equal((await probe(url)).status, 'skipped');
  }
});

test('Live-Player aktualisiert die Nachricht, respektiert Pausen und ersetzt gelöschte Nachrichten', async t => {
  const options = { discord_live: true, discord_recent: true };
  const calls = [];
  const logs = [];
  let id;
  let deleted = false;
  const track = { playing: true, title: 'Eins', artist: 'Band', source: 'musicassistant' };
  db.query = async (sql, params) => {
    if (sql.includes('FROM site_features')) return { rows: [{ options }] };
    if (sql.includes('FROM admin_settings')) return { rows: [{ discord_webhook_enabled: true, discord_webhook_url: 'https://discord.test/mock' }] };
    if (sql.includes('FROM music_history')) return { rows: [{ title: 'Vorher', artist: 'Band' }] };
    if (sql.includes('FROM discord_live') && sql.startsWith('SELECT')) return { rows: id ? [{ message_id: id }] : [] };
    if (sql.startsWith('INSERT INTO discord_live')) id = params[1];
    if (sql.startsWith('DELETE FROM discord_live')) id = null;
    if (sql.startsWith('INSERT INTO discord_delivery')) logs.push(params);
    return { rows: [] };
  };
  stub('nowplaying', { getActiveTrack: async () => track });
  t.mock.method(global, 'fetch', async (url, opts) => {
    calls.push({ method: opts.method, url: new URL(url), body: JSON.parse(opts.body) });
    if (deleted && opts.method === 'PATCH') return Response.json({ code: 10008 }, { status: 404 });
    return Response.json({ id: '12345' });
  });
  const { tick } = require('../lib/discord');
  await tick();
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.searchParams.get('wait'), 'true');
  assert.equal(calls[0].body.embeds.length, 2);
  assert.equal(id, '12345');
  track.title = 'Zwei';
  await tick();
  assert.equal(calls[1].method, 'PATCH');
  assert.equal(calls[1].url.pathname, '/mock/messages/12345');
  assert.deepEqual(calls[1].body.attachments, []);
  track.paused = true;
  await tick();
  assert.match(calls[2].body.content, /pausiert/);
  options.private_until = 'forever';
  track.title = 'Privat';
  await tick();
  assert.equal(calls.length, 3);
  options.private_until = null;
  deleted = true;
  track.title = 'Drei';
  track.paused = false;
  await tick();
  assert.deepEqual(calls.slice(-2).map(c => c.method), ['PATCH', 'POST']);
  assert.equal(logs.length, 4);
  assert.doesNotMatch(JSON.stringify(logs), /Privat|discord.test/);
});

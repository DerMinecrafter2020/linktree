// =========================================================
// Setup-Endpunkte (oeffentlich, nur aktiv wenn noetig)
// =========================================================

const express = require('express');
const setup = require('../lib/setup');
const v = require('../lib/validators');

const router = express.Router();
const isProd = () => (process.env.NODE_ENV || 'production') === 'production';

function safeSetupError(err, fallback) {
  return isProd() ? fallback : err.message;
}

function isPostgresUrl(raw) {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  } catch {
    return false;
  }
}

router.get('/status', async (req, res) => {
  try {
    const required = await setup.isSetupRequired();
    const envExists = setup.envFileExists();
    const env = envExists ? setup.parseEnv(setup.readEnvFile()) : {};
    res.json({
      ok: true,
      data: {
        setupRequired: required,
        envFileExists: envExists,
        databaseUrl: env.DATABASE_URL ? 'configured' : 'missing',
      },
    });
  } catch (err) {
    res.json({
      ok: true,
      data: {
        setupRequired: !(err instanceof setup.DatabaseUnavailableError),
        envFileExists: setup.envFileExists(),
        databaseUrl: 'unknown',
        error: safeSetupError(err, 'Setup-Status derzeit nicht prüfbar.'),
      },
    });
  }
});

function maskDatabaseUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    const url = new URL(rawUrl);
    if (url.password) url.password = '***';
    return url.toString();
  } catch {
    return '';
  }
}

router.get('/config', async (req, res) => {
  try {
    if (setupState !== 'open' || !(await setup.isSetupRequired())) {
      return res.status(403).json({ ok: false, error: 'Setup wurde bereits durchgefuehrt.' });
    }
    const envExists = setup.envFileExists();
    const env = envExists ? setup.parseEnv(setup.readEnvFile()) : {};

    let databaseUrl = '';
    if (env.DATABASE_URL) {
      databaseUrl = maskDatabaseUrl(env.DATABASE_URL);
    } else if (env.DB_HOST) {
      const user = env.DB_USER || '';
      const host = env.DB_HOST || '';
      const port = env.DB_PORT || '5432';
      const db = env.DB_NAME || '';
      if (user && host && db) {
        databaseUrl = `postgresql://${encodeURIComponent(user)}@***@${host}:${port}/${encodeURIComponent(db)}`;
      }
    }

    res.json({
      ok: true,
      data: {
        envFileExists: envExists,
        databaseUrl,
        port: env.PORT || '3000',
        appUrl: env.APP_URL || '',
        adminEmail: env.ADMIN_EMAIL || '',
        navidromeUrl: env.NAVIDROME_URL || '',
        navidromeUsername: env.NAVIDROME_USERNAME || '',
      },
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: safeSetupError(err, 'Konfiguration konnte nicht geladen werden.') });
  }
});

router.post('/test-database', async (req, res) => {
  try {
    if (setupState !== 'open' || !(await setup.isSetupRequired())) {
      return res.status(403).json({ ok: false, error: 'Setup wurde bereits durchgefuehrt.' });
    }
    const url = v.safeText(req.body.databaseUrl, 500);
    if (!url || !isPostgresUrl(url)) {
      return res.status(400).json({ ok: false, error: 'Bitte eine gültige PostgreSQL-URL angeben.' });
    }
    const result = await setup.testDatabaseUrl(url);
    res.json({
      ok: result.ok,
      error: result.ok ? undefined : (isProd() ? 'Datenbankverbindung fehlgeschlagen.' : result.error),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: safeSetupError(err, 'Datenbankverbindung fehlgeschlagen.') });
  }
});

// Das Setup darf genau einmal laufen: Die Sperre wird synchron vor dem ersten await gesetzt,
// damit eine zweite, gleichzeitige Anfrage nicht ebenfalls die Pruefung passiert.
let setupState = 'open'; // 'open' | 'running' | 'done'

router.post('/', async (req, res) => {
  if (setupState !== 'open') {
    return res.status(409).json({ ok: false, error: 'Setup laeuft bereits oder wurde abgeschlossen.' });
  }
  setupState = 'running';
  let done = false;
  try {
    const required = await setup.isSetupRequired();
    if (!required) {
      done = true;
      return res.status(403).json({ ok: false, error: 'Setup wurde bereits durchgefuehrt.' });
    }

    const config = req.body;

    const databaseUrl = v.safeText(config.databaseUrl, 500);
    if (!databaseUrl || !isPostgresUrl(databaseUrl)) {
      return res.status(400).json({ ok: false, error: 'Gueltige PostgreSQL DATABASE_URL ist Pflicht' });
    }

    const adminEmail = v.validateEmail(config.adminEmail);
    if (!adminEmail) {
      return res.status(400).json({ ok: false, error: 'Gueltige Admin-E-Mail erforderlich' });
    }

    const adminPassword = String(config.adminPassword || '');
    if (adminPassword.length < 8 || Buffer.byteLength(adminPassword, 'utf8') > 1024) {
      return res.status(400).json({ ok: false, error: 'Admin-Passwort muss 8 bis 1024 Zeichen haben' });
    }

    const portNum = parseInt(config.port || '3000', 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535 || !/^\d+$/.test(String(config.port || '3000'))) {
      return res.status(400).json({ ok: false, error: 'Ungueltiger Port' });
    }
    const port = String(portNum);

    const profile = config.profile || {};
    const links = Array.isArray(config.links) ? config.links : [];

    const result = await setup.performSetup({
      databaseUrl,
      adminEmail,
      adminPassword,
      profile: {
        name: v.safeText(profile.name, 80),
        handle: v.safeText(profile.handle, 80),
        bio: v.safeText(profile.bio, 280),
        avatar: v.safeText(profile.avatar, 2).toUpperCase() || 'CA',
        avatarUrl: v.validateAvatarUrl(profile.avatarUrl),
        theme: v.validateTheme(profile.theme),
      },
      links: links.map((l, i) => ({
        title: v.safeText(l.title, 80),
        subtitle: v.safeText(l.subtitle, 120),
        url: v.safeUrl(l.url),
        icon: v.sanitizeIconField(l.icon),
        position: i,
      })).filter(l => l.title && l.url),
      navidromeUrl: v.safeUrl(config.navidromeUrl),
      navidromeUsername: v.safeText(config.navidromeUsername, 120),
      navidromePassword: String(config.navidromePassword || ''),
      navidromePollIntervalSec: Math.min(600, Math.max(5, parseInt(config.navidromePollIntervalSec || '30', 10) || 30)),
      port,
      appUrl: v.safeUrl(config.appUrl) || `http://localhost:${port}`,
      nodeEnv: ['production', 'development'].includes(config.nodeEnv) ? config.nodeEnv : 'production',
    });

    done = true;
    res.json({
      ok: true,
      data: {
        restartRequired: result.restartRequired,
        message: 'Setup abgeschlossen. Server startet neu.',
      },
    });

    // Prozess beenden, damit systemd den Dienst im Normalmodus neu startet
    setTimeout(() => {
      console.log('[setup] Setup abgeschlossen. Beende Prozess fuer Neustart.');
      process.exit(0);
    }, 500);
  } catch (err) {
    console.error('[setup] Fehler:', err);
    res.status(err.status === 400 ? 400 : 500).json({
      ok: false,
      error: err.status === 400 ? err.message : safeSetupError(err, 'Setup fehlgeschlagen.'),
    });
  } finally {
    // Nach Erfolg (oder wenn bereits eingerichtet) gesperrt lassen, sonst wieder freigeben
    setupState = done ? 'done' : 'open';
  }
});

module.exports = router;

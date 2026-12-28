// =========================================================
// OpenWeb — Automatische JSON-Backups
// =========================================================

const fs = require('fs');
const path = require('path');
const db = require('./db');

const BACKUP_DIR = process.env.BACKUP_DIR || require('./paths').DEFAULT_BACKUP_DIR;

function ensureDir() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  }
}

function backupPath(date = new Date()) {
  ensureDir();
  const stamp = date.toISOString().slice(0, 10);
  return path.join(BACKUP_DIR, `openweb-backup-${stamp}.json`);
}

async function createBackup() {
  ensureDir();
  const [profileRes, linksRes, categoriesRes, settingsRes] = await Promise.all([
    db.query('SELECT * FROM profile WHERE id = 1 LIMIT 1'),
    db.query('SELECT * FROM links WHERE deleted_at IS NULL ORDER BY position ASC'),
    db.query('SELECT * FROM link_categories ORDER BY position ASC'),
    db.query('SELECT id, admin_enabled, discord_webhook_enabled, discord_webhook_url, discord_webhook_template FROM admin_settings WHERE id = 1 LIMIT 1'),
  ]);

  const data = {
    version: 3,
    exportedAt: new Date().toISOString(),
    profile: profileRes.rows[0] || null,
    links: linksRes.rows,
    link_categories: categoriesRes.rows,
    admin_settings: settingsRes.rows[0] || null,
  };

  const file = backupPath();
  // Backups enthalten Profildaten und Webhook-URLs -> nur fuer den Eigentuemer lesbar
  const json = JSON.stringify(data, null, 2);
  fs.writeFileSync(file, json, { encoding: 'utf8', mode: 0o600 });
  // mode greift nur beim Neuanlegen -> bestehende Dateien/Ordner (Altinstallationen) nachziehen
  try {
    fs.chmodSync(file, 0o600);
    fs.chmodSync(BACKUP_DIR, 0o700);
  } catch (err) {
    console.warn('[backup] Dateirechte konnten nicht gesetzt werden:', err.message);
  }
  // Dieselbe Momentaufnahme verwenden, auch wenn am gleichen Tag erneut gesichert wird.
  const s3 = await require('./s3-backup').upload(json);
  if (s3.state === 'failed') {
    console.warn('[backup] Lokales Backup erstellt.', s3.error);
    require('./alert').notify('backup_fail', 'Lokales Backup erstellt, S3-Sicherung fehlgeschlagen', {
      Fehler: s3.error,
    }).catch(() => {});
  }
  return { file, s3 };
}

function listBackups() {
  ensureDir();
  return fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('openweb-backup-') && f.endsWith('.json'))
    .map(f => {
      const full = path.join(BACKUP_DIR, f);
      const stat = fs.statSync(full);
      return { name: f, path: full, size: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

module.exports = { createBackup, listBackups, backupPath, BACKUP_DIR };

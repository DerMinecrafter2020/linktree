'use strict';

const { randomUUID } = require('node:crypto');
const db = require('./db');
const { encrypt, decrypt } = require('./crypto');
const { safeText, safeUrl } = require('./validators');
const { seal } = require('./backup-format');
const pq = require('./backup-pq');

class InputError extends Error {}

function field(value, max) {
  if (typeof value !== 'string' || value.length > max || safeText(value, max) !== value.trim()) {
    throw new InputError('Ungültige S3-Eingabe.');
  }
  return value.trim();
}

function validate(body, saved) {
  if (typeof body?.enabled !== 'boolean' || typeof body.path_style !== 'boolean') {
    throw new InputError('Ungültige S3-Optionen.');
  }
  const bucket = field(body.bucket, 63);
  const region = field(body.region, 63);
  const prefix = field(body.prefix ?? '', 300).replace(/\/+$/, '');
  const raw = field(body.endpoint ?? '', 400);
  if (bucket.length < 3 || !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(bucket) ||
      bucket.includes('..') || /^\d+\.\d+\.\d+\.\d+$/.test(bucket)) {
    throw new InputError('Bitte einen gültigen Bucket-Namen ohne Pfad eingeben.');
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(region)) throw new InputError('Bitte eine gültige Region eingeben.');
  if (prefix && prefix.split('/').some(s => !/^[\p{L}\p{N}_. -]+$/u.test(s) || s === '.' || s === '..')) {
    throw new InputError('Ungültiger Ordner. Beispiel: openweb/backups');
  }
  let endpoint = '';
  if (raw) {
    if (!safeUrl(raw) || !/^https:\/\/[^/?#@\\\s]+\/?$/i.test(raw)) {
      throw new InputError('Der Endpunkt muss eine HTTPS-Adresse ohne Pfad, Zugangsdaten oder Parameter sein.');
    }
    endpoint = new URL(raw).origin;
  }
  const accessKeyId = field(body.access_key ?? '', 256);
  const secretAccessKey = field(body.secret_key ?? '', 512);
  let credentials = saved?.credentials_encrypted;
  if (accessKeyId || secretAccessKey) {
    if (!accessKeyId || !secretAccessKey || /\s/.test(accessKeyId + secretAccessKey)) {
      throw new InputError('Beide S3-Schlüssel vollständig eingeben.');
    }
    credentials = encrypt(JSON.stringify({ accessKeyId, secretAccessKey }));
  } else if (!credentials || saved.endpoint !== endpoint) {
    throw new InputError('Für diesen Endpunkt bitte beide S3-Schlüssel eingeben.');
  }
  // Ältere Clients dürfen einen bestehenden Schutz nicht versehentlich abschalten.
  let publicPem = saved?.pq_public_key ?? null;
  if (body.pq_enabled !== undefined && typeof body.pq_enabled !== 'boolean') {
    throw new InputError('Ungültige Post-Quantum-Option.');
  }
  if (body.pq_enabled === false) publicPem = null;
  if (body.pq_public_key !== undefined && body.pq_enabled !== true) {
    throw new InputError('Bitte zuerst Post-Quantum-Schutz aktivieren.');
  }
  if (body.pq_enabled === true) {
    if (!pq.available()) throw new InputError('ML-KEM benötigt Node.js ab 24.7 mit passender OpenSSL-Unterstützung.');
    try {
      const key = pq.publicKey(body.pq_public_key === undefined ? publicPem : body.pq_public_key);
      publicPem = key.export({ type: 'spki', format: 'pem' });
    } catch { throw new InputError('Bitte openweb-public.pem mit einem gültigen ML-KEM-768-Schlüssel wählen.'); }
  }
  return { enabled: body.enabled, bucket, region, endpoint, prefix, path_style: body.path_style, credentials, publicPem };
}

function summary(row) {
  const protection = { pq_available: pq.available(), pq_enabled: row?.pq_public_key != null };
  if (!row) return { configured: false, enabled: false, ...protection };
  if (protection.pq_enabled) {
    try { protection.pq_fingerprint = pq.fingerprint(pq.publicKey(row.pq_public_key)); }
    catch { protection.pq_available = false; }
  }
  const { enabled, bucket, region, endpoint, prefix, path_style, last_attempt, last_success, last_key, last_error } = row;
  return { configured: true, enabled, bucket, region, endpoint, prefix, path_style, last_attempt, last_success, last_key, last_error, ...protection };
}

async function read(client = db) {
  return (await client.query('SELECT * FROM s3_backup_settings WHERE id = 1')).rows[0];
}

async function save(body) {
  return db.transaction(async client => {
    const saved = await read(client);
    const s = validate(body, saved);
    const { rows } = await client.query(
      `INSERT INTO s3_backup_settings (id, enabled, bucket, region, endpoint, prefix, path_style, credentials_encrypted, pq_public_key)
       VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET revision = gen_random_uuid(), enabled = $1,
         bucket = $2, region = $3, endpoint = $4, prefix = $5, path_style = $6, credentials_encrypted = $7,
         pq_public_key = $8, last_attempt = NULL, last_success = NULL, last_key = NULL, last_error = NULL
       RETURNING *`,
      [s.enabled, s.bucket, s.region, s.endpoint, s.prefix, s.path_style, s.credentials, s.publicPem]);
    return summary(rows[0]);
  });
}

function describe(err) {
  const status = err?.$metadata?.httpStatusCode;
  if (status === 403 || status === 401) return 'Zugriff verweigert. Schlüssel und Schreibrecht prüfen.';
  if (status === 404) return 'Bucket oder Endpunkt nicht gefunden.';
  if (status === 301 || status === 400) return 'Region, Endpunkt und Adressierung prüfen.';
  if (['AbortError', 'TimeoutError'].includes(err?.name)) return 'Zeitüberschreitung beim S3-Upload.';
  return 'S3-Upload fehlgeschlagen. Verbindung, Anwendungsschlüssel und Einstellungen prüfen.';
}

async function put(row, name, body) {
  const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
  const key = row.prefix ? row.prefix + '/' + name : name;
  const client = new S3Client({
    region: row.region, endpoint: row.endpoint || undefined, forcePathStyle: row.path_style,
    credentials: JSON.parse(decrypt(row.credentials_encrypted)),
    maxAttempts: 3, followRegionRedirects: false, requestChecksumCalculation: 'WHEN_REQUIRED',
    requestHandler: { connectionTimeout: 5000, requestTimeout: 15000 },
  });
  try {
    await client.send(new PutObjectCommand({
      Bucket: row.bucket, Key: key, Body: body, ContentType: 'application/json',
    }), { abortSignal: AbortSignal.timeout(45000) });
    return key;
  } finally { client.destroy(); }
}

async function test() {
  const row = await read();
  if (!row) throw new InputError('Bitte zuerst die S3-Einstellungen speichern.');
  try {
    return { key: await put(row, 'openweb-write-test.json', '{"test":"OpenWeb"}') };
  } catch (err) { throw new InputError(describe(err)); }
}

async function upload(json) {
  let row, key, error;
  try {
    row = await read();
    if (!row?.enabled) return { state: 'disabled' };
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let encrypted;
    try { encrypted = seal(json, row.pq_public_key); }
    catch {
      error = row.pq_public_key != null
        ? 'S3-Upload gestoppt. ML-KEM-Unterstützung, öffentlichen Schlüssel und Anwendungsschlüssel prüfen.'
        : 'S3-Upload gestoppt. Anwendungsschlüssel prüfen.';
    }
    const extension = row.pq_public_key != null ? '.pq.enc.json' : '.enc.json';
    if (!error) key = await put(row, 'openweb-backup-' + stamp + '-' + randomUUID() + extension, encrypted);
  } catch (err) { error = describe(err); }
  if (row) {
    try {
      await db.query(`UPDATE s3_backup_settings SET last_attempt = NOW(), last_error = $1,
        last_success = CASE WHEN $1::text IS NULL THEN NOW() ELSE last_success END,
        last_key = COALESCE($2, last_key) WHERE revision = $3`, [error || null, key || null, row.revision]);
    } catch { console.warn('[backup] S3-Status konnte nicht gespeichert werden.'); }
  }
  return error ? { state: 'failed', error } : { state: 'uploaded', key };
}

module.exports = { validate, InputError, settings: async () => summary(await read()), save, test, upload };

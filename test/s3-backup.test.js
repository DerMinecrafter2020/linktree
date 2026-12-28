'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

process.env.NAVIDROME_ENCRYPTION_KEY = randomBytes(32).toString('hex');
const db = {};
const dbPath = require.resolve('../lib/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const s3 = require('../lib/s3-backup');
const { seal, unseal } = require('../lib/backup-format');
const { encrypt } = require('../lib/crypto');
const pq = require('../lib/backup-pq');
const crypto = require('node:crypto');
const input = {
  bucket: 'openweb-test', region: 'eu-central-1', endpoint: 'https://storage.example.test/',
  path_style: true, prefix: 'sicherungen/web/', enabled: true,
  access_key: 'test-id', secret_key: 'test-secret',
};

function settings() {
  const { credentials, ...fields } = s3.validate(input);
  return { ...fields, credentials_encrypted: credentials, revision: 'test' };
}

test('Aktiver Post-Quantum-Schutz verhindert einen Upload im alten Format bei Schlüsselproblemen', async t => {
  const row = { ...settings(), pq_public_key: 'unlesbar' };
  db.query = async () => ({ rows: [row] });
  const send = t.mock.method(S3Client.prototype, 'send', async () => {});
  t.mock.method(pq, 'available', () => false);
  assert.throws(() => s3.validate({ ...input, pq_enabled: true }, row), s3.InputError);
  assert.equal((await s3.settings()).pq_enabled, true);
  assert.equal((await s3.upload('{}')).state, 'failed');
  assert.equal(send.mock.callCount(), 0);
  assert.equal(s3.validate(input, row).publicPem, row.pq_public_key);
  assert.equal(s3.validate({ ...input, pq_enabled: false }, row).publicPem, null);
});

test('ML-KEM-Schlüsselwechsel, Dateiformate und Schlüsseltrennung', { skip: !pq.available() }, async t => {
  const pair = crypto.generateKeyPairSync('ml-kem-768');
  const other = crypto.generateKeyPairSync('ml-kem-768');
  const pub = pair.publicKey.export({ type: 'spki', format: 'pem' });
  const priv = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const next = other.publicKey.export({ type: 'spki', format: 'pem' });
  const options = { ...input, pq_enabled: true };
  for (const invalid of [undefined, '', priv, pub + priv, crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' })]) {
    assert.throws(() => s3.validate({ ...options, pq_public_key: invalid }), s3.InputError);
  }
  const row = { ...settings(), pq_public_key: s3.validate({ ...options, pq_public_key: pub }, null).publicPem };
  db.query = async () => ({ rows: [row] });
  const files = [];
  t.mock.method(S3Client.prototype, 'send', async cmd => { files.push(cmd.input); });
  const json = '{"titel":"Frühling"}';
  const legacy = seal(json);
  assert.equal((await s3.upload(json)).state, 'uploaded');
  assert.equal((await s3.upload(json)).state, 'uploaded');
  assert(files[0].Key.endsWith('.pq.enc.json'));
  const first = files[0].Body;
  assert.equal(JSON.parse(first).id, (await s3.settings()).pq_fingerprint);
  assert.notEqual(JSON.parse(first).kem, JSON.parse(files[1].Body).kem);
  assert.equal(unseal(first, priv), json);
  assert.throws(() => unseal(first));
  assert.throws(() => unseal(first, other.privateKey.export({ type: 'pkcs8', format: 'pem' })));
  row.pq_public_key = s3.validate({ ...options, pq_public_key: next }, row).publicPem;
  await s3.upload(json);
  assert.throws(() => unseal(files[2].Body, priv));
  assert.equal(unseal(first, priv), json);
  assert.equal(unseal(legacy), json);
  const original = process.env.NAVIDROME_ENCRYPTION_KEY;
  try {
    process.env.NAVIDROME_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    assert.throws(() => unseal(first, priv));
  } finally { process.env.NAVIDROME_ENCRYPTION_KEY = original; }
});

test('Offline-Schlüsselpaar und Wiederherstellung per Kommandozeile', { skip: !pq.available() }, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openweb-pq-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, 'keys');
  const run = (name, ...args) => spawnSync(process.execPath, [require.resolve('../scripts/' + name), ...args], {
    env: { ...process.env, OPENWEB_DATA_DIR: tmp },
  }).status;
  assert.equal(run('generate-backup-key', dir), 0);
  assert.equal(run('generate-backup-key', dir), 1);
  const priv = path.join(dir, 'openweb-private.pem');
  if (process.platform !== 'win32') assert.equal(fs.statSync(priv).mode & 0o777, 0o600);
  const file = path.join(tmp, 'backup.pq.enc.json');
  const output = path.join(tmp, 'restore.json');
  fs.writeFileSync(file, seal('{"test":43}', fs.readFileSync(path.join(dir, 'openweb-public.pem'), 'utf8')));
  assert.equal(run('decrypt-backup', file, output), 1);
  assert(!fs.existsSync(output));
  assert.equal(run('decrypt-backup', file, output, priv), 0);
  assert.equal(fs.readFileSync(output, 'utf8'), '{"test":43}');
});

test('S3 prüft Ziel und Schlüssel und gibt keine Zugangsdaten zurück', async () => {
  const row = settings();
  assert.equal(row.prefix, 'sicherungen/web');
  assert.equal(row.endpoint, 'https://storage.example.test');
  assert(!row.credentials_encrypted.includes(input.secret_key));
  db.query = async () => ({ rows: [row] });
  const result = await s3.settings();
  assert(!('credentials_encrypted' in result));
  assert(!JSON.stringify(result).includes(input.access_key));
  const unchanged = { ...input, access_key: '', secret_key: '' };
  assert.equal(s3.validate(unchanged, row).credentials, row.credentials_encrypted);
  assert.throws(() => s3.validate({ ...unchanged, endpoint: 'https://other.example.test' }, row), s3.InputError);
  for (const bad of [{ endpoint: 'http://example.test' }, { endpoint: 'https://user@example.test' },
    { endpoint: 'https://example.test/path' }, { endpoint: 'https://example.test?a=b' }, { bucket: 'no/path' },
    { prefix: '../foo' }, { region: 'bad/region' }, { enabled: 'true' }, { secret_key: '' }]) {
    assert.throws(() => s3.validate({ ...input, ...bad }), s3.InputError);
  }
  assert.equal(s3.validate({ ...input, endpoint: '', path_style: false }).endpoint, '');
});

test('Nur bei aktivem Ziel hochladen, verschlüsselt und mit eindeutigem Namen', async t => {
  let row;
  const sent = [];
  db.query = async () => ({ rows: row ? [row] : [] });
  t.mock.method(S3Client.prototype, 'send', async function (command) {
    assert(command instanceof PutObjectCommand);
    assert.equal(this.config.forcePathStyle, true);
    sent.push(command.input);
  });
  const data = '{"name":"Testprofil mit Umlauten äöü"}';
  assert.equal((await s3.upload(data)).state, 'disabled');
  row = { ...settings(), enabled: false };
  assert.equal((await s3.upload(data)).state, 'disabled');
  assert.equal(sent.length, 0);
  await s3.test();
  assert.equal(sent[0].Body, '{"test":"OpenWeb"}');
  row.enabled = true;
  assert.equal((await s3.upload(data)).state, 'uploaded');
  await s3.upload(data);
  assert.equal(sent[1].Bucket, input.bucket);
  assert.match(sent[1].Key, /^sicherungen\/web\/openweb-backup-.*\.enc\.json$/);
  assert.notEqual(sent[1].Key, sent[2].Key);
  assert(!sent[1].Body.includes('Testprofil'));
  assert.equal(unseal(sent[1].Body), data);
  assert.throws(() => unseal(JSON.stringify({ format: 'openweb-backup-v1', data: encrypt('anderer Inhalt') })));
});

test('Fehler beim S3-Upload lassen das lokale Backup intakt und lösen eine Warnung aus', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openweb-local-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  process.env.BACKUP_DIR = tmp;
  const row = settings();
  const alerts = [];
  const alertPath = require.resolve('../lib/alert');
  require.cache[alertPath] = { id: alertPath, filename: alertPath, loaded: true,
    exports: { notify: async (...args) => alerts.push(args) } };
  db.query = async sql => ({ rows: sql.includes('s3_backup_settings') ? [row] : [] });
  t.mock.method(S3Client.prototype, 'send', async () => {
    throw Object.assign(new Error('interner Fehlertext'), { $metadata: { httpStatusCode: 403 } });
  });
  const result = await require('../lib/backup').createBackup();
  assert.equal(result.s3.state, 'failed');
  assert.match(result.s3.error, /verweigert/);
  assert.equal(JSON.parse(fs.readFileSync(result.file, 'utf8')).version, 3);
  assert.equal(alerts[0][0], 'backup_fail');
  assert(!JSON.stringify([alerts, result]).includes('interner Fehlertext'));
});

test('Offline-Wiederherstellung schützt vorhandene Dateien und lehnt falsche Schlüssel ab', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openweb-restore-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'backup.enc.json');
  const output = path.join(tmp, 'backup.json');
  const command = require.resolve('../scripts/decrypt-backup');
  const restore = key => spawnSync(process.execPath, [command, file, output], {
    env: { ...process.env, OPENWEB_DATA_DIR: tmp, NAVIDROME_ENCRYPTION_KEY: key },
  }).status;
  fs.writeFileSync(file, seal('{"test":1}'));
  assert.equal(restore(randomBytes(32).toString('hex')), 1);
  assert(!fs.existsSync(output));
  assert.equal(restore(process.env.NAVIDROME_ENCRYPTION_KEY), 0);
  assert.equal(fs.readFileSync(output, 'utf8'), '{"test":1}');
  fs.writeFileSync(file, seal('{"test":2}'));
  assert.equal(restore(process.env.NAVIDROME_ENCRYPTION_KEY), 1);
  assert.equal(fs.readFileSync(output, 'utf8'), '{"test":1}');
});

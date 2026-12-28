'use strict';

const crypto = require('node:crypto');

const algorithm = 'ml-kem-768';
const format = 'openweb-backup-v2';
const suite = 'ML-KEM-768+AES-256-GCM';

let supported;
function available() {
  if (supported !== undefined) return supported;
  try {
    const pair = crypto.generateKeyPairSync(algorithm);
    const { sharedKey, ciphertext } = crypto.encapsulate(pair.publicKey);
    supported = sharedKey.equals(crypto.decapsulate(pair.privateKey, ciphertext));
  } catch { supported = false; }
  return supported;
}

function publicKey(pem) {
  // createPublicKey akzeptiert auch private Schlüssel. Nur kanonisches SPKI zulassen.
  if (!available() || typeof pem !== 'string' || pem.length > 4096 ||
      !/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END PUBLIC KEY-----\s*$/.test(pem)) {
    throw new Error('Öffentlicher ML-KEM-768-Schlüssel erforderlich.');
  }
  const key = crypto.createPublicKey(pem);
  if (key.asymmetricKeyType !== algorithm ||
      key.export({ type: 'spki', format: 'pem' }).trim() !== pem.replace(/\r/g, '').trim()) {
    throw new Error('Ungültiger ML-KEM-768-Schlüssel.');
  }
  return key;
}

function fingerprint(key) {
  return crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
}

function header(id, kem) {
  return Buffer.from(JSON.stringify([format, suite, id, kem]));
}

function wrap(inner, pem) {
  const key = publicKey(pem);
  const id = fingerprint(key);
  const { sharedKey, ciphertext } = crypto.encapsulate(key);
  try {
    const kem = ciphertext.toString('base64');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', sharedKey, iv);
    cipher.setAAD(header(id, kem));
    const data = Buffer.concat([cipher.update(inner, 'utf8'), cipher.final()]);
    return JSON.stringify({ format, suite, id, kem, iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
  } finally { sharedKey.fill(0); }
}

function bytes(value, length) {
  if (typeof value !== 'string' || !value) throw new Error('Ungültiges Backup-Feld.');
  const result = Buffer.from(value, 'base64');
  if ((length && result.length !== length) || result.toString('base64') !== value) {
    throw new Error('Ungültiges Backup-Feld.');
  }
  return result;
}

function unwrap(envelope, privatePem) {
  if (envelope.format !== format || envelope.suite !== suite || !available() || !privatePem) {
    throw new Error('Post-Quantum-Wiederherstellung nicht verfügbar.');
  }
  const key = crypto.createPrivateKey(privatePem);
  if (key.asymmetricKeyType !== algorithm || fingerprint(crypto.createPublicKey(key)) !== envelope.id) {
    throw new Error('Falscher privater Schlüssel.');
  }
  const sharedKey = crypto.decapsulate(key, bytes(envelope.kem, 1088));
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', sharedKey, bytes(envelope.iv, 12), { authTagLength: 16 });
    decipher.setAAD(header(envelope.id, envelope.kem));
    decipher.setAuthTag(bytes(envelope.tag, 16));
    return Buffer.concat([decipher.update(bytes(envelope.data)), decipher.final()]).toString('utf8');
  } finally { sharedKey.fill(0); }
}

module.exports = { available, format, publicKey, fingerprint, wrap, unwrap };

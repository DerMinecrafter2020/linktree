'use strict';

// Ohne Datenbank und ohne Laden der Serverkonfiguration auf einem Offline-Rechner ausführen.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const pq = require('../lib/backup-pq');

const dir = process.argv[2];
if (!dir || process.argv.length !== 3) {
  console.error('Aufruf: node scripts/generate-backup-key.js <neuer Schlüsselordner>');
  process.exitCode = 1;
} else {
  try {
    const target = path.resolve(dir);
    const parent = fs.realpathSync(path.dirname(target));
    const relative = path.relative(fs.realpathSync(path.join(__dirname, '..')), parent);
    if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))) {
      console.error('Bitte den Schlüsselordner außerhalb des Projekts anlegen.');
      process.exitCode = 1;
      return;
    }
    const pair = crypto.generateKeyPairSync('ml-kem-768');
    const pub = pair.publicKey.export({ type: 'spki', format: 'pem' });
    const priv = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
    const probe = 'OpenWeb Schlüsselprüfung';
    if (pq.unwrap(JSON.parse(pq.wrap(probe, pub)), priv) !== probe) throw new Error();
    fs.mkdirSync(dir, { mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'openweb-private.pem'), priv, { flag: 'wx', mode: 0o600 });
    fs.writeFileSync(path.join(dir, 'openweb-public.pem'), pub, { flag: 'wx', mode: 0o600 });
    console.log('Nur openweb-public.pem im Admin auswählen. openweb-private.pem geschützt und offline aufbewahren.');
    console.log('SHA-256', pq.fingerprint(pair.publicKey));
  } catch (err) {
    console.error(err.code === 'EEXIST' ? 'Bitte einen neuen Ordner wählen.'
      : 'Schlüsselerstellung fehlgeschlagen. Prüfe Schreibrechte und ML-KEM-Unterstützung ab Node.js 24.7.');
    process.exitCode = 1;
  }
}

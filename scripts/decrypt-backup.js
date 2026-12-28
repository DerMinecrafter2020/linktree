'use strict';

const fs = require('node:fs');
const { unseal } = require('../lib/backup-format');
const [input, output, privateFile] = process.argv.slice(2);

if (!input || !output || process.argv.length > 5) {
  console.error('Aufruf: node scripts/decrypt-backup.js <S3-Datei> <neue JSON-Datei> [openweb-private.pem]');
  process.exitCode = 1;
} else {
  try {
    require('../lib/paths').loadEnv();
    const body = fs.readFileSync(input, 'utf8');
    const pq = require('../lib/backup-pq');
    if (JSON.parse(body)?.format === pq.format && (!privateFile || !pq.available())) {
      console.error('Dieses Backup erfordert Node.js mit ML-KEM ab 24.7 und openweb-private.pem als drittes Argument.');
      process.exitCode = 1;
      return;
    }
    const json = unseal(body, privateFile ? fs.readFileSync(privateFile) : undefined);
    fs.writeFileSync(output, json, { mode: 0o600, flag: 'wx' });
    console.log('Backup entschlüsselt. Bewahre die JSON-Datei geschützt auf.');
  } catch (err) {
    console.error(err.code === 'EEXIST' ? 'Die Zieldatei existiert bereits.'
      : 'Entschlüsselung fehlgeschlagen. Prüfe Dateien, Berechtigungen, Anwendungsschlüssel und ggf. privaten ML-KEM-Schlüssel.');
    process.exitCode = 1;
  }
}

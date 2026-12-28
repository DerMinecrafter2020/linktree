'use strict';

const fs = require('node:fs');
const { unseal } = require('../lib/backup-format');
const [input, output] = process.argv.slice(2);

if (!input || !output || process.argv.length !== 4) {
  console.error('Aufruf: node scripts/decrypt-backup.js <S3-Datei> <neue JSON-Datei>');
  process.exitCode = 1;
} else {
  try {
    require('../lib/paths').loadEnv();
    const json = unseal(fs.readFileSync(input, 'utf8'));
    fs.writeFileSync(output, json, { mode: 0o600, flag: 'wx' });
    console.log('Backup entschlüsselt. Bewahre die JSON-Datei geschützt auf.');
  } catch (err) {
    console.error(err.code === 'EEXIST' ? 'Die Zieldatei existiert bereits.'
      : 'Entschlüsselung fehlgeschlagen. Prüfe Dateien, Berechtigungen und Anwendungsschlüssel.');
    process.exitCode = 1;
  }
}

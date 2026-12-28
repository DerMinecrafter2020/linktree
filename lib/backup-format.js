'use strict';

const { encrypt, decrypt } = require('./crypto');

// Die innere Kennung ist mit authentifiziert. Andere verschluesselte Werte
// (z. B. Zugangsdaten) duerfen nicht als Backup verarbeitet werden.
const marker = 'openweb-backup-v1\n';

function seal(json) {
  return JSON.stringify({ format: 'openweb-backup-v1', data: encrypt(marker + json) });
}

function unseal(body) {
  const envelope = JSON.parse(body);
  if (envelope?.format !== 'openweb-backup-v1') throw new Error('Unbekanntes Format');
  const raw = decrypt(envelope.data);
  if (!raw.startsWith(marker)) throw new Error('Ungültiger Inhalt');
  return raw.slice(marker.length);
}

module.exports = { seal, unseal };

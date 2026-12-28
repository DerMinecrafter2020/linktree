'use strict';

const { encrypt, decrypt } = require('./crypto');
const pq = require('./backup-pq');

// Die innere Kennung ist mit authentifiziert. Andere verschluesselte Werte
// (z. B. Zugangsdaten) duerfen nicht als Backup verarbeitet werden.
const marker = 'openweb-backup-v1\n';

function seal(json, publicPem = null) {
  const inner = encrypt(marker + json);
  if (publicPem !== null) return pq.wrap(inner, publicPem);
  return JSON.stringify({ format: 'openweb-backup-v1', data: inner });
}

function unseal(body, privatePem) {
  const envelope = JSON.parse(body);
  let inner;
  if (envelope?.format === pq.format) inner = pq.unwrap(envelope, privatePem);
  else if (envelope?.format === 'openweb-backup-v1') inner = envelope.data;
  else throw new Error('Unbekanntes Format');
  const raw = decrypt(inner);
  if (!raw.startsWith(marker)) throw new Error('Ungültiger Inhalt');
  return raw.slice(marker.length);
}

module.exports = { seal, unseal };

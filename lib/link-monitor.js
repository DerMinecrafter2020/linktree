'use strict';

// Ein Durchlauf alle sechs Stunden pro Link. DNS bei jedem Sprung pruefen,
// die Verbindung an die gepruefte Adresse binden und keine Inhalte speichern.
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');
const db = require('./db');
const { buildSet, isInternal, parseIp } = require('./iprange');
const { getOptions } = require('./site-features');
const { safeUrl } = require('./validators');
const alert = require('./alert');

const reserved = buildSet([
  '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '198.18.0.0/15',
  '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20',
]);
const globalV6 = buildSet(['2000::/3']);
function isPublic(address) {
  const ip = parseIp(address);
  return Boolean(ip && !isInternal(address) && !reserved.has(ip) && (ip.family === 4 || globalV6.has(ip)));
}

function request(url, method, signal) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      (net.isIP(host) && !isPublic(host))) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const req = transport.request(url, {
      method, signal, agent: false, headers: { 'User-Agent': 'OpenWeb Link Monitor' },
      lookup(name, options, done) {
        dns.lookup(name, { all: true }, (err, addresses) => {
          if (err) return done(err);
          if (!addresses.length || !addresses.every(a => isPublic(a.address))) {
            return done(Object.assign(new Error('Kein öffentliches Ziel'), { code: 'SKIP' }));
          }
          if (options.all) return done(null, addresses);
          done(null, addresses[0].address, addresses[0].family);
        });
      },
    }, res => {
      resolve({ code: res.statusCode, location: res.headers.location });
      res.destroy();
    });
    req.on('error', reject);
    req.end();
  });
}

async function probe(raw) {
  const start = Date.now();
  const done = (status, code = null) => ({ status, code, responseTimeMs: Date.now() - start });
  if (!safeUrl(raw)) return done('skipped');
  const signal = AbortSignal.timeout(10000);
  try {
    let url = new URL(raw);
    for (let hop = 0; hop <= 4; hop++) {
      let result = await request(url, 'HEAD', signal);
      if (result && [405, 501].includes(result.code)) result = await request(url, 'GET', signal);
      if (!result) return done('skipped');
      if ([301, 302, 303, 307, 308].includes(result.code) && result.location) {
        url = new URL(result.location, url);
        continue;
      }
      return done(result.code < 400 ? 'ok' : 'error', result.code);
    }
  } catch (err) {
    if (err.code === 'SKIP') return done('skipped');
  }
  return done('unreachable');
}

async function record(link, result) {
  const failure = ['unreachable', 'error'].includes(result.status);
  const { rows } = await db.query(`
    INSERT INTO link_health (link_id, failures, status, status_code)
    SELECT id, $2, $3, $4 FROM links WHERE id = $1 AND url = $5 AND deleted_at IS NULL
    ON CONFLICT (link_id) DO UPDATE SET
      checked_at = NOW(), status = EXCLUDED.status, status_code = EXCLUDED.status_code,
      failures = CASE WHEN EXCLUDED.failures = 0 THEN 0 ELSE link_health.failures + 1 END,
      notified = EXCLUDED.failures > 0 AND link_health.notified
    RETURNING failures, notified`, [link.id, failure ? 1 : 0, result.status, result.code, link.url]);
  if (rows[0]?.failures >= 2 && !rows[0].notified && (await getOptions()).link_monitor) {
    const info = result.code ? 'HTTP ' + result.code : 'Keine Antwort';
    const sent = await alert.notify('link', 'Ein Link ist wiederholt nicht erreichbar.', {
      Link: link.title.replace(/@/g, '＠'), Ergebnis: info,
    });
    if (sent.sent) await db.query('UPDATE link_health SET notified = true WHERE link_id = $1', [link.id]);
  }
}

async function run() {
  if (!(await getOptions()).link_monitor) return;
  const { rows } = await db.query(`SELECT l.id, l.title, l.url FROM links l
    LEFT JOIN link_health h ON h.link_id = l.id
    WHERE l.deleted_at IS NULL AND (h.checked_at IS NULL OR h.checked_at < NOW() - INTERVAL '6 hours')
    ORDER BY h.checked_at NULLS FIRST, l.position LIMIT 50`);
  for (const link of rows) {
    if (!(await getOptions()).link_monitor) return;
    await record(link, await probe(link.url));
  }
}

function start() {
  const next = async () => {
    try { await run(); } catch { console.warn('[link-monitor] Prüfung fehlgeschlagen.'); }
    setTimeout(next, 60000).unref();
  };
  setTimeout(next, 30000).unref();
}

module.exports = { start, run, probe };

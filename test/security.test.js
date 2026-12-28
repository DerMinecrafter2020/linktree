'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.NAVIDROME_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function stub(name, exports) {
  const id = require.resolve('../lib/' + name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const dbStub = { query: async () => ({ rows: [] }) };
stub('db', dbStub);

const totp = require('../lib/totp');
const v = require('../lib/validators');
const botguard = require('../lib/botguard');
const contact = require('../lib/contact');
const alert = require('../lib/alert');
const { probe } = require('../lib/link-monitor');

test('TOTP-Secret wird verschluesselt gespeichert und Altbestand bleibt lesbar', async () => {
  const plain = totp.createSecret();
  const enc = totp.encryptSecret(plain);
  assert.notEqual(enc, plain);
  assert.equal(totp.isEncrypted(enc), true);
  assert.equal(totp.encryptSecret(enc), enc);
  assert.equal(totp.decryptSecret(enc), plain);
  assert.equal(totp.decryptSecret(plain), plain);
  assert.equal(totp.isEncrypted(plain), false);

  const tampered = enc.slice(0, -2) + (enc.endsWith('00') ? '11' : '00');
  assert.equal((await totp.verifyCode('123456', tampered)).valid, false);
});

test('Validators pruefen Bild-Magic-Bytes, Discord-Webhooks, UUIDs und Steuerzeichen', () => {
  assert.equal(v.safeText('OpenWeb - Test\x00\x1f\x7f'), 'OpenWeb - Test');
  assert.equal(v.isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(v.isUuid('not-a-uuid'), false);

  assert.equal(v.isDiscordWebhookUrl('https://discord.com/api/webhooks/123456/abc_DEF-123'), true);
  assert.equal(v.isDiscordWebhookUrl('https://ptb.discord.com/api/webhooks/123456/token'), true);
  for (const bad of [
    'http://discord.com/api/webhooks/123456/token',
    'https://discord.com:8443/api/webhooks/123456/token',
    'https://user@discord.com/api/webhooks/123456/token',
    'https://evil.example/api/webhooks/123456/token',
    'https://169.254.169.254/latest/meta-data/',
    'https://discord.com/not-a-webhook',
  ]) {
    assert.equal(v.isDiscordWebhookUrl(bad), false, bad);
  }

  const fakePng = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.equal(v.validateAvatarUrl(fakePng), null);
  const validPng = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]).toString('base64');
  assert.equal(v.validateAvatarUrl(validPng), validPng);
  const validWebp = 'data:image/webp;base64,' + Buffer.from('RIFF\x04\x00\x00\x00WEBPxxxx', 'binary').toString('base64');
  assert.equal(v.validateAvatarUrl(validWebp), validWebp);
});

test('BotGuard verkraftet fehlerhaft kodierte Cookies ohne URIError', () => {
  botguard._internal.setSettings({ enabled: true, challenge_enabled: true });
  const req = {
    path: '/',
    method: 'GET',
    originalUrl: '/',
    ip: '203.0.113.10',
    socket: { remoteAddress: '203.0.113.10' },
    headers: {
      cookie: 'ow_bg=%E0%A4%A',
      'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0',
      'accept-language': 'de-DE',
      accept: 'text/html',
      'sec-fetch-mode': 'navigate',
    },
    get(name) { return this.headers[name.toLowerCase()]; },
  };
  let passed = false;
  const res = {
    setHeader() {},
    status() { return this; },
    type() { return this; },
    send() {},
    json() {},
  };
  assert.doesNotThrow(() => botguard.middleware(req, res, () => { passed = true; }));
  assert.equal(passed, true);
});

test('Kontaktformular verbraucht das Einmal-Token synchron vor dem ersten await', async () => {
  const oldNow = Date.now;
  const base = 1_700_000_000_000;
  Date.now = () => base;
  const token = contact.issueToken(base);
  Date.now = () => base + contact._internal.MIN_FILL_MS + 1000;

  let dbCalls = 0;
  dbStub.query = async (sql) => {
    dbCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    if (sql.includes('contact_settings')) return { rows: [{ enabled: false }] };
    return { rows: [] };
  };

  try {
    const body = {
      token,
      name: 'Tester',
      email: 'tester@example.com',
      subject: 'Hallo',
      message: 'Dies ist eine ausreichend lange Testnachricht.',
      consent: true,
    };
    const [a, b] = await Promise.all([contact.submit(body), contact.submit(body)]);
    const statuses = [a.status, b.status].sort();
    // Genau eine Anfrage erreicht die DB-Pruefung, die parallele scheitert sofort am verbrauchten Token
    assert.deepEqual(statuses, [403, 409]);
    assert.equal(dbCalls, 2);
  } finally {
    Date.now = oldNow;
    dbStub.query = async () => ({ rows: [] });
  }
});

test('Alert-Webhook blockiert Metadaten-IPs und setzt Sicherheitsoptionen', async (t) => {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    calls.push({ url, opts });
    return new Response('{}', { status: 200 });
  });

  for (const blocked of ['http://169.254.169.254/latest/meta-data/', 'http://[fe80::1]/', 'http://0.0.0.0/']) {
    dbStub.query = async () => ({ rows: [{ webhook_url: blocked }] });
    const res = await alert.notify('test', 'Testmeldung');
    assert.equal(res.results.webhook, false, blocked);
  }
  assert.equal(calls.length, 0);

  dbStub.query = async () => ({ rows: [{ webhook_url: 'https://127.0.0.1:8080/hook' }] });
  const ok = await alert.notify('test', 'Test @everyone');
  assert.equal(ok.results.webhook, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].opts.redirect, 'error');
  assert.deepEqual(JSON.parse(calls[0].opts.body).allowed_mentions, { parse: [] });
});

test('Link-Monitor probe liefert responseTimeMs und ueberspringt interne Ziele', async () => {
  const res = await probe('http://127.0.0.1/');
  assert.equal(res.status, 'skipped');
  assert.equal(typeof res.responseTimeMs, 'number');
});

test('Service Worker cached weder Admin-/Login-Seiten noch private/no-store-Antworten', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
  const cached = [];
  const handlers = {};
  const ctx = {
    URL,
    Promise,
    console,
    self: {
      location: { origin: 'https://example.test' },
      addEventListener: (name, fn) => { handlers[name] = fn; },
      skipWaiting() {},
      clients: { claim() {} },
    },
    caches: {
      open: async () => ({
        put: async (req) => cached.push(new URL(req.url).pathname),
        add: async () => {},
      }),
      match: async () => undefined,
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async (req) => {
      const p = new URL(req.url).pathname;
      const cc = p === '/private' ? 'private, no-store' : 'public, max-age=60';
      return { ok: true, headers: { get: (k) => (k.toLowerCase() === 'cache-control' ? cc : null) }, clone() { return this; } };
    },
  };
  vm.runInNewContext(code, ctx);
  for (const p of ['/admin', '/admin/foo', '/login', '/og-image.jpg', '/private', '/styles.css']) {
    let pending;
    handlers.fetch({
      request: { method: 'GET', url: 'https://example.test' + p },
      respondWith: (pr) => { pending = pr; },
    });
    if (pending) await pending;
  }
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(cached, ['/styles.css']);
});

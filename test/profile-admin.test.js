'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const db = require('../lib/db');
const features = require('../lib/site-features');
const { birthday, valid } = require('../public/js/profile-badges');
const { enforceExpiry, maxAge } = require('../lib/admin-session');
const { confirmAction } = require('../lib/admin-confirmation');

test('Geburtstag berücksichtigt Jahreswechsel, Schaltjahre und den heutigen Tag', () => {
  const values = { birth_date: '2000-01-01', show_age: true, show_birthday: true };
  assert.deepEqual(birthday(values, '2026-12-31'), { age: 26, birthday_days: 1 });
  assert.deepEqual(birthday(values, '2027-01-01'), { age: 27, birthday_days: 0 });
  assert.deepEqual(birthday(values, '2027-01-02'), { age: 27, birthday_days: 364 });
  values.birth_date = '2000-02-29';
  assert.deepEqual(birthday(values, '2027-02-28'), { age: 27, birthday_days: 0 });
  assert.deepEqual(birthday(values, '2028-02-28'), { age: 27, birthday_days: 1 });
  assert.equal(valid('2027-02-29', '2027-03-01'), false);
  assert.equal(valid('2027-02-28', '2027-02-27'), false);
});

test('Geburtsdatum bleibt privat und beide Anzeigen sind unabhängig', () => {
  const options = { birth_date: '2000-01-01' };
  const pub = features.publicOptions(options);
  for (const field of ['birth_date', 'age', 'birthday_days']) assert.ok(!(field in pub));
  const age = features.publicOptions({ ...options, show_age: true });
  assert.ok(age.age > 0 && !('birthday_days' in age) && !('birth_date' in age));
  const days = features.publicOptions({ ...options, show_birthday: true });
  assert.ok(days.birthday_days >= 0 && !('age' in days) && !('birth_date' in days));
  for (const patch of [{ show_age: 1 }, { birth_date: '2021-02-29' }, { age_icon: 'constructor' },
    { work_status: 'x'.repeat(61) }, { birthday_days: 0 }]) assert.equal(features.validatePatch(patch), null);
  const fields = { birthday_icon: 'cake', show_age: true, birth_date: '2000-02-29', work_status: 'Test' };
  assert.deepEqual(features.validatePatch(fields), fields);
});

test('Admin-Sitzung läuft exakt an der Frist ab, auch mit verlängertem Cookie', t => {
  const now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  assert.ok(maxAge > 0 && maxAge <= 86400000);
  for (const [loginAt, expired] of [[now - maxAge + 1, false], [now - maxAge, true],
    [now - maxAge - 1, true], [undefined, true], [now + 1, true]]) {
    let cleared = false;
    let continued = false;
    const session = { userId: 7, loginAt, cookie: { maxAge: 86400000 }, regenerate: done => done() };
    enforceExpiry({ session }, { clearCookie: () => { cleared = true; } }, () => { continued = true; });
    assert.equal(cleared, expired);
    assert.ok(continued);
  }
});

function request(proof, value = 'Test') {
  const req = { originalUrl: '/api/admin/api-keys', method: 'POST', sessionID: 'demo',
    session: { userId: 7 }, body: { name: value }, headers: { host: 'localhost' }, protocol: 'https' };
  if (proof) req.body._confirmation = proof;
  return new Promise((resolve, reject) => {
    const res = { status: status => ({ json: data => resolve({ status, data }) }) };
    const steps = confirmAction((req, res, next) => next());
    function next(err) {
      if (err) return reject(err);
      const step = steps.shift();
      if (step) return step(req, res, next);
      resolve({ status: 200, body: req.body });
    }
    next();
  });
}

test('Jede Aktion verlangt eine neue Bestätigung und entfernt den Nachweis aus den Nutzdaten', async t => {
  const hash = await bcrypt.hash('test-only', 4);
  t.mock.method(db, 'query', async sql => ({ rows: sql.includes('password_hash') ? [{ password_hash: hash }] : [] }));
  assert.equal((await request()).status, 428);
  assert.equal((await request({ password: 'falsch' })).status, 403);
  assert.deepEqual(await request({ password: 'test-only' }), { status: 200, body: { name: 'Test' } });
  assert.equal((await request()).status, 428);
});

test('Passkey verlangt Benutzerprüfung, ist an die Eingaben gebunden und nur einmal verwendbar', async t => {
  let queried = 0;
  t.mock.method(db, 'query', async sql => {
    if (sql.startsWith('SELECT credential_id')) return { rows: [{ credential_id: 'abcd' }] };
    queried++;
    return { rows: [] };
  });
  const challenge = await request();
  assert.equal(challenge.data.options.userVerification, 'required');
  const proof = { assertion: { id: 'abcd' } };
  assert.equal((await request(proof, 'Geändert')).status, 403);
  assert.equal((await request(proof)).status, 403);
  assert.equal(queried, 0);
  await request();
  assert.equal((await request(proof)).status, 403);
  assert.equal((await request(proof)).status, 403);
  assert.equal(queried, 1);
});

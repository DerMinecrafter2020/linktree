'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const features = require('../lib/site-features');

const db = require('../lib/db');
const crypto = require('../lib/crypto');
const weather = require('../lib/weather');
const secret = 'test'.repeat(8);
process.env.NAVIDROME_ENCRYPTION_KEY = require('node:crypto').randomBytes(32).toString('hex');

test('Key wird verschlüsselt, beim Ändern erhalten und nie als Profiloption ausgegeben', async t => {
  let stored;
  let enabled = false;
  let provider;
  t.mock.method(db, 'query', async (sql, args) => {
    if (sql.startsWith('UPDATE')) {
      const [remove, value, show, selected] = args;
      if (!stored && !value && !remove && selected !== 'openmeteo') return { rows: [] };
      stored = remove ? null : value || stored;
      if (!remove || provider !== 'openmeteo') {
        enabled = show;
        provider = selected;
      }
      return { rows: [{ configured: Boolean(stored), provider, enabled }] };
    }
    return { rows: [{ options: { show_weather: enabled, weather_provider: provider }, weather_configured: Boolean(stored) }] };
  });
  assert.equal(features.validatePatch({ api_key: secret }), null);
  assert.equal(features.validatePatch({ show_weather: true }), null);
  await assert.rejects(weather.saveSettings({ enabled: true }), /hinterlegen/);
  await assert.rejects(weather.saveSettings({ enabled: true, api_key: 'x' }), /gültigen/);
  assert.deepEqual(await weather.saveSettings({ enabled: true, api_key: secret }), { configured: true, enabled: true, provider: 'openweather' });
  assert.ok(crypto.isEncrypted(stored));
  assert.equal(crypto.decrypt(stored), secret);
  const admin = await features.getOptions();
  assert.equal(admin.weather_configured, true);
  assert.ok(!JSON.stringify(admin).includes(secret));
  const pub = features.publicOptions(admin);
  assert.equal(pub.show_weather, true);
  assert.ok(!('weather_configured' in pub));
  const original = stored;
  await weather.saveSettings({ enabled: false, api_key: '' });
  assert.equal(stored, original);
  assert.equal((await features.getOptions()).show_weather, false);
  await weather.saveSettings(null, true);
  assert.equal(stored, null);
  const meteo = { enabled: true, provider: 'openmeteo' };
  await weather.saveSettings(meteo);
  assert.equal((await features.getOptions()).show_weather, true);
  assert.equal(stored, null);
  await weather.saveSettings({ enabled: true, api_key: secret });
  const retained = stored;
  await weather.saveSettings({ ...meteo, api_key: 'ignored' });
  assert.equal(stored, retained);
  await weather.saveSettings({ enabled: true, provider: 'openweather' });
  assert.equal(stored, retained);
  await weather.saveSettings(meteo);
  await weather.saveSettings(null, true);
  assert.equal((await features.getOptions()).show_weather, true);
  assert.equal(stored, null);
  assert.equal(features.validatePatch({ weather_provider: 'openmeteo' }), null);
  await assert.rejects(weather.saveSettings({ enabled: true, provider: 'invalid' }), /Unbekannter/);
});

test('Verbindungstest gibt weder Schlüssel noch Fehlertext des Anbieters weiter', async t => {
  const request = t.mock.method(global, 'fetch', async () => ({ status: 401, ok: false }));
  await assert.rejects(weather.testConnection(secret), /ungültig oder noch nicht aktiviert/);
  request.mock.mockImplementation(async url => { throw new Error(String(url)); });
  await assert.rejects(weather.testConnection(secret), err => !err.message.includes(secret) && /nicht erreichbar/.test(err.message));
});

test('Oberursel teilt Abrufe, aktualisiert nach 30 Minuten und begrenzt das Datenalter', async t => {
  const { getWeather } = require('../lib/weather');
  let now = Date.UTC(2027, 0, 1, 10);
  const minute = 60000;
  t.mock.method(Date, 'now', () => now);
  const current = { dt: now / 1000, main: { temp: 0 }, weather: [{ id: 601, icon: '13d' }] };
  t.mock.method(db, 'query', async () => ({ rows: [{ weather_key_encrypted: crypto.encrypt(secret) }] }));
  let online = true;
  const fetch = t.mock.method(global, 'fetch', async (url, opts) => {
    assert.equal(new URL(url).hostname, 'api.openweathermap.org');
    assert.equal(url.searchParams.get('lat'), '50.20731');
    assert.equal(url.searchParams.get('lon'), '8.57747');
    assert.equal(url.searchParams.get('units'), 'metric');
    assert.equal(url.searchParams.get('appid'), secret);
    assert.equal(opts.redirect, 'error');
    return { ok: online, json: async () => current };
  });
  const [first, second] = await Promise.all([getWeather(), getWeather()]);
  assert.deepEqual(first, { provider: 'openweather', time: now, temperature: 0, condition: 'snow', day: true, refreshMs: 30 * minute });
  assert.deepEqual(second, first);
  now += 29 * minute;
  assert.equal((await getWeather()).refreshMs, minute);
  assert.equal(fetch.mock.callCount(), 1);
  now += minute;
  online = false;
  assert.equal((await getWeather()).refreshMs, 5 * minute);
  assert.equal(fetch.mock.callCount(), 2);
  now += 90 * minute;
  assert.equal(await getWeather(), null);
  online = true;
  now += 5 * minute;
  current.dt = now / 1000;
  current.weather[0].id = 999;
  assert.equal(await getWeather(), null);
  now += 5 * minute;
  current.weather[0].id = 800;
  current.weather[0].icon = '01n';
  const clear = await getWeather();
  assert.equal(clear.condition, 'clear');
  assert.equal(clear.day, false);
});

test('Open-Meteo nutzt keine Zugangsdaten und übernimmt keine OpenWeatherMap-Werte', async t => {
  const query = t.mock.method(db, 'query', async () => { throw new Error('Kein Key erwartet'); });
  const current = { time: Math.floor(Date.now() / 1000), temperature_2m: 12.5, weather_code: 61, is_day: 1 };
  const request = t.mock.method(global, 'fetch', async (url, opts) => {
    assert.equal(url.hostname, 'api.open-meteo.com');
    assert.equal(url.searchParams.get('latitude'), '50.20731');
    assert.equal(url.searchParams.get('longitude'), '8.57747');
    assert.equal(url.searchParams.has('appid'), false);
    assert.ok(!String(url).includes(secret));
    assert.equal(opts.headers, undefined);
    assert.equal(opts.redirect, 'error');
    return { ok: true, json: async () => ({ current }) };
  });
  const result = await weather.testConnection(secret, 'openmeteo');
  assert.deepEqual(result, { provider: 'openmeteo', day: true, temperature: 12.5, condition: 'rain', time: current.time * 1000 });
  current.weather_code = 0;
  current.is_day = 0;
  const data = await weather.getWeather('openmeteo');
  assert.equal(data.condition, 'clear');
  assert.equal(data.day, false);
  assert.equal(data.provider, 'openmeteo');
  assert.equal(query.mock.callCount(), 0);
  assert.equal(request.mock.callCount(), 2);
  current.weather_code = 100;
  await assert.rejects(weather.testConnection('', 'openmeteo'), /keine aktuellen/);
  await assert.rejects(weather.testConnection('', 'other'), /Unbekannter/);
});

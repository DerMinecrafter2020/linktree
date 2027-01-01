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
  assert.deepEqual(await weather.saveSettings({ enabled: true, api_key: secret }), { configured: true, enabled: true, provider: 'openweather', location: weather.defaultLocation });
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
  assert.deepEqual(first, { provider: 'openweather', time: now, localTime: '11:00', fetchedAt: now, fetchedLocalTime: '11:00', temperature: 0, condition: 'snow', day: true, refreshMs: 30 * minute });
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
  assert.match(result.localTime, /^\d\d:\d\d$/);
  assert.deepEqual(result, { provider: 'openmeteo', localTime: result.localTime, day: true, temperature: 12.5, condition: 'rain', time: current.time * 1000 });
  current.weather_code = 0;
  current.is_day = 0;
  const data = await weather.getWeather('openmeteo');
  assert.equal(data.condition, 'clear');
  assert.equal(data.day, false);
  assert.equal(data.provider, 'openmeteo');
  assert.equal(query.mock.callCount(), 0);
  assert.equal(request.mock.callCount(), 2);
  current.weather_code = 100;
  await assert.rejects(weather.testConnection('', 'openmeteo'), /keine aktuellen/i);
  await assert.rejects(weather.testConnection('', 'other'), /Unbekannter/);
});

test('Ortssuche sendet nur den Suchtext und liefert auswählbare Orte mit Zeitzone', async t => {
  const request = t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({ results: [
    { name: 'Hamburg', latitude: 53.55, longitude: 9.99, timezone: 'Europe/Berlin', country: 'Deutschland' },
    { name: 'Ohne Position' },
  ] }) }));
  await assert.rejects(weather.searchLocations(' '), /Ortsnamen/);
  const hits = await weather.searchLocations('  Hamburg  ');
  assert.deepEqual(hits, [{ label: 'Hamburg, Deutschland', lat: 53.55, lon: 9.99, timezone: 'Europe/Berlin' }]);
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url.hostname, 'geocoding-api.open-meteo.com');
  assert.equal(url.searchParams.get('name'), 'Hamburg');
  assert.equal(url.searchParams.has('appid'), false);
  assert.equal(options.redirect, 'error');
});

test('Standort und Zeitzone gelten für beide Anbieter, ohne den Ort öffentlich auszugeben', async t => {
  const now = Date.UTC(2027, 6, 1, 12);
  t.mock.method(Date, 'now', () => now);
  const location = { label: 'New York', lat: 40.71, lon: -74.01, timezone: 'America/New_York' };
  const options = await features.getOptions({ query: async () => ({ rows: [{ options: { weather_location: location } }] }) });
  assert.deepEqual(options.weather_location, location);
  assert.equal('weather_location' in features.publicOptions(options), false);
  assert.equal(features.validatePatch({ weather_location: location }), null);
  const request = t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({
    current: { time: now / 1000, temperature_2m: 21, weather_code: 3, is_day: 1 },
    dt: now / 1000, main: { temp: 21 }, weather: [{ id: 804, icon: '04d' }],
  }) }));
  const first = await weather.getWeather('openmeteo', location);
  assert.equal(first.localTime, '08:00');
  for (const key of ['location', 'label', 'lat', 'lon', 'timezone']) assert.ok(!(key in first));
  const other = await weather.getWeather('openmeteo', weather.defaultLocation);
  assert.equal(other.localTime, '14:00');
  const tested = await weather.testConnection(secret, 'openweather', location);
  assert.equal(tested.localTime, '08:00');
  const urls = request.mock.calls.map(call => call.arguments[0]);
  assert.equal(urls[0].searchParams.get('latitude'), '40.71');
  assert.equal(urls[0].searchParams.get('longitude'), '-74.01');
  assert.equal(urls[1].searchParams.get('latitude'), '50.20731');
  assert.equal(urls[2].searchParams.get('lat'), '40.71');
  assert.equal(urls[2].searchParams.get('lon'), '-74.01');
});

test('Ungültige Wetterstandorte werden vor Speichern und Verbindungstest abgelehnt', async () => {
  for (const bad of [{ lat: 91 }, { lon: -181 }, { lat: null }, { label: '' }, { timezone: 'unbekannt' }]) {
    const location = { ...weather.defaultLocation, ...bad };
    await assert.rejects(weather.saveSettings({ provider: 'openmeteo', enabled: true, location }), weather.WeatherError);
    await assert.rejects(weather.testConnection('', 'openmeteo', location), weather.WeatherError);
  }
});

test('DWD bevorzugt ähnliche Höhen, nennt die Temperaturstation nur im Admin und nutzt keinen Key', async t => {
  const now = Date.UTC(2027, 0, 1, 16, 30);
  t.mock.method(Date, 'now', () => now);
  const last_record = new Date(now).toISOString();
  const sources = [
    { id: 1, station_name: 'Nah', distance: 4000, height: 255 },
    { id: 2, station_name: 'Berg', distance: 9400, height: 822 },
    { id: 3, station_name: 'Stadt', distance: 11000, height: 121 },
    { id: 4, station_name: 'Fern', distance: 31000, height: 200 },
  ].map(source => ({ ...source, last_record, observation_type: 'synop' }));
  const reading = { source_id: 1, fallback_source_ids: { temperature: 3 }, temperature: 1.8,
    icon: 'sleet', timestamp: last_record };
  const query = t.mock.method(db, 'query', async () => { throw new Error('Kein Key erwartet'); });
  const request = t.mock.method(global, 'fetch', async url => ({
    ok: true, json: async () => url.pathname === '/sources' ? { sources } : { weather: reading },
  }));
  const result = await weather.testConnection(secret, 'dwd');
  assert.equal(result.temperature, 1.8);
  assert.equal(result.condition, 'sleet');
  assert.deepEqual(result.station, { name: 'Stadt', distance: 11000, height: 121 });
  assert.equal(request.mock.calls[1].arguments[0].searchParams.get('source_id'), '1,3,2');
  const publicData = await weather.getWeather('dwd');
  assert.equal(publicData.temperature, 1.8);
  assert.equal(publicData.localTime, '17:30');
  assert.ok(!('station' in publicData));
  for (const call of request.mock.calls) {
    const [url, opts] = call.arguments;
    assert.equal(url.hostname, 'api.brightsky.dev');
    assert.ok(!String(url).includes(secret));
    assert.equal(opts.redirect, 'error');
  }
  assert.equal(query.mock.callCount(), 0);
  reading.temperature = null;
  await assert.rejects(weather.testConnection('', 'dwd'), /Temperatur/);
  sources.length = 0;
  await assert.rejects(weather.testConnection('', 'dwd'), /30 km/);
});

test('DWD ist ohne Schlüssel aktivierbar, Rundung erlaubt nur null oder eine Nachkommastelle', async () => {
  const options = await features.getOptions({ query: async () => ({ rows: [{
    options: { weather_provider: 'dwd', show_weather: true, weather_digits: 0 }, weather_configured: false,
  }] }) });
  assert.equal(options.weather_provider, 'dwd');
  assert.equal(options.show_weather, true);
  assert.equal(options.weather_digits, 0);
  for (const digits of [-1, 2, '0', false, null]) {
    await assert.rejects(weather.saveSettings({ provider: 'dwd', enabled: true, digits }), /Nachkommastellen/);
  }
});

test('Profilwetter aktualisiert zur halben und vollen Stunde und holt verspätete Daten nach', async t => {
  const minute = 60000;
  let now = Date.UTC(2027, 0, 2, 10, 29, 45);
  t.mock.method(Date, 'now', () => now);
  const current = { time: Date.UTC(2027, 0, 2, 10) / 1000, temperature_2m: 3, weather_code: 61, is_day: 1 };
  const fetch = t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({ current }) }));
  const read = () => weather.getWeather('openmeteo');
  assert.equal((await read()).refreshMs, 15000);
  now += 15000;
  const delayed = await read();
  assert.equal(delayed.localTime, '11:00');
  assert.equal(delayed.fetchedLocalTime, '11:30');
  assert.equal(delayed.refreshMs, 5 * minute);
  now += 5 * minute;
  current.time += 1800;
  current.temperature_2m = 4;
  const updated = await read();
  assert.equal(updated.temperature, 4);
  assert.equal(updated.refreshMs, 25 * minute);
  now += 25 * minute;
  assert.equal((await read()).refreshMs, 5 * minute);
  now += 5 * minute;
  assert.equal((await read()).refreshMs, 25 * minute);
  assert.equal(fetch.mock.callCount(), 5);
});

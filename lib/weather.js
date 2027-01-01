'use strict';

const db = require('./db');
const { encrypt, decrypt } = require('./crypto');
const minute = 60000;

class WeatherError extends Error {}

function conditionFor(id) {
  if (!Number.isInteger(id)) return null;
  if (id >= 200 && id <= 232) return 'storm';
  if (id >= 300 && id <= 321) return 'drizzle';
  if (id >= 500 && id <= 504) return 'rain';
  if (id === 511) return 'freezing';
  if (id >= 520 && id <= 531) return 'showers';
  if (id >= 600 && id <= 622) return 'snow';
  if ([701, 721, 741].includes(id)) return 'fog';
  if ([711, 731, 751, 761, 762].includes(id)) return 'haze';
  if (id === 771 || id === 781) return 'wind';
  return ['clear', 'fair', 'partly', 'cloudy', 'cloudy'][id - 800] || null;
}

async function load(key) {
  // Nur die festen Stadtkoordinaten verwenden. Die URL enthält das Secret.
  const url = new URL('https://api.openweathermap.org/data/2.5/weather');
  url.search = new URLSearchParams({ lat: '50.20731', lon: '8.57747', units: 'metric', appid: key });
  let response;
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  } catch {
    throw new WeatherError('OpenWeatherMap ist momentan nicht erreichbar.');
  }
  if (response.status === 401) throw new WeatherError('API-Key ungültig oder noch nicht aktiviert.');
  if (response.status === 429) throw new WeatherError('Das Abruflimit bei OpenWeatherMap ist erreicht.');
  if (!response.ok) throw new WeatherError('OpenWeatherMap konnte keine Wetterdaten liefern.');
  const data = await response.json().catch(() => null);
  const weather = data?.weather?.[0];
  const condition = conditionFor(weather?.id);
  const temperature = data?.main?.temp;
  const time = data?.dt * 1000;
  if (!condition || !Number.isFinite(temperature) || temperature < -90 || temperature > 65 ||
      !Number.isSafeInteger(data.dt) || !/^\d{2}[dn]$/.test(weather.icon) ||
      time > Date.now() + 15 * minute || time <= Date.now() - 120 * minute) {
    throw new WeatherError('OpenWeatherMap hat keine aktuellen Wetterdaten geliefert.');
  }
  return { condition, temperature, time, day: weather.icon.endsWith('d') };
}

function candidate(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(value.trim())) {
    throw new WeatherError('Bitte einen gültigen OpenWeatherMap-API-Key eingeben.');
  }
  return value.trim();
}

async function storedKey() {
  const { rows } = await db.query('SELECT weather_key_encrypted FROM site_features WHERE id = 1');
  const encrypted = rows[0]?.weather_key_encrypted;
  if (!encrypted) throw new WeatherError('Bitte zuerst einen API-Key hinterlegen.');
  try { return decrypt(encrypted); }
  catch { throw new WeatherError('Gespeicherten API-Key bitte erneut eingeben.'); }
}

async function testConnection(value) {
  return load(candidate(value) || await storedKey());
}

let cache = {};
async function saveSettings(body, remove = false) {
  const key = remove ? '' : candidate(body?.api_key);
  const enabled = remove ? false : body?.enabled;
  if (typeof enabled !== 'boolean') throw new WeatherError('Ungültige Wetter-Einstellungen.');
  const { rows } = await db.query(
    `UPDATE site_features SET weather_key_encrypted = CASE WHEN $1 THEN NULL ELSE COALESCE($2::text, weather_key_encrypted) END,
       options = options || jsonb_build_object('show_weather', $3::boolean)
     WHERE id = 1 AND ($1 OR $2::text IS NOT NULL OR weather_key_encrypted IS NOT NULL)
     RETURNING weather_key_encrypted IS NOT NULL AS configured`,
    [remove, key ? encrypt(key) : null, enabled]);
  if (!rows.length) throw new WeatherError('Bitte zuerst einen API-Key hinterlegen.');
  cache = {};
  return { configured: rows[0].configured, enabled };
}

async function getWeather() {
  // Beim Schlüsselwechsel dürfen laufende Anfragen den neuen Cache nicht befüllen.
  const state = cache;
  if ((!state.next || Date.now() >= state.next) && !state.pending) {
    state.pending = storedKey().then(load).then(data => {
      state.last = data;
      state.next = Math.min(Date.now() + 30 * minute, data.time + 120 * minute);
    }).catch(() => {
      state.next = Date.now() + 5 * minute;
    }).finally(() => { state.pending = null; });
  }
  await state.pending;
  const { last, next } = state;
  if (state !== cache || !last || Date.now() >= last.time + 120 * minute) return null;
  return { ...last, refreshMs: Math.max(minute, Math.min(next, last.time + 120 * minute) - Date.now()) };
}

module.exports = { getWeather, saveSettings, testConnection, WeatherError };

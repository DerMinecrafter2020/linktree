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

const wmo = {
  clear: [0], fair: [1], partly: [2], cloudy: [3], fog: [45, 48],
  drizzle: [51, 53, 55], freezing: [56, 57, 66, 67], rain: [61, 63, 65],
  snow: [71, 73, 75, 77, 85, 86], showers: [80, 81, 82], storm: [95, 96, 99],
};

function checkProvider(provider) {
  if (!['openweather', 'openmeteo'].includes(provider)) throw new WeatherError('Unbekannter Wetterdienst.');
}

async function load(provider, value) {
  checkProvider(provider);
  const meteo = provider === 'openmeteo';
  const name = meteo ? 'Open-Meteo' : 'OpenWeatherMap';
  // Nur im OpenWeather-Zweig auf den Schlüssel zugreifen. URLs niemals protokollieren.
  const lat = '50.20731';
  const lon = '8.57747';
  const url = new URL(meteo ? 'https://api.open-meteo.com/v1/forecast' : 'https://api.openweathermap.org/data/2.5/weather');
  url.search = new URLSearchParams(meteo
    ? { latitude: lat, longitude: lon, current: 'temperature_2m,weather_code,is_day', timeformat: 'unixtime' }
    : { lat, lon, units: 'metric', appid: candidate(value) || await storedKey() });
  let response;
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  } catch {
    throw new WeatherError(name + ' ist momentan nicht erreichbar.');
  }
  if (!meteo && response.status === 401) throw new WeatherError('API-Key ungültig oder noch nicht aktiviert.');
  if (response.status === 429) throw new WeatherError('Das Abruflimit bei ' + name + ' ist erreicht.');
  if (!response.ok) throw new WeatherError(name + ' konnte keine Wetterdaten liefern.');
  const data = await response.json().catch(() => null);
  const current = data?.current;
  const weather = data?.weather?.[0];
  const condition = meteo ? Object.keys(wmo).find(key => wmo[key].includes(current?.weather_code)) : conditionFor(weather?.id);
  const temperature = meteo ? current?.temperature_2m : data?.main?.temp;
  const seconds = meteo ? current?.time : data?.dt;
  const time = seconds * 1000;
  const validDay = meteo ? [0, 1].includes(current?.is_day) : /^\d{2}[dn]$/.test(weather?.icon);
  if (!condition || !Number.isFinite(temperature) || temperature < -90 || temperature > 65 ||
      !Number.isSafeInteger(seconds) || !validDay ||
      time > Date.now() + 15 * minute || time <= Date.now() - 120 * minute) {
    throw new WeatherError(name + ' hat keine aktuellen Wetterdaten geliefert.');
  }
  return { provider, condition, temperature, time, day: meteo ? Boolean(current.is_day) : weather.icon.endsWith('d') };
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

function testConnection(value, provider = 'openweather') {
  return load(provider, value);
}

let cache = {};
async function saveSettings(body, remove = false) {
  const provider = body?.provider === undefined ? 'openweather' : body.provider;
  checkProvider(provider);
  const key = remove || provider === 'openmeteo' ? '' : candidate(body?.api_key);
  const enabled = remove ? false : body?.enabled;
  if (typeof enabled !== 'boolean') throw new WeatherError('Ungültige Wetter-Einstellungen.');
  // Löschen betrifft nur den Key. Ein bereits aktives Open-Meteo bleibt eingeschaltet.
  const { rows } = await db.query(
    `UPDATE site_features SET weather_key_encrypted = CASE WHEN $1 THEN NULL ELSE COALESCE($2::text, weather_key_encrypted) END,
       options = CASE WHEN $1 AND options->>'weather_provider' = 'openmeteo' THEN options
         ELSE options || jsonb_build_object('show_weather', $3::boolean, 'weather_provider', $4::text) END
     WHERE id = 1 AND ($1 OR $4::text = 'openmeteo' OR $2::text IS NOT NULL OR weather_key_encrypted IS NOT NULL)
     RETURNING weather_key_encrypted IS NOT NULL AS configured, options->>'weather_provider' AS provider,
       options->'show_weather' AS enabled`,
    [remove, key ? encrypt(key) : null, enabled, provider]);
  if (!rows.length) throw new WeatherError('Bitte zuerst einen API-Key hinterlegen.');
  cache = {};
  return rows[0];
}

async function getWeather(provider = 'openweather') {
  checkProvider(provider);
  // Bei einem Anbieter- oder Schlüsselwechsel keine alten Daten weiterverwenden.
  if (cache.provider !== provider) cache = { provider };
  const state = cache;
  if ((!state.next || Date.now() >= state.next) && !state.pending) {
    state.pending = load(provider).then(data => {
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

'use strict';

const db = require('./db');
const { encrypt, decrypt } = require('./crypto');
const minute = 60000;
const interval = 30 * minute;

function localClock(time, timezone) {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit',
  }).format(time);
}

class WeatherError extends Error {}

const defaultLocation = Object.freeze({
  label: 'Oberursel (TS), Hessen, Deutschland', lat: 50.20731, lon: 8.57747, elevation: 216, timezone: 'Europe/Berlin',
});

function validateLocation(location) {
  const { label, lat, lon, timezone } = location || {};
  if (typeof label !== 'string' || !label.trim() || label.length > 240 || /[\x00-\x1f\x7f]/.test(label) ||
      !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
      typeof timezone !== 'string' || !timezone || timezone.length > 80) {
    throw new WeatherError('Bitte einen gültigen Wetterort auswählen.');
  }
  try { new Intl.DateTimeFormat('de-DE', { timeZone: timezone }); }
  catch { throw new WeatherError('Unbekannte Zeitzone des Wetterorts.'); }
  const result = { label: label.trim(), lat, lon, timezone };
  if (Number.isFinite(location.elevation) && location.elevation >= -500 && location.elevation <= 9000) {
    result.elevation = location.elevation;
  }
  return result;
}

async function searchLocations(query) {
  if (typeof query !== 'string' || query.trim().length < 2 || query.length > 100) {
    throw new WeatherError('Bitte einen Ortsnamen oder eine Postleitzahl eingeben.');
  }
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: query.trim(), language: 'de', count: '10' });
  let data;
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (response.ok) data = await response.json();
  } catch { /* Keine externe Fehlermeldung oder Suchanfrage weitergeben. */ }
  if (!data || !Array.isArray(data.results ?? [])) throw new WeatherError('Ortssuche zurzeit nicht verfügbar.');
  const locations = [];
  for (const row of (data.results || []).slice(0, 10)) {
    if (!row?.name) continue;
    const label = [...new Set([row.name, row.admin2, row.admin1, row.country].filter(Boolean))].join(', ');
    try {
      locations.push(validateLocation({ label, lat: row.latitude, lon: row.longitude, elevation: row.elevation, timezone: row.timezone }));
    } catch { /* Unvollständige Treffer überspringen. */ }
  }
  return locations;
}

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
  if (!['openweather', 'openmeteo', 'dwd'].includes(provider)) throw new WeatherError('Unbekannter Wetterdienst.');
}

// Bright Sky kombiniert SYNOP-Messungen. Die Temperatur kann von einer anderen
// Station stammen als der Wetterzustand, daher die tatsächliche Quelle auswerten.
async function brightSky(path, params, signal) {
  const url = new URL('https://api.brightsky.dev/' + path);
  url.search = new URLSearchParams(params);
  try {
    const response = await fetch(url, { signal, redirect: 'error' });
    if (response.ok) return await response.json();
    if (response.status === 404) return {};
  } catch { /* Nur eigene Fehlermeldungen ausgeben. */ }
  throw new WeatherError('DWD-Daten über Bright Sky sind momentan nicht erreichbar.');
}

async function loadDwd({ lat, lon, elevation }) {
  const signal = AbortSignal.timeout(8000);
  const { sources } = await brightSky('sources', { lat, lon, max_dist: 30000 }, signal);
  // Bei vergleichbarer Höhe (±150 m) zuerst die nächstgelegenen Stationen nutzen.
  const rank = s => s.distance + (Number.isFinite(elevation) &&
    (!Number.isFinite(s.height) || Math.abs(s.height - elevation) > 150) ? 30001 : 0);
  const stations = (Array.isArray(sources) ? sources : [])
    .filter(s => s?.observation_type === 'synop' && Number.isSafeInteger(s.id) &&
      Number.isFinite(s.distance) && s.distance >= 0 && s.distance <= 30000 &&
      Date.parse(s.last_record) > Date.now() - 120 * minute)
    .sort((a, b) => rank(a) - rank(b)).slice(0, 20);
  if (!stations.length) throw new WeatherError('Keine aktuelle DWD-Station im Umkreis von 30 km.');
  const { weather } = await brightSky('current_weather', { source_id: stations.map(s => s.id).join(',') }, signal);
  const sourceId = weather?.fallback_source_ids?.temperature ?? weather?.source_id;
  const source = stations.find(s => s.id === sourceId);
  if (!source || !Number.isFinite(weather.temperature)) throw new WeatherError('Keine aktuelle DWD-Temperatur verfügbar.');
  const icons = {
    'clear-day': 'clear', 'clear-night': 'clear', 'partly-cloudy-day': 'partly', 'partly-cloudy-night': 'partly',
    cloudy: 'cloudy', fog: 'fog', rain: 'rain', snow: 'snow', sleet: 'sleet', wind: 'wind',
    thunderstorm: 'storm', hail: 'hail', 'dry': 'dry',
  };
  const icon = weather.icon || weather.condition;
  const condition = Object.hasOwn(icons, icon) ? icons[icon] : 'unknown';
  return {
    temperature: weather.temperature, seconds: Date.parse(weather.timestamp) / 1000,
    day: icon === 'clear-day' || icon === 'partly-cloudy-day', condition,
    station: { name: source.station_name, distance: source.distance, height: source.height },
  };
}

async function loadForecast(provider, value, { lat, lon }) {
  const meteo = provider === 'openmeteo';
  const name = meteo ? 'Open-Meteo' : 'OpenWeatherMap';
  // Nur im OpenWeather-Zweig auf den Schlüssel zugreifen. URLs niemals protokollieren.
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
  const validDay = meteo ? [0, 1].includes(current?.is_day) : /^\d{2}[dn]$/.test(weather?.icon);
  if (!validDay) throw new WeatherError(name + ' hat keine aktuellen Wetterdaten geliefert.');
  return { condition, temperature, seconds, day: meteo ? Boolean(current.is_day) : weather.icon.endsWith('d') };
}

async function load(provider, value, location = defaultLocation) {
  checkProvider(provider);
  const place = validateLocation(location);
  const { condition, temperature, seconds, day, station } = provider === 'dwd'
    ? await loadDwd(place) : await loadForecast(provider, value, place);
  const time = seconds * 1000;
  if (!condition || !Number.isFinite(temperature) || temperature < -90 || temperature > 65 ||
      !Number.isSafeInteger(seconds) ||
      time > Date.now() + 15 * minute || time <= Date.now() - 120 * minute) {
    throw new WeatherError('Keine aktuellen Wetterdaten verfügbar.');
  }
  // Nur die Ortszeit ausgeben, keine Koordinaten oder Ortsnamen.
  const localTime = localClock(time, place.timezone);
  return { provider, condition, temperature, time, localTime, day, ...(station ? { station } : {}) };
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

function testConnection(value, provider = 'openweather', location) {
  return load(provider, value, location);
}

let cache = {};
async function saveSettings(body, remove = false) {
  const provider = body?.provider === undefined ? 'openweather' : body.provider;
  checkProvider(provider);
  const key = remove || provider !== 'openweather' ? '' : candidate(body?.api_key);
  const location = remove || body?.location === undefined ? null : validateLocation(body.location);
  const digits = body?.digits;
  if (digits !== undefined && digits !== 0 && digits !== 1) throw new WeatherError('Ungültige Anzahl Nachkommastellen.');
  const enabled = remove ? false : body?.enabled;
  if (typeof enabled !== 'boolean') throw new WeatherError('Ungültige Wetter-Einstellungen.');
  // Löschen betrifft nur den Key. Schlüssellose Dienste bleiben aktiv.
  const { rows } = await db.query(
    `UPDATE site_features SET weather_key_encrypted = CASE WHEN $1 THEN NULL ELSE COALESCE($2::text, weather_key_encrypted) END,
       options = CASE WHEN $1 AND options->>'weather_provider' IN ('openmeteo', 'dwd') THEN options
         ELSE options || jsonb_build_object('show_weather', $3::boolean, 'weather_provider', $4::text)
           || CASE WHEN $6::int IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('weather_digits', $6::int) END
           || CASE WHEN $5::jsonb IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('weather_location', $5::jsonb) END END
     WHERE id = 1 AND ($1 OR $4::text IN ('openmeteo', 'dwd') OR $2::text IS NOT NULL OR weather_key_encrypted IS NOT NULL)
     RETURNING weather_key_encrypted IS NOT NULL AS configured, options->>'weather_provider' AS provider,
       options->'show_weather' AS enabled, options->'weather_location' AS location, options->'weather_digits' AS digits`,
    [remove, key ? encrypt(key) : null, enabled, provider, location, digits ?? null]);
  if (!rows.length) throw new WeatherError('Bitte zuerst einen API-Key hinterlegen.');
  cache = {};
  return { ...rows[0], location: rows[0].location || defaultLocation };
}

async function getWeather(provider = 'openweather', location = defaultLocation) {
  checkProvider(provider);
  const cacheKey = JSON.stringify([provider, location.lat, location.lon, location.elevation, location.timezone]);
  if (cache.key !== cacheKey) cache = { key: cacheKey };
  const state = cache;
  if ((!state.next || Date.now() >= state.next) && !state.pending) {
    state.pending = load(provider, undefined, location).then(data => {
      const { station, ...publicData } = data;
      const now = Date.now();
      const slot = now - now % interval;
      // Bei verspäteter Veröffentlichung einmal pro halber Stunde nachfragen.
      const delayed = data.time < slot && (now - data.time >= interval || data.time <= state.last?.time);
      if (!state.last || data.time >= state.last.time) {
        state.last = { ...publicData, fetchedAt: now, fetchedLocalTime: localClock(now, location.timezone) };
      }
      state.next = Math.min(slot + interval, state.last.time + 120 * minute);
      if (delayed && state.retriedSlot !== slot) {
        state.retriedSlot = slot;
        state.next = Math.min(state.next, now + 5 * minute);
      }
    }).catch(() => {
      state.next = Date.now() + 5 * minute;
    }).finally(() => { state.pending = null; });
  }
  await state.pending;
  const { last, next } = state;
  if (state !== cache || !last || Date.now() >= last.time + 120 * minute) return null;
  return { ...last, refreshMs: Math.max(1000, Math.min(next, last.time + 120 * minute) - Date.now()) };
}

module.exports = { defaultLocation, searchLocations, getWeather, saveSettings, testConnection, WeatherError };

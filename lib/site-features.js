'use strict';

const db = require('./db');
const v = require('./validators');
const { shortCache } = require('./shortcache');

// Einstellungen feldweise aktualisieren. Unbekannte Felder und interne Werte
// duerfen weder aus dem Browser kommen noch in der Profil-Antwort landen.
const seasons = require('../public/js/seasons');
const badges = require('../public/js/profile-badges');
const profileText = ['pronouns', 'location_text', 'relationship', 'work_status'];
const defaults = {
  pronouns: '', location_text: '', relationship: '', work_status: '',
  birth_date: '', show_age: false, show_birthday: false,
  location_icon: 'pin', age_icon: 'calendar', relationship_icon: 'heart', work_icon: 'work', birthday_icon: 'cake',
  album_colors: false, public_history: false, song_links: false, requests: false,
  discord_live: false, discord_recent: false, link_monitor: false,
  auto_theme: false, day_theme: 'light', night_theme: 'glass', day_start: 7, night_start: 20,
  bento: false, season: 'off', season_intensity: 'normal', status: '', status_music: false,
  wallpaper_blur: 0, wallpaper_brightness: 75, wallpaper_opacity: 100,
  private_until: null,
};
const ranges = {
  day_start: [0, 23], night_start: [0, 23],
  wallpaper_blur: [0, 24], wallpaper_brightness: [20, 130], wallpaper_opacity: [0, 100],
};

function validatePatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const patch = {};
  for (const [key, val] of Object.entries(body)) {
    if (key === 'privacy_minutes') {
      if (![0, 15, 60, 240, 1440, -1].includes(val)) return null;
      patch.private_until = val === -1 ? 'forever' : val ? new Date(Date.now() + val * 60000).toISOString() : null;
      continue;
    }
    if (!Object.hasOwn(defaults, key) || key === 'private_until') return null;
    if (Object.hasOwn(ranges, key)) {
      const [min, max] = ranges[key];
      if (!Number.isInteger(val) || val < min || val > max) return null;
    } else if (key === 'birth_date') {
      if (val !== '' && !badges.valid(val)) return null;
    } else if (key.endsWith('_icon')) {
      if (!badges.icons.includes(val)) return null;
    } else if (profileText.includes(key)) {
      if (typeof val !== 'string' || val.length > 60) return null;
      patch[key] = v.safeText(val, 60);
      continue;
    } else if (key === 'status') {
      if (typeof val !== 'string') return null;
      patch.status = v.safeText(val, 80);
      continue;
    } else if (key === 'day_theme' || key === 'night_theme') {
      if (v.validateTheme(val) !== val) return null;
    } else if (key === 'season') {
      if (typeof val !== 'string' || !Object.hasOwn(seasons.labels, val)) return null;
    } else if (key === 'season_intensity') {
      if (!['low', 'normal', 'high'].includes(val)) return null;
    } else if (typeof val !== 'boolean') return null;
    patch[key] = val;
  }
  return Object.keys(patch).length ? patch : null;
}

function isPrivate(options) {
  return options.private_until === 'forever' || Date.parse(options.private_until) > Date.now();
}

async function getOptions(client = db, lock = false) {
  const { rows } = await client.query('SELECT options, wallpaper_version, weather_key_encrypted IS NOT NULL AS weather_configured FROM site_features WHERE id = 1' + (lock ? ' FOR UPDATE' : ''));
  if (!rows.length) throw new Error('Seiteneinstellungen fehlen');
  const row = rows[0];
  const provider = ['openmeteo', 'dwd'].includes(row.options.weather_provider) ? row.options.weather_provider : 'openweather';
  return { ...defaults, ...row.options, weather_provider: provider, wallpaper_version: row.wallpaper_version,
    weather_location: row.options.weather_location || require('./weather').defaultLocation,
    weather_digits: row.options.weather_digits === 0 ? 0 : 1,
    weather_configured: Boolean(row.weather_configured),
    show_weather: Boolean((provider !== 'openweather' || row.weather_configured) && row.options.show_weather === true) };
}

function publicOptions(options) {
  const keys = [...profileText, 'show_weather', 'location_icon', 'age_icon', 'relationship_icon', 'work_icon', 'birthday_icon',
    'auto_theme', 'day_theme', 'night_theme', 'day_start', 'night_start', 'bento', 'season', 'season_intensity',
    'status', 'status_music', 'wallpaper_version', 'wallpaper_brightness', 'wallpaper_opacity',
    'wallpaper_blur', 'album_colors', 'public_history', 'requests', 'song_links'];
  return { ...Object.fromEntries(keys.map(k => [k, options[k]])), ...badges.birthday(options) };
}

// Fortschritt und Privatsphaere teilen sich eine Abfrage fuer alle Besucher.
// Beim Umschalten den Cache samt laufender Abfrage sofort abloesen.
let readMusicState;
function invalidateMusicState() {
  readMusicState = shortCache(async () => {
    const { rows } = await db.query(`SELECT s.options, p.is_public, p.player_progress_style
      FROM site_features s LEFT JOIN profile p ON p.id = 1 WHERE s.id = 1`);
    if (!rows.length) throw new Error('Seiteneinstellungen fehlen');
    return rows[0];
  }, 1000);
}
invalidateMusicState();

async function musicState() {
  const snapshot = readMusicState;
  const state = await snapshot();
  return snapshot === readMusicState ? state : musicState();
}

async function musicHidden(req) {
  const state = await musicState();
  return isPrivate(state.options) || (state.is_public === false && !req.session?.userId);
}

async function recentTracks(current) {
  // Der 15-s-Takt kann den gerade laufenden Titel schon erfasst haben.
  const { rows } = await db.query('SELECT title, artist FROM music_history ORDER BY played_at DESC, id DESC LIMIT 6');
  if (current?.title && rows[0]?.title === current.title && (rows[0].artist || '') === (current.artist || '')) rows.shift();
  return rows.slice(0, 5);
}

// Kalenderjahr in Berlin, einschliesslich aller Tage bis zum naechsten 1. Januar.
async function recap(year) {
  const { rows } = await db.query(`
    WITH plays AS (
      SELECT title, NULLIF(trim(artist), '') AS artist, (played_at AT TIME ZONE 'Europe/Berlin')::date AS day
      FROM music_history WHERE played_at >= make_timestamptz($1, 1, 1, 0, 0, 0, 'Europe/Berlin')
        AND played_at < make_timestamptz($1 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')
    ), songs AS (
      SELECT title, artist, count(*)::int AS plays FROM plays GROUP BY title, artist
      ORDER BY plays DESC, title, artist LIMIT 5
    ), artists AS (
      SELECT artist, count(*)::int AS plays FROM plays WHERE artist IS NOT NULL GROUP BY artist
      ORDER BY plays DESC, artist LIMIT 5
    )
    SELECT count(*)::int AS plays, count(DISTINCT day)::int AS days, count(DISTINCT artist)::int AS artists,
      (SELECT json_agg(songs) FROM songs) AS top_songs, (SELECT json_agg(artists) FROM artists) AS top_artists
    FROM plays`, [year]);
  return { year, ...rows[0] };
}

module.exports = {
  validatePatch, isPrivate, getOptions, publicOptions, musicState, musicHidden, invalidateMusicState,
  recentTracks, recap,
};

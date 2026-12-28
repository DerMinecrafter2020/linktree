// =========================================================
// OpenWeb — "Now Playing"-Meldungen an Element / Matrix
// =========================================================
// Nutzt die offizielle Matrix Client-Server-API (PUT /_matrix/client/v3/rooms/{roomId}/send/...)
// mit Access-Token (verschluesselt in element_settings). Anders als einfache Webhooks unterstuetzt
// die Client-Server-API das nachtraegliche Bearbeiten derselben Nachricht per "m.replace"
// (unverschluesselte Raeume).
//
// Wichtig nach Matrix-Spezifikation: m.relates_to.event_id zeigt bei jedem Update immer auf die
// URSPRUENGLICHE Event-ID (nicht auf die ID des letzten Edits). Diese liegt in element_live
// zusammen mit einem SHA-256-Fingerabdruck aus Homeserver + Raum-ID (keine URLs/Tokens).

'use strict';

const { createHash, randomUUID } = require('node:crypto');
const dns = require('node:dns').promises;
const net = require('node:net');
const db = require('./db');
const { encrypt, decrypt } = require('./crypto');
const { buildSet, parseIp, isInternal } = require('./iprange');
const { safeUrl } = require('./validators');
const features = require('./site-features');
const integrations = require('./integrations');
const { getActiveTrack } = require('./nowplaying');
const { trackKey, loadCover } = require('./discord');

const POLL_INTERVAL_MS = 10_000;
const TICK_WATCHDOG_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 2 * 60_000;
const MAX_ATTEMPTS = 6;
const MAX_MESSAGE_AGE_MS = 15 * 60_000;
const MAX_QUEUE = 5;
const RECENT_WINDOW_MS = 10 * 60_000;

const APP_VERSION = require('../package.json').version;
// Klassische Raum-ID (!id:server, inkl. optionalem Port) oder Matrix Room Version 12 (!<43 Zeichen Base64url> ohne Domain)
const ROOM_ID_RE = /^!(?:[A-Za-z0-9_-]{43}|[^/\s?#:]{1,200}:[^\s/?#]{1,255})$/;
const EVENT_ID_RE = /^\$[^\s]{1,250}$/;
const MXC_URI_RE = /^mxc:\/\/[^\s/?#]+\/[^\s/?#]+$/;
const COVER_CACHE_MAX = 50;
// Link-Local-/Metadaten-Netze (z. B. 169.254.169.254) nie ansteuern
const BLOCKED_NETS = buildSet(['0.0.0.0/8', '169.254.0.0/16', 'fe80::/10']);

const SOURCE_META = {
  navidrome: { name: 'Navidrome', color: '#4f8cff' },
  musicassistant: { name: 'Music Assistant', color: '#9b72ff' },
  spotify: { name: 'Spotify', color: '#1db954' },
};
const PAUSED_COLOR = '#d9a036';
const MUTED_COLOR = '#8a8f98';
const COVER_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

let pollTimer = null;
let lastDetectedKey = null;
const recentlySent = new Map();
const coverMxcCache = new Map(); // sha256(dest + coverBytes) -> mxc:// URI
const queue = [];
let flushing = false;
let lastPollError = null;
let revision = 0;
let lastDestination = null;
let lastLiveKey = null;

function settingsChanged() {
  revision += 1;
  queue.length = 0;
  lastDetectedKey = null;
  lastLiveKey = null;
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function normalizeHomeserverUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  let u;
  try { u = new URL(trimmed); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) {
    return null;
  }
  const pathname = u.pathname.replace(/\/+$/, '').replace(/\/_matrix.*$/i, '');
  const normalized = `${u.origin}${pathname}`;
  // Offizielle Client-Server-API von matrix.org (matrix.org selbst verweist per .well-known dorthin)
  if (normalized.toLowerCase() === 'https://matrix.org') {
    return 'https://matrix-client.matrix.org';
  }
  return normalized;
}

function isValidRoomId(roomId) {
  return typeof roomId === 'string' && ROOM_ID_RE.test(roomId.trim());
}

function destinationHash(homeserverUrl, roomId) {
  return createHash('sha256').update(`${homeserverUrl}\n${roomId}`).digest('hex');
}

async function isAllowedHomeserver(homeserverUrl) {
  let parsed;
  try { parsed = new URL(homeserverUrl); } catch { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    const ip = parseIp(host);
    return Boolean(ip && !BLOCKED_NETS.has(ip));
  }
  try {
    const addrs = await dns.lookup(host, { all: true });
    return addrs.length > 0 && addrs.every((a) => {
      const ip = parseIp(a.address);
      return ip && !BLOCKED_NETS.has(ip);
    });
  } catch {
    return false;
  }
}

async function getSettings() {
  const { rows } = await db.query('SELECT * FROM element_settings WHERE id = 1 LIMIT 1');
  return rows[0] || null;
}

function isConfigured(settings) {
  return Boolean(settings && settings.homeserver_url && settings.room_id && settings.access_token_encrypted);
}

async function settingsView() {
  const [s, live] = await Promise.all([
    getSettings(),
    db.query('SELECT destination, event_id FROM element_live WHERE id = 1 LIMIT 1'),
  ]);
  const row = s || {};
  const hasLive = Boolean(
    live.rows[0] &&
    row.homeserver_url &&
    row.room_id &&
    live.rows[0].destination === destinationHash(row.homeserver_url, row.room_id)
  );
  return {
    enabled: Boolean(row.enabled),
    homeserver_url: row.homeserver_url || '',
    room_id: row.room_id || '',
    has_token: Boolean(row.access_token_encrypted),
    live_enabled: row.live_enabled !== false,
    show_recent: Boolean(row.show_recent),
    has_live_message: hasLive,
    updated_at: row.updated_at || null,
  };
}

class InputError extends Error {}

async function saveSettings(body = {}) {
  const current = await getSettings() || {};
  const enabled = body.enabled === true;
  const liveEnabled = body.live_enabled !== false;
  const showRecent = liveEnabled && body.show_recent === true;

  const rawUrl = typeof body.homeserver_url === 'string' ? body.homeserver_url.trim() : '';
  const homeserverUrl = rawUrl ? normalizeHomeserverUrl(rawUrl) : null;
  if (rawUrl && !homeserverUrl) {
    throw new InputError('Die Homeserver-URL muss mit https:// oder http:// beginnen (ohne Zugangsdaten, Parameter oder Pfad zu /_matrix).');
  }
  if (homeserverUrl && homeserverUrl.startsWith('http://')) {
    const parsed = new URL(homeserverUrl);
    const hostIp = parseIp(parsed.hostname.replace(/^\[|\]$/g, ''));
    if (!hostIp || !isInternal(hostIp)) {
      console.warn('[element] Warnung: Homeserver-URL nutzt unverschluesseltes http:// – fuer oeffentliche Server https:// verwenden.');
    }
  }

  const rawRoomId = typeof body.room_id === 'string' ? body.room_id.trim() : '';
  if (rawRoomId && !isValidRoomId(rawRoomId)) {
    throw new InputError('Bitte eine gültige interne Matrix-Raum-ID angeben (z. B. !abc123:matrix.org oder bei Raumversion 12 ohne :server).');
  }
  const roomId = rawRoomId || null;

  const rawToken = typeof body.access_token === 'string' ? body.access_token.trim() : '';
  if (rawToken && (rawToken.length > 2048 || /[\s\x00-\x1f\x7f]/.test(rawToken))) {
    throw new InputError('Das Access-Token enthält ungültige Zeichen oder ist zu lang.');
  }

  const serverChanged = homeserverUrl !== (current.homeserver_url || null);
  const removeToken = body.remove_token === true;
  let tokenEnc = current.access_token_encrypted || null;
  if (removeToken) {
    tokenEnc = null;
  } else if (rawToken) {
    tokenEnc = encrypt(rawToken);
  } else if (serverChanged && tokenEnc) {
    // Token nie an einen anderen Homeserver weiterverwenden
    throw new InputError('Beim Wechsel des Homeservers bitte das Access-Token erneut eingeben.');
  }

  if (enabled && (!homeserverUrl || !roomId || !tokenEnc)) {
    throw new InputError('Homeserver-URL, Raum-ID und Access-Token sind Pflicht, wenn Element aktiviert ist.');
  }

  await db.query(`
    INSERT INTO element_settings (id, enabled, homeserver_url, room_id, access_token_encrypted, live_enabled, show_recent, updated_at)
    VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
    ON CONFLICT (id) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      homeserver_url = EXCLUDED.homeserver_url,
      room_id = EXCLUDED.room_id,
      access_token_encrypted = EXCLUDED.access_token_encrypted,
      live_enabled = EXCLUDED.live_enabled,
      show_recent = EXCLUDED.show_recent,
      updated_at = NOW()
  `, [enabled, homeserverUrl, roomId, tokenEnc, liveEnabled, showRecent]);

  // Bei neuem Ziel oder deaktiviertem Live-Modus gespeicherte Event-ID verwerfen
  const destChanged = (current.homeserver_url || null) !== homeserverUrl || (current.room_id || null) !== roomId;
  if (destChanged || !liveEnabled) {
    await db.query('DELETE FROM element_live WHERE id = 1');
  }
  settingsChanged();
  if (enabled) scheduleImmediatePoll();
  return settingsView();
}

async function resetLiveMessage() {
  await db.query('DELETE FROM element_live WHERE id = 1');
  settingsChanged();
  scheduleImmediatePoll();
  return settingsView();
}

async function logDelivery(message, state, attempt, detail = null, retryAt = null) {
  try {
    await db.query(
      'INSERT INTO element_delivery (title, artist, state, attempt, detail, retry_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [
        String(message.label || '').slice(0, 255),
        String(message.artist || '').slice(0, 255),
        state,
        attempt,
        detail ? String(detail).slice(0, 120) : null,
        retryAt,
      ]
    );
  } catch {
    console.warn('[element] Versandprotokoll nicht verfügbar.');
  }
}

function formatBerlinDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => (parts.find((p) => p.type === type) || {}).value;
  return `${get('day')}.${get('month')}.${get('year')} ${get('hour')}:${get('minute')}`;
}

function safeTrackUrl(track, appUrl) {
  let raw = track.url || appUrl || null;
  if (track.source === 'spotify') raw = track.spotifyUrl || appUrl || null;
  else if (track.url && !track.isRadio && track.albumId) {
    raw = `${String(track.url).replace(/\/$/, '')}/app/#/album/${encodeURIComponent(track.albumId)}`;
  }
  const checked = raw ? safeUrl(String(raw)) : null;
  return checked && /^https?:\/\//i.test(checked) ? checked : null;
}

async function uploadCoverIfPossible(settings, track) {
  if (!track || !track.playing || (!track.coverUrlInternal && !track.coverId && !track.testCoverUrl)) return null;
  let cover;
  try {
    cover = await loadCover(track);
  } catch {
    return null;
  }
  if (!cover || !cover.body || !COVER_EXT[cover.contentType] || cover.body.length > 5 * 1024 * 1024) {
    return null;
  }
  const cacheKey = createHash('sha256')
    .update(settings.homeserver_url)
    .update('\n')
    .update(cover.body)
    .digest('hex');
  if (coverMxcCache.has(cacheKey)) {
    const hit = coverMxcCache.get(cacheKey);
    coverMxcCache.delete(cacheKey);
    coverMxcCache.set(cacheKey, hit);
    return hit;
  }
  let token;
  try { token = decrypt(settings.access_token_encrypted); } catch { return null; }
  if (!(await isAllowedHomeserver(settings.homeserver_url))) return null;

  const filename = `cover.${COVER_EXT[cover.contentType]}`;
  const url = `${settings.homeserver_url.replace(/\/+$/, '')}/_matrix/media/v3/upload?filename=${encodeURIComponent(filename)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': cover.contentType,
        Accept: 'application/json',
        'User-Agent': `OpenWeb/${APP_VERSION}`,
      },
      body: cover.body,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const mxc = typeof json?.content_uri === 'string' && MXC_URI_RE.test(json.content_uri) ? json.content_uri : null;
    if (!mxc) return null;
    coverMxcCache.set(cacheKey, mxc);
    while (coverMxcCache.size > COVER_CACHE_MAX) coverMxcCache.delete(coverMxcCache.keys().next().value);
    return mxc;
  } catch {
    return null;
  }
}

function buildContent(track, { appUrl = null, live = false, recentTracks = [], coverMxc = null } = {}) {
  const active = Boolean(track && track.playing === true);
  const stamp = formatBerlinDate(new Date());

  if (!active) {
    const plain = `Momentan läuft nichts.\n${stamp}`;
    const html = `<blockquote><font data-mx-color="${MUTED_COLOR}"><strong>Momentan läuft nichts.</strong><br><sub>${escapeHtml(stamp)}</sub></font></blockquote>`;
    return {
      label: 'Wiedergabe beendet',
      artist: '',
      live,
      idle: true,
      content: { msgtype: 'm.text', body: plain, format: 'org.matrix.custom.html', formatted_body: html },
    };
  }

  const title = String(track.title || 'Unbekannt').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const artist = String(track.artist || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const album = String(track.album || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const meta = SOURCE_META[track.source] || null;
  const sourceName = meta ? meta.name : '';
  const accentColor = track.paused ? PAUSED_COLOR : (meta?.color || MUTED_COLOR);
  const heading = live
    ? (track.paused ? '⏸ Wiedergabe pausiert' : '▶ Jetzt läuft')
    : '♪ Es wird ein Lied abgespielt';
  const trackUrl = safeTrackUrl(track, appUrl);
  const safeMxc = typeof coverMxc === 'string' && MXC_URI_RE.test(coverMxc) ? coverMxc : null;

  const extra = [];
  if (track.format) extra.push(String(track.format).toUpperCase().slice(0, 20));
  if (track.bitrate) extra.push(typeof track.bitrate === 'number' ? `${track.bitrate} kbps` : String(track.bitrate).slice(0, 30));

  const plainLines = [
    `${heading}${sourceName ? ` · ${sourceName}` : ''}`,
    title,
  ];
  if (artist) plainLines.push(artist);
  if (album && !track.isRadio) plainLines.push(album);
  if (extra.length) plainLines.push(extra.join(' • '));
  if (trackUrl) plainLines.push(trackUrl);

  const headerLine = `<font data-mx-color="${accentColor}"><strong>${escapeHtml(heading)}</strong>${sourceName ? ` · ${escapeHtml(sourceName)}` : ''}</font>`;
  const titleLine = trackUrl
    ? `<a href="${escapeHtml(trackUrl)}"><strong>${escapeHtml(title)}</strong></a>`
    : `<strong>${escapeHtml(title)}</strong>`;
  const details = [headerLine, titleLine];
  if (artist) details.push(escapeHtml(artist));
  if (album && !track.isRadio) details.push(`<font data-mx-color="${MUTED_COLOR}"><em>${escapeHtml(album)}</em></font>`);
  if (extra.length) details.push(`<code>${escapeHtml(extra.join(' • '))}</code>`);
  details.push(`<font data-mx-color="${MUTED_COLOR}"><sub>${escapeHtml(stamp)}</sub></font>`);

  const textBlock = details.join('<br>');
  const bodyHtml = safeMxc
    ? `<table><tr><td><img src="${escapeHtml(safeMxc)}" alt="${escapeHtml(album || title)}" width="96" height="96"></td><td>${textBlock}</td></tr></table>`
    : textBlock;

  let recentHtml = '';
  if (recentTracks.length) {
    const cleanRecent = recentTracks
      .slice(0, 5)
      .map((t) => [t.title, t.artist].filter(Boolean).join(' – ').replace(/[\r\n]+/g, ' ').slice(0, 180))
      .filter(Boolean);
    if (cleanRecent.length) {
      plainLines.push('', 'Zuletzt gespielt:', ...cleanRecent.map((line) => `• ${line}`));
      recentHtml = `<details><summary><font data-mx-color="${MUTED_COLOR}">Zuletzt gespielt (${cleanRecent.length})</font></summary><ul>${cleanRecent.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul></details>`;
    }
  }

  plainLines.push('', stamp);

  return {
    label: title,
    artist,
    live,
    idle: false,
    content: {
      msgtype: 'm.text',
      body: plainLines.join('\n').slice(0, 8000),
      format: 'org.matrix.custom.html',
      formatted_body: `<blockquote>${bodyHtml}</blockquote>${recentHtml}`.slice(0, 16000),
    },
  };
}

function buildEditPayload(content, originalEventId) {
  return {
    msgtype: 'm.text',
    body: `* ${content.body}`.slice(0, 8000),
    format: content.format,
    formatted_body: `* ${content.formatted_body}`.slice(0, 16000),
    'm.new_content': {
      msgtype: content.msgtype,
      body: content.body,
      format: content.format,
      formatted_body: content.formatted_body,
    },
    'm.relates_to': {
      rel_type: 'm.replace',
      event_id: originalEventId,
    },
  };
}

function retryAfterMs(res, json) {
  let ms = Number(json?.retry_after_ms);
  if (!Number.isFinite(ms) || ms <= 0) {
    const sec = Number(res.headers.get('retry-after'));
    if (Number.isFinite(sec) && sec > 0) ms = sec * 1000;
  }
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.min(Math.max(ms, 1000), 10 * 60_000);
}

function classifyForbidden(json, status) {
  const errcode = typeof json?.errcode === 'string' ? json.errcode : '';
  const rawMsg = typeof json?.error === 'string' ? json.error.replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 180) : '';
  const prefix = `HTTP ${status}`;
  if (!errcode) {
    return `${prefix} ohne Matrix-Fehlercode (Proxy/WAF oder Zugriffsschutz vor dem Homeserver prüfen)`;
  }
  if (errcode === 'M_USER_DEACTIVATED') return `Matrix-Konto ist deaktiviert (${prefix})`;
  if (errcode === 'M_CONSENT_NOT_GIVEN') return `Nutzungsbedingungen auf dem Homeserver noch nicht bestätigt (${prefix})`;
  if (errcode === 'M_GUEST_ACCESS_FORBIDDEN') return `Gastzugriff im Raum verweigert (${prefix})`;
  if (/not in room|not joined|invited to|must join/i.test(rawMsg)) {
    return `Das Konto ist dem Raum noch nicht beigetreten – Einladung annehmen (${prefix})`;
  }
  if (errcode === 'M_INSUFFICIENT_POWER_LEVEL' || /power.?level|permission to post|not allowed to send/i.test(rawMsg)) {
    return `Zu niedriges Power-Level / keine Schreibrechte im Raum (${prefix})`;
  }
  if (/missing.*token|invalid.*scope|insufficient.*scope/i.test(rawMsg)) {
    return `Access-Token hat nicht die benötigten Rechte (${prefix})`;
  }
  return `Kein Schreibrecht im Raum (${prefix}, ${errcode})`;
}

async function sendMatrixEvent(settings, payload) {
  let token;
  try {
    token = decrypt(settings.access_token_encrypted);
  } catch {
    return { ok: false, retryable: false, error: 'Access-Token nicht entschlüsselbar' };
  }
  if (!(await isAllowedHomeserver(settings.homeserver_url))) {
    return { ok: false, retryable: false, error: 'Homeserver-Adresse nicht erlaubt' };
  }
  const txnId = `openweb-${Date.now()}-${randomUUID()}`;
  const url = `${settings.homeserver_url.replace(/\/+$/, '')}/_matrix/client/v3/rooms/${encodeURIComponent(settings.room_id)}/send/m.room.message/${encodeURIComponent(txnId)}`;

  let res;
  try {
    res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': `OpenWeb/${APP_VERSION}`,
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const timeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { ok: false, retryable: true, error: timeout ? 'Zeitüberschreitung' : 'Verbindungsfehler' };
  }

  let json = null;
  try { json = await res.json(); } catch { json = null; }

  if (res.ok) {
    const eventId = typeof json?.event_id === 'string' && EVENT_ID_RE.test(json.event_id) ? json.event_id : null;
    if (!eventId) return { ok: false, retryable: false, error: 'Keine Event-ID von Matrix erhalten' };
    return { ok: true, eventId };
  }

  const errcode = typeof json?.errcode === 'string' ? json.errcode : '';
  if (res.status === 429 || errcode === 'M_LIMIT_EXCEEDED') {
    return { ok: false, retryable: true, retryAfterMs: retryAfterMs(res, json), error: 'HTTP 429' };
  }
  if (res.status >= 500) {
    return { ok: false, retryable: true, error: `HTTP ${res.status}` };
  }
  if (res.status === 404 || errcode === 'M_NOT_FOUND') {
    return { ok: false, notFound: true, retryable: false, error: 'HTTP 404' };
  }
  if (res.status === 401 || errcode === 'M_UNKNOWN_TOKEN') {
    return { ok: false, retryable: false, error: 'Access-Token ungültig (HTTP 401)' };
  }
  if (res.status === 403 || errcode === 'M_FORBIDDEN') {
    const safeReason = typeof json?.error === 'string'
      ? json.error.replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').replace(/syt_[A-Za-z0-9._-]+/g, '[redacted]').trim().slice(0, 160)
      : '';
    console.warn(`[element] HTTP ${res.status} (${errcode || 'kein errcode'})${safeReason ? ': ' + safeReason : ''}`);
    return { ok: false, retryable: false, error: classifyForbidden(json, res.status) };
  }
  return { ok: false, retryable: false, error: `HTTP ${res.status}` };
}

async function deliverLive(settings, message, checkRevision = null) {
  const hash = destinationHash(settings.homeserver_url, settings.room_id);
  const { rows } = await db.query('SELECT event_id FROM element_live WHERE id = 1 AND destination = $1', [hash]);
  if (checkRevision !== null && checkRevision !== revision) return { skipped: true };

  const existingId = rows[0]?.event_id || null;
  if (existingId && EVENT_ID_RE.test(existingId)) {
    const edited = await sendMatrixEvent(settings, buildEditPayload(message.content, existingId));
    if (edited.ok) return { ok: true, eventId: existingId, updated: true };
    if (!edited.notFound) return edited;
    // Original-Nachricht nicht mehr vorhanden -> neu anlegen
    await db.query('DELETE FROM element_live WHERE id = 1 AND destination = $1 AND event_id = $2', [hash, existingId]);
  }

  // Im Leerlauf keine neue Nachricht erzeugen
  if (message.idle || (checkRevision !== null && checkRevision !== revision)) return { skipped: true };

  const created = await sendMatrixEvent(settings, message.content);
  if (created.ok) {
    await db.query(
      `INSERT INTO element_live (id, destination, event_id) VALUES (1, $1, $2)
       ON CONFLICT (id) DO UPDATE SET destination = $1, event_id = $2`,
      [hash, created.eventId]
    );
    return { ok: true, eventId: created.eventId, updated: false };
  }
  return created;
}

async function sendTest(appUrl = null) {
  const settings = await getSettings();
  if (!isConfigured(settings)) {
    throw new InputError('Bitte zuerst Homeserver-URL, Raum-ID und Access-Token speichern.');
  }
  const testTrack = {
    playing: true,
    paused: false,
    title: 'Test Song (Now Playing)',
    artist: 'OpenWeb Test',
    album: 'Element / Matrix',
    format: 'flac',
    bitrate: '1411 kbps',
    source: 'musicassistant',
  };
  const message = buildContent(testTrack, { appUrl, live: settings.live_enabled !== false });

  const result = settings.live_enabled !== false
    ? await deliverLive(settings, message)
    : await sendMatrixEvent(settings, message.content);

  integrations.report('element', Boolean(result.ok));
  await logDelivery(message, result.ok ? 'sent' : 'failed', 1, result.ok ? (result.updated ? 'aktualisiert' : null) : result.error);
  if (!result.ok) {
    return { ok: false, error: result.error || 'Versand fehlgeschlagen' };
  }
  // Nach einem manuellen Test im Live-Modus den Zustand neu abgleichen, damit der laufende Titel
  // beim naechsten Durchlauf wieder automatisch statt "Test Song" erscheint.
  if (settings.live_enabled !== false) lastLiveKey = null;
  const privateMode = features.isPrivate(await features.getOptions().catch(() => ({})));
  return {
    ok: true,
    event_id: result.eventId,
    updated: Boolean(result.updated),
    enabled: Boolean(settings.enabled),
    private_mode: privateMode,
  };
}

function pruneRecent(now = Date.now()) {
  for (const [key, at] of recentlySent) {
    if (now - at > RECENT_WINDOW_MS) recentlySent.delete(key);
  }
}

function enqueue(key, message) {
  const nextAt = message.live ? queue[0]?.nextAt || 0 : 0;
  if (message.live) queue.length = 0;
  queue.push({ key, message, attempts: 0, nextAt, createdAt: Date.now(), revision });
  while (queue.length > MAX_QUEUE) {
    const dropped = queue.shift();
    void logDelivery(dropped.message, 'failed', dropped.attempts, 'Warteschlange voll');
  }
}

async function flushQueue(settings) {
  if (flushing) return;
  flushing = true;
  try {
    while (queue.length) {
      const item = queue[0];
      const now = Date.now();
      if (now - item.createdAt > MAX_MESSAGE_AGE_MS) {
        queue.shift();
        await logDelivery(item.message, 'failed', item.attempts, 'Wartezeit abgelaufen');
        continue;
      }
      if (now < item.nextAt) return;

      if (features.isPrivate(await features.getOptions())) {
        settingsChanged();
        return;
      }
      if (item.revision !== revision) return;
      item.attempts += 1;

      const result = item.message.live
        ? await deliverLive(settings, item.message, item.revision)
        : await sendMatrixEvent(settings, item.message.content);

      if (item.revision !== revision || queue[0] !== item) return;
      if (result.skipped) {
        queue.shift();
        continue;
      }
      integrations.report('element', Boolean(result.ok));
      if (result.ok || !result.retryable || item.attempts >= MAX_ATTEMPTS) {
        queue.shift();
        await logDelivery(
          item.message,
          result.ok ? 'sent' : 'failed',
          item.attempts,
          result.ok ? (result.updated ? 'aktualisiert' : null) : result.error
        );
      }
      if (result.ok) {
        console.log(`[element] ${result.updated ? 'Aktualisiert' : 'Gesendet'}: ${item.message.label}${item.attempts > 1 ? ` (Versuch ${item.attempts})` : ''}`);
        if (!item.message.live) {
          recentlySent.set(item.key, Date.now());
        }
        continue;
      }
      if (!result.retryable || item.attempts >= MAX_ATTEMPTS) {
        console.error(`[element] Senden fehlgeschlagen (${item.attempts} Versuche): ${result.error}`);
        continue;
      }
      const delay = result.retryAfterMs || Math.min(RETRY_BASE_MS * 2 ** (item.attempts - 1), RETRY_MAX_MS);
      item.nextAt = Date.now() + delay;
      await logDelivery(item.message, 'retry', item.attempts, result.error, new Date(item.nextAt));
      return;
    }
  } finally {
    flushing = false;
  }
}

async function tick(appUrl = null) {
  const [settings, options] = await Promise.all([getSettings(), features.getOptions()]);
  if (!settings?.enabled || !isConfigured(settings) || features.isPrivate(options)) {
    if (queue.length || lastLiveKey || lastDetectedKey) settingsChanged();
    return;
  }
  const dest = destinationHash(settings.homeserver_url, settings.room_id);
  if (lastDestination && dest !== lastDestination) settingsChanged();
  lastDestination = dest;

  const startRevision = revision;
  pruneRecent();

  const track = await getActiveTrack();
  if (startRevision !== revision || track?.music_hidden) return;

  if (settings.live_enabled !== false) {
    const key = track.playing ? [trackKey(track), track.source, track.paused].join(':') : 'idle';
    if (lastLiveKey !== key) {
      const [recent, coverMxc] = await Promise.all([
        settings.show_recent ? features.recentTracks(track.playing ? track : null) : [],
        uploadCoverIfPossible(settings, track),
      ]);
      if (startRevision !== revision) return;
      enqueue(key, buildContent(track, { appUrl, live: true, recentTracks: recent, coverMxc }));
      lastLiveKey = key;
    }
  } else if (!track || track.playing !== true) {
    lastDetectedKey = null;
  } else if (!track.paused) {
    const key = trackKey(track);
    if (key && key !== lastDetectedKey) {
      lastDetectedKey = key;
      if (!recentlySent.has(key) && !queue.some((item) => item.key === key)) {
        const coverMxc = await uploadCoverIfPossible(settings, track);
        if (startRevision !== revision) return;
        enqueue(key, buildContent(track, { appUrl, live: false, coverMxc }));
      }
    }
  }

  await flushQueue(settings);
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Durchlauf dauert länger als ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let activeAppUrl = null;
let pollRunning = false;

function scheduleImmediatePoll() {
  if (!pollTimer || pollRunning) return;
  clearTimeout(pollTimer);
  pollTimer = setTimeout(() => runPoll(activeAppUrl), 500);
  pollTimer.unref?.();
}

async function runPoll(appUrl) {
  pollRunning = true;
  try {
    await withTimeout(tick(appUrl), TICK_WATCHDOG_MS);
    if (lastPollError) {
      console.log('[element] Abfrage funktioniert wieder');
      lastPollError = null;
    }
  } catch (err) {
    const message = (err && err.message) || String(err);
    if (message !== lastPollError) {
      console.error('[element] Fehler bei der Abfrage:', message);
      lastPollError = message;
    }
  } finally {
    pollRunning = false;
    pollTimer = setTimeout(() => runPoll(appUrl), POLL_INTERVAL_MS);
    pollTimer.unref?.();
  }
}

function initElementNotifier() {
  if (pollTimer) return;
  activeAppUrl = process.env.APP_URL ? process.env.APP_URL.replace(/\/$/, '') : null;
  console.log(`[element] Now-Playing-Benachrichtigungen aktiviert. Polling alle ${POLL_INTERVAL_MS / 1000} s`);
  pollTimer = setTimeout(() => runPoll(activeAppUrl), POLL_INTERVAL_MS);
  pollTimer.unref?.();
}

module.exports = {
  InputError,
  initElementNotifier,
  getSettings,
  isConfigured,
  settingsView,
  saveSettings,
  resetLiveMessage,
  sendTest,
  settingsChanged,
  tick,
  _internal: { normalizeHomeserverUrl, isValidRoomId, buildContent, buildEditPayload, destinationHash },
};

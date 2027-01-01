// =========================================================
// Input-Validierung (Serverseitig)
// =========================================================

function safeText(input, max = 200) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\x00-\x1f\x7f]/g, '')
    .slice(0, max)
    .trim();
}

function safeUrl(input) {
  if (typeof input !== 'string') return null;
  const t = input.trim();
  if (!t) return null;
  if (/^(javascript|data|vbscript|file|about):/i.test(t)) return null;
  if (/^mailto:/i.test(t)) return t.slice(0, 200);
  try {
    const url = new URL(t);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.toString().slice(0, 500);
  } catch {
    return null;
  }
}

const DISCORD_WEBHOOK_HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);
function isDiscordWebhookUrl(input) {
  if (typeof input !== 'string') return false;
  const t = input.trim();
  if (!t || t.length > 500) return false;
  try {
    const url = new URL(t);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    if (!DISCORD_WEBHOOK_HOSTS.has(url.hostname.toLowerCase())) return false;
    return /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/.test(url.pathname);
  } catch {
    return false;
  }
}

function isUuid(input) {
  return typeof input === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(input);
}

function isValidImageMagic(buf, mime) {
  if (!Buffer.isBuffer(buf) || !buf.length) return false;
  switch (String(mime || '').toLowerCase()) {
    case 'image/png':
      return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
        && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    case 'image/jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/webp':
      return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
    case 'image/gif':
      return buf.length >= 6 && ['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6));
    default:
      return false;
  }
}

function sanitizeIconField(input) {
  if (typeof input !== 'string') return '🔗';
  const t = input.trim() || '🔗';
  if (t.startsWith('simpleicon:')) {
    const id = t.slice(11).toLowerCase();
    return /^[a-z0-9-]{1,32}$/.test(id) ? `simpleicon:${id}` : '🔗';
  }
  if (t.startsWith('dashboardicon:')) {
    return t.slice(0, 200).replace(/[<>"']/g, '');
  }
  if (/^https?:\/\//i.test(t)) return safeUrl(t) || '🔗';
  // Klartext-Name wie "instagram" -> Dashboard Icon
  if (/^[a-z0-9][a-z0-9-]{1,63}$/i.test(t)) return `dashboardicon:${t.toLowerCase()}`;
  return t.slice(0, 8).replace(/[<>"']/g, '');
}

function validateEmail(input) {
  if (typeof input !== 'string') return null;
  const t = input.trim().toLowerCase();
  if (!t) return null;
  // Einfacher RFC-konformer Check
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(t)) return null;
  return t.slice(0, 254);
}

function validateAvatarUrl(input) {
  if (!input) return null;
  if (typeof input !== 'string') return null;
  const t = input.trim();
  if (!t) return null;
  const match = /^data:(image\/(png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(t);
  if (match) {
    const base64 = match[3];
    // Base64-Decoded Groesse ca. pruefen (max ~500 KB Daten)
    const approxBytes = (base64.length * 3) / 4;
    if (approxBytes > 512 * 1024) return null;
    const buf = Buffer.from(base64, 'base64');
    if (buf.length > 512 * 1024 || !isValidImageMagic(buf, match[1])) return null;
    return t.slice(0, 700_000);
  }
  return null;
}

// Standard-Design der Startseite; Liste wie in public/js/theme-init.js (Farben: css/themes.css).
// Altes "neon" gibt es nicht mehr und wird zu "dark".
const THEMES = ['dark', 'midnight', 'sunset', 'light'];
function validateTheme(input) {
  if (typeof input !== 'string') return 'dark';
  const t = input.trim().toLowerCase();
  return THEMES.includes(t) ? t : 'dark';
}

function safeSlug(input) {
  if (typeof input !== 'string') return null;
  const t = input.trim().toLowerCase();
  if (!t) return null;
  const slug = t.replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  return slug || null;
}

function safeWeekdays(input) {
  if (!Array.isArray(input)) return null;
  const nums = input
    .map(x => parseInt(x, 10))
    .filter(n => Number.isFinite(n) && n >= 0 && n <= 6);
  return nums.length ? nums : null;
}

function safeDate(input) {
  if (!input) return null;
  const d = new Date(input);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

module.exports = {
  safeText,
  safeUrl,
  isDiscordWebhookUrl,
  isUuid,
  isValidImageMagic,
  sanitizeIconField,
  validateEmail,
  validateAvatarUrl,
  validateTheme,
  safeSlug,
  safeWeekdays,
  safeDate,
};

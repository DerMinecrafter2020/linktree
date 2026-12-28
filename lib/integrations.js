'use strict';

// Nur wirkliche Abfragen zaehlen, keine Cache-Treffer. Keine URLs, Fehlertexte oder Tokens speichern.
const sources = new Map();

function report(source, ok) {
  const now = new Date();
  const last = sources.get(source);
  sources.set(source, { ok, checked: now, success: ok ? now : last?.success || null });
}

async function snapshot() {
  const { rows } = await require('./db').query(`
    SELECT (SELECT enabled FROM musicassistant_settings WHERE id = 1) AS musicassistant,
      (SELECT enabled FROM navidrome_settings WHERE id = 1) AS navidrome,
      (SELECT enabled FROM spotify_settings WHERE id = 1) AS spotify,
      (SELECT discord_webhook_enabled FROM admin_settings WHERE id = 1) AS discord,
      (SELECT enabled FROM element_settings WHERE id = 1) AS element,
      (SELECT COALESCE(url, '') <> '' AND user_id IS NOT NULL FROM musicassistant_settings WHERE id = 1) AS musicassistant_ready,
      (SELECT COALESCE(url, '') <> '' AND password_encrypted IS NOT NULL FROM navidrome_settings WHERE id = 1) AS navidrome_ready,
      (SELECT refresh_token_encrypted IS NOT NULL FROM spotify_settings WHERE id = 1) AS spotify_ready,
      (SELECT COALESCE(discord_webhook_url, '') <> '' FROM admin_settings WHERE id = 1) AS discord_ready,
      (SELECT COALESCE(homeserver_url, '') <> '' AND COALESCE(room_id, '') <> '' AND access_token_encrypted IS NOT NULL FROM element_settings WHERE id = 1) AS element_ready,
      (SELECT max(sent_at) FROM discord_delivery WHERE state = 'sent') AS discord_success,
      (SELECT max(sent_at) FROM element_delivery WHERE state = 'sent') AS element_success
  `);
  return ['musicassistant', 'spotify', 'navidrome', 'discord', 'element'].map(source => {
    const current = sources.get(source);
    const dbSuccess = source === 'discord' ? rows[0].discord_success : source === 'element' ? rows[0].element_success : null;
    return { source, enabled: Boolean(rows[0][source]), configured: Boolean(rows[0][source + '_ready']),
      checked: current?.checked || null,
      ok: current?.ok ?? null, success: current?.success || dbSuccess };
  });
}
module.exports = { report, snapshot };

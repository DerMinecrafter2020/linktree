// =========================================================
// DB-Reset: Alle Daten loeschen und neu seeden (Vorsicht!)
// =========================================================

require('../lib/paths').loadEnv();

const readline = require('readline');
const db = require('../lib/db');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => {
    rl.question(question, resolve);
  });
}

async function reset() {
  const answer = await ask('WARNUNG: Alle Links, Profil- und Navidrome-Einstellungen werden geloescht. Fortfahren? (j/N): ');
  if (!/^j$/i.test(answer.trim())) {
    console.log('[reset] Abbruch.');
    rl.close();
    await db.pool.end();
    process.exit(0);
  }

  await db.query('DELETE FROM links');
  await db.query('DELETE FROM category_trash');
  await db.query('DELETE FROM song_requests');
  await db.query('DELETE FROM discord_live');
  await db.query('DELETE FROM discord_delivery');
  await db.query('DELETE FROM element_live');
  await db.query('DELETE FROM element_delivery');
  await db.query('DELETE FROM element_settings');
  await db.query('DELETE FROM s3_backup_settings');
  await db.query("UPDATE site_features SET options = '{}', weather_key_encrypted = NULL, wallpaper = NULL, wallpaper_version = NULL");
  await db.query('DELETE FROM profile WHERE id = 1');
  await db.query('DELETE FROM admin_settings WHERE id = 1');
  await db.query('DELETE FROM navidrome_settings WHERE id = 1');
  // Benutzer NICHT loeschen, damit Login weiterhin moeglich ist
  console.log('[reset] Daten geloescht. Starte Seed...');

  if (process.env.ADMIN_PASSWORD) {
    const seed = require('./seed');
    await seed.seed();
  } else {
    console.log('[reset] ADMIN_PASSWORD nicht gesetzt – Seeding wird uebersprungen (danach "npm run db:seed" ausfuehren).');
  }
  await db.pool.end();
}

reset().catch((err) => {
  console.error('[reset] Fehler:', err);
  process.exit(1);
}).finally(() => {
  rl.close();
});

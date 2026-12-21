const express = require('express');
const { fetchCurrentCover } = require('../../lib/musicassistant');
const { fetchCurrentCover: fetchSpotifyCover } = require('../../lib/spotify');
const { getActiveTrack } = require('../../lib/nowplaying');
const { toPublicTrack } = require('../../lib/nowplaying-public');

const router = express.Router();
const { musicHidden, musicState } = require('../../lib/site-features');

router.get('/now-playing', async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  let playerProgressStyle = 'time';
  try {
    playerProgressStyle = (await musicState()).player_progress_style === 'line' ? 'line' : 'time';
    // Music Assistant, Spotify und Navidrome; Auswahl siehe lib/nowplaying.js.
    // Nur oeffentliche Felder ausgeben (keine internen Server-URLs)
    const track = await getActiveTrack();
    if (track.music_hidden || await musicHidden(req)) {
      return res.json({ ok: true, data: { playing: false, music_hidden: true } });
    }
    res.json({ ok: true, data: { ...toPublicTrack(track), player_progress_style: playerProgressStyle } });
  } catch (err) {
    console.error('[status] now-playing error:', err.message);
    res.json({ ok: true, data: { playing: false, music_hidden: true, player_progress_style: playerProgressStyle } });
  }
});

async function sendCover(req, res, loader, label) {
  try {
    if (await musicHidden(req)) return res.status(404).end();
    const cover = await loader();
    if (!cover || await musicHidden(req)) return res.status(404).send('Kein Cover');
    res.setHeader('Content-Type', cover.contentType);
    res.setHeader('Cache-Control', 'private, no-cache');
    res.send(cover.body);
  } catch (err) {
    console.warn(`[status] ${label} cover error:`, err.message);
    res.status(502).send('Cover nicht verfuegbar');
  }
}

// Cover des aktuellen Music-Assistant-Titels ueber die eigene Origin ausliefern
router.get('/cover', (req, res) => sendCover(req, res, fetchCurrentCover, 'musicassistant'));

// Cover des aktuellen Spotify-Titels (nur von i.scdn.co, siehe lib/spotify.js)
router.get('/spotify-cover', (req, res) => sendCover(req, res, fetchSpotifyCover, 'spotify'));

module.exports = router;

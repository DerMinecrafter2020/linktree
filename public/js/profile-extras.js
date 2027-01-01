// Oeffentliche Profil- und Musikoptionen. Der bestehende Player liefert alle Titelwechsel.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const t = key => window.OpenWebI18n.t('music.' + key);
  const home = document.body;
  const status = byId('profile-status');
  const recent = byId('recent-panel');
  const list = byId('recent-list');
  const listen = byId('listen-dialog');
  const wish = byId('wish-dialog');
  const form = byId('wish-form');
  const message = byId('wish-message');
  const audience = byId('music-extras');
  const recentBtn = byId('recent-btn');
  let options;
  let safeUrl;
  let current = null;
  let hidden = true;
  let lastSong = '';
  let historyVersion = 0;
  let coverImage = null;

  function season(value) {
    if (value === 'auto') {
      value = ['winter', 'spring', 'summer', 'autumn'][Math.floor(((new Date().getMonth() + 1) % 12) / 3)];
    }
    const previous = byId('season-layer');
    if (previous?.dataset.season === value) return;
    previous?.remove();
    if (!value || value === 'off') return;
    const layer = document.createElement('div');
    layer.id = 'season-layer';
    layer.dataset.season = value;
    layer.setAttribute('aria-hidden', 'true');
    // Verteilte Startphasen ohne JavaScript-Animation oder laufenden Timer.
    for (let i = 0; i < 21; i++) {
      const mote = document.createElement('i');
      mote.style.left = (i * 37 % 100) + '%';
      mote.style.animationDelay = -(i * 7.3 % 17) + 's';
      mote.style.animationDuration = (14 + i * 5 % 11) + 's';
      layer.append(mote);
    }
    document.querySelector('.album-glow').after(layer);
  }

  let factsTimer;
  let factsDay;
  let refreshing = false;
  function showFacts(data) {
    window.ProfileBadges.render(byId('profile-facts'), data, window.OpenWebI18n.t);
  }
  async function refreshFacts() {
    if (!factsTimer || document.hidden || refreshing) return;
    const day = window.ProfileBadges.today();
    if (day === factsDay) return;
    refreshing = true;
    try {
      const data = await window.api.getProfile();
      showFacts(data.features || {});
      factsDay = day;
    } catch { /* Beim nächsten Intervall erneut prüfen. */ }
    finally { refreshing = false; }
  }
  document.addEventListener('visibilitychange', refreshFacts);

  function configure(settings, sanitize) {
    options = settings || {};
    showFacts(options);
    clearInterval(factsTimer);
    factsTimer = null;
    if (Number.isInteger(options.age) || Number.isInteger(options.birthday_days)) {
      factsDay = window.ProfileBadges.today();
      factsTimer = setInterval(refreshFacts, 30000);
    }
    safeUrl = sanitize;
    home.classList.toggle('bento', Boolean(options.bento));
    const bg = document.querySelector('.aurora');
    bg.classList.toggle('user-wallpaper', Boolean(options.wallpaper_version));
    if (options.wallpaper_version) {
      bg.style.setProperty('--ow-custom-image', 'url("/api/profile/wallpaper?v=' + encodeURIComponent(options.wallpaper_version) + '")');
      bg.style.setProperty('--ow-custom-blur', options.wallpaper_blur + 'px');
      bg.style.setProperty('--ow-custom-brightness', options.wallpaper_brightness + '%');
      bg.style.setProperty('--ow-custom-opacity', options.wallpaper_opacity / 100);
    }
    season(options.season);
    update(current, hidden);
    if (!recent.hidden) loadRecent();
  }

  // Dominante gesaettigte Farbe in einer kleinen Kopie des bereits geladenen Covers.
  // Nur den Farbton uebernehmen, die Helligkeit bestimmt das aktive Design.
  function albumColor(img) {
    if (coverImage === img) return;
    coverImage = img;
    const reset = () => {
      home.classList.remove('has-album-color');
      home.style.removeProperty('--ow-album-hue');
    };
    if (!img) return reset();
    const sample = () => {
      if (img !== coverImage || !img.isConnected) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 24;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        const pixels = ctx.getImageData(0, 0, 24, 24).data;
        const bins = Array(24).fill(0);
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
          if (pixels[i + 3] < 128 || d < 24) continue;
          const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
          bins[Math.round((6 + h) * 4) % 24] += d;
        }
        const weight = Math.max(...bins);
        if (!weight) return reset();
        home.style.setProperty('--ow-album-hue', String(bins.indexOf(weight) * 15));
        home.classList.add('has-album-color');
      } catch { reset(); }
    };
    if (img.complete) sample();
    else {
      img.addEventListener('load', sample, { once: true });
      img.addEventListener('error', () => { if (img === coverImage) reset(); }, { once: true });
    }
  }

  function songText(track) {
    return [track.title, track.artist].filter(Boolean).join(' – ');
  }

  async function loadRecent() {
    const version = ++historyVersion;
    list.textContent = t('loading');
    try {
      const rows = await window.api.recentSongs();
      if (version !== historyVersion || recent.hidden || hidden) return;
      list.replaceChildren();
      if (!rows.length) list.textContent = t('empty');
      for (const row of rows) {
        const line = document.createElement('li');
        line.textContent = songText(row);
        list.append(line);
      }
    } catch {
      if (version === historyVersion) list.textContent = t('error');
    }
  }

  function expand(show) {
    recent.hidden = !show;
    recentBtn.setAttribute('aria-expanded', String(show));
    if (show) loadRecent();
    else {
      historyVersion++;
      list.replaceChildren();
    }
  }

  function update(track, privateMode) {
    current = track;
    hidden = Boolean(privateMode);
    if (!options) return;
    const listening = !hidden && options.status_music && current?.playing && !current.paused;
    const text = listening ? t('listening') : options.status || '';
    if (status.textContent !== text) status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('listening', Boolean(listening));
    const canOpen = !hidden && options.song_links && current?.title;
    byId('listen-btn').hidden = !canOpen;
    recentBtn.hidden = hidden || !options.public_history;
    byId('wish-btn').hidden = hidden || !options.requests;
    audience.hidden = !canOpen && recentBtn.hidden && byId('wish-btn').hidden;
    if (recentBtn.hidden && !recent.hidden) expand(false);
    if (byId('wish-btn').hidden && wish.open) wish.close();
    if (!canOpen && listen.open) listen.close();
    if (hidden) {
      byId('listen-track').textContent = '';
      byId('listen-services').replaceChildren();
    }
    const key = current ? songText(current) : '';
    if (key !== lastSong && !recent.hidden) loadRecent();
    lastSong = key;
    albumColor(!hidden && options.album_colors && current ? document.querySelector('.np-cover img') : null);
  }

  recentBtn.addEventListener('click', () => expand(recent.hidden));
  byId('listen-btn').addEventListener('click', () => {
    if (!current?.title || hidden) return;
    const query = encodeURIComponent([current.title, current.artist].filter(Boolean).join(' '));
    const services = [
      ['Spotify', 'https://open.spotify.com/search/' + query],
      ['YouTube Music', 'https://music.youtube.com/search?q=' + query],
      ['Apple Music', 'https://music.apple.com/search?term=' + query],
    ];
    byId('listen-track').textContent = songText(current);
    byId('listen-services').replaceChildren(...services.map(([name, url]) => {
      const link = document.createElement('a');
      link.textContent = name;
      link.href = safeUrl(url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    }));
    listen.showModal();
  });

  byId('wish-btn').addEventListener('click', () => {
    message.textContent = '';
    form.querySelector('.contact-fields').hidden = false;
    form.querySelector('[type=submit]').hidden = false;
    wish.showModal();
  });
  byId('wish-close').addEventListener('click', () => wish.close());
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const send = form.querySelector('[type=submit]');
    if (hidden || send.disabled) return;
    send.disabled = true;
    try {
      await window.api.requestSong(Object.fromEntries(new FormData(form)));
      message.textContent = t('sent');
      form.reset();
      form.querySelector('.contact-fields').hidden = true;
      send.hidden = true;
      byId('wish-close').focus();
    } catch (err) {
      message.textContent = err.status === 400 || err.status === 429 ? err.message : t('error');
    } finally { send.disabled = false; }
  });

  window.OpenWebExtras = { configure, update };
})();

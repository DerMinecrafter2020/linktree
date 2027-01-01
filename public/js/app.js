// =========================================================
// OpenWeb Hauptseite
// =========================================================

(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  // Texte in der Sprache des Besuchers (js/i18n.js); ohne i18n.js bleibt der Schluessel sichtbar
  const i18n = window.OpenWebI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);
  const locale = () => (i18n ? i18n.locale() : 'de-DE');

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function setText(sel, text, root = document) {
    const el = $(sel, root);
    if (!el) return null;
    const newText = String(text ?? '');
    if (el.dataset.lastText === newText) return el;
    el.dataset.lastText = newText;

    el.classList.remove('marquee-content', 'marquee-scroll');
    el.style.removeProperty('--marquee-offset');
    el.innerHTML = `<span class="marquee-inner">${escapeHtml(newText)}</span>`;
    const inner = el.querySelector('.marquee-inner');
    if (inner && inner.scrollWidth > el.clientWidth + 2) {
      const offset = -(inner.scrollWidth - el.clientWidth);
      inner.classList.add('marquee-content');
      inner.style.setProperty('--marquee-offset', offset + 'px');
      requestAnimationFrame(() => inner.classList.add('marquee-scroll'));
    }
    return el;
  }

  function prettyUrl(url, max = 42) {
    if (!url) return '';
    let s = String(url)
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/$/, '');
    if (s.length <= max) return s;
    const head = Math.floor(max * 0.55);
    const tail = max - head - 1;
    return s.slice(0, head) + '…' + s.slice(-tail);
  }

  function safeUrl(raw) {
    const u = String(raw || '').trim();
    if (!u) return '#';
    if (/^(javascript|data|vbscript|file|about):/i.test(u)) return '#';
    if (/^mailto:/i.test(u)) return u;
    let urlStr = u;
    if (!/^https?:\/\//i.test(urlStr)) {
      urlStr = 'https://' + urlStr;
    }
    try {
      const url = new URL(urlStr);
      return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '#';
    } catch { return '#'; }
  }

  function createIconImg(src, alt = '', cls = 'link-icon-img') {
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;
    img.className = cls;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      console.warn('[img] failed to load:', src.slice(0, 120));
      img.replaceWith(document.createTextNode('🔗'));
    };
    return img;
  }

  function populateWaveform(container) {
    if (!container || container.dataset.waveformReady === 'true') return;
    const base = container.querySelector('.np-waveform-base');
    const played = container.querySelector('.np-waveform-played');
    if (!base || !played) return;

    const createBars = () => {
      const fragment = document.createDocumentFragment();
      for (let index = 0; index < 48; index++) {
        const variation = Math.abs(Math.sin(index * 1.73) * Math.cos(index * 0.37));
        const envelope = 0.45 + 0.55 * Math.abs(Math.sin(index * 0.11 + 0.8));
        const bar = document.createElement('span');
        bar.className = 'np-wave-bar';
        bar.style.height = `${12 + Math.round(82 * variation * envelope)}%`;
        fragment.appendChild(bar);
      }
      return fragment;
    };

    base.replaceChildren(createBars());
    played.replaceChildren(createBars());
    container.dataset.waveformReady = 'true';
  }

  // Link-Icons kommen einheitlich aus Dashboard Icons (vom Server aufgeloest: icon_resolved)
  function renderIcon(link) {
    if (!window.icons?.createResolved) return document.createTextNode('');
    return window.icons.createResolved(link.icon_resolved, 'link-icon-img');
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function renderProfile(profile) {
    if (!profile) return;

    // OG-/Twitter-Meta an Profilbeschreibung anpassen
    const metaDesc = profile.bio || t('meta.description');
    document.querySelector('meta[name="description"]')?.setAttribute('content', metaDesc);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', metaDesc);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute('content', metaDesc);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', (profile.name || profile.handle || t('meta.profile')) + ' · Links');
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', (profile.name || profile.handle || t('meta.profile')) + ' · Links');

    const avatarEl = $('.avatar');
    if (avatarEl) {
      const av = profile.avatar_url;
      const safeImg = av && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(av);
      if (safeImg) {
        avatarEl.replaceChildren(createIconImg(av, '', 'avatar-img'));
        avatarEl.classList.add('has-image');
      } else {
        avatarEl.replaceChildren(document.createTextNode(
          (profile.avatar || 'CA').slice(0, 2).toUpperCase()
        ));
      }
    }

    setText('.name', profile.name);
    setText('.handle', profile.handle);
    setText('.bio', profile.bio);
    // document.title wird vom Navidrome-Player überschrieben, sobald ein Track läuft
  }

  function renderPrivateNotice(profile) {
    const nav = $('.links');
    if (!nav) return;
    nav.replaceChildren();
    const wrap = el('div', 'private-notice');
    wrap.appendChild(el('h2', null, t('home.private')));
    wrap.appendChild(el('p', null, t('home.privateText')));
    if (profile?.bio) wrap.appendChild(el('p', null, profile.bio));
    nav.appendChild(wrap);
  }

  // ---------- Design-Waehler ----------
  // Knopf oben rechts mit Farbfeld + Name; Menue mit Vorschau aller Themes (js/theme-init.js).
  // Das Standard-Design setzt der Server; ist die Besucherwahl im Admin aus, gibt es keinen Knopf.
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svgIcon(cls, d) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', cls);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
    return svg;
  }

  // Name eines Themes in der Besuchersprache (Liste in js/theme-init.js ist deutsch)
  function themeLabel(theme) {
    const key = 'theme.' + theme.id;
    const label = t(key);
    return label === key ? theme.label : label;
  }

  function buildThemeSwitcher(allowThemes) {
    $('#theme-picker')?.remove();
    $('#theme-switcher')?.remove();
    const themes = window.OpenWebThemes;
    if (!themes || !allowThemes) return;

    const wrap = el('div', 'theme-picker');
    wrap.id = 'theme-picker';
    const btn = el('button', 'theme-picker-btn');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'theme-picker-menu');
    const btnSwatch = el('span', 'theme-swatch');
    const btnLabel = el('span', 'theme-picker-label');
    btn.append(btnSwatch, btnLabel, svgIcon('theme-picker-chevron', 'M7 10l5 5 5-5z'));

    const menu = el('div', 'theme-picker-menu');
    menu.id = 'theme-picker-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', t('theme.menu'));
    menu.hidden = true;
    menu.appendChild(el('p', 'theme-picker-title', t('theme.title')));

    const choices = themes.scheduled ? [{ id: 'auto' }, ...themes.list] : themes.list;
    const options = choices.map((theme) => {
      const opt = el('button', 'theme-option');
      opt.type = 'button';
      opt.setAttribute('role', 'menuitemradio');
      opt.dataset.themeId = theme.id;
      const sw = el('span', 'theme-swatch');
      sw.dataset.swatch = theme.id;
      const text = el('span', 'theme-option-text');
      text.append(el('span', 'theme-option-name', themeLabel(theme)), el('span', 'theme-option-hint', t('theme.' + theme.id + '.hint')));
      opt.append(sw, text, svgIcon('theme-option-check', 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'));
      opt.addEventListener('click', () => {
        // Bei einer View Transition setzt der Browser das Attribut erst im naechsten Bild.
        sync(themes.choose(theme.id));
        close(true);
      });
      menu.appendChild(opt);
      return opt;
    });

    function sync(id = themes.current()) {
      const meta = themes.list.find(theme => theme.id === id) || themes.list[0];
      btnSwatch.dataset.swatch = meta.id;
      btnLabel.textContent = themeLabel(meta);
      btn.setAttribute('aria-label', t('theme.button', { name: themeLabel(meta) }));
      const selected = themes.followsSchedule() ? 'auto' : id;
      options.forEach(o => o.setAttribute('aria-checked', String(o.dataset.themeId === selected)));
    }
    function open() {
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      (options.find(o => o.getAttribute('aria-checked') === 'true') || options[0]).focus();
    }
    function close(focusButton) {
      if (menu.hidden) return;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (focusButton) btn.focus();
    }

    btn.addEventListener('click', () => (menu.hidden ? open() : close(false)));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
    });
    menu.addEventListener('keydown', (e) => {
      const i = options.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); options[(i + 1) % options.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); options[(i - 1 + options.length) % options.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); options[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); options[options.length - 1].focus(); }
      else if (e.key === 'Tab') close(false);
    });
    document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target)) close(false); });

    wrap.addEventListener('schedulechange', () => sync());
    wrap.append(btn, menu);
    sync();
    // Neben dem Sprach-Umschalter (js/i18n.js), sonst direkt in den body
    (i18n ? i18n.controls() : document.body).appendChild(wrap);
  }

  function readUTM() {
    const params = new URLSearchParams(window.location.search);
    return {
      source: params.get('utm_source') || undefined,
      medium: params.get('utm_medium') || undefined,
      campaign: params.get('utm_campaign') || undefined,
    };
  }

  function trackClick(link) {
    if (!link.id) return;
    try {
      const utm = readUTM();
      window.api.trackLinkClick(link.id, utm).catch(() => { /* störende Klick-Fehler ignorieren */ });
    } catch { /* noop */ }
  }

  function openDestination(link, target, newTab) {
    if (target === '#') return;
    const dest = document.createElement('a');
    dest.href = target;
    if (newTab) {
      dest.target = '_blank';
      dest.rel = 'noopener noreferrer nofollow';
    }
    if (link.is_sponsored) dest.relList.add('sponsored');
    trackClick(link);
    dest.click();
  }

  function showAffiliateNotice(link, newTab) {
    const dialog = $('#affiliate-dialog');
    const proceed = $('#affiliate-continue');
    if (dialog.open) return;
    $('#affiliate-cancel').onclick = () => dialog.close();
    proceed.onclick = () => {
      dialog.close();
      if (link.is_password_protected) unlockAndOpen(link, newTab);
      else openDestination(link, safeUrl(link.url), newTab);
    };
    dialog.showModal();
  }

  function unlockAndOpen(link, newTab) {
    const dlg = $('#link-password-dialog');
    const input = $('#link-password-input');
    const error = $('#link-password-error');
    const cancel = $('#link-password-cancel');
    const form = dlg?.querySelector('form');
    if (!dlg || !input || !form) return;

    input.value = '';
    error.hidden = true;
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    input.focus();

    // Alle Listener dieser Dialog-Oeffnung gemeinsam entfernen (Abbrechen, Escape, Erfolg),
    // sonst wuerden alte Handler beim naechsten Absenden fuer andere Links mitfeuern
    unlockListeners?.abort();
    const listeners = new AbortController();
    unlockListeners = listeners;
    const { signal } = listeners;

    const close = () => {
      listeners.abort();
      if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
    };
    cancel?.addEventListener('click', close, { signal });
    dlg.addEventListener('close', () => listeners.abort(), { signal });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await window.api.unlockLink(link.id, input.value);
        if (signal.aborted || !dlg.open) return;
        close();
        openDestination(link, safeUrl(res.url), newTab);
      } catch (err) {
        // 429 (zu viele Versuche) nicht als "Falsches Passwort" anzeigen
        error.textContent = err.status === 429 ? err.message : t('pw.wrong');
        error.hidden = false;
        input.value = '';
        input.focus();
      }
    }, { signal });
  }
  let unlockListeners = null;

  function buildLinkRow(link) {
    const href = safeUrl(link.url);
    const newTab = link.open_new !== false;
    const a = el(link.is_sponsored ? 'button' : 'a', 'link');
    if (link.is_sponsored) {
      // Erst nach der Bestätigung ein navigierbares Ziel anbieten.
      a.type = 'button';
      a.classList.add('link-sponsored');
      a.setAttribute('aria-haspopup', 'dialog');
      a.setAttribute('aria-controls', 'affiliate-dialog');
      a.addEventListener('click', e => showAffiliateNotice(link, newTab || e.ctrlKey || e.metaKey));
      a.addEventListener('auxclick', e => {
        if (e.button === 1) showAffiliateNotice(link, true);
      });
    } else {
      a.href = href;
      if (newTab && href !== '#') {
        a.target = '_blank';
        a.rel = 'noopener noreferrer nofollow';
      }
      if (link.is_password_protected) {
        a.addEventListener('click', e => {
          e.preventDefault();
          unlockAndOpen(link, newTab);
        });
      } else {
        a.addEventListener('click', () => trackClick(link));
      }
    }

    const top = el('span', 'link-top');
    const text = el('span', 'link-text');

    const badge = el('span', 'link-icon');
    badge.appendChild(renderIcon(link));

    const main = el('span', 'link-text-main');
    const titleEl = el('span', 'link-title', link.title);
    // Nur fuer angemeldete Admins geliefert (lib/visibility.js) – kenntlich machen
    if (link.admin_only) {
      a.classList.add('link-admin-only');
      const tag = el('span', 'link-admin-tag', t('home.adminOnly'));
      tag.title = t('home.adminOnlyHint');
      main.appendChild(el('span', 'link-title-row')).append(titleEl, tag);
    } else {
      main.appendChild(titleEl);
    }
    main.appendChild(el('span', 'link-sub', link.subtitle));

    const arrow = el('span', 'link-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');

    text.appendChild(badge);
    text.appendChild(main);
    text.appendChild(arrow);

    const urlEl = el('span', 'link-url', link.display_url || prettyUrl(link.url));
    urlEl.setAttribute('aria-hidden', 'true');

    top.appendChild(text);
    if (link.has_photo && document.body.classList.contains('bento')) {
      const photo = el('img', 'tile-photo');
      photo.alt = '';
      photo.loading = 'lazy';
      photo.src = '/api/links/' + encodeURIComponent(link.id) + '/photo';
      photo.onerror = () => photo.remove();
      a.appendChild(photo);
    }
    a.appendChild(top);
    a.appendChild(urlEl);
    return a;
  }

  function renderLinks(links) {
    const nav = $('.links');
    if (!nav) return;
    nav.replaceChildren();

    const active = links.filter((l) => l.is_active !== false);
    if (active.length === 0) {
      nav.appendChild(el('p', 'empty-state', t('home.empty')));
      return;
    }

    const sponsored = el('div', 'link-group sponsored-links');
    const categories = new Map();
    const none = Symbol('none');
    for (const link of active) {
      if (link.is_sponsored) {
        sponsored.appendChild(buildLinkRow(link));
        continue;
      }
      const key = link.category_id || none;
      if (!categories.has(key)) categories.set(key, []);
      categories.get(key).push(link);
    }

    const ordered = state.categories || [];
    if (sponsored.childElementCount) nav.appendChild(sponsored);
    const sectionFor = (cat) => {
      const section = el('div', 'link-group');
      section.appendChild(el('h3', 'link-group-title', cat.name));
      return section;
    };

    // Sortierte Kategorien zuerst, dann ohne Kategorie
    ordered.forEach(cat => {
      const group = categories.get(cat.id);
      if (!group?.length) return;
      const section = sectionFor(cat);
      group.forEach(link => section.appendChild(buildLinkRow(link)));
      nav.appendChild(section);
    });
    if (categories.has(none) && categories.get(none).length) {
      const section = el('div', 'link-group no-category');
      categories.get(none).forEach(link => section.appendChild(buildLinkRow(link)));
      nav.appendChild(section);
    }
    // Reihenfolge fuer das gestaffelte Einblenden (styles.css: .link animation-delay)
    nav.querySelectorAll('.link').forEach((a, i) => a.style.setProperty('--i', String(i)));
  }

  const state = { categories: [] };

  async function render() {
    try {
      const [profile, links, categories] = await Promise.all([
        window.api.getProfile(),
        window.api.getLinks(),
        window.api.getLinkCategories().catch(() => []),
      ]);
      state.categories = categories || [];
      window.icons?.applyStyle?.(profile?.icon_style);
      const player = $('#navidrome-player');
      if (player) player.dataset.progressStyle = profile?.player_progress_style === 'line' ? 'line' : 'time';
      if (profile?.player_progress_style === 'line') populateWaveform($('#np-progress-line'));
      renderProfile(profile);
      window.OpenWebExtras.configure(profile.features, safeUrl);
      buildThemeSwitcher(profile?.allow_visitor_theme !== false);
      const contactBtn = $('#contact-btn');
      if (contactBtn) contactBtn.hidden = !(profile?.contact_enabled && profile?.is_public !== false);
      if (profile?.is_public === false) {
        renderPrivateNotice(profile);
      } else {
        renderLinks(links);
      }
    } catch (err) {
      const nav = $('.links');
      if (nav) nav.replaceChildren(el('p', 'empty-state', t('home.loadError')));
    }
  }

  // Musik-Quellen: Anzeigename + Logo (Dashboard Icons ueber den eigenen Proxy)
  const MUSIC_SOURCES = {
    navidrome: { name: 'Navidrome', icon: 'navidrome' },
    musicassistant: { name: 'Music Assistant', icon: 'music-assistant' },
    spotify: { name: 'Spotify', icon: 'spotify' },
  };

  // Now-Playing-Player (Music Assistant, Spotify, Navidrome)
  const np = {
    pollTimer: null,
    progressTimer: null,
    currentTrack: null,
    localPosition: 0,
    lastTickAt: 0,
    defaultFavicon: '/favicon.svg',

    start() {
      const wrap = $('#navidrome-player');
      if (!wrap) return;
      this.tick();
      if (this.pollTimer) clearInterval(this.pollTimer);
      // Im Hintergrund-Tab nicht nachfragen (spart Server- und Akkulast), beim Zurueckkehren sofort
      this.pollTimer = setInterval(() => { if (!document.hidden) this.tick(); }, 3000);
      if (!this.visibilityBound) {
        this.visibilityBound = true;
        document.addEventListener('visibilitychange', () => { if (!document.hidden && this.pollTimer) this.tick(); });
      }
      if (this.progressTimer) clearInterval(this.progressTimer);
      this.progressTimer = setInterval(() => this.updateProgress(), 1000);
    },

    stop() {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
      if (this.progressTimer) clearInterval(this.progressTimer);
      this.progressTimer = null;
    },

    applyProgressStyle(style) {
      if (!['time', 'line'].includes(style)) return;
      const wrap = $('#navidrome-player');
      if (!wrap || wrap.dataset.progressStyle === style) return;
      wrap.dataset.progressStyle = style;
      if (style === 'line') populateWaveform($('#np-progress-line'));
      if (this.currentTrack) this.renderExtra(this.currentTrack, this.localPosition);
    },

    pollNumber: 0,
    displayedPoll: 0,
    async tick() {
      const poll = ++this.pollNumber;
      try {
        const newTrack = await window.NavidromeAPI.nowPlaying();
        // Eine langsamere alte Antwort darf den Privatmodus nicht rueckgaengig machen.
        if (poll < this.displayedPoll) return;
        this.displayedPoll = poll;
        this.failures = 0;
        this.hidden = newTrack?.music_hidden === true;
        this.applyProgressStyle(newTrack?.player_progress_style);
        if (!newTrack || newTrack.playing !== true) {
          this.currentTrack = null;
          this.renderIdle();
          return;
        }
        const previousId = this.currentTrack ? this.trackId(this.currentTrack) : null;
        const newId = this.trackId(newTrack);
        const sameTrack = previousId && previousId === newId;
        // Server-Zeit übernehmen, damit Pausieren/Stoppen synchron bleibt
        this.localPosition = newTrack.position || 0;
        this.lastTickAt = performance.now();
        this.currentTrack = newTrack;
        const state = newTrack.paused === true ? 'paused' : 'playing';
        this.renderTrack(this.currentTrack, state);
        // Wenn der Track am Ende ist, sofort wieder synchronisieren
        const duration = this.currentTrack.duration || 0;
        if (state === 'playing' && duration > 0 && this.localPosition >= duration - 1) {
          setTimeout(() => this.tick(), 1500);
        }
        if (previousId && !sameTrack) {
          console.log('[navidrome] neuer Track erkannt, aktualisiere Anzeige');
        }
      } catch (err) {
        if (poll < this.displayedPoll) return;
        console.warn('[navidrome] poll failed:', err.message);
        // Einzelne fehlgeschlagene Abfragen (Funkloch, Neustart des Servers) nicht sofort als
        // "nichts läuft" anzeigen – erst nach drei Fehlschlägen in Folge (~9 s)
        this.failures = (this.failures || 0) + 1;
        if (!this.currentTrack || this.failures >= 3) {
          this.currentTrack = null;
          this.renderIdle();
        }
      }
    },

    updateProgress() {
      if (!this.currentTrack) return;
      // Radio hat keine endliche Dauer, Position nicht hochzaehlen
      if (this.currentTrack.isRadio) return;
      const state = this.currentTrack.paused === true ? 'paused' : 'playing';
      const now = performance.now();
      if (state === 'playing') {
        this.localPosition += (now - this.lastTickAt) / 1000;
      }
      this.lastTickAt = now;
      const duration = this.currentTrack.duration || 0;
      if (duration > 0) this.localPosition = Math.min(this.localPosition, duration);
      this.renderExtra(this.currentTrack, this.localPosition);
    },

    trackId(t) {
      return [t.title, t.artist, t.album].filter(Boolean).join('::');
    },

    setState(state) {
      const wrap = $('#navidrome-player');
      if (!wrap) return;
      wrap.classList.remove('idle', 'playing', 'paused');
      wrap.classList.add(state);
      // Touch-Geräte: Klick auf Player toggelt Extra-Anzeige
      if (!wrap._npClickBound) {
        wrap.addEventListener('click', () => wrap.classList.toggle('expanded'));
        wrap._npClickBound = true;
      }
    },

    formatDuration(seconds) {
      const s = parseInt(seconds || 0, 10);
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${m}:${String(r).padStart(2, '0')}`;
    },

    renderExtra(data, position) {
      const wrap = $('#navidrome-player');
      const extraEl = wrap?.querySelector('.np-extra');
      if (!extraEl) return;

      const progressLine = $('#np-progress-line');
      if (progressLine) {
        const duration = Number(data.duration) || 0;
        const isIndeterminate = data.isRadio || duration <= 0;
        const progress = duration > 0
          ? Math.min(100, Math.max(0, (Number(position) || 0) / duration * 100))
          : 0;
        progressLine.classList.toggle('indeterminate', isIndeterminate);
        progressLine.style.setProperty('--wave-progress', `${progress}%`);
        if (isIndeterminate) {
          progressLine.removeAttribute('aria-valuenow');
        } else {
          progressLine.setAttribute('aria-valuenow', String(Math.round(progress)));
        }
      }

      if (data.isRadio) {
        extraEl.innerHTML = '<div class="np-radio-badge">📡 LIVE</div>';
        extraEl.hidden = false;
        return;
      }
      const formatHtml = data.format ? `<div class="np-format">${escapeHtml(data.format.toUpperCase())}</div>` : '';
      const bitrateStr = typeof data.bitrate === 'number' ? `${data.bitrate} kbps` : data.bitrate;
      const bitrateHtml = bitrateStr ? `<div class="np-bitrate">${escapeHtml(bitrateStr)}</div>` : '';
      extraEl.innerHTML = formatHtml + bitrateHtml;
      extraEl.hidden = !bitrateStr && !data.format;

      const progressEl = $('#np-progress');
      if (progressEl) {
        if (data.isRadio) {
          progressEl.textContent = data.streamUrl ? '📡 Stream' : '📡 Radio';
          progressEl.hidden = false;
        } else if (data.duration) {
          progressEl.textContent = `${this.formatDuration(position)} / ${this.formatDuration(data.duration)}`;
          progressEl.hidden = false;
        } else {
          progressEl.textContent = '';
          progressEl.hidden = true;
        }
      }
    },

    renderIdle() {
      this.setState('idle');
      const wrap = $('#navidrome-player');
      if (wrap) {
        wrap.hidden = Boolean(this.hidden);
      }
      window.OpenWebExtras.update(null, this.hidden);
      setText('.np-title', t('player.idle'), wrap);
      setText('.np-artist', t('player.idleHint'), wrap);
      this.renderSource(null);
      const albumEl = wrap?.querySelector('.np-album');
      if (albumEl) { albumEl.textContent = ''; albumEl.hidden = true; }
      const progressEl = $('#np-progress');
      if (progressEl) { progressEl.textContent = ''; progressEl.hidden = true; }
      const extraEl = wrap?.querySelector('.np-extra');
      if (extraEl) { extraEl.innerHTML = ''; extraEl.hidden = true; }
      const progressLine = $('#np-progress-line');
      if (progressLine) {
        progressLine.style.setProperty('--wave-progress', '0%');
        progressLine.classList.remove('indeterminate');
      }
      const cover = wrap?.querySelector('.np-cover');
      if (cover) {
        cover.replaceChildren(document.createTextNode('🎵'));
        cover.classList.add('placeholder');
        delete cover.dataset.coverKey;
      }
      document.title = 'Cornelius Ahner · Links';
      this.updateFavicon(null);
    },

    updateFavicon(coverUrl) {
      let link = document.querySelector('link[rel~="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      // Nur bei Änderung setzen (sonst lädt der Browser das Bild bei jeder Abfrage neu)
      const href = coverUrl || this.defaultFavicon;
      if (link.getAttribute('href') !== href) link.href = href;
    },

    // Logo der Quelle vor dem Titel; Name zusaetzlich fuer Screenreader
    renderSource(source) {
      const wrap = $('#navidrome-player');
      const icon = wrap?.querySelector('.np-title-source');
      const label = wrap?.querySelector('.np-source-label');
      const meta = MUSIC_SOURCES[source];
      if (label) label.textContent = meta ? t('player.source', { name: meta.name }) : '';
      if (!icon) return;
      if (!meta) {
        icon.hidden = true;
        icon.removeAttribute('src');
        delete icon.dataset.source;
        return;
      }
      icon.title = meta.name;
      if (icon.dataset.source !== source) {
        icon.hidden = false;
        icon.onerror = () => { icon.hidden = true; };
        icon.decoding = 'async';
        icon.referrerPolicy = 'no-referrer';
        icon.src = `/api/icon/dashboardicon/${meta.icon}/svg`;
        icon.dataset.source = source;
      }
    },

    renderTrack(data, state = 'playing') {
      this.setState(state);
      const wrap = $('#navidrome-player');
      if (wrap) wrap.hidden = false;
      this.renderSource(data.source);

      // Radio-Klasse setzen/entfernen
      if (data.isRadio) {
        wrap?.classList.add('radio');
      } else {
        wrap?.classList.remove('radio');
      }

      const cover = wrap?.querySelector('.np-cover');
      if (cover) {
        // Cover nur neu aufbauen, wenn es sich ändert – sonst wurde das Bild bei jeder Abfrage
        // (alle 3 s) entfernt und neu geladen und flackerte
        const placeholder = data.isRadio ? '📻' : '🎵';
        const coverKey = data.coverUrl || `placeholder:${placeholder}`;
        if (cover.dataset.coverKey !== coverKey) {
          cover.dataset.coverKey = coverKey;
          cover.replaceChildren();
          if (data.coverUrl) {
            cover.classList.remove('placeholder');
            const img = createIconImg(data.coverUrl, data.title || '', 'np-cover-img');
            img.onerror = () => {
              img.replaceWith(document.createTextNode(placeholder));
              cover.classList.add('placeholder');
            };
            cover.appendChild(img);
          } else {
            cover.appendChild(document.createTextNode(placeholder));
            cover.classList.add('placeholder');
          }
        } else {
          const img = cover.querySelector('img');
          if (img) img.alt = data.title || '';
        }
      }

      let artist = data.artist || data.album || '';
      if (data.isRadio) {
        artist = artist || t('player.radio');
        if (state === 'paused') artist += t('player.pausedSuffix');
      } else {
        if (state === 'paused' && artist) artist += t('player.pausedSuffix');
        else if (state === 'paused') artist = t('player.paused');
      }
      setText('.np-title', data.title || t('player.unknown'), wrap);
      setText('.np-artist', artist, wrap);
      window.OpenWebExtras.update(data, false);
      this.updateFavicon(data.coverUrl);
      const albumEl = wrap?.querySelector('.np-album');
      if (albumEl) {
        albumEl.hidden = !data.album;
        setText('.np-album', data.album || '', wrap);
      }
      this.renderExtra(data, data.position || 0);
      if (data.isRadio) {
        document.title = `📻 ${data.title}`;
      } else {
        document.title = data.artist ? `${data.artist} — ${data.title}` : data.title;
      }
      if (state === 'paused') document.title += t('player.pausedSuffix');
    },

  };

  function init() {
    const npTitle = $('.np-title');
    if (npTitle && !npTitle.dataset.lastText) npTitle.textContent = t('player.loading');
    render();
    np.start();
    document.addEventListener('openweb:langchange', onLangChange);
    bindPublicActions();
    bindContactForm();
    revealAdminShortcut();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) revealAdminShortcut();
    });
  }

  // Sprache umgeschaltet (js/i18n.js hat die markierten HTML-Texte schon getauscht):
  // dynamische Texte neu zeichnen
  function onLangChange() {
    render();
    const wrap = $('#navidrome-player');
    if (np.currentTrack) {
      np.renderTrack(np.currentTrack, np.currentTrack.paused === true ? 'paused' : 'playing');
      np.renderExtra(np.currentTrack, np.localPosition);
    } else if (wrap?.classList.contains('idle') && $('.np-title', wrap)?.dataset.lastText) {
      np.renderIdle();
    } else {
      const npTitle = $('.np-title');
      if (npTitle && !npTitle.dataset.lastText) npTitle.textContent = t('player.loading');
    }
  }

  async function revealAdminShortcut() {
    const shortcut = $('#admin-shortcut');
    if (!shortcut || window.self !== window.top || !window.api?.me) return;
    try {
      await window.api.me();
      shortcut.hidden = false;
    } catch (err) {
      if (err.status === 401 || err.status === 403) shortcut.hidden = true;
    }
  }

  function bindPublicActions() {
    const shareBtn = $('#share-btn');
    const qrBtn = $('#qr-public-btn');
    const qrDlg = $('#public-qr-dialog');
    const qrImg = $('#public-qr-img');
    const qrClose = $('#public-qr-close');
    const qrDownload = $('#public-qr-download');

    shareBtn?.addEventListener('click', async () => {
      const url = location.href;
      if (navigator.share) {
        try { await navigator.share({ title: document.title, url }); return; } catch { /* fallback */ }
      }
      try {
        await navigator.clipboard.writeText(url);
        // Icon kurz gegen einen Haken tauschen (Icons stehen als SVG im HTML)
        shareBtn.classList.add('copied');
        setTimeout(() => shareBtn.classList.remove('copied'), 1500);
      } catch { /* noop */ }
    });

    qrBtn?.addEventListener('click', async () => {
      const url = location.href;
      try {
        const data = await window.api.getQRCode(url);
        qrImg.src = data.dataUrl;
        if (typeof qrDlg.showModal === 'function') qrDlg.showModal(); else qrDlg.setAttribute('open', '');
      } catch (err) {
        console.warn('[qr] failed:', err.message);
      }
    });

    qrClose?.addEventListener('click', () => {
      if (typeof qrDlg.close === 'function') qrDlg.close(); else qrDlg.removeAttribute('open');
    });

    qrDownload?.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = qrImg.src;
      a.download = `qr-${location.hostname}.png`;
      a.click();
    });
  }

  // ---------- Kontaktformular ----------
  // Token vom Server beim Oeffnen holen (Spamschutz: Mindest-Ausfuellzeit, einmalig).
  // Eingaben bleiben beim Schliessen erhalten, bis die Nachricht gesendet wurde.
  function bindContactForm() {
    const btn = $('#contact-btn');
    const dlg = $('#contact-dialog');
    const form = $('#contact-form');
    if (!btn || !dlg || !form) return;
    const fields = $('#contact-fields', dlg);
    const intro = $('#contact-intro', dlg);
    const errorEl = $('#contact-error', dlg);
    const success = $('#contact-success', dlg);
    const submit = $('#contact-submit', dlg);
    const cancel = $('#contact-cancel', dlg);
    const count = $('#contact-count', dlg);
    const max = Number(form.message.maxLength) || 5000;
    let token = null;
    let sent = false;
    let busy = false;

    const updateCount = () => {
      const n = form.message.value.length;
      count.textContent = `${n.toLocaleString(locale())} / ${max.toLocaleString(locale())}`;
      count.classList.toggle('warn', n > max * 0.9);
    };
    const clearErrors = () => {
      errorEl.hidden = true;
      errorEl.textContent = '';
      form.querySelectorAll('[aria-invalid="true"]').forEach((f) => f.removeAttribute('aria-invalid'));
    };
    const showError = (message, field) => {
      errorEl.textContent = message;
      errorEl.hidden = false;
      const input = field && form.elements[field];
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      }
    };
    const setBusy = (state) => {
      busy = state;
      submit.disabled = state;
      submit.textContent = state ? t('contact.sending') : t('contact.send');
    };
    const showSent = (state) => {
      sent = state;
      fields.hidden = state;
      intro.hidden = state || !intro.textContent;
      success.hidden = !state;
      submit.hidden = state;
      cancel.textContent = state ? t('common.close') : t('common.cancel');
    };
    const close = () => { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); };

    async function loadToken() {
      const data = await window.api.getContactToken();
      token = data.token;
      intro.textContent = data.intro_text || '';
      intro.hidden = sent || !data.intro_text;
    }

    btn.addEventListener('click', async () => {
      if (sent) { form.reset(); showSent(false); }
      clearErrors();
      updateCount();
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
      form.name.focus();
      try {
        await loadToken();
      } catch (err) {
        showError(err.status === 429 ? err.message : t('contact.errUnreachable'));
      }
    });
    cancel.addEventListener('click', close);
    document.addEventListener('openweb:langchange', () => {
      updateCount();
      setBusy(busy);
      cancel.textContent = sent ? t('common.close') : t('common.cancel');
    });
    form.message.addEventListener('input', updateCount);
    form.addEventListener('input', (e) => {
      if (e.target.getAttribute('aria-invalid') === 'true') e.target.removeAttribute('aria-invalid');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy || sent) return;
      clearErrors();
      // Kurze Pruefung im Browser (der Server prueft verbindlich)
      const value = (name) => String(form.elements[name].value || '').trim();
      if (!value('name')) return showError(t('contact.errName'), 'name');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value('email'))) return showError(t('contact.errEmail'), 'email');
      if (value('message').length < 10) return showError(t('contact.errShort', { min: 10 }), 'message');
      if (!form.consent.checked) return showError(t('contact.errConsent'), 'consent');

      setBusy(true);
      try {
        if (!token) await loadToken();
        await window.api.sendContactMessage({
          token,
          name: value('name'),
          email: value('email'),
          subject: value('subject'),
          message: form.message.value,
          website: form.website.value,
          consent: form.consent.checked,
        });
        token = null;
        form.reset();
        updateCount();
        showSent(true);
        cancel.focus();
      } catch (err) {
        if (err.code === 'token') {
          // Formular war zu lange offen: neues Token holen, Eingaben bleiben erhalten
          token = null;
          try { await loadToken(); } catch { /* Meldung unten reicht */ }
          showError(t('contact.errRenewed'));
        } else {
          showError(err.message || t('contact.errFailed'), err.field);
        }
      } finally {
        setBusy(false);
      }
    });
  }

  const yearEl = $('.year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

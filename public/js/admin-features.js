// Erweiterungen der bestehenden Admin-Tabs. Immer nur die gerade benoetigten Daten laden.
(() => {
  'use strict';
  const id = name => document.getElementById(name);
  const api = window.api;
  const sample = id('wallpaper-sample');
  const picture = sample.querySelector('img');
  const wallpaper = id('wallpaper-options');
  const live = id('live-options');
  const appearance = id('appearance-options');
  const privacy = id('privacy-form');
  let notify, reloadLinks;
  let newWallpaper;
  let imageRevision = 0;
  let privacyTimer;
  let requests = [];

  function element(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function time(value) {
    if (!value) return '–';
    return new Date(value).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' });
  }
  function action(label, run, primary = false) {
    const btn = element('button', label, 'btn ' + (primary ? 'primary' : 'ghost'));
    btn.type = 'button';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await run(); } catch (err) { notify(err.message, true); }
      finally { btn.disabled = false; }
    });
    return btn;
  }
  function item(title, detail, ...controls) {
    const row = element('li');
    const info = element('div', null, 'feature-info');
    info.append(element('strong', title), element('small', detail, 'hint'));
    row.append(info, ...controls);
    return row;
  }
  function renderList(name, rows, empty) {
    id(name).replaceChildren(...(rows.length ? rows : [element('li', empty, 'hint')]));
  }
  function badge(text, kind) {
    return element('span', text, 'service-badge ' + kind);
  }

  async function resize(file, maxWidth, maxLength) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
      throw new Error('Bitte ein JPG-, PNG- oder WebP-Bild bis 12 MB auswählen.');
    }
    const original = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, maxWidth / Math.max(original.width, original.height));
      canvas.width = Math.max(1, Math.round(original.width * scale));
      canvas.height = Math.max(1, Math.round(original.height * scale));
      canvas.getContext('2d').drawImage(original, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.75, 0.6, 0.45, 0.3]) {
        const image = canvas.toDataURL('image/webp', quality);
        if (image.startsWith('data:image/webp;') && image.length <= maxLength) return image;
      }
      throw new Error('Das Bild konnte nicht ausreichend verkleinert werden. Bitte eine kleinere Datei wählen.');
    } finally { original.close(); }
  }

  function previewImage(src) {
    sample.hidden = !src;
    id('wallpaper-remove').hidden = !src;
    if (src) picture.src = src;
    else picture.removeAttribute('src');
  }
  const facts = id('facts-options');
  function previewFacts() {
    const data = Object.fromEntries(new FormData(facts));
    facts.elements.birth_date.required = Boolean(data.show_age || data.show_birthday);
    const labels = {
      'facts.year': '{n} Jahr', 'facts.years': '{n} Jahre', 'facts.today': 'Heute Geburtstag!',
      'facts.tomorrow': 'Morgen Geburtstag', 'facts.days': 'in {n} Tagen', 'facts.birthday': 'Geburtstag',
    };
    window.ProfileBadges.render(id('facts-preview'), { ...data, ...window.ProfileBadges.birthday(data) },
      (key, vars) => labels[key].replace('{n}', vars?.n));
  }

  function refreshFields() {
    previewFacts();
    const mode = appearance.elements.season.value;
    const scene = window.OpenWebSeasons.resolve(mode);
    const preview = id('season-preview');
    preview.hidden = scene === 'off';
    appearance.elements.season_intensity.disabled = preview.hidden;
    id('season-label').textContent = (mode === 'auto' ? 'Heute · ' : '') + window.OpenWebSeasons.labels[scene];
    id('season-hint').textContent = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches
      ? 'Deine Systemeinstellungen blenden die Animationen aus.'
      : 'Die Automatik berücksichtigt Jahreszeiten und Feiertage nach Berliner Zeit.';
    window.OpenWebSeasons.render(preview, scene, appearance.elements.season_intensity.value);
    id('theme-times').hidden = !appearance.elements.auto_theme.checked;
    live.elements.discord_recent.disabled = !live.elements.discord_live.checked;
    const values = wallpaper.elements;
    picture.style.filter = 'blur(' + values.wallpaper_blur.value + 'px) brightness(' + values.wallpaper_brightness.value + '%)';
    picture.style.opacity = values.wallpaper_opacity.value / 100;
    for (const range of wallpaper.querySelectorAll('input[type=range]')) {
      range.closest('label').querySelector('output').value = range.value + (range.name === 'wallpaper_blur' ? ' px' : ' %');
    }
  }

  function showPrivacy(until) {
    clearTimeout(privacyTimer);
    const left = Date.parse(until) - Date.now();
    const active = until === 'forever' || left > 0;
    id('privacy-info').textContent = until === 'forever' ? 'Privatmodus aktiv bis zum Ausschalten.'
      : active ? 'Privatmodus aktiv bis ' + time(until) + '.' : 'Privatmodus ist aus.';
    id('privacy-info').classList.toggle('is-private', active);
    id('privacy-stop').hidden = !active;
    const save = privacy.querySelector('[type=submit]');
    save.textContent = active ? 'Dauer ändern' : 'Privat hören';
    save.disabled = false;
    if (left > 0) privacyTimer = setTimeout(() => showPrivacy(null), left + 100);
  }

  async function setPrivacy(minutes) {
    const save = privacy.querySelector('[type=submit]');
    save.disabled = true;
    id('privacy-stop').disabled = true;
    try {
      const data = await api.saveFeatures({ privacy_minutes: minutes });
      showPrivacy(data.private_until);
      notify(minutes ? 'Privatmodus aktiviert' : 'Privatmodus beendet');
    } catch (err) { notify(err.message, true); }
    finally { save.disabled = false; id('privacy-stop').disabled = false; }
  }

  const weather = id('weather-options');
  const weatherKey = weather.elements.api_key;
  const weatherResult = id('weather-result');
  const weatherQuery = id('weather-query');
  const weatherPlaces = id('weather-places');
  let weatherLocation;
  let locations = [];

  function selectLocation(location) {
    weatherLocation = location;
    id('weather-location-current').textContent = location.label;
    weatherQuery.value = '';
    id('weather-matches').hidden = true;
    locations = [];
  }

  async function searchWeather() {
    if (weather.dataset.busy) return;
    if (weatherQuery.value.trim().length < 2) {
      weatherResult.textContent = 'Bitte mindestens zwei Zeichen eingeben.';
      weatherQuery.focus();
      return;
    }
    weather.dataset.busy = '1';
    weatherResult.classList.remove('error');
    weatherResult.textContent = 'Orte werden gesucht …';
    id('weather-matches').hidden = true;
    for (const control of weather.elements) control.disabled = true;
    try {
      locations = await api.searchWeatherLocations(weatherQuery.value.trim());
      weatherPlaces.replaceChildren(new Option('Bitte auswählen …', ''));
      locations.forEach((place, index) => weatherPlaces.add(new Option(place.label, String(index))));
      id('weather-matches').hidden = !locations.length;
      weatherResult.textContent = locations.length ? 'Bitte einen Ort auswählen.' : 'Kein Treffer. Versuche einen anderen Ort oder eine Postleitzahl.';
    } catch (err) {
      weatherResult.textContent = err.message;
      weatherResult.classList.add('error');
    } finally {
      delete weather.dataset.busy;
      for (const control of weather.elements) control.disabled = false;
      syncWeatherProvider();
      if (!id('weather-matches').hidden) weatherPlaces.focus();
      else weatherQuery.focus();
    }
  }

  let hasWeatherKey = false;
  const comparison = id('weather-comparison');
  const providers = { dwd: 'DWD · Bright Sky', openmeteo: 'Open-Meteo', openweather: 'OpenWeatherMap' };

  function syncWeatherProvider() {
    const provider = weather.elements.provider.value;
    const needsKey = provider === 'openweather';
    id('weather-key-field').hidden = !needsKey;
    weatherKey.disabled = !needsKey;
    weatherKey.required = needsKey && !hasWeatherKey;
    if (needsKey) {
      id('weather-key-hint').textContent = hasWeatherKey
        ? 'API-Key verschlüsselt gespeichert. Zum Ersetzen einen neuen Key eingeben.'
        : 'Bitte OpenWeatherMap-API-Key eingeben oder einen Dienst ohne Key wählen.';
    } else {
      const hint = provider === 'dwd'
        ? 'DWD-Messungen im Umkreis von 30 km. Bei ähnlicher Höhenlage wird die nähere Station bevorzugt.'
        : 'Für nicht kommerzielle Nutzung ohne Anmeldung.';
      id('weather-key-hint').textContent = hint + (hasWeatherKey ? ' Dein OpenWeatherMap-Key bleibt gespeichert.' : '');
    }
    id('weather-remove').hidden = !needsKey || !hasWeatherKey;
  }

  function stationInfo(station) {
    if (!station) return '';
    return [station.name, (station.distance / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' km entfernt',
      Number.isFinite(station.height) ? Math.round(station.height) + ' m ü. NHN' : ''].filter(Boolean).join(' · ');
  }

  function temperatureText(value) {
    return value.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' °C';
  }

  async function compareWeather(settings) {
    const entries = await Promise.all(Object.entries(providers).map(async ([provider, name]) => {
      const row = element('div', null, 'weather-reading');
      row.append(element('strong', name));
      if (provider === 'openweather' && !hasWeatherKey && !settings.api_key) {
        row.append(element('small', 'Kein API-Key hinterlegt', 'hint'));
        return row;
      }
      try {
        const request = { provider, location: settings.location };
        if (provider === 'openweather') request.api_key = settings.api_key;
        const data = await api.testWeather(request);
        row.append(element('strong', temperatureText(data.temperature), 'weather-value'));
        row.append(element('small', ['Stand ' + data.localTime, stationInfo(data.station)].filter(Boolean).join(' · '), 'hint'));
        const select = action('Auswählen', () => {
          weather.elements.provider.value = provider;
          syncWeatherProvider();
          weather.dataset.dirty = '1';
          weatherResult.textContent = name + ' ausgewählt. Zum Übernehmen bitte speichern.';
          comparison.hidden = true;
        });
        row.append(select);
      } catch (err) {
        row.append(element('small', err.message, 'hint'));
      }
      return row;
    }));
    comparison.replaceChildren(...entries);
    comparison.hidden = false;
    weatherResult.textContent = settings.location.label + ' · Vergleich mit einer Nachkommastelle';
  }

  function showWeather(configured, enabled, provider, location, digits) {
    comparison.hidden = true;
    weather.elements.digits.value = digits === 0 ? '0' : '1';
    selectLocation(location);
    hasWeatherKey = configured;
    weather.elements.provider.value = provider;
    weather.elements.enabled.checked = enabled || (provider === 'openweather' && !configured);
    weatherKey.value = '';
    weatherKey.placeholder = configured ? 'Leer lassen für bisherigen Key' : 'API-Key eingeben';
    for (const control of weather.elements) control.disabled = false;
    syncWeatherProvider();
    delete weather.dataset.dirty;
  }

  async function changeWeather(action) {
    if (weather.dataset.busy) return;
    if (action !== 'remove' && weatherQuery.value.trim()) {
      if (id('weather-matches').hidden) await searchWeather();
      else {
        weatherResult.textContent = 'Bitte zuerst einen Treffer auswählen oder das Suchfeld leeren.';
        weatherPlaces.focus();
      }
      return;
    }
    if (action === 'remove' && !confirm('OpenWeatherMap-Key entfernen? Eine aktive OpenWeatherMap-Anzeige wird ausgeschaltet.')) return;
    weather.dataset.busy = '1';
    for (const control of weather.elements) control.disabled = true;
    comparison.hidden = true;
    weatherResult.textContent = action === 'compare' ? 'Wetterdienste werden verglichen …' : action === 'test' ? 'Verbindung wird geprüft …' : '';
    weatherResult.classList.remove('error');
    try {
      const provider = weather.elements.provider.value;
      const settings = { provider, digits: Number(weather.elements.digits.value), location: weatherLocation, enabled: weather.elements.enabled.checked };
      if (provider === 'openweather') settings.api_key = weatherKey.value.trim();
      if (action === 'compare') {
        await compareWeather(settings);
        return;
      }
      if (action === 'test') {
        const data = await api.testWeather(settings);
        weatherResult.textContent = 'Verbindung erfolgreich · ' + weatherLocation.label + ' · ' +
          temperatureText(data.temperature) + ' · Stand ' + data.localTime +
          (data.station ? ' · ' + stationInfo(data.station) : '') +
          (weather.dataset.dirty ? ' · Zum Übernehmen bitte speichern.' : '');
        return;
      }
      const result = action === 'remove' ? await api.removeWeather()
        : await api.saveWeather(settings);
      showWeather(result.configured, result.enabled, result.provider, result.location || weatherLocation, result.digits);
      weatherResult.textContent = action !== 'remove' ? 'Wetter-Einstellungen gespeichert.' : 'API-Key entfernt.';
    } catch (err) {
      weatherResult.textContent = err.message;
      weatherResult.classList.add('error');
    } finally {
      delete weather.dataset.busy;
      for (const control of weather.elements) control.disabled = false;
      syncWeatherProvider();
    }
  }

  async function loadOptions(panel) {
    try {
      const values = await api.getFeatures();
      if (panel === 'profile' && !weather.dataset.dirty && !weather.dataset.busy) {
        showWeather(values.weather_configured, values.show_weather, values.weather_provider, values.weather_location, values.weather_digits);
      }
      const container = document.querySelector('.tab[data-tab="' + panel + '"]');
      for (const form of container.querySelectorAll('.feature-form')) {
        if (form.dataset.dirty) continue;
        for (const field of form.querySelectorAll('[name]')) {
          if (field.type === 'checkbox') field.checked = values[field.name];
          else field.value = values[field.name];
        }
        if (form === wallpaper) previewImage(values.wallpaper_version && '/api/profile/wallpaper?v=' + values.wallpaper_version);
        form.querySelector('[type=submit]').disabled = false;
      }
      if (panel === 'music') showPrivacy(values.private_until);
      refreshFields();
    } catch (err) { notify(err.message, true); }
  }

  async function saveOptions(event) {
    event.preventDefault();
    const form = event.target;
    const btn = form.querySelector('[type=submit]');
    if (btn.disabled) return;
    btn.disabled = true;
    const patch = {};
    for (const input of form.querySelectorAll('[name]')) {
      if (input.type === 'checkbox') patch[input.name] = input.checked;
      else if (input.type === 'range' || input.name.endsWith('_start')) patch[input.name] = Number(input.value);
      else patch[input.name] = input.value;
    }
    try {
      if (form === wallpaper && newWallpaper !== undefined) {
        await api.setWallpaper(newWallpaper);
        newWallpaper = undefined;
        id('wallpaper-file').value = '';
      }
      await api.saveFeatures(patch);
      delete form.dataset.dirty;
      notify('Gespeichert');
    } catch (err) { notify(err.message, true); }
    finally { btn.disabled = false; }
  }

  function showRequests() {
    const state = id('request-filter').value;
    const open = requests.filter(r => r.state === 'pending').length;
    id('request-filter').options[0].text = 'Offen (' + open + ')';
    const rows = requests.filter(r => r.state === state).map(r => {
      const decide = async choice => {
        await api.reviewRequest(r.id, choice);
        r.state = choice;
        showRequests();
        notify(choice === 'accepted' ? 'Wunsch angenommen' : 'Wunsch abgelehnt');
      };
      const controls = state === 'pending' ? [
        action('Annehmen', () => decide('accepted'), true),
        action('Ablehnen', () => decide('rejected')),
      ] : [];
      return item([r.title, r.artist].filter(Boolean).join(' – '), time(r.created_at), ...controls);
    });
    renderList('request-list', rows, 'Keine Wünsche in dieser Auswahl.');
  }
  async function loadRequests() {
    try { requests = await api.getRequests(); showRequests(); }
    catch (err) { notify(err.message, true); }
  }
  async function refreshTrash() {
    try {
      const trash = await api.getTrash();
      const rows = trash.map(r => item(r.title, (r.kind === 'link' ? 'Link' : 'Kategorie') + ' · gelöscht am ' + time(r.deleted_at),
        action('Wiederherstellen', async () => {
          await api.restoreItem(r.id, r.kind);
          if (r.kind === 'category') document.dispatchEvent(new Event('openweb:category-restored'));
          await Promise.all([reloadLinks(), refreshTrash()]);
          notify('Wiederhergestellt');
        })));
      renderList('trash-list', rows, 'Der Papierkorb ist leer.');
    } catch (err) { notify(err.message, true); }
  }

  function ranking(title, rows) {
    const group = element('div');
    group.append(element('h4', title));
    const list = element('ol', null, 'recap-ranking');
    for (const row of rows || []) {
      const line = element('li');
      line.append(element('span', [row.title, row.artist].filter(Boolean).join(' – ')), element('strong', row.plays + '×'));
      list.append(line);
    }
    if (!list.children.length) list.append(element('li', 'Keine Angaben'));
    group.append(list);
    return group;
  }
  async function recap() {
    const year = id('recap-year').value;
    const panel = id('recap-result');
    try {
      const data = await api.getMusicRecap(year);
      if (year !== id('recap-year').value) return;
      if (!data.plays) {
        panel.replaceChildren(element('p', 'Für dieses Jahr gibt es noch keine Wiedergaben.'));
        return;
      }
      const totals = element('div', null, 'recap-totals');
      for (const [label, count] of [['Wiedergaben', data.plays], ['Hörtage', data.days], ['Künstler', data.artists]]) {
        const box = element('div');
        box.append(element('strong', count.toLocaleString('de-DE')), element('small', label));
        totals.append(box);
      }
      const charts = element('div', null, 'feature-grid');
      charts.append(ranking('Top-Songs', data.top_songs), ranking('Top-Künstler', data.top_artists));
      panel.replaceChildren(totals, charts);
    } catch (err) { panel.textContent = err.message; }
  }

  async function loadIntegrations() {
    try {
      const data = await api.getIntegrations();
      const names = { spotify: 'Spotify', musicassistant: 'Music Assistant', navidrome: 'Navidrome', discord: 'Discord', element: 'Element / Matrix' };
      id('integrations-grid').replaceChildren(...data.services.map(service => {
        const card = element('div');
        const state = !service.enabled ? 'Deaktiviert' : !service.configured ? 'Einrichtung fehlt'
          : service.ok == null ? 'Noch ungeprüft' : service.ok ? 'Erfolgreich' : 'Fehler';
        card.append(element('strong', names[service.source]), badge(state, !service.enabled ? '' : !service.configured ? 'warning' : service.ok == null ? '' : service.ok ? 'ok' : 'error'),
          element('small', 'Geprüft · ' + time(service.checked)), element('small', 'Erfolgreich · ' + time(service.success)));
        return card;
      }));
      const labels = { sent: 'Gesendet', failed: 'Fehler', retry: 'Wiederholung' };
      const combined = [
        ...(data.delivery || []).map(r => ({ ...r, channel: 'Discord' })),
        ...(data.elementDelivery || []).map(r => ({ ...r, channel: 'Element' })),
      ].sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at)).slice(0, 50);
      renderList('delivery-list', combined.map(r => item([r.title, r.artist].filter(Boolean).join(' – '),
        [r.channel, time(r.sent_at), 'Versuch ' + r.attempt, r.detail, r.retry_at && 'Neuer Versuch ab ' + time(r.retry_at)].filter(Boolean).join(' · '),
        badge(labels[r.state], r.state === 'sent' ? 'ok' : r.state === 'retry' ? 'warning' : 'error'))), 'Noch keine Musikmeldungen.');
      const results = { ok: 'Erreichbar', skipped: 'Übersprungen', unreachable: 'Keine Antwort', error: 'Fehler' };
      renderList('health-list', data.links.map(r => item(r.title, [time(r.checked_at), r.status_code && 'HTTP ' + r.status_code,
        r.failures && r.failures + ' Fehler in Folge', r.notified && 'Benachrichtigt'].filter(Boolean).join(' · '),
        badge(results[r.status], r.failures ? 'error' : r.status === 'ok' ? 'ok' : ''))), 'Noch keine automatischen Prüfungen.');
    } catch (err) { notify(err.message, true); }
  }

  function bind(context) {
    notify = context.toast;
    reloadLinks = context.reloadLinks;
    const { onTabShown } = context;
    id('weather-search').addEventListener('click', searchWeather);
    weatherQuery.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); searchWeather(); }
    });
    weatherQuery.addEventListener('input', () => { id('weather-matches').hidden = true; });
    weatherPlaces.addEventListener('change', () => {
      const location = locations[weatherPlaces.value];
      if (!location) return;
      selectLocation(location);
      weatherResult.textContent = 'Ort ausgewählt. Zum Übernehmen bitte speichern.';
      weatherQuery.focus();
    });
    weather.elements.provider.addEventListener('change', syncWeatherProvider);
    weather.addEventListener('input', () => {
      comparison.hidden = true;
      weather.dataset.dirty = '1';
      weatherResult.textContent = '';
    });
    weather.addEventListener('submit', event => { event.preventDefault(); changeWeather('save'); });
    id('weather-compare').addEventListener('click', () => changeWeather('compare'));
    id('weather-test').addEventListener('click', () => changeWeather('test'));
    id('weather-remove').addEventListener('click', () => changeWeather('remove'));
    for (const [value, label] of Object.entries(window.OpenWebSeasons.labels)) {
      appearance.elements.season.add(new Option(label, value));
    }
    facts.elements.birth_date.max = window.ProfileBadges.today();
    const names = { pin: 'Standort', calendar: 'Kalender', heart: 'Herz', work: 'Koffer',
      cake: 'Torte', star: 'Stern', music: 'Musik', none: 'Ohne Symbol' };
    for (const select of facts.querySelectorAll('select')) {
      for (const icon of window.ProfileBadges.icons) select.add(new Option(names[icon], icon));
    }
    for (const prefix of ['day', 'night']) {
      const theme = appearance.elements[prefix + '_theme'];
      window.OpenWebThemes.list.forEach(o => theme.add(new Option(o.label, o.id)));
      const start = appearance.elements[prefix + '_start'];
      for (let h = 0; h < 24; h++) start.add(new Option(String(h).padStart(2, '0') + ':00', String(h)));
    }

    for (const form of document.querySelectorAll('.feature-form')) {
      form.addEventListener('input', () => { form.dataset.dirty = '1'; refreshFields(); });
      form.addEventListener('submit', saveOptions);
    }
    id('wallpaper-file').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const version = ++imageRevision;
      const save = wallpaper.querySelector('[type=submit]');
      save.disabled = true;
      try {
        const image = await resize(file, 1920, 695000);
        if (version !== imageRevision) return;
        newWallpaper = image;
        previewImage(image);
      } catch (err) {
        e.target.value = '';
        notify(err.message, true);
      } finally { if (version === imageRevision) save.disabled = false; }
    });
    id('wallpaper-remove').addEventListener('click', () => {
      imageRevision++;
      newWallpaper = null;
      wallpaper.dataset.dirty = '1';
      id('wallpaper-file').value = '';
      wallpaper.querySelector('[type=submit]').disabled = false;
      previewImage(null);
    });
    privacy.addEventListener('submit', e => {
      e.preventDefault();
      setPrivacy(Number(privacy.elements.privacy_minutes.value));
    });
    id('privacy-stop').addEventListener('click', () => setPrivacy(0));
    const year = Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric' }).format(new Date()));
    for (let i = year; i >= 2000; i--) id('recap-year').add(new Option(String(i), String(i)));
    id('recap-year').addEventListener('change', recap);
    id('request-filter').addEventListener('change', showRequests);
    id('requests-refresh').addEventListener('click', loadRequests);
    id('integrations-refresh').addEventListener('click', loadIntegrations);

    for (const name of ['profile', 'music', 'settings', 'monitor']) onTabShown(name, () => loadOptions(name));
    onTabShown('stats', recap);
    onTabShown('links', refreshTrash);
    onTabShown('music', loadRequests);
    onTabShown('monitor', loadIntegrations);
  }
  window.OpenWebAdminFeatures = { bind, resize, refreshTrash };
})();

// Wetter unabhängig vom restlichen Profil laden, auch nach Rückkehr in den Tab.
(() => {
  'use strict';
  const root = document.getElementById('profile-weather');
  const cloud = 'M9 21a6 6 0 1 1 1-12 8 8 0 0 1 15 3 4.5 4.5 0 0 1 0 9Z';
  const sky = {
    sunny: 'M23 16a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 2v3m0 22v3M2 16h3m22 0h3M6 6l2 2m16 16 2 2M6 26l2-2M24 8l2-2',
    clear: 'M26 21A12 12 0 0 1 12 5a12 12 0 1 0 14 16ZM23 4v6m-3-3h6',
    wind: 'M3 11h16a4 4 0 1 0-4-4M2 16h24a3 3 0 1 0-3-3M5 21h14a4 4 0 1 1-4 4',
    haze: 'M4 10h24M8 16h20M4 22h19',
    cloudy: cloud, fog: cloud + 'M6 25h20M10 29h14',
    rain: cloud + 'M11 25l-2 4m9-4-2 4m9-4-2 4',
    drizzle: cloud + 'M9 25v.5m7 2v.5m7-3v.5',
    storm: cloud + 'M17 16l-5 9h6l-3 5',
    sleet: cloud + 'M9 24l-2 5m12-6v8m-3-6 6 4m-6 0 6-4',
    hail: cloud + 'M8 26h1m6 3h1m6-3h1',
    snow: cloud + 'M16 23v8m-3.5-6 7 4m-7 0 7-4M7 25v.5M25 25v.5',
  };
  const partial = 'M8 26a5 5 0 1 1 1-10 8 8 0 0 1 15 1 4.5 4.5 0 1 1 0 9Z';
  let enabled = false;
  let latest;
  let timer;
  let pending = false;
  let next = 0;

  function render() {
    root.hidden = !enabled || !latest;
    document.getElementById('weather-credit').hidden = root.hidden;
    if (root.hidden) return;
    for (const provider of ['openweather', 'openmeteo', 'dwd']) {
      document.getElementById('weather-' + provider).hidden = latest.provider !== provider;
    }
    const { day, time, temperature, condition } = latest;
    const i18n = window.OpenWebI18n;
    const key = day && condition === 'clear' ? 'sunny' : condition;
    const icon = key === 'showers' || key === 'freezing' ? 'rain' : key;
    document.getElementById('weather-symbol').parentElement.style.display = ['unknown', 'dry'].includes(key) ? 'none' : '';
    document.getElementById('weather-symbol').setAttribute('d', sky[icon] ||
      partial + (day ? 'M6 15a6 6 0 1 1 10-6M10 1v2M1 10h2M3 3l2 2M17 3l-2 2' : 'M10 15A7 7 0 0 1 10 3q-1 6 6 6'));
    const digits = latest.digits === 0 ? 0 : 1;
    document.getElementById('weather-temp').textContent = (Math.abs(temperature) < 0.5 * 10 ** -digits ? 0 : temperature).toLocaleString(i18n.locale(), {
      minimumFractionDigits: digits, maximumFractionDigits: digits,
    }) + ' °C';
    document.getElementById('weather-condition').textContent = i18n.t('weather.' + key);
    const stamp = document.getElementById('weather-time');
    const date = new Date(latest.fetchedAt ?? time);
    stamp.dateTime = date.toISOString();
    const local = latest.fetchedLocalTime || latest.localTime || date.toLocaleTimeString(i18n.locale(), { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
    stamp.textContent = i18n.t('weather.updated', { time: local });
    stamp.title = i18n.t('weather.observed', { time: latest.localTime });
  }

  async function refresh() {
    clearTimeout(timer);
    if (!enabled || document.hidden || pending) return;
    if (Date.now() >= next) {
      pending = true;
      try {
        latest = await window.api.getWeather();
      } catch {
        latest = null;
      } finally {
        pending = false;
      }
      next = Date.now() + Math.min(30 * 60000, latest?.refreshMs || 300000);
      render();
    }
    if (enabled && !document.hidden) timer = setTimeout(refresh, Math.max(1000, next - Date.now()));
  }

  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('openweb:langchange', render);
  window.ProfileWeather = {
    configure(show) {
      enabled = Boolean(show);
      if (!enabled) { latest = null; next = 0; }
      render();
      refresh();
    },
  };
})();

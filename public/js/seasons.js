// Der Server prüft dieselben Optionen, die der Admin auswählen kann.
(() => {
  'use strict';
  const labels = {
    off: 'Aus', auto: 'Automatisch · Jahreszeiten und Feste',
    newyear: 'Neujahr · Feuerwerk', carnival: 'Karneval · Konfetti und Luftschlangen',
    spring: 'Frühling · Kirschblüten', easter: 'Ostern · Bunte Eier und Blüten',
    summer: 'Sommer · Glühwürmchen', autumn: 'Herbst · Ahornlaub',
    halloween: 'Halloween · Fledermäuse und Kürbisse',
    winter: 'Winter · Schneeflocken', christmas: 'Weihnachten · Sterne und Tannen',
  };

  // Gregorianischer Ostertermin nach Meeus/Jones/Butcher, als Kalendertag in UTC.
  function easter(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const n = h + l - 7 * m + 114;
    return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1);
  }

  function resolve(mode, date) {
    if (mode !== 'auto') return Object.hasOwn(labels, mode) ? mode : 'off';
    const day = date || window.ProfileBadges.today();
    const [year, month] = day.split('-').map(Number);
    const md = day.slice(5);
    const offset = (Date.parse(day) - easter(year)) / 86400000;
    if (md === '12-31' || md <= '01-02') return 'newyear';
    if (offset >= -52 && offset <= -47) return 'carnival'; // Weiberfastnacht bis Dienstag
    if (offset >= -2 && offset <= 1) return 'easter';
    if (md >= '10-25' && md <= '10-31') return 'halloween';
    if (md >= '12-01' && md <= '12-26') return 'christmas';
    return ['winter', 'spring', 'summer', 'autumn'][Math.floor(month % 12 / 3)];
  }

  if (typeof module !== 'undefined') {
    module.exports = { labels, resolve };
    return;
  }

  // Eigene kleine Vektormotive. Die Bewegung läuft ausschließlich über CSS.
  const shapes = {
    blossom: 'M12 9C3-2 21-2 12 9C23 0 29 16 15 13C28 19 13 29 12 15C11 29-4 19 9 13C-5 16 1 0 12 9Z',
    egg: 'M12 1C8 1 4 9 4 15a8 8 0 0 0 16 0C20 9 16 1 12 1ZM6 10l3 2 3-2 3 2 3-2v3l-3 2-3-2-3 2-3-2ZM7 17h10v2H7Z',
    bat: 'M1 4q6 0 9 6l.3-4L12 8l2-2v4q3-6 9-6-4 4-2 9-5-2-5 3-3-1-4 4-1-5-4-4 0-5-5-3 2-5-2-9Z',
    pumpkin: 'M11 6q0-4 4-5l1 3-3 2C26 2 26 24 12 21-2 24-2 2 11 6ZM5 13l3-4 2 4Zm9 0 2-4 3 4ZM6 15q6 3 12 0-6 9-12 0Z',
    tree: 'M12 1 5 10h3l-5 6h4l-5 5h9v2h2v-2h9l-5-5h4l-5-6h3Z',
    star: 'M12 0Q13 11 24 12 13 13 12 24 11 13 0 12 11 11 12 0Z',
    leaf: 'M12 0 9 7 6 5l1 7-5-3 1 4-3 1 6 5-1 2 6-1v4h2v-4l6 1-1-2 6-5-3-1 1-4-5 3 1-7-3 2Z',
    snow: 'M12 0v24M2 6l20 12M2 18 22 6M8 3l4 4 4-4M8 21l4-4 4 4M3 10l5-1-1-5m10 16-1-5 5-1M3 14l5 1-1 5M17 4l-1 5 5 1',
    ribbon: 'M6 1C30 5-6 10 14 14Q27 17 10 23',
    confetti: 'M8 3h8v18H8Z',
  };
  const motifs = {
    winter: ['snow', 'dot'], spring: ['blossom'], summer: ['dot'], autumn: ['leaf'],
    easter: ['egg', 'blossom'], christmas: ['star', 'tree', 'snow'],
    halloween: ['bat', 'pumpkin', 'bat'], carnival: ['confetti', 'confetti', 'ribbon'], newyear: ['burst'],
  };

  function draw(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', shapes[name]);
    svg.append(path);
    return svg;
  }

  function render(host, scene, intensity = 'normal') {
    const previous = host.querySelector(':scope > .season-layer');
    if (previous?.dataset.season === scene && previous.dataset.intensity === intensity) return;
    previous?.remove();
    if (!motifs[scene]) return;
    const layer = document.createElement('div');
    layer.className = 'season-layer';
    layer.dataset.season = scene;
    layer.dataset.intensity = intensity;
    layer.setAttribute('aria-hidden', 'true');
    const preview = host !== document.body;
    const density = intensity === 'low' ? 0.55 : intensity === 'high' ? 1.6 : 1;
    const fireworks = scene === 'newyear';
    const count = Math.ceil((fireworks ? 7 : preview ? 12 : 26) * density);
    for (let i = 0; i < count; i++) {
      const mote = document.createElement('i');
      const choices = motifs[scene];
      const name = choices[i % choices.length];
      mote.className = 'season-' + name;
      if (shapes[name]) mote.append(draw(name));
      // Abwechselnd links und rechts, damit auch neben der Profilkarte etwas zu sehen ist.
      const distance = 2 + (i * 13.7 % 47);
      mote.style.setProperty('--x', (i % 2 ? 100 - distance : distance) + '%');
      mote.style.setProperty('--size', (0.72 + (i * 7 % 11) / 16).toFixed(2));
      if (fireworks) mote.style.top = (14 + i * 31 % 71) + '%';
      const duration = fireworks ? 6 : (preview ? 7 : 15) + i * 5 % 9;
      mote.style.animationDuration = duration + 's';
      mote.style.animationDelay = -(fireworks ? i / count : (i * 0.618 + 0.32) % 1) * duration + 's';
      layer.append(mote);
    }
    if (preview) host.prepend(layer);
    else host.querySelector('.album-glow').after(layer);
  }
  window.OpenWebSeasons = { labels, resolve, render };
})();

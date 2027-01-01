// Kalender und Symbole für Vorschau und öffentliches Profil.
(() => {
  'use strict';
  const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
  const today = () => calendar.format(new Date());
  function valid(date, current = today()) {
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || date < '1900-01-01' || date > current) return false;
    const time = Date.parse(date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
  }

  function birthday(values, current = today()) {
    if (!valid(values.birth_date, current)) return {};
    const [year, month, day] = values.birth_date.split('-').map(Number);
    const y = Number(current.slice(0, 4));
    // Ohne Uhrzeit vergleichen. Der 29. Februar zählt in normalen Jahren am 28. Februar.
    const anniversary = n => Date.UTC(n, month - 1, Math.min(day, new Date(Date.UTC(n, month, 0)).getUTCDate()));
    const now = Date.parse(current);
    const diff = anniversary(y) - now;
    const result = {};
    if (values.show_age) result.age = y - year - (diff > 0 ? 1 : 0);
    if (values.show_birthday) result.birthday_days = (diff < 0 ? anniversary(y + 1) - now : diff) / 86400000;
    return result;
  }

  const paths = {
    pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-13 5h3v2H8z',
    heart: 'M12 21 3.8 12.6C-1 7 6 0 12 6.3 18 0 25 7 20.2 12.6Z',
    work: 'M4 7h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM8 7V5q0-2 2-2h4q2 0 2 2v2M2 12q10 5 20 0m-10 1v3',
    cake: 'M3 21h18M4 21v-9q0-2 2-2h12q2 0 2 2v9M4 14q2 4 5 0 3 4 6 0 3 4 5 0M12 10V7m0-5q-3 3 0 4 3-1 0-4Z',
    star: 'm12 2 3 6.5 7 .9-5.2 5 1.4 7L12 18l-6.2 3.4 1.4-7-5.2-5 7-.9Z',
    music: 'M9 18V5l12-2v13M9 18a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0Zm12-2a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0Z',
  };
  const icons = Object.keys(paths).concat('none');
  if (typeof module !== 'undefined') {
    module.exports = { birthday, valid, icons };
    return;
  }

  function render(root, data, t) {
    root.replaceChildren();
    function add(label, icon, cls, description) {
      if (!label) return;
      const item = document.createElement('span');
      item.className = 'fact ' + cls;
      if (description) item.title = description;
      if (Object.hasOwn(paths, icon)) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', paths[icon]);
        svg.append(path);
        item.append(svg);
      }
      const text = document.createElement('span');
      text.textContent = label;
      item.append(text);
      root.append(item);
    }
    add(data.pronouns, null, 'pronouns');
    add(data.location_text, data.location_icon, 'place');
    if (root.childElementCount) {
      const row = document.createElement('div');
      row.className = 'fact-line';
      row.append(...root.children);
      root.append(row);
    }
    if (Number.isInteger(data.age)) add(t('facts.' + (data.age === 1 ? 'year' : 'years'), { n: data.age }), data.age_icon, 'age');
    add(data.relationship, data.relationship_icon, 'relationship');
    add(data.work_status, data.work_icon, 'work');
    const days = data.birthday_days;
    if (Number.isInteger(days)) add(t('facts.' + (days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'days'), { n: days }), data.birthday_icon, 'birthday', t('facts.birthday'));
    root.hidden = !root.childElementCount;
  }
  window.ProfileBadges = { today, birthday, render, icons };
})();

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { labels, resolve } = require('../public/js/seasons');
const { validatePatch, publicOptions } = require('../lib/site-features');

test('Die Saison wechselt am Monatsanfang und berücksichtigt feste Festtage', () => {
  for (const [date, expected] of Object.entries({
    '2026-12-31': 'newyear', '2027-01-02': 'newyear', '2027-01-03': 'winter',
    '2027-03-01': 'spring', '2027-06-01': 'summer', '2027-09-01': 'autumn',
    '2027-10-24': 'autumn', '2027-10-25': 'halloween', '2027-10-31': 'halloween',
    '2027-11-01': 'autumn', '2027-12-01': 'christmas', '2027-12-26': 'christmas',
    '2027-12-27': 'winter', '2027-12-31': 'newyear',
  })) assert.equal(resolve('auto', date), expected, date);
});

test('Karneval und Ostern folgen dem beweglichen Ostertermin einschließlich Schaltjahr', () => {
  for (const [date, expected] of Object.entries({
    '2027-02-03': 'winter', '2027-02-04': 'carnival', '2027-02-09': 'carnival',
    '2027-02-10': 'winter', '2027-03-25': 'spring', '2027-03-26': 'easter',
    '2027-03-29': 'easter', '2027-03-30': 'spring',
    '2028-02-29': 'carnival', '2028-04-16': 'easter', '2028-04-18': 'spring',
  })) assert.equal(resolve('auto', date), expected, date);
});

test('Manuelle Effekte und Intensitäten sind unabhängig vom Kalender wählbar', () => {
  for (const season of Object.keys(labels)) {
    if (season !== 'auto') assert.equal(resolve(season, '2027-01-01'), season);
    for (const season_intensity of ['low', 'normal', 'high']) {
      const patch = { season, season_intensity };
      assert.deepEqual(validatePatch(patch), patch);
      assert.equal(publicOptions(patch).season_intensity, season_intensity);
      assert.equal(publicOptions(patch).season, season);
    }
  }
  for (const season of ['constructor', 'unknown', ['auto'], null, 42]) assert.equal(validatePatch({ season }), null);
  assert.equal(validatePatch({ season_intensity: 'unknown' }), null);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.NAVIDROME_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

function stub(name, exports) {
  const id = require.resolve('../lib/' + name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const db = { query: async () => ({ rows: [] }) };
stub('db', db);
let activeTrackMock = { playing: false };
stub('nowplaying', { getActiveTrack: async () => activeTrackMock });
const element = require('../lib/element');
const { _internal } = element;

test('Element/Matrix validiert Homeserver-URL und Raum-ID streng', () => {
  assert.equal(_internal.normalizeHomeserverUrl('https://matrix.example.com/'), 'https://matrix.example.com');
  assert.equal(_internal.normalizeHomeserverUrl('https://matrix.example.com/_matrix/client/v3'), 'https://matrix.example.com');
  assert.equal(_internal.normalizeHomeserverUrl('https://matrix.org'), 'https://matrix-client.matrix.org');
  assert.equal(_internal.normalizeHomeserverUrl('https://matrix.org/'), 'https://matrix-client.matrix.org');
  for (const bad of ['ftp://matrix.example.com', 'https://user@matrix.example.com', 'https://matrix.example.com?a=1', 'https://matrix.example.com#x', '']) {
    assert.equal(_internal.normalizeHomeserverUrl(bad), null, bad);
  }
  assert.equal(_internal.isValidRoomId('!abc123:example.com'), true);
  assert.equal(_internal.isValidRoomId('!abc123:example.com:8448'), true);
  assert.equal(_internal.isValidRoomId('!fFB90t6d-VAAgixU-DtSnVdvxYOw6eglQzJ_GXmQGYg'), true);
  for (const bad of ['#alias:example.com', '!no-domain', '!a/b:example.com', '!a b:example.com', '']) {
    assert.equal(_internal.isValidRoomId(bad), false, bad);
  }
});

test('Element-Nachrichten escapen HTML und bauen korrekte m.replace-Payloads', () => {
  const msg = _internal.buildContent({
    playing: true,
    paused: false,
    title: '<b>Song</b> & "More"',
    artist: '<script>x</script>',
    album: '<i>Album</i>',
    source: 'musicassistant',
    url: 'javascript:alert(1)',
  }, {
    live: true,
    recentTracks: [{ title: '<img>', artist: 'Band' }],
  });
  assert.equal(msg.content.format, 'org.matrix.custom.html');
  assert.doesNotMatch(msg.content.formatted_body, /<script>|<b>Song<\/b>|<img>|javascript:/i);
  assert.match(msg.content.formatted_body, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(msg.content.formatted_body, /&lt;img&gt;/);

  const edit = _internal.buildEditPayload(msg.content, '$orig-event');
  assert.equal(edit['m.relates_to'].rel_type, 'm.replace');
  assert.equal(edit['m.relates_to'].event_id, '$orig-event');
  assert.equal(edit['m.new_content'].body, msg.content.body);
  assert.ok(edit.body.startsWith('* '));
  assert.ok(edit.formatted_body.startsWith('* '));
});

test('Element speichert Token verschluesselt und erzwingt Neu-Eingabe bei Serverwechsel', async () => {
  let row = null;
  let liveDeleted = 0;
  db.query = async (sql, params) => {
    if (sql.startsWith('DELETE FROM element_live')) { liveDeleted += 1; return { rows: [] }; }
    if (sql.includes('FROM element_settings')) return { rows: row ? [row] : [] };
    if (sql.includes('FROM element_live')) return { rows: [] };
    if (sql.includes('INSERT INTO element_settings')) {
      row = {
        enabled: params[0],
        homeserver_url: params[1],
        room_id: params[2],
        access_token_encrypted: params[3],
        live_enabled: params[4],
        show_recent: params[5],
        updated_at: new Date(),
      };
    }
    return { rows: [] };
  };

  await assert.rejects(
    () => element.saveSettings({ enabled: true, homeserver_url: 'https://matrix.example.test', room_id: '!r:example.test' }),
    element.InputError
  );

  const saved = await element.saveSettings({
    enabled: true,
    homeserver_url: 'https://matrix.example.test/',
    room_id: '!room1:example.test',
    access_token: 'syt_secret_token_value',
    live_enabled: true,
    show_recent: true,
  });
  assert.equal(saved.has_token, true);
  assert.equal(saved.homeserver_url, 'https://matrix.example.test');
  assert.ok(!JSON.stringify(saved).includes('syt_secret_token_value'));
  assert.ok(!row.access_token_encrypted.includes('syt_secret_token_value'));

  // Ohne neues Token am selben Homeserver behalten
  await element.saveSettings({
    enabled: true,
    homeserver_url: 'https://matrix.example.test',
    room_id: '!room2:example.test',
    access_token: '',
    live_enabled: true,
    show_recent: false,
  });
  assert.equal(liveDeleted, 2);

  // Wechsel des Homeservers ohne Token muss fehlschlagen
  await assert.rejects(
    () => element.saveSettings({
      enabled: true,
      homeserver_url: 'https://other.example.test',
      room_id: '!room2:example.test',
      access_token: '',
      live_enabled: true,
    }),
    element.InputError
  );
});

test('Element Live-Modus aktualisiert immer das Original-Event, respektiert Privatmodus und ersetzt 404', async (t) => {
  const { encrypt } = require('../lib/crypto');
  const options = {};
  const settings = {
    enabled: true,
    homeserver_url: 'https://127.0.0.1:8448',
    room_id: '!music:example.test',
    access_token_encrypted: encrypt('syt_test_token'),
    live_enabled: true,
    show_recent: true,
  };
  let savedEventId = null;
  let forceNotFound = false;
  let seq = 0;
  const calls = [];
  const logs = [];
  const track = { playing: true, paused: false, title: 'Eins', artist: 'Band', source: 'musicassistant' };

  db.query = async (sql, params) => {
    if (sql.includes('FROM element_settings')) return { rows: [settings] };
    if (sql.includes('FROM site_features')) return { rows: [{ options }] };
    if (sql.includes('FROM music_history')) return { rows: [{ title: 'Vorher', artist: 'Band' }] };
    if (sql.includes('FROM element_live') && sql.startsWith('SELECT')) return { rows: savedEventId ? [{ event_id: savedEventId }] : [] };
    if (sql.startsWith('INSERT INTO element_live')) savedEventId = params[1];
    if (sql.startsWith('DELETE FROM element_live')) savedEventId = null;
    if (sql.startsWith('INSERT INTO element_delivery')) logs.push(params);
    return { rows: [] };
  };
  activeTrackMock = track;
  t.mock.method(global, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url: String(url), method: opts.method, redirect: opts.redirect, auth: opts.headers.Authorization, body });
    if (forceNotFound && body['m.relates_to']) {
      return Response.json({ errcode: 'M_NOT_FOUND', error: 'missing' }, { status: 404 });
    }
    seq += 1;
    return Response.json({ event_id: `$ev${seq}` });
  });

  element.settingsChanged();
  await element.tick('https://links.example.test');
  await element.tick('https://links.example.test');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].auth, 'Bearer syt_test_token');
  assert.ok(calls[0].url.includes('/_matrix/client/v3/rooms/!music%3Aexample.test/send/m.room.message/'));
  assert.equal(savedEventId, '$ev1');
  assert.match(calls[0].body.body, /Zuletzt gespielt/);

  // Zweiter Titel -> m.replace auf $ev1, Original-ID bleibt $ev1!
  track.title = 'Zwei';
  await element.tick('https://links.example.test');
  assert.equal(calls[1].body['m.relates_to'].event_id, '$ev1');
  assert.equal(savedEventId, '$ev1');

  // Dritter Titel -> zeigt WEITERHIN auf $ev1 (nicht $ev2)
  track.title = 'Drei';
  await element.tick('https://links.example.test');
  assert.equal(calls[2].body['m.relates_to'].event_id, '$ev1');
  assert.equal(savedEventId, '$ev1');

  // Privatmodus blockiert Versand
  options.private_until = 'forever';
  track.title = 'Privat';
  await element.tick('https://links.example.test');
  assert.equal(calls.length, 3);

  // Nach Ende des Privatmodus und 404 auf Original -> automatisch neue Nachricht
  options.private_until = null;
  forceNotFound = true;
  track.title = 'Vier';
  await element.tick('https://links.example.test');
  assert.equal(calls.length, 5);
  assert.equal(calls[3].body['m.relates_to'].event_id, '$ev1');
  assert.equal(calls[4].body['m.relates_to'], undefined);
  assert.equal(savedEventId, '$ev4');
  assert.doesNotMatch(JSON.stringify(logs), /Privat|syt_test_token/);

  // Metadaten-IP wird blockiert
  settings.homeserver_url = 'http://169.254.169.254';
  forceNotFound = false;
  track.title = 'Blocked';
  await element.tick('https://links.example.test');
  assert.equal(calls.length, 5);
});

test('Element unterscheidet typische HTTP-403-Ursachen verständlich', async (t) => {
  const { encrypt } = require('../lib/crypto');
  const settings = {
    enabled: true,
    homeserver_url: 'https://127.0.0.1:8448',
    room_id: '!music:example.test',
    access_token_encrypted: encrypt('syt_test_token'),
    live_enabled: true,
    show_recent: false,
  };
  db.query = async (sql) => {
    if (sql.includes('FROM element_settings')) return { rows: [settings] };
    return { rows: [] };
  };
  let nextResp;
  t.mock.method(global, 'fetch', async () => nextResp);

  nextResp = Response.json({ errcode: 'M_FORBIDDEN', error: 'User @bot:example.test not in room !music:example.test' }, { status: 403 });
  assert.match((await element.sendTest()).error, /noch nicht beigetreten/);

  nextResp = Response.json({ errcode: 'M_FORBIDDEN', error: "You don't have permission to post that to the room." }, { status: 403 });
  assert.match((await element.sendTest()).error, /Power-Level/);

  nextResp = new Response('Forbidden', { status: 403 });
  assert.match((await element.sendTest()).error, /Proxy\/WAF/);
});

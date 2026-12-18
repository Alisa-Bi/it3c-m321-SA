// Tests fuer die Neuverbindung nach einem Abbruch (S5): joinRoom in public/js/connection.js. Der Server wird durch
// eine falsche fetch-Funktion ersetzt, die fuer jeden Verbindungsversuch einen vorbereiteten Ablauf liefert.
import test from 'node:test';
import assert from 'node:assert/strict';

import { joinRoom } from '../public/js/connection.js';
import { MessageStore } from '../public/js/message-store.js';
import { createFakeStream, jsonResponse, parkedSleep, createRecordingSleep } from './fake-server.js';

const ROOM_ID = '00000000-0000-4000-8000-00000000000a';

// Baut eine Nachricht des Servers.
function makeMessage(id, sentAt) {
  return { id: id, roomId: ROOM_ID, senderId: 'x', senderName: 'Bernd', content: 'Nachricht ' + id, sentAt: sentAt };
}

// Baut den Ereignistext einer Nachricht.
function eventText(message) {
  return 'id: ' + message.id + '\ndata: ' + JSON.stringify(message) + '\n\n';
}

// Ein Ablauf-Schritt: ein Strom, der die angegebenen Nachrichten liefert und danach (wenn "closes" wahr ist) endet.
function streamStep(messages, closes) {
  return function (options) {
    const fakeStream = createFakeStream(options);
    for (let i = 0; i < messages.length; i++) {
      fakeStream.push(eventText(messages[i]));
    }
    if (closes) {
      fakeStream.close();
    }
    return fakeStream.response;
  };
}

// Ein Ablauf-Schritt: der Server antwortet mit einem Fehlerstatus (zum Beispiel 502 oder 409).
function statusStep(status) {
  return function () {
    return { status: status };
  };
}

// Baut den Server-Ersatz. "histories" ist eine Liste: Der n-te Aufruf des Verlaufs bekommt die n-te Liste (die
// letzte gilt weiter). "steps" ist eine Liste: Der n-te Verbindungsversuch zum Strom bekommt den n-ten Schritt.
// Danach (nach dem letzten Schritt) bleibt ein leerer, offener Strom.
function createServer(histories, steps) {
  const server = { streamCalls: [], historyCalls: 0 };
  server.fetchImpl = async function (url, options) {
    if (url.startsWith('/api/stream')) {
      const attemptIndex = server.streamCalls.length;
      server.streamCalls.push({ url: url, headers: options.headers, signal: options.signal });
      const step = attemptIndex < steps.length ? steps[attemptIndex] : streamStep([], false);
      return step(options);
    }
    const historyIndex = Math.min(server.historyCalls, histories.length - 1);
    server.historyCalls += 1;
    return jsonResponse(200, histories[historyIndex]);
  };
  return server;
}

// Wartet, bis eine Bedingung wahr ist (hoechstens eine Sekunde), und prueft dann, dass sie wahr ist.
async function waitUntil(condition, description) {
  for (let i = 0; i < 200; i++) {
    if (condition()) {
      return;
    }
    await new Promise(function (resolve) {
      setTimeout(resolve, 5);
    });
  }
  assert.fail('Bedingung wurde nicht wahr: ' + description);
}

// Startet joinRoom mit dem Server-Ersatz und merkt sich alle Hinweise.
function startJoin(server, sleepImpl) {
  const store = new MessageStore();
  const notices = [];
  const handle = joinRoom({
    roomId: ROOM_ID,
    store: store,
    fetchImpl: server.fetchImpl,
    sleepImpl: sleepImpl,
    onUpdate: function () {},
    onNotice: function (text) {
      notices.push(text);
    },
  });
  return { store: store, notices: notices, handle: handle };
}

// Gibt die ids der Nachrichten im Speicher in der Reihenfolge zurueck.
function idsIn(store) {
  const ids = [];
  const all = store.getAll();
  for (let i = 0; i < all.length; i++) {
    ids.push(all[i].id);
  }
  return ids;
}

const M1 = makeMessage('m1', 1766090001);
const M2 = makeMessage('m2', 1766090002);
const M3 = makeMessage('m3', 1766090003);

// (a) Der erste Strom liefert m1 und m2 und endet. Die Neuverbindung geht mit Last-Event-ID m2. Der neue
// Strom schickt m2 nochmals und m3. Ergebnis: m1, m2, m3 je genau einmal.
test('Neuverbindung: nach dem Abbruch kommt nichts doppelt und nichts fehlt', async function () {
  const server = createServer([[]], [streamStep([M1, M2], true), streamStep([M2, M3], false)]);
  const sleep = createRecordingSleep();
  const run = startJoin(server, sleep);

  await waitUntil(function () { return idsIn(run.store).length === 3; }, 'drei Nachrichten');

  assert.deepEqual(idsIn(run.store), ['m1', 'm2', 'm3']);
  assert.equal(server.streamCalls.length, 2);
  assert.equal('Last-Event-ID' in server.streamCalls[0].headers, false);
  assert.equal(server.streamCalls[1].headers['Last-Event-ID'], 'm2');

  run.handle.leave();
  await run.handle.finished;
});

// (b) Antwort 502 beim ersten Neuverbindungsversuch, Erfolg beim zweiten: Der Hinweis erscheint und verschwindet,
// die Wartezeiten sind 1, 2 Sekunden.
test('Neuverbindung: Antwort 502, Hinweis erscheint und verschwindet, Wartezeiten 1 und 2 Sekunden', async function () {
  const server = createServer([[]], [streamStep([], true), statusStep(502), streamStep([M1], false)]);
  const sleep = createRecordingSleep();
  const run = startJoin(server, sleep);

  await waitUntil(function () { return idsIn(run.store).length === 1; }, 'Nachricht nach der Neuverbindung');

  assert.deepEqual(sleep.waits, [1000, 2000]);
  assert.equal(run.notices.includes('Verbindung getrennt, verbinde neu ...'), true);
  assert.equal(run.notices[run.notices.length - 1], '');

  run.handle.leave();
  await run.handle.finished;
});

// Die Wartezeiten wachsen 1, 2, 4, 8, danach bleiben sie bei 10 Sekunden.
test('Neuverbindung: Wartezeiten 1, 2, 4, 8 und danach 10 Sekunden', async function () {
  const failing = [];
  for (let i = 0; i < 8; i++) {
    failing.push(statusStep(502));
  }
  const server = createServer([[]], failing);
  const sleep = createRecordingSleep();
  const run = startJoin(server, sleep);

  await waitUntil(function () { return sleep.waits.length >= 7; }, 'sieben Wartezeiten');

  assert.deepEqual(sleep.waits.slice(0, 7), [1000, 2000, 4000, 8000, 10000, 10000, 10000]);
  run.handle.leave();
  await run.handle.finished;
});

// Nach einer erfolgreichen Verbindung beginnt die Wartezeit wieder bei 1 Sekunde.
test('Neuverbindung: nach einem Erfolg beginnt die Wartezeit wieder bei 1 Sekunde', async function () {
  const steps = [statusStep(502), statusStep(502), streamStep([], true), streamStep([], false)];
  const server = createServer([[]], steps);
  const sleep = createRecordingSleep();
  const run = startJoin(server, sleep);

  await waitUntil(function () { return server.streamCalls.length >= 4; }, 'vier Verbindungsversuche');

  assert.deepEqual(sleep.waits, [1000, 2000, 1000]);
  run.handle.leave();
  await run.handle.finished;
});

// (c) Antwort 409 (die Last-Event-ID gibt es nicht mehr): Der Verlauf wird neu geladen, die Verbindung geht ohne
// Header auf, es gibt keine Doppelten und keine Wartezeit.
test('Neuverbindung: Antwort 409 laedt den Verlauf neu und verbindet ohne Header', async function () {
  const histories = [[M1], [M1, M2]];
  const server = createServer(histories, [statusStep(409), streamStep([M2, M3], false)]);
  const sleep = createRecordingSleep();
  const run = startJoin(server, sleep);

  await waitUntil(function () { return idsIn(run.store).length === 3; }, 'drei Nachrichten');

  assert.deepEqual(idsIn(run.store), ['m1', 'm2', 'm3']);
  assert.equal(server.historyCalls, 2);
  assert.equal(server.streamCalls[0].headers['Last-Event-ID'], 'm1');
  assert.equal('Last-Event-ID' in server.streamCalls[1].headers, false);
  assert.deepEqual(sleep.waits, []);

  run.handle.leave();
  await run.handle.finished;
});

// Auch 400 (die id gehoert zu einem anderen Raum) ergibt Verlauf neu laden und ohne Header verbinden.
test('Neuverbindung: Antwort 400 verhaelt sich wie 409', async function () {
  const server = createServer([[M1], [M1]], [statusStep(400), streamStep([M2], false)]);
  const run = startJoin(server, createRecordingSleep());

  await waitUntil(function () { return idsIn(run.store).length === 2; }, 'zwei Nachrichten');

  assert.equal('Last-Event-ID' in server.streamCalls[1].headers, false);
  run.handle.leave();
  await run.handle.finished;
});

// Antwortet der Server auch ohne Header mit 409, gibt es keine Endlosschleife ohne Pause: Die Seite wartet.
test('Neuverbindung: 409 auch ohne Header fuehrt zu normalem Warten', async function () {
  const server = createServer([[M1], [M1]], [statusStep(409), statusStep(409), streamStep([], false)]);
  const sleep = createRecordingSleep();
  const run = startJoin(server, sleep);

  await waitUntil(function () { return server.streamCalls.length >= 3; }, 'drei Verbindungsversuche');

  assert.deepEqual(sleep.waits, [1000]);
  run.handle.leave();
  await run.handle.finished;
});

// (d) Ein Abbruch durch leave() loest keine Neuverbindung aus, auch nicht waehrend der Wartezeit.
test('Neuverbindung: leave() loest keine Neuverbindung aus', async function () {
  const server = createServer([[]], [streamStep([M1], false)]);
  const run = startJoin(server, parkedSleep);
  await waitUntil(function () { return idsIn(run.store).length === 1; }, 'erste Nachricht');

  run.handle.leave();
  await run.handle.finished;

  assert.equal(server.streamCalls.length, 1);
  assert.equal(run.notices.includes('Verbindung getrennt, verbinde neu ...'), false);
});

// leave() waehrend der Wartezeit beendet das Warten sofort und es gibt keinen weiteren Versuch.
test('Neuverbindung: leave() waehrend der Wartezeit beendet alles', async function () {
  const server = createServer([[]], [streamStep([], true)]);
  const run = startJoin(server, parkedSleep);
  await waitUntil(function () { return run.notices.includes('Verbindung getrennt, verbinde neu ...'); }, 'Hinweis');

  run.handle.leave();
  await run.handle.finished;

  assert.equal(server.streamCalls.length, 1);
});

// (e) Der Hinweis erscheint auch dann, wenn der Strom still endet (ohne Fehlercode).
test('Neuverbindung: der Hinweis erscheint auch bei einem stillen Ende des Stroms', async function () {
  const server = createServer([[]], [streamStep([], true)]);
  const run = startJoin(server, parkedSleep);

  await waitUntil(function () { return run.notices.includes('Verbindung getrennt, verbinde neu ...'); }, 'Hinweis');

  run.handle.leave();
  await run.handle.finished;
});

// Eine Nachricht, die schon im Verlauf stand und nach der Neuverbindung nochmals kommt, wird nicht doppelt gezeigt.
test('Neuverbindung: Nachricht aus dem Verlauf, die der Strom nochmals schickt, erscheint einmal', async function () {
  const server = createServer([[M1]], [streamStep([M1, M2], true), streamStep([M2, M3], false)]);
  const run = startJoin(server, createRecordingSleep());

  await waitUntil(function () { return idsIn(run.store).length === 3; }, 'drei Nachrichten');

  assert.deepEqual(idsIn(run.store), ['m1', 'm2', 'm3']);
  run.handle.leave();
  await run.handle.finished;
});

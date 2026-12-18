// Tests fuer die Verbindung zum Strom (public/js/connection.js) mit einer falschen fetch-Funktion und einem
// selbstgebauten ReadableStream.
import test from 'node:test';
import assert from 'node:assert/strict';

import { openStream } from '../public/js/connection.js';
import { createFakeStream } from './fake-server.js';

const ROOM_ID = '00000000-0000-4000-8000-00000000000a';

// Baut eine Nachricht als Ereignistext, wie ihn der Server schickt.
function eventText(id, content) {
  const message = { id: id, roomId: ROOM_ID, senderId: 's', senderName: 'Anna', content: content, sentAt: 1766090000.5 };
  return 'id: ' + id + '\ndata: ' + JSON.stringify(message) + '\n\n';
}

// Baut eine fetch-Funktion, die die Aufrufe merkt und den uebergebenen Strom liefert.
function createFetch(fakeStream) {
  const calls = [];
  const fakeFetch = async function (url, options) {
    calls.push({ url: url, options: options });
    return fakeStream.response;
  };
  fakeFetch.calls = calls;
  return fakeFetch;
}

// Mit lastEventId geht der Header Last-Event-ID mit, und die Adresse enthaelt die roomId.
test('openStream: setzt Last-Event-ID und die roomId', async function () {
  const fakeStream = createFakeStream();
  const fakeFetch = createFetch(fakeStream);
  fakeStream.close();
  await openStream({ roomId: ROOM_ID, lastEventId: 'letzte-id', onMessage: function () {}, fetchImpl: fakeFetch });
  assert.equal(fakeFetch.calls[0].url, '/api/stream?roomId=' + ROOM_ID);
  assert.equal(fakeFetch.calls[0].options.headers['Last-Event-ID'], 'letzte-id');
});

// Bei einem leeren Raum (keine id) fehlt der Header ganz.
test('openStream: ohne lastEventId fehlt der Header', async function () {
  const fakeStream = createFakeStream();
  const fakeFetch = createFetch(fakeStream);
  fakeStream.close();
  await openStream({ roomId: ROOM_ID, lastEventId: null, onMessage: function () {}, fetchImpl: fakeFetch });
  assert.equal('Last-Event-ID' in fakeFetch.calls[0].options.headers, false);
});

// Die Nachrichten kommen in der Reihenfolge an, in der der Server sie schickt.
test('openStream: Nachrichten kommen in der Reihenfolge an', async function () {
  const fakeStream = createFakeStream();
  const fakeFetch = createFetch(fakeStream);
  const received = [];
  fakeStream.push(':connected\n\n');
  fakeStream.push(eventText('1', 'eins'));
  fakeStream.push(eventText('2', 'zwei') + eventText('3', 'drei'));
  fakeStream.close();
  await openStream({ roomId: ROOM_ID, onMessage: function (message) { received.push(message.content); }, fetchImpl: fakeFetch });
  assert.deepEqual(received, ['eins', 'zwei', 'drei']);
});

// Ungueltiges JSON (und JSON, das kein Objekt ist) wird uebersprungen, der Strom laeuft weiter.
test('openStream: ungueltiges JSON wird uebersprungen', async function () {
  const fakeStream = createFakeStream();
  const fakeFetch = createFetch(fakeStream);
  const received = [];
  fakeStream.push('id: x\ndata: {das ist kein json\n\n');
  fakeStream.push('id: y\ndata: 42\n\n');
  fakeStream.push('id: z\ndata: null\n\n');
  fakeStream.push(eventText('1', 'gueltig'));
  fakeStream.close();
  await openStream({ roomId: ROOM_ID, onMessage: function (message) { received.push(message.content); }, fetchImpl: fakeFetch });
  assert.deepEqual(received, ['gueltig']);
});

// Antwort 502 (chat-service nicht erreichbar) ergibt einen Fehler mit dem Statuscode.
test('openStream: Antwort 502 ergibt einen Fehler mit status', async function () {
  const fakeFetch = async function () {
    return { status: 502 };
  };
  await assert.rejects(
    openStream({ roomId: ROOM_ID, onMessage: function () {}, fetchImpl: fakeFetch }),
    function (error) {
      assert.equal(error.status, 502);
      return true;
    }
  );
});

// Ein Netzwerkfehler beim Verbinden kommt als Fehler an.
test('openStream: Netzwerkfehler wird weitergegeben', async function () {
  const fakeFetch = async function () {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(openStream({ roomId: ROOM_ID, onMessage: function () {}, fetchImpl: fakeFetch }), TypeError);
});

// Ein Abbruch ueber das AbortSignal beendet das Lesen mit einem AbortError.
test('openStream: Abbruch ueber AbortSignal beendet das Lesen', async function () {
  const controller = new AbortController();
  const fakeFetch = async function (url, options) {
    const fakeStream = createFakeStream(options);
    return fakeStream.response;
  };
  const running = openStream({ roomId: ROOM_ID, signal: controller.signal, onMessage: function () {}, fetchImpl: fakeFetch });
  controller.abort();
  await assert.rejects(running, function (error) {
    assert.equal(error.name, 'AbortError');
    return true;
  });
});

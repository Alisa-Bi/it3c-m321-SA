// Tests fuer den Raumwechsel (S4) und joinRoom (public/js/connection.js, benutzt von public/js/main.js).
// Der Server wird durch eine falsche fetch-Funktion ersetzt, die je Raum Verlauf und Strom liefert.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { startApp } from '../public/js/main.js';
import { joinRoom } from '../public/js/connection.js';
import { MessageStore } from '../public/js/message-store.js';
import { createFakeStream, jsonResponse } from './fake-server.js';

const ROOM_A = '00000000-0000-4000-8000-00000000000a';
const ROOM_B = '00000000-0000-4000-8000-00000000000b';
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');

// Baut eine Nachricht des Servers in dem angegebenen Raum.
function makeMessage(id, roomId, content, sentAt) {
  return { id: id, roomId: roomId, senderId: 'bernd-id', senderName: 'Bernd', content: content, sentAt: sentAt };
}

// Baut den Ereignistext einer Nachricht.
function eventText(message) {
  return 'id: ' + message.id + '\ndata: ' + JSON.stringify(message) + '\n\n';
}

// Ein Server-Ersatz mit je einem Verlauf pro Raum. Er merkt sich alle Aufrufe. Mit "ignoreAbort" beachten die
// Strome das Abbruch-Signal nicht: So laesst sich eine "verspaetete" Nachricht nachstellen, die schon unterwegs
// war, als die Seite den Raum gewechselt hat.
function createServer(histories, ignoreAbort) {
  const server = { historyUrls: [], streamCalls: [], streams: {} };
  server.fetchImpl = async function (url, options) {
    if (url.startsWith('/api/stream')) {
      const roomId = new URL(url, 'http://localhost').searchParams.get('roomId');
      const optionsForStream = ignoreAbort ? undefined : options;
      const fakeStream = createFakeStream(optionsForStream);
      server.streamCalls.push({ roomId: roomId, options: options });
      server.streams[roomId] = fakeStream;
      return fakeStream.response;
    }
    server.historyUrls.push(url);
    const roomId = new URL(url, 'http://localhost').searchParams.get('roomId');
    return jsonResponse(200, histories[roomId]);
  };
  return server;
}

// Oeffnet die Seite, tritt dem Raum bei und wartet, bis der Verlauf da ist.
async function joinRoomInPage(server, roomId, storage) {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const usedStorage = storage === undefined ? dom.window.sessionStorage : storage;
  const handle = startApp(doc, usedStorage, server.fetchImpl);
  if (storage === undefined) {
    doc.getElementById('name-input').value = 'Carla';
    doc.getElementById('room-select').value = roomId;
    doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  }
  await handle.waitForLoad();
  return { dom: dom, doc: doc, handle: handle, storage: usedStorage };
}

// Waehlt in der Kopfzeile einen anderen Raum und wartet, bis dessen Verlauf da ist.
async function switchRoom(page, roomId) {
  const roomSwitch = page.doc.getElementById('room-switch');
  roomSwitch.value = roomId;
  roomSwitch.dispatchEvent(new page.dom.window.Event('change', { bubbles: true }));
  await page.handle.waitForLoad();
}

// Gibt den Text aller angezeigten Nachrichten zurueck.
function shownTexts(page) {
  const elements = page.doc.querySelectorAll('#message-list .message-text');
  const texts = [];
  for (let i = 0; i < elements.length; i++) {
    texts.push(elements[i].textContent);
  }
  return texts;
}

// Gibt dem Seitencode einen Moment Zeit, eingespeiste Ereignisse zu verarbeiten.
async function letEventsArrive() {
  await new Promise(function (resolve) {
    setTimeout(resolve, 20);
  });
}

// Zwei Raeume mit je einer eigenen Nachricht im Verlauf.
function twoRoomHistories() {
  const histories = {};
  histories[ROOM_A] = [makeMessage('a-1', ROOM_A, 'alt in A', 1766090000)];
  histories[ROOM_B] = [makeMessage('b-1', ROOM_B, 'alt in B', 1766090000)];
  return histories;
}

// S4: Nach dem Wechsel von A nach B zeigt die Seite den Verlauf von B und nichts aus A.
test('Raumwechsel: zeigt den Verlauf des neuen Raums und nichts aus dem alten', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  assert.deepEqual(shownTexts(page), ['alt in A']);

  await switchRoom(page, ROOM_B);

  assert.deepEqual(shownTexts(page), ['alt in B']);
  assert.equal(page.doc.getElementById('chat-room-name').textContent, 'Raum B');
  assert.equal(page.doc.getElementById('room-switch').value, ROOM_B);
});

// Der Verlauf von B wird mit der Id von B geholt, und es gibt keinen Neuladen der Seite (derselbe Speicher, dasselbe Dokument).
test('Raumwechsel: Verlauf von B wird mit der Id von B geholt', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  await switchRoom(page, ROOM_B);
  assert.equal(server.historyUrls.length, 2);
  assert.equal(server.historyUrls[1], '/api/messages?roomId=' + ROOM_B + '&limit=50');
});

// Der Strom von A wird abgebrochen, der Strom von B mit der neuesten id von B geoeffnet.
test('Raumwechsel: Strom von A wird abgebrochen, Strom von B geoeffnet', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  const signalOfA = server.streamCalls[0].options.signal;
  assert.equal(signalOfA.aborted, false);

  await switchRoom(page, ROOM_B);

  assert.equal(signalOfA.aborted, true);
  assert.equal(server.streamCalls.length, 2);
  assert.equal(server.streamCalls[1].roomId, ROOM_B);
  assert.equal(server.streamCalls[1].options.headers['Last-Event-ID'], 'b-1');
});

// S4: Eine verspaetete Nachricht aus dem Strom von A (sie war schon unterwegs) landet NICHT in der Liste von B.
test('Raumwechsel: verspaetete Nachricht aus dem alten Strom landet nicht im neuen Raum', async function () {
  const server = createServer(twoRoomHistories(), true);
  const page = await joinRoomInPage(server, ROOM_A);
  const streamOfA = server.streams[ROOM_A];

  await switchRoom(page, ROOM_B);
  streamOfA.push(eventText(makeMessage('a-2', ROOM_A, 'verspaetet aus A', 1766090005)));
  await letEventsArrive();

  assert.deepEqual(shownTexts(page), ['alt in B']);
});

// Auch eine Nachricht mit der Id eines anderen Raums (Fehler des Servers) wird nicht angezeigt.
test('Raumwechsel: Nachricht mit fremder roomId im Strom wird ignoriert', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  await switchRoom(page, ROOM_B);
  server.streams[ROOM_B].push(eventText(makeMessage('a-9', ROOM_A, 'falscher Raum', 1766090009)));
  await letEventsArrive();
  assert.deepEqual(shownTexts(page), ['alt in B']);
});

// Nach dem Wechsel kommt eine neue Nachricht in B live an.
test('Raumwechsel: nach dem Wechsel erscheinen neue Nachrichten des neuen Raums live', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  await switchRoom(page, ROOM_B);
  server.streams[ROOM_B].push(eventText(makeMessage('b-2', ROOM_B, 'neu in B', 1766090010)));
  await letEventsArrive();
  assert.deepEqual(shownTexts(page), ['alt in B', 'neu in B']);
});

// Der Wechsel zurueck nach A zeigt wieder A, und B hat keine Spuren hinterlassen.
test('Raumwechsel: A nach B und zurueck nach A zeigt wieder nur A', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  await switchRoom(page, ROOM_B);
  await switchRoom(page, ROOM_A);
  assert.deepEqual(shownTexts(page), ['alt in A']);
  assert.equal(server.streamCalls.length, 3);
});

// Der neue Raum wird gespeichert: Nach einem Neuladen (gleicher Speicher, neue Seite) ist man im Raum B.
test('Raumwechsel: der gewaehlte Raum bleibt nach dem Neuladen erhalten', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  await switchRoom(page, ROOM_B);

  const reloaded = await joinRoomInPage(server, ROOM_B, page.storage);

  assert.equal(reloaded.doc.getElementById('chat-room-name').textContent, 'Raum B');
  assert.deepEqual(shownTexts(reloaded), ['alt in B']);
});

// Die senderId bleibt beim Wechsel gleich, sonst wuerden eigene Nachrichten nicht mehr als eigene erkannt.
test('Raumwechsel: die senderId bleibt gleich', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  const senderIdBefore = page.storage.getItem('chat.senderId');
  await switchRoom(page, ROOM_B);
  assert.equal(page.storage.getItem('chat.senderId'), senderIdBefore);
  assert.equal(page.storage.getItem('chat.roomId'), ROOM_B);
});

// Wird derselbe Raum nochmals gewaehlt, passiert nichts (kein neuer Strom).
test('Raumwechsel: derselbe Raum nochmals ergibt keine neue Verbindung', async function () {
  const server = createServer(twoRoomHistories(), false);
  const page = await joinRoomInPage(server, ROOM_A);
  const roomSwitch = page.doc.getElementById('room-switch');
  roomSwitch.dispatchEvent(new page.dom.window.Event('change', { bubbles: true }));
  assert.equal(server.streamCalls.length, 1);
});

// joinRoom allein: leave() bricht Verlauf und Strom ab, und spaetere Nachrichten erreichen den Speicher nicht.
test('joinRoom: nach leave() erreichen spaete Nachrichten den Speicher nicht', async function () {
  const server = createServer(twoRoomHistories(), true);
  const store = new MessageStore();
  const handle = joinRoom({
    roomId: ROOM_A,
    store: store,
    fetchImpl: server.fetchImpl,
    onUpdate: function () {},
    onNotice: function () {},
  });
  await handle.loaded;
  assert.equal(store.getAll().length, 1);

  handle.leave();
  server.streams[ROOM_A].push(eventText(makeMessage('a-2', ROOM_A, 'spaet', 1766090005)));
  await letEventsArrive();

  assert.equal(store.getAll().length, 1);
});

// joinRoom: Verlaesst man den Raum, bevor der Verlauf ankommt, wird der Verlauf nicht mehr angezeigt und kein Strom geoeffnet.
test('joinRoom: leave() vor der Antwort des Verlaufs verwirft die Antwort', async function () {
  let answerHistory;
  const streamCalls = [];
  const slowFetch = function (url) {
    if (url.startsWith('/api/stream')) {
      streamCalls.push(url);
      return Promise.resolve(createFakeStream().response);
    }
    return new Promise(function (resolve) {
      answerHistory = resolve;
    });
  };
  const store = new MessageStore();
  const handle = joinRoom({ roomId: ROOM_A, store: store, fetchImpl: slowFetch, onUpdate: function () {}, onNotice: function () {} });

  handle.leave();
  answerHistory(jsonResponse(200, [makeMessage('a-1', ROOM_A, 'zu spaet', 1766090000)]));
  await handle.loaded;

  assert.equal(store.getAll().length, 0);
  assert.equal(streamCalls.length, 0);
});

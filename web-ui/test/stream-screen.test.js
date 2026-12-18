// Tests fuer das Zusammenspiel von Verlauf, Strom und Anzeige (public/js/main.js): Nachrichten erscheinen live,
// genau einmal, als eigene oder fremde, und der Strom endet beim Verlassen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { startApp } from '../public/js/main.js';
import { createFakeStream, jsonResponse, parkedSleep } from './fake-server.js';

const ROOM_A = '00000000-0000-4000-8000-00000000000a';
const ROOM_B = '00000000-0000-4000-8000-00000000000b';
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');

// Baut eine Nachricht des Servers.
function makeMessage(id, senderId, senderName, content, sentAt, roomId) {
  const usedRoomId = roomId === undefined ? ROOM_A : roomId;
  return { id: id, roomId: usedRoomId, senderId: senderId, senderName: senderName, content: content, sentAt: sentAt };
}

// Baut den Ereignistext einer Nachricht.
function eventText(message) {
  return 'id: ' + message.id + '\ndata: ' + JSON.stringify(message) + '\n\n';
}

// Ein Server-Ersatz mit Verlauf und einem Strom, in den der Test Ereignisse einspeist. Er merkt sich die
// Optionen des Strom-Aufrufs (Header, Signal).
function createServer(history) {
  const server = { streamCalls: [], stream: null };
  server.fetchImpl = async function (url, options) {
    if (url.startsWith('/api/stream')) {
      server.streamCalls.push({ url: url, options: options });
      server.stream = createFakeStream(options);
      return server.stream.response;
    }
    return jsonResponse(200, history);
  };
  return server;
}

// Oeffnet die Seite, tritt dem Raum bei und wartet, bis der Verlauf da und der Strom geoeffnet ist.
async function joinRoom(server, roomId) {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, server.fetchImpl, { sleepImpl: parkedSleep });
  doc.getElementById('name-input').value = 'Anna';
  doc.getElementById('room-select').value = roomId;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForLoad();
  return { dom: dom, doc: doc, handle: handle, storage: dom.window.sessionStorage };
}

// Gibt den Text aller angezeigten Nachrichten in der Reihenfolge der Liste zurueck.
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

// Nach dem Verlauf wird der Strom mit der id der neuesten Nachricht als Last-Event-ID geoeffnet.
test('Strom: wird mit der id der neuesten Nachricht aus dem Verlauf geoeffnet', async function () {
  const history = [makeMessage('a-1', 'x', 'Bernd', 'alt', 1766090000), makeMessage('a-2', 'x', 'Bernd', 'neuer', 1766090001)];
  const server = createServer(history);
  await joinRoom(server, ROOM_A);
  assert.equal(server.streamCalls.length, 1);
  assert.equal(server.streamCalls[0].url, '/api/stream?roomId=' + ROOM_A);
  assert.equal(server.streamCalls[0].options.headers['Last-Event-ID'], 'a-2');
});

// Bei einem leeren Raum gibt es keine id: kein Header.
test('Strom: leerer Raum verbindet ohne Last-Event-ID', async function () {
  const server = createServer([]);
  await joinRoom(server, ROOM_A);
  assert.equal('Last-Event-ID' in server.streamCalls[0].options.headers, false);
});

// S3: Eine fremde Nachricht erscheint live (ohne Neuladen), links und gruen mit Namen.
test('Strom: fremde Nachricht erscheint live als "other"', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  server.stream.push(eventText(makeMessage('n-1', 'bernd-id', 'Bernd', 'Hallo Anna', 1766090000)));
  await letEventsArrive();
  const messages = page.doc.querySelectorAll('#message-list .chat-message');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].classList.contains('other'), true);
  assert.equal(messages[0].querySelector('.message-sender').textContent, 'Bernd');
});

// S3: Die eigene Nachricht kommt ueber den Strom zurueck und ist "own" mit dem Namen "Du".
test('Strom: eigene Nachricht erscheint ueber den Strom als "own" mit "Du"', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  const ownSenderId = page.storage.getItem('chat.senderId');
  server.stream.push(eventText(makeMessage('n-1', ownSenderId, 'Anna', 'von mir', 1766090000)));
  await letEventsArrive();
  const message = page.doc.querySelector('#message-list .chat-message');
  assert.equal(message.classList.contains('own'), true);
  assert.equal(message.querySelector('.message-sender').textContent, 'Du');
});

// S3: Genau einmal. Dieselbe Nachricht zweimal im Strom, oder schon im Verlauf, erscheint nur einmal.
test('Strom: dieselbe Nachricht erscheint nur einmal (Strom doppelt und schon im Verlauf)', async function () {
  const inHistory = makeMessage('h-1', 'x', 'Bernd', 'im Verlauf', 1766090000);
  const server = createServer([inHistory]);
  const page = await joinRoom(server, ROOM_A);
  const live = makeMessage('n-1', 'x', 'Bernd', 'live', 1766090001);
  server.stream.push(eventText(inHistory));
  server.stream.push(eventText(live));
  server.stream.push(eventText(live));
  await letEventsArrive();
  assert.deepEqual(shownTexts(page), ['im Verlauf', 'live']);
});

// S3: Sechs Nachrichten (je drei von zwei Personen) erscheinen in der richtigen Reihenfolge.
test('Strom: mehrere Nachrichten erscheinen in der Reihenfolge der Zeit', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  for (let i = 1; i <= 6; i++) {
    const senderId = i % 2 === 0 ? 'bernd-id' : 'anna-id';
    server.stream.push(eventText(makeMessage('n-' + i, senderId, 'Person', 'Nachricht ' + i, 1766090000 + i)));
  }
  await letEventsArrive();
  assert.deepEqual(shownTexts(page), ['Nachricht 1', 'Nachricht 2', 'Nachricht 3', 'Nachricht 4', 'Nachricht 5', 'Nachricht 6']);
});

// S6 ueber den Strom: Fremder Text mit HTML bleibt Text.
test('Strom: HTML in einer Nachricht aus dem Strom bleibt Text (S6)', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  const attack = '<img src=x onerror=alert(1)>';
  server.stream.push(eventText(makeMessage('n-1', 'mallory-id', 'Mallory', attack, 1766090000)));
  await letEventsArrive();
  assert.equal(page.doc.querySelectorAll('.message-text img').length, 0);
  assert.deepEqual(shownTexts(page), [attack]);
});

// Eine Nachricht aus einem anderen Raum wird nicht angezeigt.
test('Strom: Nachricht eines anderen Raums wird ignoriert', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  server.stream.push(eventText(makeMessage('n-1', 'x', 'Bernd', 'aus Raum B', 1766090000, ROOM_B)));
  await letEventsArrive();
  assert.deepEqual(shownTexts(page), []);
});

// Ungueltiges JSON im Strom stoert nicht, die naechste gueltige Nachricht erscheint.
test('Strom: ungueltiges Ereignis wird uebersprungen, der Strom laeuft weiter', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  server.stream.push('id: kaputt\ndata: {nicht json\n\n');
  server.stream.push(eventText(makeMessage('n-1', 'x', 'Bernd', 'danach', 1766090000)));
  await letEventsArrive();
  assert.deepEqual(shownTexts(page), ['danach']);
});

// Beim Verlassen wird der Strom abgebrochen (Signal ausgeloest), und spaete Ereignisse zeigen nichts.
test('Strom: "Verlassen" bricht den Strom ab', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  const signal = server.streamCalls[0].options.signal;
  assert.equal(signal.aborted, false);
  page.doc.getElementById('leave-button').click();
  assert.equal(signal.aborted, true);
  await page.handle.waitForStream();
  assert.equal(page.doc.getElementById('chat-notice').textContent, '');
});

// Bricht der Strom ohne Absicht ab (Server schliesst), erscheint der Hinweis zur Neuverbindung.
test('Strom: Verbindungsabbruch zeigt den Hinweis zur Neuverbindung', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  server.stream.close();
  await letEventsArrive();
  assert.equal(page.doc.getElementById('chat-notice').textContent, 'Verbindung getrennt, verbinde neu ...');
});

// Eine Antwort 502 beim Oeffnen des Stroms zeigt ebenfalls den Hinweis.
test('Strom: Antwort 502 beim Oeffnen zeigt den Hinweis zur Neuverbindung', async function () {
  const fetchImpl = async function (url) {
    if (url.startsWith('/api/stream')) {
      return { status: 502 };
    }
    return jsonResponse(200, []);
  };
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, fetchImpl, { sleepImpl: parkedSleep });
  doc.getElementById('name-input').value = 'Anna';
  doc.getElementById('room-select').value = ROOM_A;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForLoad();
  await letEventsArrive();
  assert.equal(doc.getElementById('chat-notice').textContent, 'Verbindung getrennt, verbinde neu ...');
});

// Scrollen: Steht die Liste unten, scrollt sie bei einer neuen Nachricht mit. Hat die Person nach oben
// gescrollt (mehr als 80 Pixel Abstand), bleibt die Position. jsdom kennt kein Layout, deshalb werden die
// Masse der Liste von Hand gesetzt.
test('Scrollen: bleibt stehen, wenn die Person nach oben gescrollt hat', async function () {
  const server = createServer([]);
  const page = await joinRoom(server, ROOM_A);
  const list = page.doc.getElementById('message-list');
  Object.defineProperty(list, 'scrollHeight', { value: 1000, configurable: true });
  Object.defineProperty(list, 'clientHeight', { value: 300, configurable: true });

  list.scrollTop = 100;
  server.stream.push(eventText(makeMessage('n-1', 'x', 'Bernd', 'eins', 1766090000)));
  await letEventsArrive();
  assert.equal(list.scrollTop, 100);

  list.scrollTop = 650;
  server.stream.push(eventText(makeMessage('n-2', 'x', 'Bernd', 'zwei', 1766090001)));
  await letEventsArrive();
  assert.equal(list.scrollTop, 1000);
});

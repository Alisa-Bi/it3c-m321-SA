// Tests fuer die kleinen Schmuck-Funktionen der Seite: der Hinweis in einem leeren Raum und das sanfte Einblenden
// neuer Nachrichten (public/js/main.js und style.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { startApp } from '../public/js/main.js';
import { createFakeStream, jsonResponse, parkedSleep } from './fake-server.js';

const ROOM_A = '00000000-0000-4000-8000-00000000000a';
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');
const styleCss = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');

// Baut eine Nachricht des Servers.
function makeMessage(id, content, sentAt) {
  return { id: id, roomId: ROOM_A, senderId: 'x', senderName: 'Bernd', content: content, sentAt: sentAt };
}

// Oeffnet die Seite mit dem angegebenen Verlauf, tritt Raum A bei und gibt Seite und Strom zurueck.
async function joinWithHistory(history) {
  const server = { stream: null };
  const fetchImpl = async function (url, options) {
    if (url.startsWith('/api/stream')) {
      server.stream = createFakeStream(options);
      return server.stream.response;
    }
    return jsonResponse(200, history);
  };
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, fetchImpl, { sleepImpl: parkedSleep });
  doc.getElementById('name-input').value = 'Anna';
  doc.getElementById('room-select').value = ROOM_A;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForLoad();
  return { doc: doc, server: server };
}

// Gibt dem Seitencode einen Moment Zeit, eingespeiste Ereignisse zu verarbeiten.
async function letEventsArrive() {
  await new Promise(function (resolve) {
    setTimeout(resolve, 20);
  });
}

// In einem leeren Raum steht der Hinweis da.
test('Hinweis: ein leerer Raum zeigt "Noch keiner da"', async function () {
  const page = await joinWithHistory([]);
  assert.equal(page.doc.getElementById('empty-hint').hidden, false);
});

// Mit einer Nachricht im Verlauf ist der Hinweis weg.
test('Hinweis: ein Raum mit Nachrichten zeigt ihn nicht', async function () {
  const page = await joinWithHistory([makeMessage('m1', 'hallo', 1766090000)]);
  assert.equal(page.doc.getElementById('empty-hint').hidden, true);
});

// Kommt die erste Nachricht live, verschwindet der Hinweis.
test('Hinweis: verschwindet, sobald die erste Nachricht kommt', async function () {
  const page = await joinWithHistory([]);
  const message = makeMessage('m1', 'hallo', 1766090000);
  page.server.stream.push('id: m1\ndata: ' + JSON.stringify(message) + '\n\n');
  await letEventsArrive();
  assert.equal(page.doc.getElementById('empty-hint').hidden, true);
});

// Nachrichten aus dem Verlauf blenden nicht ein, eine neue live eintreffende schon.
test('Einblenden: nur neue Nachrichten bekommen die Klasse chat-message-new', async function () {
  const page = await joinWithHistory([makeMessage('m1', 'alt', 1766090000)]);
  const message = makeMessage('m2', 'neu', 1766090001);
  page.server.stream.push('id: m2\ndata: ' + JSON.stringify(message) + '\n\n');
  await letEventsArrive();

  const oldElement = page.doc.querySelector('[data-message-id="m1"]');
  const newElement = page.doc.querySelector('[data-message-id="m2"]');
  assert.equal(oldElement.classList.contains('chat-message-new'), false);
  assert.equal(newElement.classList.contains('chat-message-new'), true);
});

// Eine zweite neue Nachricht laesst die erste nicht noch einmal einblenden: Die Klasse steht nur an der neuesten.
test('Einblenden: eine frueher eingeblendete Nachricht blendet nicht erneut ein', async function () {
  const page = await joinWithHistory([]);
  page.server.stream.push('id: m1\ndata: ' + JSON.stringify(makeMessage('m1', 'eins', 1766090000)) + '\n\n');
  await letEventsArrive();
  page.server.stream.push('id: m2\ndata: ' + JSON.stringify(makeMessage('m2', 'zwei', 1766090001)) + '\n\n');
  await letEventsArrive();

  assert.equal(page.doc.querySelector('[data-message-id="m1"]').classList.contains('chat-message-new'), false);
  assert.equal(page.doc.querySelector('[data-message-id="m2"]').classList.contains('chat-message-new'), true);
});

// Das Stylesheet kennt die Animation und schaltet sie bei "weniger Bewegung" aus.
test('Einblenden: style.css hat die Animation und die Ausnahme fuer weniger Bewegung', function () {
  assert.equal(styleCss.includes('@keyframes message-in'), true);
  assert.equal(styleCss.includes('prefers-reduced-motion: reduce'), true);
});

// Das Stylesheet hat die Dekoration (Seifenblasen und Huegel), das Glas der Karten und die blaue Rollleiste.
test('Aero: style.css hat Hintergrund-Dekoration, Glas und Rollleiste', function () {
  assert.equal(styleCss.includes('body::before'), true);
  assert.equal(styleCss.includes('body::after'), true);
  assert.equal(styleCss.includes('backdrop-filter: blur'), true);
  assert.equal(styleCss.includes('::-webkit-scrollbar-thumb'), true);
  assert.equal(styleCss.includes('scrollbar-color'), true);
});

// Die Ueberschrift der Anmeldeseite und der Tab-Titel tragen den Namen der App.
test('Name: Tab-Titel und Ueberschrift heissen Schawarma Farm', function () {
  const dom = new JSDOM(indexHtml);
  assert.equal(dom.window.document.title, 'Schawarma Farm');
  assert.equal(dom.window.document.querySelector('#login-screen h1').textContent, 'Schawarma Farm');
});

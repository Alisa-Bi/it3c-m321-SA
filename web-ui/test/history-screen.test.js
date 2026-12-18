// Tests fuer das Anzeigen des Verlaufs nach dem Beitreten (public/js/main.js zusammen mit api.js und
// render.js). Der Server wird durch eine eigene fetch-Funktion ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { startApp } from '../public/js/main.js';
import { withIdleStream } from './fake-server.js';

const ROOM_A = '00000000-0000-4000-8000-00000000000a';
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');

// Baut eine Antwort wie fetch sie liefert: Statuscode und JSON-Inhalt.
function makeResponse(status, body) {
  return {
    status: status,
    json: async function () {
      return body;
    },
  };
}

// Baut eine Test-Nachricht des Servers (sentAt als Zahl).
function makeMessage(id, senderId, senderName, content, sentAt) {
  return { id: id, roomId: ROOM_A, senderId: senderId, senderName: senderName, content: content, sentAt: sentAt };
}

// Oeffnet die Seite mit einer fetch-Funktion, merkt sich die aufgerufenen Adressen und tritt Raum A bei.
async function joinRoomA(fetchImpl) {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, withIdleStream(fetchImpl));

  doc.getElementById('name-input').value = 'Anna';
  doc.getElementById('room-select').value = ROOM_A;
  const submitEvent = new dom.window.Event('submit', { cancelable: true, bubbles: true });
  doc.getElementById('login-form').dispatchEvent(submitEvent);
  await handle.waitForLoad();
  return { doc: doc, dom: dom };
}

// S2: Der Verlauf erscheint mit der aeltesten Nachricht oben, jede mit Absender und Uhrzeit.
test('Verlauf: Nachrichten erscheinen, aelteste oben, mit Absender und Uhrzeit', async function () {
  const requestedUrls = [];
  const fetchImpl = async function (url) {
    requestedUrls.push(url);
    const history = [
      makeMessage('1', 'bernd-id', 'Bernd', 'erste', 1766090000.1),
      makeMessage('2', 'carla-id', 'Carla', 'zweite', 1766090060.2),
      makeMessage('3', 'bernd-id', 'Bernd', 'dritte', 1766090120.3),
    ];
    return makeResponse(200, history);
  };

  const page = await joinRoomA(fetchImpl);

  assert.equal(requestedUrls.length, 1);
  assert.equal(requestedUrls[0], '/api/messages?roomId=' + ROOM_A + '&limit=50');
  const messages = page.doc.querySelectorAll('#message-list .chat-message');
  assert.equal(messages.length, 3);
  assert.equal(messages[0].querySelector('.message-text').textContent, 'erste');
  assert.equal(messages[2].querySelector('.message-text').textContent, 'dritte');
  assert.equal(messages[1].querySelector('.message-sender').textContent, 'Carla');
  assert.match(messages[1].querySelector('.message-time').textContent, /^\d{2}:\d{2}$/);
  assert.equal(page.doc.getElementById('chat-notice').textContent, '');
});

// S6 im ganzen Ablauf: Eine Nachricht mit HTML im Verlauf erzeugt kein Element und steht als Text da.
test('Verlauf: HTML in einer Nachricht aus dem Verlauf bleibt Text (S6)', async function () {
  const attack = '<img src=x onerror=alert(1)>';
  const fetchImpl = async function () {
    return makeResponse(200, [makeMessage('1', 'mallory-id', 'Mallory', attack, 1766090000)]);
  };

  const page = await joinRoomA(fetchImpl);

  assert.equal(page.doc.querySelectorAll('.message-text img').length, 0);
  assert.equal(page.doc.querySelector('#message-list .message-text').textContent, attack);
});

// Die eigene Nachricht im Verlauf wird als eigene erkannt: Die senderId steht im sessionStorage.
test('Verlauf: eigene Nachrichten (gleiche senderId) bekommen die Klasse own', async function () {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const storage = dom.window.sessionStorage;
  storage.setItem('chat.name', 'Anna');
  storage.setItem('chat.roomId', ROOM_A);
  storage.setItem('chat.senderId', 'meine-sender-id');
  const fetchImpl = async function () {
    return makeResponse(200, [
      makeMessage('1', 'meine-sender-id', 'Anna', 'von mir', 1766090000),
      makeMessage('2', 'andere-id', 'Anna', 'von jemand anderem mit gleichem Namen', 1766090001),
    ]);
  };

  const handle = startApp(doc, storage, withIdleStream(fetchImpl));
  await handle.waitForLoad();

  const messages = doc.querySelectorAll('#message-list .chat-message');
  assert.equal(messages[0].classList.contains('own'), true);
  assert.equal(messages[1].classList.contains('other'), true);
});

// Ein leerer Raum zeigt eine leere Liste ohne Fehlermeldung.
test('Verlauf: leerer Raum zeigt keine Nachrichten und keinen Fehler', async function () {
  const fetchImpl = async function () {
    return makeResponse(200, []);
  };
  const page = await joinRoomA(fetchImpl);
  assert.equal(page.doc.querySelectorAll('#message-list .chat-message').length, 0);
  assert.equal(page.doc.getElementById('chat-notice').textContent, '');
});

// Antwortet der Server mit einem Fehler (zum Beispiel 503), erscheint eine verstaendliche Meldung.
test('Verlauf: Serverfehler zeigt eine Meldung in der Seite', async function () {
  const fetchImpl = async function () {
    return makeResponse(503, null);
  };
  const page = await joinRoomA(fetchImpl);
  const notice = page.doc.getElementById('chat-notice').textContent;
  assert.match(notice, /Verlauf konnte nicht geladen werden/);
  assert.match(notice, /503/);
});

// Ist der Server gar nicht erreichbar (fetch wirft), erscheint ebenfalls eine verstaendliche Meldung.
test('Verlauf: Netzwerkfehler zeigt eine Meldung in der Seite', async function () {
  const fetchImpl = async function () {
    throw new TypeError('Failed to fetch');
  };
  const page = await joinRoomA(fetchImpl);
  assert.match(page.doc.getElementById('chat-notice').textContent, /keine Verbindung/);
});

// Verlaesst man den Raum, bevor die Antwort ankommt, wird die alte Antwort verworfen.
test('Verlauf: eine zu spaet eintreffende Antwort nach "Verlassen" wird verworfen', async function () {
  let answerLater;
  const slowFetch = function () {
    return new Promise(function (resolve) {
      answerLater = resolve;
    });
  };
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, withIdleStream(slowFetch));
  doc.getElementById('name-input').value = 'Anna';
  doc.getElementById('room-select').value = ROOM_A;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));

  doc.getElementById('leave-button').click();
  answerLater(makeResponse(200, [makeMessage('1', 'x', 'Bernd', 'zu spaet', 1766090000)]));
  await handle.waitForLoad();

  assert.equal(doc.querySelectorAll('#message-list .chat-message').length, 0);
  assert.equal(doc.getElementById('login-screen').hidden, false);
});

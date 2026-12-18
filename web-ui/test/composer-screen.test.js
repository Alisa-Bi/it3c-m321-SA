// Tests fuer die Eingabezeile im Chat-Bildschirm (public/index.html und public/js/main.js): Enter und
// Shift+Enter, der Knopf "Senden" und dass eine gesendete Nachricht nicht vorab in der Liste erscheint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { startApp } from '../public/js/main.js';
import { withIdleStream } from './fake-server.js';

const ROOM_A = '00000000-0000-4000-8000-00000000000a';
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');

// Ein Server-Ersatz: Der Verlauf ist leer, Senden wird angenommen. Alle POST-Aufrufe werden gemerkt.
function createServer() {
  const posts = [];
  const fakeFetch = async function (url, options) {
    if (options !== undefined && options.method === 'POST') {
      posts.push(JSON.parse(options.body));
      return { status: 202 };
    }
    return { status: 200, json: async function () { return []; } };
  };
  return { fakeFetch: fakeFetch, posts: posts };
}

// Oeffnet die Seite, tritt Raum A bei und wartet auf den Verlauf.
async function joinRoomA(fetchImpl) {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, withIdleStream(fetchImpl));
  doc.getElementById('name-input').value = 'Anna';
  doc.getElementById('room-select').value = ROOM_A;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForLoad();
  return { dom: dom, doc: doc, handle: handle };
}

// Tippt Text ins Feld und meldet das der Seite (wie es der Browser bei Eingaben tut).
function typeText(page, text) {
  const input = page.doc.getElementById('message-input');
  input.value = text;
  input.dispatchEvent(new page.dom.window.Event('input', { bubbles: true }));
}

// Drueckt eine Taste im Eingabefeld und gibt das Ereignis zurueck (um defaultPrevented zu pruefen).
function pressKey(page, key, shiftKey) {
  const input = page.doc.getElementById('message-input');
  const event = new page.dom.window.KeyboardEvent('keydown', { key: key, shiftKey: shiftKey, bubbles: true, cancelable: true });
  input.dispatchEvent(event);
  return event;
}

// Am Anfang ist "Senden" ausgegraut, nach dem Tippen aktiv, nach dem Loeschen wieder ausgegraut.
test('Eingabe: Knopf "Senden" folgt dem Inhalt des Feldes', async function () {
  const server = createServer();
  const page = await joinRoomA(server.fakeFetch);
  const button = page.doc.getElementById('send-button');
  assert.equal(button.disabled, true);
  typeText(page, 'hallo');
  assert.equal(button.disabled, false);
  typeText(page, '   ');
  assert.equal(button.disabled, true);
});

// Enter sendet die Nachricht, leert das Feld, und die Nachricht erscheint NICHT sofort in der Liste.
test('Eingabe: Enter sendet, leert das Feld und fuegt nichts vorab in die Liste ein', async function () {
  const server = createServer();
  const page = await joinRoomA(server.fakeFetch);
  typeText(page, 'Hallo Bernd');

  const event = pressKey(page, 'Enter', false);
  await page.handle.waitForSend();

  assert.equal(event.defaultPrevented, true);
  assert.equal(server.posts.length, 1);
  assert.equal(server.posts[0].content, 'Hallo Bernd');
  assert.equal(server.posts[0].senderName, 'Anna');
  assert.equal(server.posts[0].roomId, ROOM_A);
  assert.equal(page.doc.getElementById('message-input').value, '');
  assert.equal(page.doc.querySelectorAll('#message-list .chat-message').length, 0);
});

// Shift+Enter sendet nicht und laesst die neue Zeile zu (das Ereignis wird nicht abgebrochen).
test('Eingabe: Shift+Enter sendet nicht', async function () {
  const server = createServer();
  const page = await joinRoomA(server.fakeFetch);
  typeText(page, 'erste Zeile');

  const event = pressKey(page, 'Enter', true);
  await page.handle.waitForSend();

  assert.equal(event.defaultPrevented, false);
  assert.equal(server.posts.length, 0);
});

// S6: Enter bei leerem Feld tut nichts, es geht kein Aufruf raus.
test('Eingabe: Enter bei leerem Feld sendet nichts', async function () {
  const server = createServer();
  const page = await joinRoomA(server.fakeFetch);
  pressKey(page, 'Enter', false);
  await page.handle.waitForSend();
  assert.equal(server.posts.length, 0);
});

// Ein Klick auf "Senden" (Absenden des Formulars) sendet ebenfalls.
test('Eingabe: Absenden des Formulars sendet', async function () {
  const server = createServer();
  const page = await joinRoomA(server.fakeFetch);
  typeText(page, 'per Knopf');
  page.doc.getElementById('composer-form').dispatchEvent(new page.dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await page.handle.waitForSend();
  assert.equal(server.posts.length, 1);
});

// S7 im ganzen Ablauf: Fehler beim Senden zeigt die Meldung, der Text bleibt; beim Weitertippen verschwindet sie.
test('Eingabe: Fehler zeigt Meldung, Text bleibt, Meldung verschwindet beim Weitertippen', async function () {
  const failingFetch = async function (url, options) {
    if (options !== undefined && options.method === 'POST') {
      throw new TypeError('Failed to fetch');
    }
    return { status: 200, json: async function () { return []; } };
  };
  const page = await joinRoomA(failingFetch);
  typeText(page, 'wichtig');
  pressKey(page, 'Enter', false);
  await page.handle.waitForSend();

  assert.equal(page.doc.getElementById('message-input').value, 'wichtig');
  assert.match(page.doc.getElementById('send-error').textContent, /nicht erreichbar/);
  assert.equal(page.doc.getElementById('send-button').disabled, false);

  typeText(page, 'wichtig!');
  assert.equal(page.doc.getElementById('send-error').textContent, '');
});

// Ein zweites Enter waehrend eines laufenden Sendens verschickt nichts doppelt.
test('Eingabe: zweites Enter waehrend des Sendens verschickt nicht doppelt', async function () {
  let finishSending;
  const posts = [];
  const slowFetch = function (url, options) {
    if (options !== undefined && options.method === 'POST') {
      posts.push(options.body);
      return new Promise(function (resolve) {
        finishSending = function () { resolve({ status: 202 }); };
      });
    }
    return Promise.resolve({ status: 200, json: async function () { return []; } });
  };
  const page = await joinRoomA(slowFetch);
  typeText(page, 'einmal');
  pressKey(page, 'Enter', false);
  pressKey(page, 'Enter', false);
  finishSending();
  await page.handle.waitForSend();
  assert.equal(posts.length, 1);
});

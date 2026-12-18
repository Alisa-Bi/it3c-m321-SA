// Tests fuer den Bildschirm "Anmelden" (public/index.html und public/js/main.js). Die Seite wird in
// jsdom geladen, die Bedienung (tippen, klicken) wird nachgemacht.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { startApp } from '../public/js/main.js';
import { withIdleStream } from './fake-server.js';

const ROOM_B = '00000000-0000-4000-8000-00000000000b';

// Der Text von index.html, wie ihn der Browser bekommt.
const INDEX_HTML_PATH = new URL('../public/index.html', import.meta.url);
const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');

// Ein Server-Ersatz: Der Verlauf ist immer leer. Die Tests dieser Datei pruefen nur den Anmeldebildschirm.
async function fakeFetch() {
  return { status: 200, json: async function () { return []; } };
}

// Laedt die Seite in ein neues simuliertes Fenster. Mit "storage" kann ein Neuladen nachgemacht werden
// (derselbe sessionStorage, neue Seite). Ohne Angabe gibt es ein frisches Fenster.
function openPage(storage) {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const usedStorage = storage === undefined ? dom.window.sessionStorage : storage;
  const handle = startApp(doc, usedStorage, withIdleStream(fakeFetch));
  return { dom: dom, doc: doc, storage: usedStorage, handle: handle };
}

// Tippt einen Namen ein, waehlt einen Raum und schickt das Formular ab.
function join(page, name, roomId) {
  const nameInput = page.doc.getElementById('name-input');
  const roomSelect = page.doc.getElementById('room-select');
  const loginForm = page.doc.getElementById('login-form');
  nameInput.value = name;
  roomSelect.value = roomId;
  const submitEvent = new page.dom.window.Event('submit', { cancelable: true, bubbles: true });
  loginForm.dispatchEvent(submitEvent);
}

// Am Anfang ist nur der Anmeldebildschirm sichtbar, und die Raumauswahl enthaelt beide Raeume.
test('Anmelden: zu Beginn sichtbar, Raumauswahl gefuellt', function () {
  const page = openPage();
  assert.equal(page.doc.getElementById('login-screen').hidden, false);
  assert.equal(page.doc.getElementById('chat-screen').hidden, true);
  const options = page.doc.querySelectorAll('#room-select option');
  assert.equal(options.length, 2);
  assert.equal(options[0].textContent, 'Raum A');
  assert.equal(options[1].textContent, 'Raum B');
});

// Ohne Namen bleibt der Bildschirm stehen, eine Meldung erscheint, nichts wird gespeichert.
test('Anmelden: leerer Name zeigt Meldung und bleibt auf dem Bildschirm', function () {
  const page = openPage();
  join(page, '   ', ROOM_B);
  assert.equal(page.doc.getElementById('login-screen').hidden, false);
  assert.notEqual(page.doc.getElementById('login-message').textContent, '');
  assert.equal(page.storage.length, 0);
});

// Mit gueltigem Namen wechselt die Seite in den Chat und zeigt Raumname und eigenen Namen.
test('Anmelden: gueltiger Name fuehrt in den Chat', function () {
  const page = openPage();
  join(page, '  Anna  ', ROOM_B);
  assert.equal(page.doc.getElementById('login-screen').hidden, true);
  assert.equal(page.doc.getElementById('chat-screen').hidden, false);
  assert.equal(page.doc.getElementById('chat-room-name').textContent, 'Raum B');
  assert.equal(page.doc.getElementById('chat-user-name').textContent, 'Anna');
  assert.equal(page.doc.getElementById('login-message').textContent, '');
});

// Nach einem Neuladen (gleicher sessionStorage, neue Seite) ist man direkt wieder im Chat.
test('Anmelden: Neuladen fuehrt direkt wieder in den Chat desselben Raums', function () {
  const firstPage = openPage();
  join(firstPage, 'Anna', ROOM_B);
  const reloadedPage = openPage(firstPage.storage);
  assert.equal(reloadedPage.doc.getElementById('chat-screen').hidden, false);
  assert.equal(reloadedPage.doc.getElementById('chat-room-name').textContent, 'Raum B');
  assert.equal(reloadedPage.doc.getElementById('chat-user-name').textContent, 'Anna');
});

// "Verlassen" fuehrt zurueck zum Anmelden und loescht den Speicher.
test('Verlassen: zurueck zum Anmelden, Speicher leer', function () {
  const page = openPage();
  join(page, 'Anna', ROOM_B);
  page.doc.getElementById('leave-button').click();
  assert.equal(page.doc.getElementById('login-screen').hidden, false);
  assert.equal(page.doc.getElementById('chat-screen').hidden, true);
  assert.equal(page.storage.length, 0);
});

// Die Seite enthaelt keinen Inline-Code: kein <script> ohne src, kein style="...", kein onclick="..." und so weiter.
// Das ist die Voraussetzung dafuer, dass die Content-Security-Policy des gateway greift.
test('index.html: kein Inline-Skript, kein style-Attribut, keine on...-Attribute', function () {
  const page = openPage();
  const scripts = page.doc.querySelectorAll('script');
  for (let i = 0; i < scripts.length; i++) {
    assert.ok(scripts[i].getAttribute('src'), 'Skript ohne src gefunden');
    assert.equal(scripts[i].textContent.trim(), '');
  }
  const allElements = page.doc.querySelectorAll('*');
  for (let i = 0; i < allElements.length; i++) {
    const element = allElements[i];
    assert.equal(element.hasAttribute('style'), false, 'style-Attribut bei <' + element.tagName + '>');
    const attributeNames = element.getAttributeNames();
    for (let j = 0; j < attributeNames.length; j++) {
      assert.equal(attributeNames[j].startsWith('on'), false, attributeNames[j] + ' bei <' + element.tagName + '>');
    }
  }
});

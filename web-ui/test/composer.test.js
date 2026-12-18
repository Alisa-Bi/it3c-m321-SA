// Tests fuer das Senden (public/js/composer.js und sendMessage in public/js/api.js). Der Server wird
// durch eine falsche fetch-Funktion ersetzt, die jeden Aufruf mitschreibt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { validateContent, updateSendButton, submitMessage } from '../public/js/composer.js';

const IDENTITY = { name: 'Anna', roomId: '00000000-0000-4000-8000-00000000000a', senderId: 'sender-anna' };

// Baut Eingabefeld, Fehlerzeile und Knopf in einer simulierten Seite.
function createElements() {
  const dom = new JSDOM('<!DOCTYPE html><body><textarea id="in"></textarea><p id="err"></p><button id="btn">Senden</button></body>');
  const doc = dom.window.document;
  return { input: doc.getElementById('in'), error: doc.getElementById('err'), button: doc.getElementById('btn') };
}

// Eine falsche fetch-Funktion: antwortet mit dem Statuscode und merkt sich alle Aufrufe.
function createFakeFetch(status) {
  const calls = [];
  const fakeFetch = async function (url, options) {
    calls.push({ url: url, options: options });
    return { status: status };
  };
  fakeFetch.calls = calls;
  return fakeFetch;
}

// Leer und nur Leerzeichen sind nicht sendbar, und es gibt keine Meldung dazu.
test('validateContent: leer und nur Leerzeichen sind nicht sendbar', function () {
  assert.equal(validateContent('').sendable, false);
  assert.equal(validateContent('   \n  ').sendable, false);
  assert.equal(validateContent('   ').message, '');
});

// Ein normaler Text ist sendbar, Leerzeichen am Rand werden entfernt.
test('validateContent: normaler Text ist sendbar und wird getrimmt', function () {
  const result = validateContent('  Hallo  ');
  assert.equal(result.sendable, true);
  assert.equal(result.text, 'Hallo');
});

// Die Grenze liegt bei 4096 Bytes: 4096 gehen, 4097 nicht.
test('validateContent: 4096 Bytes gehen, 4097 Bytes nicht', function () {
  assert.equal(validateContent('a'.repeat(4096)).sendable, true);
  const tooLong = validateContent('a'.repeat(4097));
  assert.equal(tooLong.sendable, false);
  assert.match(tooLong.message, /zu lang/);
});

// Gezaehlt werden Bytes, nicht Zeichen: Ein Umlaut braucht zwei Bytes.
test('validateContent: Umlaute zaehlen zwei Bytes', function () {
  const twoThousandUmlauts = 'ä'.repeat(2048);
  const oneMore = 'ä'.repeat(2049);
  assert.equal(validateContent(twoThousandUmlauts).sendable, true);
  assert.equal(validateContent(oneMore).sendable, false);
});

// 2000 Zeichen ohne Leerzeichen sind erlaubt (Szenario S6).
test('validateContent: 2000 Zeichen ohne Leerzeichen sind erlaubt', function () {
  assert.equal(validateContent('a'.repeat(2000)).sendable, true);
});

// Der Knopf ist ausgegraut, solange nichts Sichtbares im Feld steht.
test('updateSendButton: ausgegraut bei leer und nur Leerzeichen, sonst aktiv', function () {
  const elements = createElements();
  elements.input.value = '';
  updateSendButton(elements.input, elements.button);
  assert.equal(elements.button.disabled, true);
  elements.input.value = '    ';
  updateSendButton(elements.input, elements.button);
  assert.equal(elements.button.disabled, true);
  elements.input.value = 'hallo';
  updateSendButton(elements.input, elements.button);
  assert.equal(elements.button.disabled, false);
});

// Leer und nur Leerzeichen loesen keinen Aufruf an den Server aus.
test('submitMessage: leerer Text sendet nichts', async function () {
  const elements = createElements();
  const fakeFetch = createFakeFetch(202);
  elements.input.value = '   ';
  const result = await submitMessage(elements, IDENTITY, fakeFetch);
  assert.equal(result, false);
  assert.equal(fakeFetch.calls.length, 0);
});

// Zu langer Text wird nicht gesendet, die Meldung erscheint, der Text bleibt.
test('submitMessage: zu langer Text sendet nichts, Meldung erscheint, Text bleibt', async function () {
  const elements = createElements();
  const fakeFetch = createFakeFetch(202);
  elements.input.value = 'ä'.repeat(2049);
  const result = await submitMessage(elements, IDENTITY, fakeFetch);
  assert.equal(result, false);
  assert.equal(fakeFetch.calls.length, 0);
  assert.match(elements.error.textContent, /zu lang/);
  assert.equal(elements.input.value.length, 2049);
});

// Erfolg (202): Das Feld wird geleert, keine Fehlermeldung, die Anfrage hat die richtige Form.
test('submitMessage: Erfolg leert das Feld und sendet die richtigen Daten', async function () {
  const elements = createElements();
  const fakeFetch = createFakeFetch(202);
  elements.input.value = '  Hallo Welt  ';
  elements.error.textContent = 'alter Fehler';
  const result = await submitMessage(elements, IDENTITY, fakeFetch);
  assert.equal(result, true);
  assert.equal(elements.input.value, '');
  assert.equal(elements.error.textContent, '');
  assert.equal(fakeFetch.calls.length, 1);
  assert.equal(fakeFetch.calls[0].url, '/api/messages');
  assert.equal(fakeFetch.calls[0].options.method, 'POST');
  const sentBody = JSON.parse(fakeFetch.calls[0].options.body);
  assert.deepEqual(sentBody, { roomId: IDENTITY.roomId, senderId: 'sender-anna.gruen', senderName: 'Anna', content: 'Hallo Welt' });
});

// Hat die Person waehrend des Sendens weitergetippt, bleibt der neue Text stehen.
test('submitMessage: neu getippter Text waehrend des Sendens geht nicht verloren', async function () {
  const elements = createElements();
  const slowFetch = async function () {
    elements.input.value = 'schon etwas Neues getippt';
    return { status: 202 };
  };
  elements.input.value = 'erste Nachricht';
  await submitMessage(elements, IDENTITY, slowFetch);
  assert.equal(elements.input.value, 'schon etwas Neues getippt');
});

// S7: Netzwerkfehler. Meldung erscheint, der Text bleibt im Feld.
test('submitMessage: Netzwerkfehler zeigt Meldung und behaelt den Text', async function () {
  const elements = createElements();
  const brokenFetch = async function () {
    throw new TypeError('Failed to fetch');
  };
  elements.input.value = 'wichtiger Text';
  const result = await submitMessage(elements, IDENTITY, brokenFetch);
  assert.equal(result, false);
  assert.equal(elements.input.value, 'wichtiger Text');
  assert.match(elements.error.textContent, /Senden fehlgeschlagen: Der Chat-Server ist nicht erreichbar\. Dein Text bleibt erhalten\./);
});

// S7: Auch eine Antwort 503 (zum Beispiel vom gateway, wenn der chat-service steht) behaelt den Text.
test('submitMessage: Antwort 503 zeigt Meldung und behaelt den Text', async function () {
  const elements = createElements();
  const fakeFetch = createFakeFetch(503);
  elements.input.value = 'wichtiger Text';
  const result = await submitMessage(elements, IDENTITY, fakeFetch);
  assert.equal(result, false);
  assert.equal(elements.input.value, 'wichtiger Text');
  assert.match(elements.error.textContent, /nicht erreichbar/);
});

// Eine 502-Antwort des gateway (chat-service gestoppt) wird ebenfalls als "nicht erreichbar" erklaert.
test('submitMessage: Antwort 502 zeigt "nicht erreichbar"', async function () {
  const elements = createElements();
  const fakeFetch = createFakeFetch(502);
  elements.input.value = 'Text';
  await submitMessage(elements, IDENTITY, fakeFetch);
  assert.match(elements.error.textContent, /nicht erreichbar/);
});

// 400: Der Grund erscheint, der Text bleibt.
test('submitMessage: Antwort 400 zeigt den Grund und behaelt den Text', async function () {
  const elements = createElements();
  const fakeFetch = createFakeFetch(400);
  elements.input.value = 'Text';
  const result = await submitMessage(elements, IDENTITY, fakeFetch);
  assert.equal(result, false);
  assert.equal(elements.input.value, 'Text');
  assert.match(elements.error.textContent, /abgelehnt/);
});

// Nach einem Fehler geht dieselbe Nachricht durch, sobald der Server wieder antwortet (Rest von S7).
test('submitMessage: nach einem Fehler geht derselbe Text beim naechsten Versuch durch', async function () {
  const elements = createElements();
  elements.input.value = 'dieselbe Nachricht';
  await submitMessage(elements, IDENTITY, createFakeFetch(503));
  assert.equal(elements.input.value, 'dieselbe Nachricht');
  const okFetch = createFakeFetch(202);
  const result = await submitMessage(elements, IDENTITY, okFetch);
  assert.equal(result, true);
  assert.equal(elements.input.value, '');
  assert.equal(JSON.parse(okFetch.calls[0].options.body).content, 'dieselbe Nachricht');
});

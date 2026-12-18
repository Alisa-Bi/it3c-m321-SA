// Tests fuer die Darstellung der Nachrichten (public/js/render.js). Wichtigster Test: S6, fremder
// Text bleibt Text und wird nie zu Markup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { renderMessage, renderMessageList } from '../public/js/render.js';

const OWN_ID = 'eigene-sender-id';

// Eine leere Seite zum Bauen von Elementen.
function createDocument() {
  const dom = new JSDOM('<!DOCTYPE html><body><div id="list"></div></body>', { url: 'http://localhost/' });
  return dom.window.document;
}

// Baut eine Test-Nachricht mit dem angegebenen Absender und Text.
function makeMessage(id, senderId, senderName, content) {
  return { id: id, roomId: 'raum', senderId: senderId, senderName: senderName, content: content, sentAt: 1766090000.5 };
}

// S6: Der Text <img src=x onerror=alert(1)> erscheint als Text, es entsteht kein img-Element.
test('S6: HTML in einer Nachricht erscheint als Text, nicht als Element', function () {
  const doc = createDocument();
  const container = doc.getElementById('list');
  const attack = '<img src=x onerror=alert(1)>';
  const message = makeMessage('1', 'fremde-id', 'Mallory', attack);

  renderMessageList(doc, container, [message], OWN_ID);

  assert.equal(doc.querySelectorAll('.message-text img').length, 0);
  const textElement = container.querySelector('.message-text');
  assert.equal(textElement.textContent, attack);
  assert.equal(textElement.children.length, 0);
});

// S6: Auch ein Absendername mit HTML bleibt Text.
test('S6: HTML im Absendernamen erscheint als Text', function () {
  const doc = createDocument();
  const container = doc.getElementById('list');
  const message = makeMessage('1', 'fremde-id', '<b>fett</b><script>alert(1)</script>', 'hallo');

  renderMessageList(doc, container, [message], OWN_ID);

  assert.equal(doc.querySelectorAll('b, script').length, 0);
  const senderElement = container.querySelector('.message-sender');
  assert.equal(senderElement.textContent, '<b>fett</b><script>alert(1)</script>');
});

// Eine eigene Nachricht (gleiche senderId) bekommt "own" und den Namen "Du", eine fremde "other" und den Namen.
test('renderMessage: eigene und fremde Nachrichten unterscheiden sich', function () {
  const doc = createDocument();
  const own = renderMessage(doc, makeMessage('1', OWN_ID, 'Anna', 'hallo'), OWN_ID);
  const other = renderMessage(doc, makeMessage('2', 'andere-id', 'Bernd', 'hi'), OWN_ID);

  assert.equal(own.classList.contains('own'), true);
  assert.equal(own.classList.contains('other'), false);
  assert.equal(own.querySelector('.message-sender').textContent, 'Du');

  assert.equal(other.classList.contains('other'), true);
  assert.equal(other.classList.contains('own'), false);
  assert.equal(other.querySelector('.message-sender').textContent, 'Bernd');
});

// Zwei Personen mit demselben Namen: massgebend ist die senderId, nicht der Name.
test('renderMessage: gleicher Name, andere senderId ist eine fremde Nachricht', function () {
  const doc = createDocument();
  const other = renderMessage(doc, makeMessage('1', 'andere-id', 'Anna', 'hallo'), OWN_ID);
  assert.equal(other.classList.contains('other'), true);
});

// Die Uhrzeit steht im Format HH:MM da.
test('renderMessage: Uhrzeit im Format HH:MM', function () {
  const doc = createDocument();
  const element = renderMessage(doc, makeMessage('1', OWN_ID, 'Anna', 'hallo'), OWN_ID);
  assert.match(element.querySelector('.message-time').textContent, /^\d{2}:\d{2}$/);
});

// Die Liste behaelt die Reihenfolge und wird bei jedem Zeichnen neu aufgebaut (nichts bleibt doppelt stehen).
test('renderMessageList: Reihenfolge bleibt, erneutes Zeichnen ersetzt die Liste', function () {
  const doc = createDocument();
  const container = doc.getElementById('list');
  const messages = [makeMessage('1', OWN_ID, 'Anna', 'erste'), makeMessage('2', 'x', 'Bernd', 'zweite')];

  renderMessageList(doc, container, messages, OWN_ID);
  renderMessageList(doc, container, messages, OWN_ID);

  const texts = container.querySelectorAll('.message-text');
  assert.equal(texts.length, 2);
  assert.equal(texts[0].textContent, 'erste');
  assert.equal(texts[1].textContent, 'zweite');
});

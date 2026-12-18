// Tests fuer Layout und Randfaelle (S6): Was sich ohne echtes Rendering pruefen laesst. Das Aussehen selbst
// (kein waagerechter Rollbalken, Breite 360 Pixel) wird im Browser geprueft.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { renderMessage } from '../public/js/render.js';
import { growInput } from '../public/js/composer.js';

const styleCss = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');

// Baut eine Nachricht mit dem angegebenen Text.
function makeMessage(content) {
  return { id: 'm1', roomId: 'r', senderId: 'x', senderName: 'Bernd', content: content, sentAt: 1766090001 };
}

// Ein Wort mit 2000 Zeichen ohne Leerzeichen steht ganz und unveraendert in der Blase (nichts abgeschnitten).
test('Layout: 2000 Zeichen ohne Leerzeichen stehen vollstaendig in der Blase', function () {
  const doc = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  const longWord = 'a'.repeat(2000);
  const element = renderMessage(doc, makeMessage(longWord), 'anderer');
  assert.equal(element.querySelector('.message-text').textContent, longWord);
});

// Fremdes Markup bleibt Text (S6): Es gibt kein img-Element, und der Text steht unveraendert da.
test('Layout: img-Text wird als Text angezeigt und nicht als Element', function () {
  const doc = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  const attack = '<img src=x onerror=alert(1)>';
  const element = renderMessage(doc, makeMessage(attack), 'anderer');
  assert.equal(element.querySelector('.message-text img'), null);
  assert.equal(element.querySelector('.message-text').textContent, attack);
});

// Das Stylesheet bricht lange Woerter um und laesst die Blase schrumpfen.
test('Layout: style.css enthaelt overflow-wrap: anywhere und min-width: 0', function () {
  assert.equal(styleCss.includes('overflow-wrap: anywhere'), true);
  assert.equal(styleCss.includes('min-width: 0'), true);
  assert.equal(styleCss.includes('overflow-x: hidden'), true);
});

// Das Stylesheet hat eine Regel fuer schmale Fenster.
test('Layout: style.css hat eine Regel fuer schmale Fenster', function () {
  assert.equal(styleCss.includes('@media (max-width: 480px)'), true);
});

// Das Eingabefeld waechst mit dem Text, aber nie ueber die Obergrenze von 130 Pixeln.
test('Layout: growInput begrenzt die Hoehe des Eingabefelds', function () {
  const doc = new JSDOM('<!DOCTYPE html><body><textarea></textarea></body>').window.document;
  const input = doc.querySelector('textarea');

  Object.defineProperty(input, 'scrollHeight', { value: 60, configurable: true });
  growInput(input);
  assert.equal(input.style.height, '60px');

  Object.defineProperty(input, 'scrollHeight', { value: 500, configurable: true });
  growInput(input);
  assert.equal(input.style.height, '130px');
});

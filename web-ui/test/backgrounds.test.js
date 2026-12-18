// Tests fuer die waehlbaren Hintergruende (public/js/backgrounds.js, main.js, style.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { BACKGROUNDS, DEFAULT_BACKGROUND_ID, loadBackground, saveBackground } from '../public/js/backgrounds.js';
import { startApp } from '../public/js/main.js';

const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');
const styleCss = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf-8');

// Ein einfacher Speicher mit getItem und setItem, wie ihn localStorage anbietet.
function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: function (key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem: function (key, value) {
      values.set(key, value);
    },
  };
}

// Zu jedem Hintergrund mit Bild gibt es die Datei und eine Regel in style.css.
test('Hintergruende: zu jedem Bild gibt es Datei und Regel', function () {
  for (let i = 0; i < BACKGROUNDS.length; i++) {
    const background = BACKGROUNDS[i];
    if (background.id === DEFAULT_BACKGROUND_ID) {
      continue;
    }
    const fileUrl = new URL('../public/img/backgrounds/' + background.id + '.jpg', import.meta.url);
    assert.equal(fs.existsSync(fileUrl), true, background.id + '.jpg fehlt');
    assert.equal(styleCss.includes('data-background="' + background.id + '"'), true, 'Regel fuer ' + background.id + ' fehlt');
  }
});

// Die Bilder werden nicht gestreckt, sondern fuellen das Fenster (cover) und bleiben stehen.
test('Hintergruende: style.css streckt nicht, sondern nutzt cover', function () {
  assert.equal(styleCss.includes('center / cover no-repeat fixed'), true);
});

// Ohne gespeicherten Wert gilt der Standard, ein unbekannter Wert wird ignoriert.
test('Hintergruende: Standard bei leerem oder unbekanntem Wert', function () {
  const storage = createMemoryStorage();
  assert.equal(loadBackground(storage), DEFAULT_BACKGROUND_ID);
  storage.setItem('chat.background', 'gibtsnicht');
  assert.equal(loadBackground(storage), DEFAULT_BACKGROUND_ID);
});

// Speichern und wieder lesen. Eine unbekannte id wird nicht gespeichert.
test('Hintergruende: speichern und lesen', function () {
  const storage = createMemoryStorage();
  saveBackground(storage, 'park');
  assert.equal(loadBackground(storage), 'park');
  saveBackground(storage, 'gibtsnicht');
  assert.equal(loadBackground(storage), 'park');
});

// Die Wahl in der Auswahl setzt das Attribut am body, stellt die zweite Auswahl nach und wird gemerkt.
test('Hintergruende: die Auswahl setzt data-background und merkt sich die Wahl', function () {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const storage = createMemoryStorage();
  startApp(doc, dom.window.sessionStorage, undefined, { backgroundStorage: storage });
  assert.equal(doc.body.getAttribute('data-background'), DEFAULT_BACKGROUND_ID);

  const loginSelect = doc.getElementById('background-select');
  loginSelect.value = 'kraniche';
  loginSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));

  assert.equal(doc.body.getAttribute('data-background'), 'kraniche');
  assert.equal(doc.getElementById('background-switch').value, 'kraniche');
  assert.equal(storage.getItem('chat.background'), 'kraniche');
});

// Beim Start gilt der gespeicherte Hintergrund.
test('Hintergruende: beim Start gilt der gespeicherte Hintergrund', function () {
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const storage = createMemoryStorage();
  storage.setItem('chat.background', 'welt');
  startApp(doc, dom.window.sessionStorage, undefined, { backgroundStorage: storage });
  assert.equal(doc.body.getAttribute('data-background'), 'welt');
  assert.equal(doc.getElementById('background-switch').value, 'welt');
});

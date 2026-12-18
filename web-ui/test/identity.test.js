// Tests fuer Name und senderId (public/js/identity.js). Der sessionStorage kommt von jsdom,
// so wie ihn auch ein Browser-Fenster hat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { validateName, saveIdentity, loadIdentity, clearIdentity } from '../public/js/identity.js';

// Erzeugt einen frischen, leeren sessionStorage (ein "Fenster").
function createStorage() {
  const dom = new JSDOM('', { url: 'http://localhost/' });
  return dom.window.sessionStorage;
}

const ROOM_A = '00000000-0000-4000-8000-00000000000a';

// Ein leerer Name ist ungueltig und bekommt eine Meldung.
test('validateName: leer ist ungueltig', function () {
  const result = validateName('');
  assert.equal(result.valid, false);
  assert.notEqual(result.message, '');
});

// Nur Leerzeichen zaehlen als leer.
test('validateName: nur Leerzeichen ist ungueltig', function () {
  const result = validateName('     ');
  assert.equal(result.valid, false);
});

// 30 Zeichen sind erlaubt, 31 nicht.
test('validateName: 30 Zeichen gueltig, 31 Zeichen ungueltig', function () {
  const thirtyCharacters = 'a'.repeat(30);
  const thirtyOneCharacters = 'a'.repeat(31);
  assert.equal(validateName(thirtyCharacters).valid, true);
  assert.equal(validateName(thirtyOneCharacters).valid, false);
});

// Leerzeichen am Rand werden entfernt und zaehlen nicht mit.
test('validateName: trim entfernt Leerzeichen am Rand', function () {
  const result = validateName('  Anna  ');
  assert.equal(result.valid, true);
  assert.equal(result.name, 'Anna');
});

// Ein Emoji zaehlt als ein Zeichen (30 Emoji sind erlaubt, obwohl sie mehr als 30 UTF-16-Einheiten haben).
test('validateName: Emoji zaehlen als ein Zeichen', function () {
  const thirtyEmoji = '\u{1F600}'.repeat(30);
  assert.equal(validateName(thirtyEmoji).valid, true);
});

// Speichern und wieder lesen ergibt dieselben Werte und eine senderId im UUID-Format.
test('saveIdentity und loadIdentity: Werte kommen zurueck', function () {
  const storage = createStorage();
  saveIdentity(storage, 'Anna', ROOM_A);
  const identity = loadIdentity(storage);
  assert.equal(identity.name, 'Anna');
  assert.equal(identity.roomId, ROOM_A);
  assert.match(identity.senderId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

// Ohne Beitritt gibt es keine Identitaet.
test('loadIdentity: leerer Speicher ergibt null', function () {
  const storage = createStorage();
  assert.equal(loadIdentity(storage), null);
});

// Die senderId bleibt gleich, auch wenn der Raum gewechselt und neu gespeichert wird.
test('saveIdentity: senderId bleibt beim erneuten Speichern gleich', function () {
  const storage = createStorage();
  saveIdentity(storage, 'Anna', ROOM_A);
  const firstSenderId = loadIdentity(storage).senderId;
  saveIdentity(storage, 'Anna', '00000000-0000-4000-8000-00000000000b');
  const secondSenderId = loadIdentity(storage).senderId;
  assert.equal(secondSenderId, firstSenderId);
});

// Nach dem Verlassen ist alles weg, und die naechste Anmeldung bekommt eine neue senderId.
test('clearIdentity: loescht alles, neue senderId beim naechsten Mal', function () {
  const storage = createStorage();
  saveIdentity(storage, 'Anna', ROOM_A);
  const oldSenderId = loadIdentity(storage).senderId;
  clearIdentity(storage);
  assert.equal(loadIdentity(storage), null);
  saveIdentity(storage, 'Anna', ROOM_A);
  const newSenderId = loadIdentity(storage).senderId;
  assert.notEqual(newSenderId, oldSenderId);
});

// Zwei Fenster mit demselben Namen haben verschiedene senderIds (so unterscheidet die Seite Eigenes und Fremdes).
test('saveIdentity: zwei Fenster mit gleichem Namen haben verschiedene senderIds', function () {
  const firstWindow = createStorage();
  const secondWindow = createStorage();
  saveIdentity(firstWindow, 'Anna', ROOM_A);
  saveIdentity(secondWindow, 'Anna', ROOM_A);
  assert.notEqual(loadIdentity(firstWindow).senderId, loadIdentity(secondWindow).senderId);
});

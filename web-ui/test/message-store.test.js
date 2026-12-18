// Tests fuer den Nachrichtenspeicher (public/js/message-store.js).
import test from 'node:test';
import assert from 'node:assert/strict';

import { MessageStore } from '../public/js/message-store.js';

// Baut eine Test-Nachricht. Nur id, sentAt und Text sind fuer den Speicher wichtig.
function makeMessage(id, sentAt, content) {
  return { id: id, roomId: 'raum', senderId: 'sender', senderName: 'Anna', content: content, sentAt: sentAt };
}

// Egal in welcher Reihenfolge Nachrichten ankommen, die Liste ist nach Zeit sortiert.
test('add: Nachrichten werden nach Zeit sortiert', function () {
  const store = new MessageStore();
  store.add(makeMessage('b', 20, 'zwei'));
  store.add(makeMessage('c', 30, 'drei'));
  store.add(makeMessage('a', 10, 'eins'));
  const contents = [];
  const all = store.getAll();
  for (let i = 0; i < all.length; i++) {
    contents.push(all[i].content);
  }
  assert.deepEqual(contents, ['eins', 'zwei', 'drei']);
});

// Dieselbe id wird nur einmal aufgenommen (Grundlage fuer "nichts doppelt nach einer Unterbrechung").
test('add: doppelte id wird verworfen', function () {
  const store = new MessageStore();
  const firstResult = store.add(makeMessage('x', 10, 'hallo'));
  const secondResult = store.add(makeMessage('x', 10, 'hallo'));
  assert.equal(firstResult, true);
  assert.equal(secondResult, false);
  assert.equal(store.getAll().length, 1);
});

// Bei gleichem Zeitstempel entscheidet die id, so wie auf dem Server.
test('add: gleicher Zeitstempel sortiert nach id', function () {
  const store = new MessageStore();
  store.add(makeMessage('ffffffff-0000', 10, 'hoch'));
  store.add(makeMessage('00000000-0000', 10, 'tief'));
  const all = store.getAll();
  assert.equal(all[0].content, 'tief');
  assert.equal(all[1].content, 'hoch');
});

// Die Mikrosekunden zaehlen: zwei Nachrichten in derselben Millisekunde bleiben in der richtigen Reihenfolge.
test('add: Nachkommastellen entscheiden die Reihenfolge', function () {
  const store = new MessageStore();
  store.add(makeMessage('a', 1766090000.123457, 'spaeter'));
  store.add(makeMessage('b', 1766090000.123456, 'frueher'));
  assert.equal(store.getAll()[0].content, 'frueher');
});

// Nachrichten ohne gueltige id werden nicht aufgenommen.
test('add: Nachricht ohne id wird abgelehnt', function () {
  const store = new MessageStore();
  assert.equal(store.add({ content: 'ohne id', sentAt: 1 }), false);
  assert.equal(store.add(null), false);
  assert.equal(store.getAll().length, 0);
});

// Es bleiben hoechstens 500, die aeltesten fallen heraus.
test('add: hoechstens 500 Nachrichten, die aeltesten fallen heraus', function () {
  const store = new MessageStore();
  for (let i = 1; i <= 510; i++) {
    const id = String(i).padStart(4, '0');
    store.add(makeMessage(id, i, 'nummer ' + i));
  }
  const all = store.getAll();
  assert.equal(all.length, 500);
  assert.equal(all[0].content, 'nummer 11');
  assert.equal(all[499].content, 'nummer 510');
});

// Eine herausgefallene Nachricht kommt nicht ueber die Hintertuer zurueck: Ihre id gilt weiter als bekannt.
test('add: herausgefallene id wird nicht erneut aufgenommen', function () {
  const store = new MessageStore();
  for (let i = 1; i <= 501; i++) {
    store.add(makeMessage(String(i).padStart(4, '0'), i, 'nummer ' + i));
  }
  const again = store.add(makeMessage('0001', 1, 'nummer 1'));
  assert.equal(again, false);
  assert.equal(store.getAll().length, 500);
});

// newestId liefert die id der neuesten Nachricht, bei leerem Speicher null.
test('newestId: id der neuesten Nachricht oder null', function () {
  const store = new MessageStore();
  assert.equal(store.newestId(), null);
  store.addAll([makeMessage('a', 10, 'eins'), makeMessage('b', 20, 'zwei')]);
  assert.equal(store.newestId(), 'b');
});

// addAll meldet, wie viele neu waren.
test('addAll: zaehlt nur neue Nachrichten', function () {
  const store = new MessageStore();
  store.add(makeMessage('a', 10, 'eins'));
  const added = store.addAll([makeMessage('a', 10, 'eins'), makeMessage('b', 20, 'zwei')]);
  assert.equal(added, 1);
});

// clear leert alles, auch die Menge der bekannten ids: Danach ist dieselbe id wieder neu.
test('clear: leert Liste und bekannte ids', function () {
  const store = new MessageStore();
  store.add(makeMessage('a', 10, 'eins'));
  store.clear();
  assert.equal(store.getAll().length, 0);
  assert.equal(store.add(makeMessage('a', 10, 'eins')), true);
});

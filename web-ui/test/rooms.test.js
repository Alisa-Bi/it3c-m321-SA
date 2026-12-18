// Tests fuer die feste Raumliste (public/js/rooms.js).
import test from 'node:test';
import assert from 'node:assert/strict';

import { ROOMS, findRoomById } from '../public/js/rooms.js';

// Es gibt genau Raum A und Raum B mit den Ids aus der Spezifikation (Abschnitt 5.1).
test('rooms: Raum A und Raum B haben die festen Ids', function () {
  assert.equal(ROOMS.length, 2);
  assert.equal(ROOMS[0].name, 'Raum A');
  assert.equal(ROOMS[0].id, '00000000-0000-4000-8000-00000000000a');
  assert.equal(ROOMS[1].name, 'Raum B');
  assert.equal(ROOMS[1].id, '00000000-0000-4000-8000-00000000000b');
});

// Eine bekannte Id ergibt den passenden Raum.
test('findRoomById: findet Raum B', function () {
  const room = findRoomById('00000000-0000-4000-8000-00000000000b');
  assert.equal(room.name, 'Raum B');
});

// Eine unbekannte Id ergibt null und keinen Fehler.
test('findRoomById: unbekannte Id ergibt null', function () {
  const room = findRoomById('ffffffff-ffff-4fff-8fff-ffffffffffff');
  assert.equal(room, null);
});

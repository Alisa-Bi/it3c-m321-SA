// Tests fuer die Zeit-Hilfen (public/js/time.js).
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseSentAt, sentAtToSeconds, formatTime } from '../public/js/time.js';

// Eine Zahl ist "Sekunden seit 1970 mit Nachkommastellen". 1766090000.123456 ergibt das Datum mit 123 ms.
test('parseSentAt: Zahl mit Nachkommastellen ergibt das richtige Datum', function () {
  const date = parseSentAt(1766090000.123456);
  assert.equal(date.getTime(), 1766090000123);
  assert.equal(date.toISOString(), '2025-12-18T20:33:20.123Z');
});

// Ein Text im ISO-Format wird ebenfalls verstanden.
test('parseSentAt: ISO-Text ergibt das richtige Datum', function () {
  const date = parseSentAt('2025-12-18T20:33:20.123456Z');
  assert.equal(date.getTime(), Date.parse('2025-12-18T20:33:20.123Z'));
});

// Alles andere ergibt null, auch ein kaputter Text.
test('parseSentAt: ungueltige Werte ergeben null', function () {
  assert.equal(parseSentAt(undefined), null);
  assert.equal(parseSentAt(null), null);
  assert.equal(parseSentAt('gestern'), null);
  assert.equal(parseSentAt(NaN), null);
  assert.equal(parseSentAt({}), null);
});

// Als Sortierwert bleiben die Nachkommastellen einer Zahl erhalten.
test('sentAtToSeconds: Zahl bleibt unveraendert, ungueltig ergibt 0', function () {
  assert.equal(sentAtToSeconds(1766090000.5), 1766090000.5);
  assert.equal(sentAtToSeconds('kaputt'), 0);
});

// Die Uhrzeit ist zweistellig, auch bei kleinen Werten (lokale Zeit, deshalb mit lokalen Bestandteilen gebaut).
test('formatTime: HH:MM mit fuehrenden Nullen', function () {
  const date = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(formatTime(date), '03:04');
});

// Ohne Datum steht ein Platzhalter da.
test('formatTime: null ergibt --:--', function () {
  assert.equal(formatTime(null), '--:--');
});

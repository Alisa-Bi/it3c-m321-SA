// Tests fuer den Strom-Parser (public/js/sse.js). Der Parser muss beliebig zerstueckelten Text verstehen,
// weil ein Netzwerkpaket mitten in einem Ereignis enden kann.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createEventParser, readEventStream } from '../public/js/sse.js';

// Fuettert den Parser mit den angegebenen Textstuecken und gibt alle erkannten Ereignisse zurueck.
function parseChunks(chunks) {
  const events = [];
  const parser = createEventParser(function (event) {
    events.push(event);
  });
  for (let i = 0; i < chunks.length; i++) {
    parser.feed(chunks[i]);
  }
  return events;
}

const ONE_EVENT = 'id: abc-1\ndata: {"content":"Hallo"}\n\n';

// Ein Ereignis in einem Stueck.
test('Parser: ein Ereignis in einem Stueck', function () {
  const events = parseChunks([ONE_EVENT]);
  assert.deepEqual(events, [{ id: 'abc-1', data: '{"content":"Hallo"}' }]);
});

// Das Ereignis wird an JEDER moeglichen Stelle in zwei Stuecke geschnitten, das Ergebnis bleibt gleich.
test('Parser: zerstueckelt an jeder moeglichen Stelle', function () {
  for (let cut = 0; cut <= ONE_EVENT.length; cut++) {
    const firstPart = ONE_EVENT.substring(0, cut);
    const secondPart = ONE_EVENT.substring(cut);
    const events = parseChunks([firstPart, secondPart]);
    assert.deepEqual(events, [{ id: 'abc-1', data: '{"content":"Hallo"}' }], 'Schnitt bei ' + cut);
  }
});

// Zeichen fuer Zeichen (die extremste Zerstueckelung).
test('Parser: Zeichen fuer Zeichen', function () {
  const chunks = ONE_EVENT.split('');
  const events = parseChunks(chunks);
  assert.deepEqual(events, [{ id: 'abc-1', data: '{"content":"Hallo"}' }]);
});

// Kommentarzeilen (:connected, :heartbeat) erzeugen kein Ereignis.
test('Parser: Kommentarzeilen werden ignoriert', function () {
  const events = parseChunks([':connected\n\n:heartbeat\n\n' + ONE_EVENT]);
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'abc-1');
});

// Ein Kommentar mitten im Ereignis stoert es nicht.
test('Parser: Kommentar mitten im Ereignis', function () {
  const events = parseChunks(['id: 1\n:heartbeat\ndata: x\n\n']);
  assert.deepEqual(events, [{ id: '1', data: 'x' }]);
});

// Mehrere Ereignisse in einem Stueck kommen in der Reihenfolge an.
test('Parser: mehrere Ereignisse in einem Stueck', function () {
  const events = parseChunks(['id: 1\ndata: eins\n\nid: 2\ndata: zwei\n\nid: 3\ndata: drei\n\n']);
  assert.equal(events.length, 3);
  assert.equal(events[0].data, 'eins');
  assert.equal(events[2].data, 'drei');
});

// Zeilenenden mit \r\n (Windows-Stil) gehen ebenfalls.
test('Parser: Zeilenenden mit \\r\\n', function () {
  const events = parseChunks(['id: 1\r\ndata: x\r\n\r\n']);
  assert.deepEqual(events, [{ id: '1', data: 'x' }]);
});

// \r allein ist auch ein Zeilenende.
test('Parser: Zeilenenden mit \\r allein', function () {
  const events = parseChunks(['id: 1\rdata: x\r\r']);
  assert.deepEqual(events, [{ id: '1', data: 'x' }]);
});

// \r und \n duerfen in zwei verschiedenen Stuecken ankommen, ohne dass eine Leerzeile entsteht.
test('Parser: \\r und \\n in verschiedenen Stuecken', function () {
  const events = parseChunks(['id: 1\r', '\ndata: x\r', '\n\r', '\n']);
  assert.deepEqual(events, [{ id: '1', data: 'x' }]);
});

// Mehrere data-Zeilen werden mit einem Zeilenumbruch verbunden.
test('Parser: mehrere data-Zeilen werden verbunden', function () {
  const events = parseChunks(['data: a\ndata: b\n\n']);
  assert.deepEqual(events, [{ id: '', data: 'a\nb' }]);
});

// Ohne data gibt es kein Ereignis (zum Beispiel nur eine id-Zeile und eine Leerzeile).
test('Parser: Ereignis ohne data wird nicht weitergegeben', function () {
  const events = parseChunks(['id: 1\n\n']);
  assert.equal(events.length, 0);
});

// Die id eines Ereignisses gilt nicht fuer das naechste.
test('Parser: id wird fuer das naechste Ereignis zurueckgesetzt', function () {
  const events = parseChunks(['id: 1\ndata: a\n\ndata: b\n\n']);
  assert.equal(events[0].id, '1');
  assert.equal(events[1].id, '');
});

// Ein Ereignis ohne abschliessende Leerzeile ist noch nicht fertig und wird nicht weitergegeben.
test('Parser: unvollstaendiges Ereignis wird nicht weitergegeben', function () {
  const events = parseChunks(['id: 1\ndata: halb']);
  assert.equal(events.length, 0);
});

// readEventStream: Ein Umlaut, dessen zwei Bytes in verschiedenen Stuecken ankommen, bleibt heil.
test('readEventStream: zerschnittenes Zeichen wird richtig zusammengesetzt', async function () {
  const encoder = new TextEncoder();
  const allBytes = encoder.encode('id: 1\ndata: Grüsse 😀\n\n');
  const body = new ReadableStream({
    start: function (controller) {
      for (let i = 0; i < allBytes.length; i++) {
        controller.enqueue(allBytes.slice(i, i + 1));
      }
      controller.close();
    },
  });
  const events = [];
  await readEventStream({ body: body }, function (event) {
    events.push(event);
  });
  assert.deepEqual(events, [{ id: '1', data: 'Grüsse 😀' }]);
});

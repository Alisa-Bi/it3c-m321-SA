// Hilfen fuer Tests, die einen Server nachbauen (keine eigenen Tests, deshalb ohne ".test" im Namen).

// Baut einen Strom-Ersatz: eine fetch-Antwort mit einem Koerper, in den der Test Text "einspeist". Der Koerper
// ist ein echter ReadableStream, genau wie bei fetch im Browser. Wird das AbortSignal der Anfrage ausgeloest,
// bricht der Koerper mit einem Fehler ab (wie im Browser). "options" sind die Optionen des fetch-Aufrufs.
export function createFakeStream(options) {
  const encoder = new TextEncoder();
  let streamController = null;
  let isFinished = false;

  const body = new ReadableStream({
    start: function (controller) {
      streamController = controller;
    },
  });

  if (options !== undefined && options.signal !== undefined) {
    options.signal.addEventListener('abort', function () {
      if (isFinished) {
        return;
      }
      isFinished = true;
      streamController.error(new DOMException('The operation was aborted.', 'AbortError'));
    });
  }

  return {
    response: { status: 200, body: body },
    // Speist Text ein, als haette ihn der Server gesendet.
    push: function (text) {
      streamController.enqueue(encoder.encode(text));
    },
    // Speist rohe Bytes ein (fuer Tests mit zerschnittenen Zeichen).
    pushBytes: function (bytes) {
      streamController.enqueue(bytes);
    },
    // Beendet den Strom, als haette der Server die Verbindung geschlossen.
    close: function () {
      if (isFinished) {
        return;
      }
      isFinished = true;
      streamController.close();
    },
  };
}

// Packt eine fetch-Ersatzfunktion so ein, dass Aufrufe an /api/stream einen leeren, offenen Strom bekommen.
// Alle anderen Aufrufe gehen an die eingepackte Funktion. So muss ein Test, der den Strom nicht braucht,
// ihn nicht selbst nachbauen.
export function withIdleStream(fetchImpl) {
  return function (url, options) {
    const isStreamUrl = typeof url === 'string' && url.startsWith('/api/stream');
    if (isStreamUrl) {
      const fakeStream = createFakeStream(options);
      return Promise.resolve(fakeStream.response);
    }
    return fetchImpl(url, options);
  };
}

// Baut eine fetch-Antwort mit Statuscode und JSON-Inhalt.
export function jsonResponse(status, body) {
  return {
    status: status,
    json: async function () {
      return body;
    },
  };
}

// Eine Warte-Funktion fuer Tests, die nie von selbst fertig wird (nur beim Abbruch ueber das Signal). Damit
// bleibt die Neuverbindung "geparkt": Es entstehen keine Zeitgeber, die einen Test ewig offen halten.
export function parkedSleep(milliseconds, signal) {
  return new Promise(function (resolve) {
    signal.addEventListener('abort', resolve);
  });
}

// Eine Warte-Funktion fuer Tests, die jede Wartezeit merkt und sofort fertig ist. Die gemerkten
// Wartezeiten stehen in "waits".
export function createRecordingSleep() {
  const waits = [];
  const recordingSleep = function (milliseconds, signal) {
    waits.push(milliseconds);
    return Promise.resolve();
  };
  recordingSleep.waits = waits;
  return recordingSleep;
}

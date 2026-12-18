// Die Verbindung zum Live-Strom eines Raums: GET /api/stream. Der Server schickt jede neue Nachricht
// des Raums sofort als Ereignis. Mit dem Header Last-Event-ID (id der letzten gesehenen Nachricht)
// schickt er zuerst nach, was verpasst wurde (docs/spec-chat-oberflaeche.md, Abschnitte 3.3 und 4.3).
// Die Neuverbindung nach einem Abbruch gehoert nicht in dieses Modul, die steuert main.js.

import { readEventStream } from './sse.js';

// Oeffnet den Strom und liest ihn, bis er endet oder abgebrochen wird. Parameter in einem Objekt:
// - roomId: der Raum,
// - lastEventId: id der letzten gesehenen Nachricht oder leer (dann ohne Header),
// - onMessage: wird fuer jede Nachricht aufgerufen, in der Reihenfolge des Eintreffens,
// - signal: ein AbortSignal, mit dem die Seite den Strom beendet (Verlassen, Raumwechsel),
// - fetchImpl: die fetch-Funktion (im Browser fetch, im Test eine eigene).
// Bei einer Antwort ausser 200 wird ein Error mit dem Feld "status" geworfen. Ein Netzwerkfehler oder ein
// Abbruch kommt als der urspruengliche Fehler an. Endet der Strom ohne Fehler, kehrt die Funktion normal zurueck.
export async function openStream(options) {
  const doFetch = options.fetchImpl === undefined ? fetch : options.fetchImpl;
  const url = '/api/stream?roomId=' + encodeURIComponent(options.roomId);

  const headers = {};
  const hasLastEventId = options.lastEventId !== undefined && options.lastEventId !== null && options.lastEventId !== '';
  if (hasLastEventId) {
    headers['Last-Event-ID'] = options.lastEventId;
  }

  const response = await doFetch(url, { headers: headers, signal: options.signal });
  if (response.status !== 200) {
    const error = new Error('Der Strom antwortete mit Fehler ' + response.status + '.');
    error.status = response.status;
    throw error;
  }

  await readEventStream(response, function (event) {
    const message = parseMessage(event.data);
    if (message !== null) {
      options.onMessage(message);
    }
  });
}

// Liest den JSON-Text eines Ereignisses. Gibt null zurueck, wenn es kein gueltiges JSON ist oder
// kein Objekt (dann wird das Ereignis uebersprungen und der Strom laeuft weiter).
function parseMessage(dataText) {
  let parsed;
  try {
    parsed = JSON.parse(dataText);
  } catch (parseError) {
    return null;
  }
  const isObject = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  if (!isObject) {
    return null;
  }
  return parsed;
}

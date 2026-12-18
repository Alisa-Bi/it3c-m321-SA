// Die Verbindung zum Live-Strom eines Raums: GET /api/stream. Der Server schickt jede neue Nachricht
// des Raums sofort als Ereignis. Mit dem Header Last-Event-ID (id der letzten gesehenen Nachricht)
// schickt er zuerst nach, was verpasst wurde (docs/spec-chat-oberflaeche.md, Abschnitte 3.3 und 4.3).
// Bricht der Strom ab, verbindet sich die Seite selbst neu (joinRoom, weiter unten).

import { readEventStream } from './sse.js';
import { fetchHistory } from './api.js';

// Oeffnet den Strom und liest ihn, bis er endet oder abgebrochen wird. Parameter in einem Objekt:
// - roomId: der Raum,
// - lastEventId: id der letzten gesehenen Nachricht oder leer (dann ohne Header),
// - onMessage: wird fuer jede Nachricht aufgerufen, in der Reihenfolge des Eintreffens,
// - onOpen: (optional) wird aufgerufen, sobald der Server mit 200 geantwortet hat,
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

  // Die Verbindung steht (Antwort 200): Die Seite kann den Hinweis "Verbindung getrennt" entfernen.
  if (options.onOpen !== undefined) {
    options.onOpen();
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

// Der Hinweis, der waehrend der Neuverbindung ueber der Liste steht.
const RECONNECT_NOTICE = 'Verbindung getrennt, verbinde neu ...';

// So lange wartet die Seite vor dem 1., 2., 3. ... Neuverbindungsversuch (Millisekunden). Ab dem
// fuenften Versuch bleibt es bei 10 Sekunden (docs/spec-chat-oberflaeche.md, Abschnitt 4.3).
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 10000];

// Wartet die angegebene Zeit. Wird das Signal vorher ausgeloest (Verlassen, Raumwechsel), endet das Warten
// sofort, damit eine beendete Verbindung nicht noch Sekunden weiterlebt.
function sleep(milliseconds, signal) {
  return new Promise(function (resolve) {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timerId = setTimeout(resolve, milliseconds);
    signal.addEventListener('abort', function () {
      clearTimeout(timerId);
      resolve();
    });
  });
}

// Betritt einen Raum: Erst wird der Verlauf geladen und angezeigt, dann wird der Live-Strom geoeffnet
// (mit der id der neuesten Nachricht als Last-Event-ID). Bricht der Strom ab, verbindet sich die Seite
// selbst neu, und zwar so lange, bis die Person den Raum verlaesst. Alles Zusammengehoerige steckt in
// einem Handle, den die Seite beim Raumwechsel oder Verlassen mit leave() beendet.
// Parameter in einem Objekt:
// - roomId: der Raum,
// - store: der Nachrichtenspeicher der Seite (wird hier geleert und gefuellt),
// - fetchImpl: die fetch-Funktion,
// - onUpdate(forceBottom): die Seite soll die Liste neu zeichnen,
// - onNotice(text): die Seite soll einen Hinweis zeigen (leerer Text entfernt ihn),
// - reconnectDelaysMs: (optional) die Wartezeiten vor den Neuverbindungsversuchen,
// - sleepImpl: (optional) die Warte-Funktion, damit Tests nicht wirklich warten muessen.
// Rueckgabe: { leave(), loaded, finished }.
// - loaded ist fertig, sobald der Verlauf angezeigt und der erste Strom angefordert ist,
// - finished ist fertig, sobald die Verbindung nach leave() ganz beendet ist.
// Warum ein "isLeft" je Handle: Nach leave() koennen noch Antworten und Nachrichten der alten Verbindung
// eintreffen (sie waren schon unterwegs). Sie duerfen nie in der Liste eines anderen Raums landen
// (docs/spec-chat-oberflaeche.md, Abschnitt 5.3, S4), und ein Abbruch durch leave() loest keine
// Neuverbindung aus. Jede Verbindung hat ihr eigenes Flag und verwirft nach leave() alles.
export function joinRoom(options) {
  const controller = new AbortController();
  const delays = options.reconnectDelaysMs === undefined ? RECONNECT_DELAYS_MS : options.reconnectDelaysMs;
  const sleepFunction = options.sleepImpl === undefined ? sleep : options.sleepImpl;
  let isLeft = false;

  // Holt den Verlauf und nimmt ihn in den Speicher auf. Der Speicher nimmt nur ids auf, die er noch nicht
  // kennt, deshalb entstehen keine Doppelten. Gibt true zurueck, wenn es geklappt hat.
  async function loadHistoryIntoStore() {
    try {
      const messages = await fetchHistory(options.roomId, options.fetchImpl, controller.signal);
      if (isLeft) {
        return false;
      }
      options.store.addAll(messages);
      return true;
    } catch (error) {
      return false;
    }
  }

  // Verlauf laden, anzeigen, danach die Verbindung halten.
  async function run(markLoaded) {
    options.store.clear();
    options.onUpdate(true);
    options.onNotice('Verlauf wird geladen ...');

    let messages;
    try {
      messages = await fetchHistory(options.roomId, options.fetchImpl, controller.signal);
    } catch (error) {
      if (!isLeft) {
        options.onNotice(error.message);
      }
      markLoaded();
      return;
    }
    if (isLeft) {
      markLoaded();
      return;
    }

    options.store.addAll(messages);
    options.onNotice('');
    options.onUpdate(true);
    await keepConnected(markLoaded);
  }

  // Haelt den Strom offen: Oeffnet ihn, liest ihn, und wenn er endet (Fehler, Netz, Antwort 5xx oder
  // einfach zu Ende), zeigt sie den Hinweis, wartet und verbindet mit der neuesten bekannten
  // Nachricht als Last-Event-ID neu. Antwortet der Server mit 400 oder 409 (die id passt nicht mehr),
  // holt sie stattdessen den Verlauf neu und verbindet ohne Header. Nach einem Erfolg beginnt die
  // Wartezeit wieder bei der ersten.
  async function keepConnected(markLoaded) {
    let failedAttempts = 0;
    let useLastEventId = true;
    let isFirstAttempt = true;

    while (!isLeft) {
      const lastEventId = useLastEventId ? options.store.newestId() : null;
      const headerIsUsed = lastEventId !== null;

      const streamPromise = openStream({
        roomId: options.roomId,
        lastEventId: lastEventId,
        signal: controller.signal,
        fetchImpl: options.fetchImpl,
        onOpen: function () {
          failedAttempts = 0;
          if (!isLeft) {
            options.onNotice('');
          }
        },
        onMessage: function (message) {
          handleMessage(message);
        },
      });
      if (isFirstAttempt) {
        isFirstAttempt = false;
        markLoaded();
      }

      let failureStatus = null;
      try {
        await streamPromise;
      } catch (streamError) {
        if (streamError.status !== undefined) {
          failureStatus = streamError.status;
        }
      }
      if (isLeft) {
        return;
      }

      options.onNotice(RECONNECT_NOTICE);
      useLastEventId = true;

      const cursorIsRejected = failureStatus === 400 || failureStatus === 409;
      if (cursorIsRejected && headerIsUsed) {
        const reloaded = await loadHistoryIntoStore();
        if (isLeft) {
          return;
        }
        if (reloaded) {
          options.onUpdate(false);
          useLastEventId = false;
          continue;
        }
      }

      const delayIndex = Math.min(failedAttempts, delays.length - 1);
      const delay = delays[delayIndex];
      failedAttempts++;
      await sleepFunction(delay, controller.signal);
    }
  }

  // Nimmt eine Nachricht aus dem Strom entgegen. Nachrichten eines anderen Raums und bekannte ids
  // (zum Beispiel schon im Verlauf oder beim Nachholen nochmals geschickt) werden nicht angezeigt.
  function handleMessage(message) {
    if (isLeft) {
      return;
    }
    if (message.roomId !== options.roomId) {
      return;
    }
    const wasAdded = options.store.add(message);
    if (wasAdded) {
      options.onUpdate(false);
    }
  }

  let markLoaded;
  const loaded = new Promise(function (resolve) {
    markLoaded = resolve;
  });
  const finished = run(markLoaded);

  return {
    // Beendet die Verbindung: Anfragen und Warten werden abgebrochen, spaete Nachrichten werden verworfen,
    // und es gibt keine Neuverbindung mehr.
    leave: function () {
      isLeft = true;
      controller.abort();
    },
    loaded: loaded,
    finished: finished,
  };
}

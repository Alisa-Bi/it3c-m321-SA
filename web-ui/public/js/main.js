// Einstiegspunkt der Seite: verdrahtet die beiden Bildschirme "Anmelden" und "Chat" und laedt beim
// Betreten eines Raums den Verlauf.
// Die Funktionen bekommen das Dokument, den Speicher und die fetch-Funktion als Parameter. So kann ein
// Test sie mit einer simulierten Seite (jsdom) und einem Server-Ersatz aufrufen. Beim Laden im Browser
// startet die Seite am Dateiende von selbst.

import { ROOMS, findRoomById } from './rooms.js';
import { validateName, saveIdentity, loadIdentity, clearIdentity } from './identity.js';
import { fetchHistory } from './api.js';
import { MessageStore } from './message-store.js';
import { renderMessageList, isNearBottom } from './render.js';
import { openStream } from './connection.js';
import { validateContent, updateSendButton, showSendError, submitMessage } from './composer.js';

// Zeigt genau einen der beiden Bildschirme: "login" oder "chat".
function showScreen(doc, screenName) {
  const loginScreen = doc.getElementById('login-screen');
  const chatScreen = doc.getElementById('chat-screen');
  loginScreen.hidden = screenName !== 'login';
  chatScreen.hidden = screenName !== 'chat';
}

// Fuellt die Raumauswahl aus der festen Raumliste. Der Text kommt per textContent in die Seite.
function fillRoomSelect(doc) {
  const roomSelect = doc.getElementById('room-select');
  for (let i = 0; i < ROOMS.length; i++) {
    const room = ROOMS[i];
    const option = doc.createElement('option');
    option.value = room.id;
    option.textContent = room.name;
    roomSelect.appendChild(option);
  }
}

// Zeigt eine Fehlermeldung im Anmeldeformular (leerer Text entfernt sie).
function showLoginMessage(doc, text) {
  doc.getElementById('login-message').textContent = text;
}

// Zeigt einen Hinweis ueber der Nachrichtenliste, zum Beispiel "Verlauf wird geladen ...". Ein leerer
// Text entfernt den Hinweis.
function showChatNotice(doc, text) {
  doc.getElementById('chat-notice').textContent = text;
}

// So weit (in Pixeln) darf die Liste vom unteren Rand entfernt sein, damit sie bei einer neuen
// Nachricht weiter nach unten scrollt.
const STICK_TO_BOTTOM_PIXELS = 80;

// Zeichnet die Nachrichtenliste neu. Danach steht die Liste unten, wenn "forceBottom" gesetzt ist (beim
// Laden des Verlaufs) oder die Person vorher schon (fast) unten war. Hat sie nach oben gescrollt, bleibt
// die Position stehen.
function drawMessages(app, identity, forceBottom) {
  const container = app.doc.getElementById('message-list');
  const wasNearBottom = isNearBottom(container, STICK_TO_BOTTOM_PIXELS);
  const messages = app.store.getAll();
  const previousScrollTop = container.scrollTop;
  renderMessageList(app.doc, container, messages, identity.senderId);
  if (forceBottom || wasNearBottom) {
    container.scrollTop = container.scrollHeight;
  } else {
    container.scrollTop = previousScrollTop;
  }
}

// Wird fuer jede Nachricht aus dem Strom aufgerufen. Nachrichten eines anderen Raums und bekannte
// ids (zum Beispiel schon im Verlauf) werden nicht angezeigt. Die Nummer "streamNumber" gehoert zur
// Verbindung, die die Nachricht geliefert hat: Eine Nachricht einer alten Verbindung wird verworfen.
function handleStreamMessage(app, identity, streamNumber, message) {
  if (streamNumber !== app.streamNumber) {
    return;
  }
  if (message.roomId !== identity.roomId) {
    return;
  }
  const wasAdded = app.store.add(message);
  if (wasAdded) {
    drawMessages(app, identity, false);
  }
}

// Beendet die laufende Verbindung zum Strom (falls es eine gibt) und macht ihre Nummer ungueltig.
function stopStream(app) {
  app.streamNumber += 1;
  if (app.streamController !== null) {
    app.streamController.abort();
    app.streamController = null;
  }
}

// Oeffnet den Strom des Raums. Als Last-Event-ID dient die neueste Nachricht, die die Seite schon hat
// (aus dem Verlauf), damit der Server nur nachliefert, was dazwischen kam. Bei einem leeren Raum gibt es
// keine id und die Seite verbindet ohne Header. Die Neuverbindung nach einem Abbruch kommt in Schritt 8.
function startStream(app, identity) {
  stopStream(app);
  const streamNumber = app.streamNumber;
  const controller = new AbortController();
  app.streamController = controller;

  const lastEventId = app.store.newestId();
  const streamPromise = openStream({
    roomId: identity.roomId,
    lastEventId: lastEventId,
    signal: controller.signal,
    fetchImpl: app.fetchImpl,
    onMessage: function (message) {
      handleStreamMessage(app, identity, streamNumber, message);
    },
  });

  // Der Strom ist zu Ende: durch einen Fehler (Netz, Antwort 502) oder weil der Server ihn geschlossen hat.
  // Wurde er mit Absicht beendet (Verlassen), ist die Nummer veraltet und es passiert nichts.
  function handleStreamEnded() {
    const wasStoppedOnPurpose = streamNumber !== app.streamNumber;
    if (wasStoppedOnPurpose) {
      return;
    }
    showChatNotice(app.doc, 'Verbindung getrennt. Lade die Seite neu, um dich wieder zu verbinden.');
  }
  app.pendingStream = streamPromise.then(handleStreamEnded, handleStreamEnded);
}

// Laedt den Verlauf des Raums, zeigt ihn und oeffnet danach den Strom. Waehrend des Wartens kann die Person "Verlassen" klicken
// oder einen anderen Raum betreten. Dafuer gibt es die laufende Nummer "loadNumber": Kommt eine Antwort
// zu einer veralteten Nummer an, wird sie verworfen. So landet nie der Verlauf eines alten Raums in
// einem neuen.
async function loadHistory(app, identity) {
  app.loadNumber += 1;
  const thisLoadNumber = app.loadNumber;

  app.store.clear();
  drawMessages(app, identity, true);
  showChatNotice(app.doc, 'Verlauf wird geladen ...');

  let messages;
  try {
    messages = await fetchHistory(identity.roomId, app.fetchImpl);
  } catch (error) {
    if (thisLoadNumber === app.loadNumber) {
      showChatNotice(app.doc, error.message);
    }
    return;
  }

  if (thisLoadNumber !== app.loadNumber) {
    return;
  }
  app.store.addAll(messages);
  showChatNotice(app.doc, '');
  drawMessages(app, identity, true);
  startStream(app, identity);
}

// Zeigt den Chat-Bildschirm fuer die gespeicherte Identitaet und startet das Laden des Verlaufs.
// Gibt das Versprechen des Ladens zurueck, auf das ein Test warten kann.
function showChat(app, identity) {
  const room = findRoomById(identity.roomId);
  const roomName = room === null ? 'Unbekannter Raum' : room.name;
  app.doc.getElementById('chat-room-name').textContent = roomName;
  app.doc.getElementById('chat-user-name').textContent = identity.name;
  showScreen(app.doc, 'chat');
  app.pendingLoad = loadHistory(app, identity);
}

// Wird beim Klick auf "Beitreten" (oder Enter im Namensfeld) aufgerufen. Ist der Name ungueltig,
// bleibt der Bildschirm stehen und eine Meldung erklaert warum. Sonst wird gespeichert und der Chat gezeigt.
function handleJoin(app) {
  const nameInput = app.doc.getElementById('name-input');
  const roomSelect = app.doc.getElementById('room-select');

  const check = validateName(nameInput.value);
  if (!check.valid) {
    showLoginMessage(app.doc, check.message);
    return;
  }

  showLoginMessage(app.doc, '');
  saveIdentity(app.storage, check.name, roomSelect.value);
  const identity = loadIdentity(app.storage);
  showChat(app, identity);
}

// Schickt den Text im Eingabefeld ab (Knopf "Senden" oder Enter). Bei leerem Text passiert nichts.
// Waehrend ein Senden laeuft, ist ein zweites gesperrt, damit ein doppelter Tastendruck keine
// Nachricht doppelt verschickt. Der Text im Feld bleibt, wenn das Senden scheitert (Szenario S7).
async function trySend(app) {
  if (app.isSending) {
    return;
  }
  const identity = loadIdentity(app.storage);
  if (identity === null) {
    return;
  }

  const inputElement = app.doc.getElementById('message-input');
  const buttonElement = app.doc.getElementById('send-button');
  const errorElement = app.doc.getElementById('send-error');

  const check = validateContent(inputElement.value);
  if (check.text === '') {
    return;
  }

  app.isSending = true;
  buttonElement.disabled = true;
  try {
    await submitMessage({ input: inputElement, error: errorElement }, identity, app.fetchImpl);
  } finally {
    app.isSending = false;
    updateSendButton(inputElement, buttonElement);
    inputElement.focus();
  }
}

// Verdrahtet die Eingabezeile: Knopf-Zustand beim Tippen, Enter sendet, Shift+Enter macht eine neue Zeile.
function wireComposer(app) {
  const doc = app.doc;
  const composerForm = doc.getElementById('composer-form');
  const inputElement = doc.getElementById('message-input');
  const buttonElement = doc.getElementById('send-button');
  const errorElement = doc.getElementById('send-error');

  composerForm.addEventListener('submit', function (event) {
    event.preventDefault();
    app.pendingSend = trySend(app);
  });

  // Beim Tippen: Knopf an- oder ausschalten und eine alte Fehlermeldung entfernen.
  inputElement.addEventListener('input', function () {
    updateSendButton(inputElement, buttonElement);
    showSendError(errorElement, '');
  });

  // Enter allein sendet. Shift+Enter bleibt eine neue Zeile. Waehrend eine Eingabemethode (zum Beispiel
  // fuer Chinesisch) einen Vorschlag bestaetigt, ist "isComposing" wahr: Dann darf Enter nicht senden.
  inputElement.addEventListener('keydown', function (event) {
    const isPlainEnter = event.key === 'Enter' && !event.shiftKey && !event.isComposing;
    if (!isPlainEnter) {
      return;
    }
    event.preventDefault();
    app.pendingSend = trySend(app);
  });
}

// Wird beim Klick auf "Verlassen" aufgerufen: laufende Ladevorgaenge ungueltig machen, alles
// vergessen und zurueck zum Anmelden.
function handleLeave(app) {
  app.loadNumber += 1;
  stopStream(app);
  app.store.clear();
  clearIdentity(app.storage);
  app.doc.getElementById('name-input').value = '';
  showLoginMessage(app.doc, '');
  showChatNotice(app.doc, '');
  app.doc.getElementById('message-input').value = '';
  showSendError(app.doc.getElementById('send-error'), '');
  updateSendButton(app.doc.getElementById('message-input'), app.doc.getElementById('send-button'));
  showScreen(app.doc, 'login');
}

// Startet die Seite: Raumauswahl fuellen, Knoepfe verdrahten und, falls dieses Fenster schon beigetreten
// war (Neuladen), direkt den Chat zeigen. "fetchImpl" ist optional (im Browser gilt fetch).
// Gibt ein Objekt zurueck, mit dem ein Test auf das Ende des Ladens warten kann.
export function startApp(doc, storage, fetchImpl) {
  const app = {
    doc: doc,
    storage: storage,
    fetchImpl: fetchImpl,
    store: new MessageStore(),
    loadNumber: 0,
    pendingLoad: Promise.resolve(),
    isSending: false,
    pendingSend: Promise.resolve(),
    streamNumber: 0,
    streamController: null,
    pendingStream: Promise.resolve(),
  };

  fillRoomSelect(doc);
  wireComposer(app);

  const loginForm = doc.getElementById('login-form');
  loginForm.addEventListener('submit', function (event) {
    event.preventDefault();
    handleJoin(app);
  });

  const leaveButton = doc.getElementById('leave-button');
  leaveButton.addEventListener('click', function () {
    handleLeave(app);
  });

  const savedIdentity = loadIdentity(storage);
  if (savedIdentity === null) {
    showScreen(doc, 'login');
  } else {
    showChat(app, savedIdentity);
  }

  return {
    // Wartet, bis der zuletzt gestartete Ladevorgang des Verlaufs fertig ist.
    waitForLoad: function () {
      return app.pendingLoad;
    },
    // Wartet, bis der zuletzt geoeffnete Strom beendet ist (Ende, Fehler oder Abbruch).
    waitForStream: function () {
      return app.pendingStream;
    },
    // Wartet, bis das zuletzt gestartete Senden fertig ist.
    waitForSend: function () {
      return app.pendingSend;
    },
  };
}

// Im Browser gibt es "document": dann startet die Seite sofort. In Tests (ohne Browser) passiert beim
// Import nichts, der Test ruft startApp selbst auf.
if (typeof document !== 'undefined') {
  startApp(document, window.sessionStorage);
}

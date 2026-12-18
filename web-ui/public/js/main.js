// Einstiegspunkt der Seite: verdrahtet die beiden Bildschirme "Anmelden" und "Chat" und laedt beim
// Betreten eines Raums den Verlauf.
// Die Funktionen bekommen das Dokument, den Speicher und die fetch-Funktion als Parameter. So kann ein
// Test sie mit einer simulierten Seite (jsdom) und einem Server-Ersatz aufrufen. Beim Laden im Browser
// startet die Seite am Dateiende von selbst.

import { ROOMS, findRoomById } from './rooms.js';
import { validateName, saveIdentity, loadIdentity, clearIdentity } from './identity.js';
import { fetchHistory } from './api.js';
import { MessageStore } from './message-store.js';
import { renderMessageList } from './render.js';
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

// Zeichnet die Nachrichtenliste neu und scrollt ganz nach unten (die neueste Nachricht ist unten).
function drawMessages(app, identity) {
  const container = app.doc.getElementById('message-list');
  const messages = app.store.getAll();
  renderMessageList(app.doc, container, messages, identity.senderId);
  container.scrollTop = container.scrollHeight;
}

// Laedt den Verlauf des Raums und zeigt ihn. Waehrend des Wartens kann die Person "Verlassen" klicken
// oder einen anderen Raum betreten. Dafuer gibt es die laufende Nummer "loadNumber": Kommt eine Antwort
// zu einer veralteten Nummer an, wird sie verworfen. So landet nie der Verlauf eines alten Raums in
// einem neuen.
async function loadHistory(app, identity) {
  app.loadNumber += 1;
  const thisLoadNumber = app.loadNumber;

  app.store.clear();
  drawMessages(app, identity);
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
  drawMessages(app, identity);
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

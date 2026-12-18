// Einstiegspunkt der Seite: verdrahtet die beiden Bildschirme "Anmelden" und "Chat". Beim Betreten oder
// Wechseln eines Raums laedt sie den Verlauf und oeffnet den Live-Strom (der Ablauf steckt in joinRoom,
// connection.js).
// Die Funktionen bekommen das Dokument, den Speicher und die fetch-Funktion als Parameter. So kann ein
// Test sie mit einer simulierten Seite (jsdom) und einem Server-Ersatz aufrufen. Beim Laden im Browser
// startet die Seite am Dateiende von selbst.

import { ROOMS, findRoomById } from './rooms.js';
import { validateName, saveIdentity, loadIdentity, clearIdentity } from './identity.js';
import { MessageStore } from './message-store.js';
import { renderMessageList, isNearBottom } from './render.js';
import { joinRoom } from './connection.js';
import { validateContent, updateSendButton, showSendError, submitMessage, growInput } from './composer.js';
import { AVATARS, DEFAULT_AVATAR_ID } from './avatars.js';
import { BACKGROUNDS, loadBackground, saveBackground } from './backgrounds.js';

// So weit (in Pixeln) darf die Liste vom unteren Rand entfernt sein, damit sie bei einer neuen
// Nachricht weiter nach unten scrollt.
const STICK_TO_BOTTOM_PIXELS = 80;

// Zeigt genau einen der beiden Bildschirme: "login" oder "chat".
function showScreen(doc, screenName) {
  const loginScreen = doc.getElementById('login-screen');
  const chatScreen = doc.getElementById('chat-screen');
  loginScreen.hidden = screenName !== 'login';
  chatScreen.hidden = screenName !== 'chat';
}

// Fuellt eine Raumauswahl (beim Anmelden und im Kopf des Chats) aus der festen Raumliste.
// Der Text kommt per textContent in die Seite.
function fillRoomSelect(doc, selectId) {
  const roomSelect = doc.getElementById(selectId);
  for (let i = 0; i < ROOMS.length; i++) {
    const room = ROOMS[i];
    const option = doc.createElement('option');
    option.value = room.id;
    option.textContent = room.name;
    roomSelect.appendChild(option);
  }
}

// Baut die Auswahl der Icons im Anmeldeformular: je Icon ein Auswahlknopf (radio) mit dem Bild. Das
// Standard-Icon ist vorgewaehlt. Namen und Bilder kommen aus der festen Liste in avatars.js.
function fillAvatarPicker(doc) {
  const picker = doc.getElementById('avatar-picker');
  for (let i = 0; i < AVATARS.length; i++) {
    const avatar = AVATARS[i];

    const label = doc.createElement('label');
    label.className = 'avatar-option';
    label.setAttribute('title', avatar.name);

    const radio = doc.createElement('input');
    radio.setAttribute('type', 'radio');
    radio.setAttribute('name', 'avatar');
    radio.value = avatar.id;
    radio.checked = avatar.id === DEFAULT_AVATAR_ID;

    const image = doc.createElement('img');
    image.setAttribute('src', 'img/avatars/' + avatar.file);
    image.setAttribute('alt', avatar.name);
    image.setAttribute('width', '48');
    image.setAttribute('height', '48');

    label.appendChild(radio);
    label.appendChild(image);
    picker.appendChild(label);
  }
}

// Gibt die id des gewaehlten Icons zurueck (oder das Standard-Icon, falls keins gewaehlt ist).
function readChosenAvatarId(doc) {
  const chosenRadio = doc.querySelector('input[name="avatar"]:checked');
  if (chosenRadio === null) {
    return DEFAULT_AVATAR_ID;
  }
  return chosenRadio.value;
}

// Fuellt eine Auswahl der Hintergruende (beim Anmelden und in der Kopfzeile) aus der festen Liste.
function fillBackgroundSelect(doc, selectId) {
  const backgroundSelect = doc.getElementById(selectId);
  for (let i = 0; i < BACKGROUNDS.length; i++) {
    const background = BACKGROUNDS[i];
    const option = doc.createElement('option');
    option.value = background.id;
    option.textContent = background.name;
    backgroundSelect.appendChild(option);
  }
}

// Zeigt einen Hintergrund (Attribut am body, das style.css auswertet), stellt beide Auswahlen darauf ein und
// merkt ihn sich.
function applyBackground(app, backgroundId) {
  app.doc.body.setAttribute('data-background', backgroundId);
  app.doc.getElementById('background-select').value = backgroundId;
  app.doc.getElementById('background-switch').value = backgroundId;
  try {
    saveBackground(app.backgroundStorage, backgroundId);
  } catch (error) {
    // Der Speicher verweigert das Schreiben: Der Hintergrund gilt dann nur bis zum Neuladen.
  }
}

// Der Speicher fuer den Hintergrund. Im Browser ist das localStorage. Fehlt er oder wirft er einen Fehler
// (zum Beispiel bei gesperrtem Speicher), gilt ein Speicher im Arbeitsspeicher: Die Wahl gilt dann nur bis zum
// Neuladen, die Seite funktioniert aber.
function chooseBackgroundStorage(settings) {
  if (settings.backgroundStorage !== undefined) {
    return settings.backgroundStorage;
  }
  const values = new Map();
  return {
    getItem: function (key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem: function (key, value) {
      values.set(key, value);
    },
  };
}

// Zeigt eine Fehlermeldung im Anmeldeformular (leerer Text entfernt sie).
function showLoginMessage(doc, text) {
  doc.getElementById('login-message').textContent = text;
}

// Zeigt einen Hinweis ueber der Nachrichtenliste, zum Beispiel "Verlauf wird geladen ...". Ein leerer
// Text entfernt den Hinweis.
function showChatNotice(app, text) {
  app.doc.getElementById('chat-notice').textContent = text;
  updateEmptyHint(app);
}

// Zeigt "Noch keiner da, schreib was!" nur, solange der Raum leer ist und kein anderer Hinweis
// (Laden, Fehler, Verbindung getrennt) darueber steht.
function updateEmptyHint(app) {
  const roomIsEmpty = app.store.getAll().length === 0;
  const noticeIsEmpty = app.doc.getElementById('chat-notice').textContent === '';
  app.doc.getElementById('empty-hint').hidden = !(roomIsEmpty && noticeIsEmpty);
}

// Merkt sich, welche Nachrichten schon gezeichnet wurden. Eine neue bekommt die Klasse "chat-message-new",
// die sie sanft einblendet (style.css). Beim Laden des Verlaufs ("animate" falsch) blendet nichts ein.
function markNewMessages(app, container, animate) {
  const elements = container.children;
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const messageId = element.getAttribute('data-message-id');
    if (!app.drawnIds.has(messageId)) {
      app.drawnIds.add(messageId);
      if (animate) {
        element.classList.add('chat-message-new');
      }
    }
  }
}

// Zeichnet die Nachrichtenliste neu. Danach steht die Liste unten, wenn "forceBottom" gesetzt ist (beim
// Laden des Verlaufs) oder die Person vorher schon (fast) unten war. Hat sie nach oben gescrollt, bleibt
// die Position stehen.
function drawMessages(app, identity, forceBottom) {
  const container = app.doc.getElementById('message-list');
  const wasNearBottom = isNearBottom(container, STICK_TO_BOTTOM_PIXELS);
  const messages = app.store.getAll();
  const previousScrollTop = container.scrollTop;
  renderMessageList(app.doc, container, messages, identity.senderId);
  markNewMessages(app, container, !forceBottom);
  updateEmptyHint(app);
  if (forceBottom || wasNearBottom) {
    container.scrollTop = container.scrollHeight;
  } else {
    container.scrollTop = previousScrollTop;
  }
}

// Beendet die Verbindung zum aktuellen Raum (falls es eine gibt): Anfragen werden abgebrochen, spaete
// Nachrichten der alten Verbindung werden verworfen.
function leaveCurrentRoom(app) {
  if (app.connection !== null) {
    app.connection.leave();
    app.connection = null;
  }
}

// Betritt den Raum der Identitaet: Verlauf laden, anzeigen, Strom oeffnen. Eine noch bestehende
// Verbindung zu einem anderen Raum wird vorher beendet, damit nie zwei Raeume gleichzeitig laufen.
function enterRoom(app, identity) {
  leaveCurrentRoom(app);
  app.drawnIds = new Set();
  app.connection = joinRoom({
    roomId: identity.roomId,
    store: app.store,
    fetchImpl: app.fetchImpl,
    reconnectDelaysMs: app.settings.reconnectDelaysMs,
    sleepImpl: app.settings.sleepImpl,
    onUpdate: function (forceBottom) {
      drawMessages(app, identity, forceBottom);
    },
    onNotice: function (text) {
      showChatNotice(app, text);
    },
  });
  app.pendingLoad = app.connection.loaded;
  app.pendingStream = app.connection.finished;
}

// Zeigt den Chat-Bildschirm fuer die gespeicherte Identitaet (Raumname, Raumauswahl, eigener Name)
// und betritt den Raum.
function showChat(app, identity) {
  const room = findRoomById(identity.roomId);
  const roomName = room === null ? 'Unbekannter Raum' : room.name;
  app.doc.getElementById('chat-room-name').textContent = roomName;
  app.doc.getElementById('chat-user-name').textContent = identity.name;
  app.doc.getElementById('room-switch').value = identity.roomId;
  showScreen(app.doc, 'chat');
  enterRoom(app, identity);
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
  saveIdentity(app.storage, check.name, roomSelect.value, readChosenAvatarId(app.doc));
  const identity = loadIdentity(app.storage);
  showChat(app, identity);
}

// Wird bei der Wahl eines anderen Raums in der Kopfzeile aufgerufen: neuen Raum speichern (die senderId
// bleibt gleich, und nach einem Neuladen bleibt man im neuen Raum), alten Verlauf und Strom beenden,
// den Verlauf des neuen Raums laden und den neuen Strom oeffnen. Es gibt kein Neuladen der Seite.
function handleRoomSwitch(app) {
  const newRoomId = app.doc.getElementById('room-switch').value;
  const oldIdentity = loadIdentity(app.storage);
  if (oldIdentity === null || oldIdentity.roomId === newRoomId) {
    return;
  }

  saveIdentity(app.storage, oldIdentity.name, newRoomId, oldIdentity.avatar);
  const newIdentity = loadIdentity(app.storage);
  showSendError(app.doc.getElementById('send-error'), '');
  showChat(app, newIdentity);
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
    growInput(inputElement);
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
    growInput(inputElement);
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

// Wird beim Klick auf "Verlassen" aufgerufen: die Verbindung beenden, alles vergessen und zurueck zum
// Anmelden.
function handleLeave(app) {
  leaveCurrentRoom(app);
  app.store.clear();
  clearIdentity(app.storage);
  app.doc.getElementById('name-input').value = '';
  showLoginMessage(app.doc, '');
  showChatNotice(app, '');
  app.doc.getElementById('message-input').value = '';
  showSendError(app.doc.getElementById('send-error'), '');
  updateSendButton(app.doc.getElementById('message-input'), app.doc.getElementById('send-button'));
  showScreen(app.doc, 'login');
}

// Startet die Seite: Raumauswahlen fuellen, Knoepfe verdrahten und, falls dieses Fenster schon beigetreten
// war (Neuladen), direkt den Chat im gespeicherten Raum zeigen. "fetchImpl" ist optional (im Browser gilt
// fetch). "settings" ist ebenfalls optional und nur fuer Tests: Wartezeiten und Warte-Funktion der
// Neuverbindung (reconnectDelaysMs, sleepImpl). Gibt ein Objekt zurueck, mit dem ein Test auf das Ende von Vorgaengen warten kann.
export function startApp(doc, storage, fetchImpl, settings) {
  const app = {
    doc: doc,
    storage: storage,
    fetchImpl: fetchImpl,
    settings: settings === undefined ? {} : settings,
    backgroundStorage: null,
    store: new MessageStore(),
    drawnIds: new Set(),
    connection: null,
    pendingLoad: Promise.resolve(),
    pendingStream: Promise.resolve(),
    isSending: false,
    pendingSend: Promise.resolve(),
  };

  app.backgroundStorage = chooseBackgroundStorage(app.settings);
  fillRoomSelect(doc, 'room-select');
  fillRoomSelect(doc, 'room-switch');
  fillAvatarPicker(doc);
  fillBackgroundSelect(doc, 'background-select');
  fillBackgroundSelect(doc, 'background-switch');
  applyBackground(app, loadBackground(app.backgroundStorage));
  const backgroundSelectIds = ['background-select', 'background-switch'];
  for (let i = 0; i < backgroundSelectIds.length; i++) {
    doc.getElementById(backgroundSelectIds[i]).addEventListener('change', function (event) {
      applyBackground(app, event.target.value);
    });
  }
  wireComposer(app);

  const loginForm = doc.getElementById('login-form');
  loginForm.addEventListener('submit', function (event) {
    event.preventDefault();
    handleJoin(app);
  });

  const roomSwitch = doc.getElementById('room-switch');
  roomSwitch.addEventListener('change', function () {
    handleRoomSwitch(app);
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
    // Wartet, bis der zuletzt betretene Raum seinen Verlauf angezeigt und den Strom angefordert hat.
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

// Gibt den localStorage des Browsers zurueck, oder undefined, wenn der Browser den Zugriff verweigert
// (dann gilt ein Speicher im Arbeitsspeicher, siehe chooseBackgroundStorage).
function findBrowserLocalStorage() {
  try {
    return window.localStorage;
  } catch (error) {
    return undefined;
  }
}

// Im Browser gibt es "document": dann startet die Seite sofort. In Tests (ohne Browser) passiert beim
// Import nichts, der Test ruft startApp selbst auf.
if (typeof document !== 'undefined') {
  startApp(document, window.sessionStorage, undefined, { backgroundStorage: findBrowserLocalStorage() });
}

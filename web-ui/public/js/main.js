// Einstiegspunkt der Seite: verdrahtet die beiden Bildschirme "Anmelden" und "Chat".
// Die Funktionen bekommen das Dokument und den Speicher als Parameter. So kann ein Test sie mit einer
// simulierten Seite (jsdom) aufrufen. Beim Laden im Browser startet die Seite am Dateiende von selbst.

import { ROOMS, findRoomById } from './rooms.js';
import { validateName, saveIdentity, loadIdentity, clearIdentity } from './identity.js';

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

// Zeigt den Chat-Bildschirm fuer die gespeicherte Identitaet (vorerst nur Raumname und eigener Name).
function showChat(doc, identity) {
  const room = findRoomById(identity.roomId);
  const roomName = room === null ? 'Unbekannter Raum' : room.name;
  doc.getElementById('chat-room-name').textContent = roomName;
  doc.getElementById('chat-user-name').textContent = identity.name;
  showScreen(doc, 'chat');
}

// Zeigt eine Fehlermeldung im Anmeldeformular (leerer Text entfernt sie).
function showLoginMessage(doc, text) {
  doc.getElementById('login-message').textContent = text;
}

// Wird beim Klick auf "Beitreten" (oder Enter im Namensfeld) aufgerufen. Ist der Name ungueltig,
// bleibt der Bildschirm stehen und eine Meldung erklaert warum. Sonst wird gespeichert und der Chat gezeigt.
function handleJoin(doc, storage) {
  const nameInput = doc.getElementById('name-input');
  const roomSelect = doc.getElementById('room-select');

  const check = validateName(nameInput.value);
  if (!check.valid) {
    showLoginMessage(doc, check.message);
    return;
  }

  showLoginMessage(doc, '');
  saveIdentity(storage, check.name, roomSelect.value);
  const identity = loadIdentity(storage);
  showChat(doc, identity);
}

// Wird beim Klick auf "Verlassen" aufgerufen: alles vergessen und zurueck zum Anmelden.
function handleLeave(doc, storage) {
  clearIdentity(storage);
  doc.getElementById('name-input').value = '';
  showLoginMessage(doc, '');
  showScreen(doc, 'login');
}

// Startet die Seite: Raumauswahl fuellen, Knoepfe verdrahten und, falls dieses Fenster schon beigetreten
// war (Neuladen), direkt den Chat zeigen.
export function startApp(doc, storage) {
  fillRoomSelect(doc);

  const loginForm = doc.getElementById('login-form');
  loginForm.addEventListener('submit', function (event) {
    event.preventDefault();
    handleJoin(doc, storage);
  });

  const leaveButton = doc.getElementById('leave-button');
  leaveButton.addEventListener('click', function () {
    handleLeave(doc, storage);
  });

  const savedIdentity = loadIdentity(storage);
  if (savedIdentity === null) {
    showScreen(doc, 'login');
  } else {
    showChat(doc, savedIdentity);
  }
}

// Im Browser gibt es "document": dann startet die Seite sofort. In Tests (ohne Browser) passiert beim
// Import nichts, der Test ruft startApp selbst auf.
if (typeof document !== 'undefined') {
  startApp(document, window.sessionStorage);
}

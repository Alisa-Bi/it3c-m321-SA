// Die Eingabe von Nachrichten: pruefen, senden, Fehler anzeigen. Wichtigste Regel (Szenario S7): Der Text
// der Person geht nie verloren. Das Eingabefeld wird nur nach einem erfolgreichen Senden geleert.
// Die gesendete Nachricht wird NICHT vorab in die Liste eingefuegt. Sie erscheint spaeter ueber den
// Live-Strom (docs/spec-chat-oberflaeche.md, Abschnitt 3.3), damit nichts doppelt erscheint.
// Die Funktionen bekommen die Elemente als Parameter, damit sie sich ohne Browser testen lassen.

import { sendMessage } from './api.js';
import { buildSenderId } from './avatars.js';

// So viele Bytes (UTF-8) darf eine Nachricht hoechstens haben. Der Wert entspricht CHAT_MAX_CONTENT_BYTES
// im chat-service (Standard 4096). Ein Umlaut braucht zwei Bytes, ein Emoji vier.
const MAX_CONTENT_BYTES = 4096;

// Prueft den Text einer Nachricht. Gibt { sendable, text, message } zurueck:
// - "text" ist der Text ohne Leerzeichen am Rand (das wird gesendet),
// - "sendable" sagt, ob gesendet werden darf,
// - "message" erklaert, warum nicht (leer, wenn der Text bloss leer ist: das braucht keine Erklaerung,
//   der Knopf ist dann ausgegraut).
export function validateContent(rawText) {
  const text = String(rawText).trim();
  if (text === '') {
    return { sendable: false, text: text, message: '' };
  }

  const encoder = new TextEncoder();
  const byteCount = encoder.encode(text).length;
  if (byteCount > MAX_CONTENT_BYTES) {
    const message = 'Die Nachricht ist zu lang (' + byteCount + ' Bytes, erlaubt sind höchstens ' + MAX_CONTENT_BYTES + '). Bitte kürze sie.';
    return { sendable: false, text: text, message: message };
  }
  return { sendable: true, text: text, message: '' };
}

// Schaltet den Knopf "Senden": ausgegraut, solange der Text leer ist oder nur Leerzeichen enthaelt.
export function updateSendButton(inputElement, buttonElement) {
  const check = validateContent(inputElement.value);
  const isEmpty = check.text === '';
  buttonElement.disabled = isEmpty;
}

// Zeigt eine Meldung unter dem Eingabefeld (leerer Text entfernt sie).
export function showSendError(errorElement, text) {
  errorElement.textContent = text;
}

// Prueft, sendet und raeumt auf. Gibt true zurueck, wenn die Nachricht angenommen wurde.
// - Nicht sendbar (leer oder zu lang): kein Aufruf an den Server, bei "zu lang" erscheint die Meldung.
// - Erfolg: Das Feld wird geleert, aber nur, wenn die Person waehrend des Sendens nichts Neues getippt hat.
// - Fehler: Die Meldung erklaert, was passiert ist, und der Text bleibt im Feld.
export async function submitMessage(elements, identity, fetchImpl) {
  const inputElement = elements.input;
  const errorElement = elements.error;
  const sentValue = inputElement.value;

  const check = validateContent(sentValue);
  if (!check.sendable) {
    showSendError(errorElement, check.message);
    return false;
  }

  const message = {
    roomId: identity.roomId,
    senderId: buildSenderId(identity.senderId, identity.avatar),
    senderName: identity.name,
    content: check.text,
  };

  try {
    await sendMessage(message, fetchImpl);
  } catch (error) {
    showSendError(errorElement, 'Senden fehlgeschlagen: ' + error.message + ' Dein Text bleibt erhalten.');
    return false;
  }

  showSendError(errorElement, '');
  const valueUnchanged = inputElement.value === sentValue;
  if (valueUnchanged) {
    inputElement.value = '';
  }
  return true;
}

// Hoechstens so viele Pixel hoch darf das Eingabefeld werden (etwa fuenf Zeilen). Darueber scrollt es.
const INPUT_MAX_HEIGHT_PIXELS = 130;

// Passt die Hoehe des Eingabefelds an den Text an: Es waechst mit dem Text bis zur Obergrenze und scrollt danach.
// Erst wird die Hoehe zurueckgesetzt, damit das Feld auch wieder schrumpft, wenn Text geloescht wird.
export function growInput(inputElement) {
  inputElement.style.height = 'auto';
  const wantedHeight = Math.min(inputElement.scrollHeight, INPUT_MAX_HEIGHT_PIXELS);
  inputElement.style.height = wantedHeight + 'px';
}

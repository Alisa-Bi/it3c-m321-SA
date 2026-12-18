// Baut Nachrichten als Elemente der Seite. Wichtigste Regel (docs/spec-chat-oberflaeche.md, 3.4):
// Der Text anderer Personen kommt AUSSCHLIESSLICH ueber textContent in die Seite. Dadurch behandelt der
// Browser ihn immer als Text und nie als Markup: "<img src=x onerror=...>" erscheint als diese Zeichen
// und fuehrt nichts aus. Das Modul bekommt das Dokument als Parameter, damit es sich ohne Browser testen laesst.

import { parseSentAt, formatTime } from './time.js';
import { parseSenderId, chooseAvatarForSender } from './avatars.js';

// Der Name, der bei eigenen Nachrichten statt des eigenen Namens steht.
const OWN_SENDER_LABEL = 'Du';

// Baut das Element einer Nachricht: Das Icon des Absenders und daneben die Blase mit Name, Text und Uhrzeit.
// Eigene (gleiche senderId, ohne das angehaengte Icon verglichen) bekommen die Klasse "own" und stehen
// rechts, fremde "other" und stehen links. Die Klassen legen nur das Aussehen fest (style.css).
export function renderMessage(doc, message, ownSenderId) {
  const isOwn = parseSenderId(message.senderId).baseId === ownSenderId;

  const messageElement = doc.createElement('article');
  messageElement.className = isOwn ? 'chat-message own' : 'chat-message other';
  messageElement.setAttribute('data-message-id', String(message.id));

  const avatar = chooseAvatarForSender(message.senderId);
  const avatarElement = doc.createElement('img');
  avatarElement.className = 'message-avatar';
  avatarElement.setAttribute('src', 'img/avatars/' + avatar.file);
  avatarElement.setAttribute('alt', '');
  avatarElement.setAttribute('width', '40');
  avatarElement.setAttribute('height', '40');

  const bodyElement = doc.createElement('div');
  bodyElement.className = 'message-body';

  const senderElement = doc.createElement('div');
  senderElement.className = 'message-sender';
  const senderName = message.senderName === undefined || message.senderName === null || message.senderName === '' ? 'Unbekannt' : String(message.senderName);
  senderElement.textContent = isOwn ? OWN_SENDER_LABEL : senderName;

  const textElement = doc.createElement('div');
  textElement.className = 'message-text';
  textElement.textContent = String(message.content);

  const timeElement = doc.createElement('div');
  timeElement.className = 'message-time';
  const sentAtDate = parseSentAt(message.sentAt);
  timeElement.textContent = formatTime(sentAtDate);

  bodyElement.appendChild(senderElement);
  bodyElement.appendChild(textElement);
  bodyElement.appendChild(timeElement);
  messageElement.appendChild(avatarElement);
  messageElement.appendChild(bodyElement);
  return messageElement;
}

// Zeichnet die ganze Liste neu: erst alles Alte entfernen, dann jede Nachricht der Reihe nach anhaengen.
export function renderMessageList(doc, container, messages, ownSenderId) {
  while (container.firstChild !== null) {
    container.removeChild(container.firstChild);
  }
  for (let i = 0; i < messages.length; i++) {
    const messageElement = renderMessage(doc, messages[i], ownSenderId);
    container.appendChild(messageElement);
  }
}

// Prueft, ob die Liste (fast) ganz unten steht: hoechstens "thresholdPixels" vom unteren Rand entfernt.
// Nur dann scrollt die Seite bei einer neuen Nachricht nach unten. Hat die Person nach oben gescrollt,
// um Aelteres zu lesen, bleibt die Position stehen (docs/spec-chat-oberflaeche.md, Abschnitt 5.2).
export function isNearBottom(container, thresholdPixels) {
  const distanceToBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
  return distanceToBottom <= thresholdPixels;
}

// Der Speicher der Nachrichten eines geoeffneten Raums. Er hat zwei Aufgaben:
// 1. Keine Nachricht doppelt: Jede id wird nur einmal angenommen. Das ist die Grundlage dafuer, dass nach
//    einer Unterbrechung nichts zweimal erscheint (docs/spec-chat-oberflaeche.md, Abschnitt 3.3).
// 2. Immer dieselbe Reihenfolge: nach (sentAt, id), wie der Server sie sortiert. So sieht jedes Fenster
//    die Nachrichten in derselben Reihenfolge, egal in welcher Reihenfolge sie ankommen.
// Es werden hoechstens 500 Nachrichten gehalten, die aeltesten fallen heraus.

import { sentAtToSeconds } from './time.js';

// So viele Nachrichten bleiben hoechstens in der Liste.
const MAX_MESSAGES = 500;

// Vergleicht zwei Nachrichten fuer die Sortierung: zuerst nach Zeit, bei gleicher Zeit nach id.
// Die ids werden als Text verglichen (Kleinbuchstaben-Hex), das ergibt dieselbe Reihenfolge wie in
// PostgreSQL Byte fuer Byte. Gibt eine negative Zahl zurueck, wenn "first" zuerst kommen muss.
function compareMessages(first, second) {
  const firstSeconds = sentAtToSeconds(first.sentAt);
  const secondSeconds = sentAtToSeconds(second.sentAt);
  if (firstSeconds !== secondSeconds) {
    return firstSeconds - secondSeconds;
  }
  if (first.id < second.id) {
    return -1;
  }
  if (first.id > second.id) {
    return 1;
  }
  return 0;
}

export class MessageStore {
  // Legt einen leeren Speicher an.
  constructor() {
    this.messages = [];
    this.seenIds = new Set();
  }

  // Nimmt eine Nachricht auf, wenn ihre id neu ist. Gibt true zurueck, wenn sie aufgenommen wurde,
  // und false bei einer bekannten id oder einer Nachricht ohne gueltige id.
  add(message) {
    const hasValidId = message !== null && typeof message === 'object' && typeof message.id === 'string' && message.id !== '';
    if (!hasValidId) {
      return false;
    }
    if (this.seenIds.has(message.id)) {
      return false;
    }
    this.seenIds.add(message.id);

    // Von hinten suchen: Neue Nachrichten gehoeren fast immer ans Ende.
    let position = this.messages.length;
    while (position > 0 && compareMessages(this.messages[position - 1], message) > 0) {
      position--;
    }
    this.messages.splice(position, 0, message);

    if (this.messages.length > MAX_MESSAGES) {
      this.messages.shift();
    }
    return true;
  }

  // Nimmt mehrere Nachrichten auf (zum Beispiel den Verlauf). Gibt zurueck, wie viele neu waren.
  addAll(messages) {
    let addedCount = 0;
    for (let i = 0; i < messages.length; i++) {
      const wasAdded = this.add(messages[i]);
      if (wasAdded) {
        addedCount++;
      }
    }
    return addedCount;
  }

  // Die Nachrichten in der richtigen Reihenfolge, aelteste zuerst.
  getAll() {
    return this.messages;
  }

  // Die id der neuesten Nachricht, oder null bei einem leeren Speicher. Sie dient spaeter als
  // Last-Event-ID, damit der Server nur nachliefert, was noch fehlt.
  newestId() {
    if (this.messages.length === 0) {
      return null;
    }
    const newest = this.messages[this.messages.length - 1];
    return newest.id;
  }

  // Leert den Speicher (beim Wechsel oder Verlassen eines Raums), auch die Menge der bekannten ids.
  clear() {
    this.messages = [];
    this.seenIds = new Set();
  }
}

// Wer bin ich? Dieses Modul merkt sich Name, Raum, Icon und eine zufaellige senderId im sessionStorage.
// Der sessionStorage gilt nur fuer ein Fenster oder einen Tab. Zwei Fenster sind deshalb zwei
// verschiedene Personen, auch wenn sie denselben Namen waehlen (docs/spec-chat-oberflaeche.md, 5.1).
// Der Speicher wird als Parameter uebergeben. So laesst sich das Modul ohne Browser testen, und beim
// Import wird noch nichts angefasst.

import { findAvatarById, DEFAULT_AVATAR_ID } from './avatars.js';

// Die Schluessel, unter denen die Werte im Speicher liegen.
const KEY_NAME = 'chat.name';
const KEY_ROOM_ID = 'chat.roomId';
const KEY_SENDER_ID = 'chat.senderId';
const KEY_AVATAR = 'chat.avatar';

// Laenge des Namens in Zeichen (nach trim): mindestens 1, hoechstens 30.
const NAME_MIN_LENGTH = 1;
const NAME_MAX_LENGTH = 30;

// Prueft den eingegebenen Namen. Gibt { valid, name, message } zurueck: "name" ist der Name ohne
// Leerzeichen am Rand, "message" erklaert auf Deutsch, was nicht stimmt (leer, wenn alles in Ordnung ist).
// Gezaehlt werden Zeichen, die man sieht (ein Emoji zaehlt als eines), nicht Bytes.
export function validateName(rawName) {
  const trimmedName = String(rawName).trim();
  const characters = Array.from(trimmedName);
  const length = characters.length;

  if (length < NAME_MIN_LENGTH) {
    return { valid: false, name: trimmedName, message: 'Bitte gib einen Namen ein.' };
  }
  if (length > NAME_MAX_LENGTH) {
    return {
      valid: false,
      name: trimmedName,
      message: 'Der Name darf höchstens ' + NAME_MAX_LENGTH + ' Zeichen lang sein (jetzt: ' + length + ').',
    };
  }
  return { valid: true, name: trimmedName, message: '' };
}

// Speichert Name, Raum und (wenn angegeben) das Icon. Die senderId wird nur beim ersten Mal erzeugt und
// bleibt danach gleich, damit eigene Nachrichten auch nach einem Neuladen als eigene erkannt werden. Ohne
// Icon bleibt das bisherige erhalten (zum Beispiel beim Raumwechsel).
export function saveIdentity(storage, name, roomId, avatarId) {
  storage.setItem(KEY_NAME, name);
  storage.setItem(KEY_ROOM_ID, roomId);
  if (avatarId !== undefined) {
    storage.setItem(KEY_AVATAR, avatarId);
  }

  const existingSenderId = storage.getItem(KEY_SENDER_ID);
  if (existingSenderId === null) {
    const newSenderId = crypto.randomUUID();
    storage.setItem(KEY_SENDER_ID, newSenderId);
  }
}

// Liest die gespeicherte Identitaet. Gibt null zurueck, wenn noch niemand beigetreten ist.
export function loadIdentity(storage) {
  const name = storage.getItem(KEY_NAME);
  const roomId = storage.getItem(KEY_ROOM_ID);
  const senderId = storage.getItem(KEY_SENDER_ID);

  const somethingMissing = name === null || roomId === null || senderId === null;
  if (somethingMissing) {
    return null;
  }
  const savedAvatarId = storage.getItem(KEY_AVATAR);
  const avatarId = findAvatarById(savedAvatarId) === null ? DEFAULT_AVATAR_ID : savedAvatarId;
  return { name: name, roomId: roomId, senderId: senderId, avatar: avatarId };
}

// Loescht alles (Verlassen). Beim naechsten Beitreten entsteht eine neue senderId.
export function clearIdentity(storage) {
  storage.removeItem(KEY_NAME);
  storage.removeItem(KEY_ROOM_ID);
  storage.removeItem(KEY_SENDER_ID);
  storage.removeItem(KEY_AVATAR);
}

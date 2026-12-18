// Die Profilbilder (Icons) und wie sie in der senderId stehen. Jede Person waehlt beim Anmelden ein Icon.
// Damit alle Fenster dasselbe sehen, wird das Icon an die senderId angehaengt: "<uuid>.<icon>". Der Server
// speichert die senderId als freien Text und merkt davon nichts (docs/spec-chat-oberflaeche.md, Abschnitt 5.1).
// Nachrichten ohne Icon (zum Beispiel per curl gesendet) bekommen ein Icon, das aus der senderId folgt, so
// dass derselbe Absender immer dasselbe Icon hat.

// Alle Icons. Die Reihenfolge ist die Reihenfolge in der Auswahl. "file" liegt in img/avatars.
export const AVATARS = [
  { id: 'gruen', name: 'Grüne Figur', file: 'gruen.png' },
  { id: 'orange', name: 'Orange Figur', file: 'orange.png' },
  { id: 'pink', name: 'Rosa Figur', file: 'pink.png' },
  { id: 'blatt', name: 'Blatt', file: 'blatt.png' },
  { id: 'fisch', name: 'Goldfisch', file: 'fisch.png' },
  { id: 'stern', name: 'Stern', file: 'stern.png' },
  { id: 'wiese', name: 'Wiese in der Blase', file: 'wiese.png' },
  { id: 'blase', name: 'Wasserblase', file: 'blase.png' },
];

// Das Icon, das gilt, wenn nichts gewaehlt wurde.
export const DEFAULT_AVATAR_ID = 'gruen';

// Das Zeichen zwischen der eigentlichen id und dem Icon.
const SEPARATOR = '.';

// Sucht ein Icon zur id. Gibt null zurueck, wenn es keins gibt.
export function findAvatarById(avatarId) {
  for (let i = 0; i < AVATARS.length; i++) {
    if (AVATARS[i].id === avatarId) {
      return AVATARS[i];
    }
  }
  return null;
}

// Baut die senderId, die an den Server geht: die eigene id und das Icon. Ein unbekanntes oder fehlendes
// Icon wird durch das Standard-Icon ersetzt.
export function buildSenderId(baseId, avatarId) {
  const usedAvatarId = findAvatarById(avatarId) === null ? DEFAULT_AVATAR_ID : avatarId;
  return baseId + SEPARATOR + usedAvatarId;
}

// Zerlegt eine senderId in { baseId, avatarId }. Steht hinter dem letzten Punkt kein bekanntes Icon (oder gibt
// es keinen Punkt), ist die ganze senderId die baseId, und avatarId ist null.
export function parseSenderId(senderId) {
  const text = String(senderId);
  const separatorIndex = text.lastIndexOf(SEPARATOR);
  if (separatorIndex < 0) {
    return { baseId: text, avatarId: null };
  }
  const possibleAvatarId = text.slice(separatorIndex + 1);
  if (findAvatarById(possibleAvatarId) === null) {
    return { baseId: text, avatarId: null };
  }
  return { baseId: text.slice(0, separatorIndex), avatarId: possibleAvatarId };
}

// Waehlt das Icon fuer eine Nachricht: das mitgeschickte, sonst eins, das aus der baseId folgt (eine einfache
// Quersumme der Zeichen, damit derselbe Absender immer dasselbe Icon bekommt).
export function chooseAvatarForSender(senderId) {
  const parts = parseSenderId(senderId);
  if (parts.avatarId !== null) {
    return findAvatarById(parts.avatarId);
  }
  let sum = 0;
  for (let i = 0; i < parts.baseId.length; i++) {
    sum += parts.baseId.charCodeAt(i);
  }
  return AVATARS[sum % AVATARS.length];
}

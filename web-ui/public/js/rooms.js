// Die feste Liste der Raeume. Raeume anlegen gehoert nicht zur Aufgabe (docs/spec-chat-oberflaeche.md,
// Abschnitt 5.1), deshalb stehen die beiden Raeume hier fest im Code. Die Ids sind gueltige UUIDs,
// weil der chat-service die roomId als UUID erwartet.

// Alle Raeume, die man auswaehlen kann (Reihenfolge = Reihenfolge in der Auswahl).
export const ROOMS = [
  { id: '00000000-0000-4000-8000-00000000000a', name: 'Raum A' },
  { id: '00000000-0000-4000-8000-00000000000b', name: 'Raum B' },
];

// Sucht einen Raum zur Id. Gibt null zurueck, wenn es keinen solchen Raum gibt (zum Beispiel wenn
// im sessionStorage etwas Veraltetes steht). Der Aufrufer entscheidet dann, was er tut.
export function findRoomById(roomId) {
  for (let i = 0; i < ROOMS.length; i++) {
    const room = ROOMS[i];
    if (room.id === roomId) {
      return room;
    }
  }
  return null;
}

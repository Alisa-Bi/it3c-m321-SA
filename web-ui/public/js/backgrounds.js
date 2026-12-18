// Die waehlbaren Hintergruende. Die Wahl gilt fuer den ganzen Browser (localStorage) und bleibt nach einem
// Neuladen erhalten. Gezeigt wird sie ueber das Attribut "data-background" am body: style.css hat zu jeder id
// eine Regel mit dem Bild. Die Bilder werden nie gestreckt, sondern fuellen das Fenster und werden am Rand
// abgeschnitten ("cover").
// Der Speicher wird als Parameter uebergeben, damit sich das Modul ohne Browser testen laesst.

// Alle Hintergruende. "verlauf" ist der blaue Farbverlauf ohne Bild und gilt, wenn nichts gewaehlt wurde.
export const BACKGROUNDS = [
  { id: 'verlauf', name: 'Himmel (Verlauf)' },
  { id: 'park', name: 'Park' },
  { id: 'schmetterling', name: 'Schmetterling' },
  { id: 'kraniche', name: 'Papierkraniche' },
  { id: 'welt', name: 'Welt aus Wasser' },
  { id: 'huegel', name: 'Hügel mit Baum' },
  { id: 'wiese', name: 'Himmel und Wiese' },
];

// Der Schluessel im Speicher.
const KEY_BACKGROUND = 'chat.background';

// Das, was gilt, wenn nichts gespeichert ist.
export const DEFAULT_BACKGROUND_ID = 'verlauf';

// Prueft, ob es einen Hintergrund mit dieser id gibt.
export function isKnownBackground(backgroundId) {
  for (let i = 0; i < BACKGROUNDS.length; i++) {
    if (BACKGROUNDS[i].id === backgroundId) {
      return true;
    }
  }
  return false;
}

// Liest den gespeicherten Hintergrund. Ist nichts gespeichert oder die id unbekannt, gilt der Standard.
export function loadBackground(storage) {
  const savedId = storage.getItem(KEY_BACKGROUND);
  if (savedId !== null && isKnownBackground(savedId)) {
    return savedId;
  }
  return DEFAULT_BACKGROUND_ID;
}

// Speichert den Hintergrund. Eine unbekannte id wird nicht gespeichert.
export function saveBackground(storage, backgroundId) {
  if (isKnownBackground(backgroundId)) {
    storage.setItem(KEY_BACKGROUND, backgroundId);
  }
}

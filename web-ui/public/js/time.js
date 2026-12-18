// Zeit-Hilfen: wandelt den Zeitstempel einer Nachricht (sentAt) in ein Datum und in die Uhrzeit HH:MM um.
// Der Server schickt sentAt als Zahl: Sekunden seit 1970 mit Nachkommastellen (Mikrosekunden),
// siehe docs/spec-chat-oberflaeche.md, Abschnitt 4.2. Zur Sicherheit versteht das Modul auch einen Text
// im ISO-Format, falls der Server sein Format je aendert.

// Wandelt sentAt in ein Datum um. Gibt null zurueck, wenn der Wert weder eine Zahl noch ein lesbarer
// ISO-Text ist.
export function parseSentAt(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const milliseconds = Math.floor(value * 1000);
    return new Date(milliseconds);
  }
  if (typeof value === 'string') {
    const milliseconds = Date.parse(value);
    if (Number.isNaN(milliseconds)) {
      return null;
    }
    return new Date(milliseconds);
  }
  return null;
}

// Gibt sentAt als Zahl in Sekunden zurueck, damit sich Nachrichten sortieren lassen. Bei einer Zahl
// bleiben die Nachkommastellen (Mikrosekunden) erhalten. Ein unlesbarer Wert ergibt 0.
export function sentAtToSeconds(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const date = parseSentAt(value);
  if (date === null) {
    return 0;
  }
  return date.getTime() / 1000;
}

// Gibt die lokale Uhrzeit als "HH:MM" zurueck (zweistellig). Ohne gueltiges Datum steht "--:--" da.
export function formatTime(date) {
  if (date === null || Number.isNaN(date.getTime())) {
    return '--:--';
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return hours + ':' + minutes;
}

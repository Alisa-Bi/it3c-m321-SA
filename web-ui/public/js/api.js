// Sprechen mit dem Server: Verlauf holen und Nachrichten senden. Alle Aufrufe gehen an dieselbe Adresse, von der die Seite
// kommt (/api/...), der gateway leitet sie weiter. Deshalb braucht der Browser kein CORS
// (docs/spec-chat-oberflaeche.md, Abschnitt 3.1).
// "fetchImpl" ist die Funktion, die die Anfrage ausfuehrt. Im Browser ist das fetch, ein Test uebergibt
// eine eigene. Beim Import wird nichts aufgerufen.

// So viele Nachrichten holt die Seite beim Betreten eines Raums.
const HISTORY_LIMIT = 50;

// Holt die letzten Nachrichten eines Raums, aelteste zuerst. Bei einem Fehler (kein Netz, Antwort
// ausser 200, kein JSON-Array) wird ein Error mit einem verstaendlichen deutschen Text geworfen,
// den die Seite direkt anzeigen kann. Mit "signal" (ein AbortSignal) laesst sich die Anfrage abbrechen.
export async function fetchHistory(roomId, fetchImpl, signal) {
  const doFetch = fetchImpl === undefined ? fetch : fetchImpl;
  const url = '/api/messages?roomId=' + encodeURIComponent(roomId) + '&limit=' + HISTORY_LIMIT;

  let response;
  try {
    response = await doFetch(url, { signal: signal });
  } catch (networkError) {
    throw new Error('Der Verlauf konnte nicht geladen werden: keine Verbindung zum Server.');
  }

  if (response.status !== 200) {
    throw new Error('Der Verlauf konnte nicht geladen werden (Fehler ' + response.status + ').');
  }

  let messages;
  try {
    messages = await response.json();
  } catch (parseError) {
    throw new Error('Der Verlauf konnte nicht gelesen werden: unerwartete Antwort des Servers.');
  }
  if (!Array.isArray(messages)) {
    throw new Error('Der Verlauf konnte nicht gelesen werden: unerwartete Antwort des Servers.');
  }
  return messages;
}

// Sendet eine Nachricht. "message" hat die Felder roomId, senderId, senderName und content; id und
// sentAt setzt der Server. Bei 202 (angenommen) kommt normal die Rueckgabe, sonst wird ein Error mit
// einem verstaendlichen deutschen Grund geworfen (docs/spec-chat-oberflaeche.md, Abschnitt 4.1):
// - 400: der Server hat die Eingabe abgelehnt (leer oder zu lang),
// - Netzwerkfehler oder 5xx: der Chat-Server ist nicht erreichbar (Szenario S7).
export async function sendMessage(message, fetchImpl) {
  const doFetch = fetchImpl === undefined ? fetch : fetchImpl;
  const body = JSON.stringify({
    roomId: message.roomId,
    senderId: message.senderId,
    senderName: message.senderName,
    content: message.content,
  });

  let response;
  try {
    response = await doFetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
    });
  } catch (networkError) {
    throw new Error('Der Chat-Server ist nicht erreichbar.');
  }

  if (response.status === 202) {
    return;
  }
  if (response.status === 400) {
    throw new Error('Der Server hat die Nachricht abgelehnt (leer oder zu lang).');
  }
  if (response.status >= 500) {
    throw new Error('Der Chat-Server ist nicht erreichbar.');
  }
  throw new Error('Der Server hat die Nachricht nicht angenommen (Fehler ' + response.status + ').');
}

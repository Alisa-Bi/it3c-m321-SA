// Liest einen Server-Sent-Events-Strom (Text, der Ereignis fuer Ereignis ankommt).
// Warum nicht der fertige EventSource des Browsers? Er kann beim ersten Verbinden keinen Header
// Last-Event-ID senden und gibt nach einer Antwort ausser 200 fuer immer auf
// (docs/spec-chat-oberflaeche.md, Abschnitt 3.3). Darum liest die Seite den Strom selbst mit fetch.
//
// Aufbau des Textes (Abschnitt 4.3): Zeilen "id: <uuid>" und "data: <json>", ein Ereignis endet mit einer
// Leerzeile. Zeilen mit ":" am Anfang sind Kommentare (zum Beispiel ":heartbeat") und werden ignoriert.

// Baut einen Parser. "onEvent" wird fuer jedes vollstaendige Ereignis mit { id, data } aufgerufen.
// Mit feed(text) fuettert man ihn mit Text, der beliebig zerstueckelt sein darf: Ein Ereignis kann
// mitten in einer Zeile oder zwischen "\r" und "\n" zwischen zwei Stuecken enden.
export function createEventParser(onEvent) {
  let currentLine = '';
  let previousWasCarriageReturn = false;
  let eventId = '';
  let dataLines = [];

  // Verarbeitet eine vollstaendige Zeile.
  function processLine(line) {
    if (line === '') {
      dispatchEvent();
      return;
    }
    if (line.startsWith(':')) {
      return;
    }

    const colonPosition = line.indexOf(':');
    let fieldName = line;
    let fieldValue = '';
    if (colonPosition !== -1) {
      fieldName = line.substring(0, colonPosition);
      fieldValue = line.substring(colonPosition + 1);
      if (fieldValue.startsWith(' ')) {
        fieldValue = fieldValue.substring(1);
      }
    }

    if (fieldName === 'id') {
      eventId = fieldValue;
    } else if (fieldName === 'data') {
      dataLines.push(fieldValue);
    }
  }

  // Gibt das gesammelte Ereignis weiter (nur wenn es Daten hat) und beginnt ein neues.
  function dispatchEvent() {
    const hasData = dataLines.length > 0;
    if (hasData) {
      const data = dataLines.join('\n');
      onEvent({ id: eventId, data: data });
    }
    eventId = '';
    dataLines = [];
  }

  return {
    // Nimmt ein Stueck Text an. Zeilenenden sind "\n", "\r\n" oder "\r".
    feed: function (textChunk) {
      for (let i = 0; i < textChunk.length; i++) {
        const character = textChunk[i];

        if (previousWasCarriageReturn) {
          previousWasCarriageReturn = false;
          if (character === '\n') {
            continue;
          }
        }

        if (character === '\r') {
          const finishedLine = currentLine;
          currentLine = '';
          previousWasCarriageReturn = true;
          processLine(finishedLine);
        } else if (character === '\n') {
          const finishedLine = currentLine;
          currentLine = '';
          processLine(finishedLine);
        } else {
          currentLine += character;
        }
      }
    },
  };
}

// Liest den Koerper einer fetch-Antwort Stueck fuer Stueck, bis er endet, und gibt jedes Ereignis an
// "onEvent" weiter. Ein Abbruch ueber ein AbortSignal wirft einen Fehler aus dem Lesen, den der
// Aufrufer behandelt. Der TextDecoder mit "stream: true" setzt auch Zeichen richtig zusammen, die
// (zum Beispiel Umlaute oder Emoji) zwischen zwei Stuecken zerschnitten wurden.
export async function readEventStream(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createEventParser(onEvent);

  while (true) {
    const result = await reader.read();
    if (result.done) {
      break;
    }
    const text = decoder.decode(result.value, { stream: true });
    parser.feed(text);
  }
  const restText = decoder.decode();
  parser.feed(restText);
}

# Spezifikation: Chat-Oberfläche (Bewertung 3)

Stand: 2026-12-18

## 1. Ziel und Umfang

### 1.1 Ziel

Eine Web-App im Browser, unter `http://localhost:8080` erreichbar. Man tippt einen Namen ein, wählt einen Raum, liest den Verlauf, schreibt und sieht live, was andere schreiben. Zwei Browserfenster können miteinander chatten. Die Seite braucht ausser Docker nichts auf dem Rechner, kein `npm`, kein Java.

### 1.2 Nicht Bestandteil

- Keycloak und Login. Der Name wird einfach eingetippt und nicht geprüft.
- Räume anlegen und Mitglieder einladen. Es gibt eine feste Liste von Räumen.
- JavaFX-Client.
- Änderungen an den Szenarien, Tests und Plänen aus Bewertung 1 und 2.

### 1.3 Änderungen am Backend

Das Backend wird nur so weit angefasst, wie die Oberfläche es braucht:

1. **Neu: `GET /messages?roomId=…&limit=…` im `chat-service`.** Die Oberfläche muss den Verlauf eines Raums lesen (S2). Im Backend gibt es bisher keinen Endpunkt dafür. Der `chat-service` liest die Tabelle `message` schon heute für das Nachholen, es kommt also nur eine neue lesende Abfrage dazu. Details in Abschnitt 4.2. Neue Dateien, bestehender Code bleibt unverändert.
2. **Neu: Dienst `gateway`** (nginx) in `docker-compose.yml`. Er ist der einzige Dienst mit einem `ports:`-Eintrag (`8080`). Das ist so in `PLANUNG.md` vorgesehen.
3. **Neue Variable `CHAT_HISTORY_LIMIT_MAX`** in `.env.example` (Abschnitt 7).

Sonst ändert sich am Backend nichts. Der Nachrichtenvertrag (Felder von `NewMessageRequest`, Exchange, `batch-writer`, Datenbank) bleibt unverändert. Kein Extra aus Abschnitt 6 verändert ihn.

**Folge für Bewertung 2:** Szenario S2 aus Bewertung 2 («kein `published:` in `docker compose config`») gilt nicht mehr. Neu darf genau ein `published:` vorkommen, nämlich `8080` am `gateway` (S1 in Abschnitt 8). Die übrigen Szenarien aus Bewertung 2 bleiben gültig und werden nicht angefasst.

## 2. Technologie

**Gewählt:** schlichtes HTML, CSS und JavaScript (ES-Module), ohne Framework und ohne Build-Schritt, ausgeliefert vom nginx-`gateway`. Begründung in drei Sätzen:

1. Die Seite ist klein (zwei Bildschirme), ein Framework würde mehr Zeilen erklären, als es spart, und im Code-Review muss ich jede Zeile lesen können.
2. Ohne Build-Schritt gibt es kein `npm` auf dem Rechner und keinen Compiler im Weg: Die Dateien im Ordner sind genau die Dateien im Browser.
3. Ein Container weniger: Der `gateway` liefert die Seite selbst aus, deshalb liegen Seite und Schnittstelle unter demselben Ursprung (Abschnitt 3.1).

**Tests:** Node.js eingebauter Testläufer (`node --test`) mit `jsdom` als einziger Abhängigkeit. Sie laufen in einem Docker-Container (Abschnitt 8), auf dem Rechner ist kein Node nötig.

**Ordner:**

| Ordner | Inhalt |
|---|---|
| `web-ui/public/` | `index.html`, `style.css`, `js/*.js` (die Seite) |
| `web-ui/test/` | Tests |
| `web-ui/package.json`, `web-ui/Dockerfile` | nur für die Tests, die Seite braucht beides nicht |
| `gateway/` | `nginx.conf`, `Dockerfile` (kopiert `web-ui/public` ins Image) |

## 3. Was herausgefunden werden musste

### 3.1 Wie erreicht der Browser den `chat-service`, und warum braucht es kein CORS?

Der `chat-service` veröffentlicht keinen Port. Der Browser spricht nur mit `http://localhost:8080`, dem `gateway`. Der `gateway` reicht Anfragen mit dem Pfad `/api/…` im Docker-Netz an `chat-service:8082` weiter (Abschnitt 4.5).

CORS (Cross-Origin Resource Sharing) betrifft nur Anfragen an einen **anderen Ursprung** (anderes Schema, anderer Host oder anderer Port). Hier lädt der Browser die Seite von `localhost:8080` und ruft die Schnittstelle ebenfalls auf `localhost:8080` auf. Das ist derselbe Ursprung, der Browser prüft nichts, und der `chat-service` braucht keine CORS-Header. Würde die Seite von einem zweiten Port ausgeliefert, wäre es ein anderer Ursprung, und es bräuchte CORS.

### 3.2 Warum kann ein Live-Stream hinter einem Proxy hängen bleiben, und was wird eingestellt?

Ein Proxy sammelt standardmässig die Antwort des Servers in einem Puffer und schickt sie erst weiter, wenn der Puffer voll oder die Antwort zu Ende ist. Ein SSE-Strom endet nie, kleine Ereignisse füllen den Puffer nicht: Der Browser sieht dann lange nichts. Ausserdem schliesst nginx eine Verbindung, die 60 Sekunden lang keine Daten bekommt.

Am Pfad `/api/stream` stellt der `gateway` ein:

| Einstellung | Wirkung |
|---|---|
| `proxy_buffering off` | jedes Ereignis geht sofort an den Browser |
| `proxy_cache off` | der Strom wird nicht zwischengespeichert |
| `proxy_http_version 1.1` und `proxy_set_header Connection ""` | Verbindung bleibt offen (Keep-Alive) und wird nicht als `close` weitergegeben |
| `proxy_read_timeout 3700s` | länger als die Lebensdauer einer Verbindung im `chat-service` (`CHAT_SSE_TIMEOUT`, 30 Minuten); der Heartbeat alle 15 s hält die Verbindung ohnehin wach |
| `gzip off` | gzip puffert ebenfalls |

### 3.3 Wie zeigt die Seite nach einem Abbruch nichts doppelt und verpasst nichts?

- **Jede Nachricht hat eine `id`** (UUID). Die Seite führt pro Raum eine Menge der gesehenen `id`. Eine Nachricht mit bekannter `id` wird nie ein zweites Mal angezeigt. Das deckt Doppelte ab, egal woher sie kommen (Verlauf, Strom, Nachholen).
- **Verpasstes holt der `chat-service` nach.** Verbindet sich die Seite mit dem Header `Last-Event-ID: <id der letzten gesehenen Nachricht>`, sendet der Server zuerst alle späteren Nachrichten des Raums (Bewertung 2, Abschnitt 5) und wechselt dann auf live.
- **Verlauf und Strom werden mit demselben Mechanismus verbunden:** Erst den Verlauf laden, dann den Strom mit `Last-Event-ID` der neuesten Nachricht im Verlauf öffnen. Was zwischen Verlauf und Strom eintrifft, holt das Nachholen. Ein eigener Abgleich ist nicht nötig.
- **Eigene Nachrichten erscheinen erst über den Strom**, nicht beim Senden. `POST` liefert nur `202` ohne `id` zurück. Eine vorab angezeigte Nachricht liesse sich deshalb nicht mit der Ankunft vom Strom abgleichen und erschiene doppelt.
- **Warum nicht `EventSource`?** Der Browser-Standard `EventSource` kann beim ersten Verbinden keinen `Last-Event-ID` senden und gibt nach einer Antwort ausser 200 (zum Beispiel `502`, während der `chat-service` neu startet) für immer auf. Beides bräuchte S5. Darum liest die Seite den Strom mit `fetch` und einem eigenen, kleinen Parser (Abschnitt 4.3) und baut die Verbindung selbst wieder auf.

**Grenze:** Ist ein Raum leer, gibt es keine `id` für `Last-Event-ID`. Die Seite verbindet dann ohne Header. Eine Nachricht, die genau zwischen dem Laden des leeren Verlaufs und dem Öffnen des Stroms eintrifft (Millisekunden), erscheint erst nach einer Neuverbindung oder einem Raumwechsel.

### 3.4 Warum darf der Text eines anderen Benutzers nie als HTML in die Seite?

Setzt die Seite fremden Text als HTML ein (`innerHTML`), interpretiert der Browser darin enthaltenen Code. Beispiel: `<img src=x onerror=alert(1)>` lädt ein Bild, das nicht existiert, und führt dabei den Code aus `onerror` aus. Das ist Cross-Site-Scripting (XSS): Ein Benutzer führt Code im Browser aller anderen aus, kann Eingaben mitlesen oder Nachrichten in deren Namen senden.

Drei Schichten:

1. **Nur Text einsetzen.** Alle Inhalte kommen mit `textContent` oder `document.createTextNode` in die Seite. `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` und `eval` kommen im Quelltext nicht vor. Ein Test prüft das (Abschnitt 8).
2. **Smileys ersetzen ohne HTML.** Der Text wird an den Smiley-Kürzeln in Stücke geteilt. Jedes Stück wird als Textknoten, jeder Smiley als Element mit dem Emoji-Zeichen als Text eingesetzt (Abschnitt 6.1).
3. **Content-Security-Policy.** Der `gateway` sendet den Header `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`. Selbst wenn je eine Lücke bliebe, führt der Browser keinen Inline-Code (`onerror=…`) aus. Folge: kein `<script>` und kein `style="…"` im HTML, nur eingebundene Dateien.

## 4. Vertrag

Alle Aufrufe gehen an `http://localhost:8080`. Der `gateway` reicht `/api/messages` und `/api/stream` an den `chat-service` weiter. Jeder andere `/api/…`-Pfad antwortet `404`.

### 4.1 Nachricht senden

| | |
|---|---|
| Aufruf | `POST /api/messages` |
| Weiter an | `POST chat-service:8082/messages` (unverändert aus Bewertung 2) |
| Anfrage | `Content-Type: application/json`, Körper `{"roomId":"<uuid>","senderId":"<uuid>","senderName":"<text>","content":"<text>"}`. `id` und `sentAt` setzt der Server. |
| Antwort `202` | angenommen und veröffentlicht, kein Körper |
| Antwort `400` | Inhalt leer, fehlende Felder oder Inhalt über 4096 UTF-8-Bytes (`CHAT_MAX_CONTENT_BYTES`) |
| Antwort `502`/`503`/`504` oder Netzwerkfehler | Dienst nicht erreichbar |

**Verhalten der Seite:** Vor dem Senden prüft sie selbst: leer nach `trim()` (kein Senden), über 4096 Bytes (Meldung, kein Senden). Bei jeder Antwort ausser `202` bleibt der Text im Eingabefeld (S7). Bei `202` wird das Feld geleert.

### 4.2 Verlauf lesen (neu)

| | |
|---|---|
| Aufruf | `GET /api/messages?roomId=<uuid>&limit=<zahl>` |
| Weiter an | `GET chat-service:8082/messages` (neu in dieser Abgabe) |
| Parameter | `roomId` Pflicht, UUID. `limit` optional, ganze Zahl von 1 bis `CHAT_HISTORY_LIMIT_MAX` (Standard 200), Vorgabe ohne Angabe: 50. |
| Antwort `200` | JSON-Array der letzten `limit` Nachrichten des Raums, **älteste zuerst**, sortiert nach `(sent_at, id)`. Leeres Array `[]` bei einem Raum ohne Nachrichten. |
| Antwort `400` | `roomId` fehlt oder ist keine UUID, `limit` ist keine Zahl oder ausserhalb des Bereichs |
| Antwort `503` | PostgreSQL nicht erreichbar oder zu langsam (Zeitlimit `CHAT_SSE_REPLAY_DB_TIMEOUT`) |

**Format einer Nachricht** im Array, identisch mit `data:` im Strom (Abschnitt 4.3) und mit dem JSON auf `chat.persist`:

```json
{"id":"0b0f0c5e-…","roomId":"…","senderId":"…","senderName":"Anna","content":"Hallo","sentAt":1766090000.123456}
```

`sentAt` ist eine Zahl: Sekunden seit 1970 mit Nachkommastellen (Mikrosekunden). Die Seite rechnet mit `Math.floor(sentAt * 1000)` Millisekunden in ein Datum um. Zur Sicherheit versteht sie auch eine Zeichenkette im ISO-Format, falls der Server das Format je ändert.

**Umsetzung im `chat-service`** (neue Dateien, nichts Bestehendes ändert sich): eine neue Abfrage `SELECT id, room_id, sender_id, sender_name, content, sent_at FROM message WHERE room_id = ? ORDER BY sent_at DESC, id DESC LIMIT ?` (nutzt den Index `idx_message_room_sent_at`), danach in Java umgedreht. Die JSON-Texte entstehen mit demselben `Jackson2JsonMessageConverter` wie beim Veröffentlichen und beim Nachholen, damit das Format gleich bleibt (wie S11 in Bewertung 2). Datenbankfehler werden zu `503`, so wie beim Nachholen.

**Bewusst nicht enthalten:** Blättern in ältere Nachrichten. Die Seite zeigt die letzten 50. Ältere Nachrichten sind nicht abrufbar (Abschnitt 9).

### 4.3 Live-Strom

| | |
|---|---|
| Aufruf | `GET /api/stream?roomId=<uuid>`, optional Header `Last-Event-ID: <uuid>` |
| Weiter an | `GET chat-service:8082/stream` (unverändert aus Bewertung 2) |
| Antwort `200` | `Content-Type: text/event-stream`. Ereignisse mit `id: <uuid>` und `data: <json>`, getrennt durch eine Leerzeile. Zeilen mit `:` am Anfang (`:connected`, `:heartbeat`) sind Kommentare. |
| Antwort `400` | `roomId` oder `Last-Event-ID` ungültig, oder die Nachricht gehört zu einem anderen Raum |
| Antwort `409` | `Last-Event-ID` ist nicht mehr verfügbar |
| Antwort `503` | PostgreSQL nicht erreichbar (nur mit `Last-Event-ID`) |
| Antwort `502`/`504` | `chat-service` nicht erreichbar (vom `gateway`) |

**Der Parser der Seite** (`sse.js`) liest den Körper stückweise (`fetch` mit `response.body.getReader()`), setzt die Stücke zu Zeilen zusammen (ein Ereignis kann mitten im Stück enden), ignoriert Kommentarzeilen und gibt bei jeder Leerzeile ein Ereignis `{id, data}` weiter. `data` wird mit `JSON.parse` gelesen. Ist es kein gültiges JSON, wird das Ereignis übersprungen.

**Verbindungszustände** der Seite: `verbunden`, `getrennt` (Hinweis sichtbar, Neuverbindung läuft). Nach einem Abbruch (Ende des Stroms, Netzwerkfehler, Antwort ≥ 500) wartet die Seite 1 s, dann 2 s, 4 s, 8 s, danach immer 10 s und verbindet erneut mit `Last-Event-ID` der letzten gesehenen Nachricht. Bei `400` oder `409` lädt sie stattdessen den Verlauf neu und verbindet ohne Header. Bei einer erfolgreichen Verbindung beginnt die Wartezeit wieder bei 1 s.

### 4.4 Statische Dateien

`GET /` und `GET /<datei>` liefert der `gateway` aus `/usr/share/nginx/html` (Inhalt von `web-ui/public`). Der Header `Cache-Control: no-cache` verhindert, dass nach einer Änderung alter Code im Browser bleibt. Auf allen Antworten steht die Content-Security-Policy aus Abschnitt 3.4.

### 4.5 Weiterleitung im `gateway`

```
resolver 127.0.0.11 valid=5s;          # Docker-DNS, Adresse alle 5 s neu auflösen
set $chat_service http://chat-service:8082;

location = /api/messages { rewrite ^/api/(.*)$ /$1 break; proxy_pass $chat_service; }
location = /api/stream   { rewrite ^/api/(.*)$ /$1 break; proxy_pass $chat_service;  # plus Abschnitt 3.2 }
location /api/           { return 404; }
```

**Warum `resolver` und eine Variable:** nginx löst Namen in `proxy_pass` sonst nur beim Start auf. Startet der `chat-service` neu (S5) und bekommt eine andere Adresse, ginge jede Anfrage ins Leere. Ausserdem startet der `gateway` so auch, wenn der `chat-service` noch nicht läuft. Der Query-String (`?roomId=…`) bleibt erhalten, ebenso der Header `Last-Event-ID`.

## 5. Bildschirme und Verhalten

### 5.1 Bildschirm «Anmelden»

```
+--------------------------------------------+
|  Chat                                      |
|                                            |
|  Dein Name:   [ Anna________________ ]     |
|  Raum:        [ Raum A            v ]      |
|                                            |
|               [ Ab in den Chat ]            |
|  (Meldung bei Fehler)                      |
+--------------------------------------------+
```

- **Name:** Pflicht, nach `trim()` 1 bis 30 Zeichen. Sonst bleibt «Ab in den Chat» ohne Wirkung und eine Meldung erklärt warum.
- **Raum:** Auswahl aus der festen Liste. Räume sind `Raum A` (`00000000-0000-4000-8000-00000000000a`) und `Raum B` (`00000000-0000-4000-8000-00000000000b`). Die Liste steht in `rooms.js`.
- **Ab in den Chat** merkt sich den Namen in `sessionStorage` (pro Fenster, nicht fürs ganze Browser-Profil) und wechselt in den Chat. Ein Neuladen der Seite führt direkt wieder in den Chat desselben Raums.
- **Identität:** Beim ersten Beitreten erzeugt die Seite eine zufällige `senderId` (UUID) und legt sie in `sessionStorage`. Sie unterscheidet eigene und fremde Nachrichten. Der Name allein genügt nicht, weil zwei Fenster denselben Namen wählen könnten. Zwei Fenster haben getrennte `sessionStorage` und damit verschiedene `senderId`.

### 5.2 Bildschirm «Chat»

```
+------------------------------------------------------+
| Raum A  [Raum wechseln v]        Anna  [Verlassen]    |
| (Hinweis: Verbindung getrennt, verbinde neu ...)      |
+------------------------------------------------------+
|  Bernd                                                |
|  +----------------+                                   |
|  | Hallo Anna!    |  10:41                            |
|  +----------------+                                   |
|                                  Du                   |
|                    +----------------------+           |
|                10:42 | Hallo Bernd         |           |
|                    +----------------------+           |
+------------------------------------------------------+
| [ Nachricht ...                        ] [ Senden ]   |
| (Fehlermeldung)                                       |
+------------------------------------------------------+
```

- **Kopfzeile:** Raumname, Raumauswahl zum Wechseln ohne Neuladen, eigener Name, «Verlassen» (zurück zum Anmelden, beendet den Strom, löscht `sessionStorage`).
- **Nachrichtenliste:** älteste oben, neueste unten. Beim Eintreffen scrollt die Liste nach unten, **ausser** die Person hat nach oben gescrollt (mehr als 80 px vom unteren Rand): dann bleibt die Position. Es werden höchstens die letzten 500 Nachrichten gehalten.
- **Nachricht:** Absender (bei fremden Nachrichten), Text, Uhrzeit (`HH:MM`, lokale Zeit des Browsers).
- **Eigene und fremde auf einen Blick:** Eigene stehen rechts, farbig hinterlegt (blau), mit dem Absender «Du». Fremde stehen links, grün hinterlegt, mit dem Namen des Absenders. Massgebend ist die `senderId`.
- **Eingabe:** mehrzeiliges Feld. `Enter` sendet, `Shift+Enter` macht eine neue Zeile. «Abschicken» ist ausgegraut, solange das Feld leer ist oder nur Leerzeichen enthält.
- **Meldungen:** eine Zeile für Verbindungszustand (oben) und eine für Sendefehler (unten). Beide verschwinden von selbst, sobald der Fehler behoben ist.

### 5.3 Die Szenarien und ihre Begründung

| Nr | Was die Seite tut | Warum |
|---|---|---|
| **S1** | `docker compose up -d --build` baut `gateway` (und Bestehendes). `http://localhost:8080` zeigt den Bildschirm «Anmelden». Nur der `gateway` hat `ports: "8080:80"`. | Nur ein offener Port, wie in `PLANUNG.md`. Seite und Schnittstelle am selben Ursprung. |
| **S2** | Nach «Ab in den Chat» holt die Seite `GET /api/messages?roomId=…&limit=50`, zeigt die Nachrichten älteste oben mit Absender und Uhrzeit, öffnet dann den Strom (Abschnitt 3.3). | Verlauf zuerst, damit beim Öffnen des Stroms schon eine `id` für `Last-Event-ID` bekannt ist. |
| **S3** | Eigene Nachricht: `POST`, Feld leeren, Anzeige erst über den Strom (spätestens nach 2 s, in der Praxis nach Millisekunden). Fremde Nachricht: Anzeige über den Strom. Doppelte `id` werden verworfen. Eigene und fremde sind verschieden gestaltet (Abschnitt 5.2). | Keine vorab angezeigte Nachricht, damit nichts doppelt erscheint (Abschnitt 3.3). Die 2 s sind grosszügig: In Bewertung 2 war jede Nachricht beim Client, sobald das Senden zu Ende war (Szenario S5). |
| **S4** | Raumwechsel in der Kopfzeile: laufende Verbindung beenden, Liste leeren, Verlauf des neuen Raums laden, neuen Strom öffnen. Ereignisse der alten Verbindung werden ignoriert (jede Verbindung trägt eine fortlaufende Nummer, die Seite beachtet nur die aktuelle). | Eine späte Nachricht aus dem alten Strom darf nicht im neuen Raum landen. Der `chat-service` trennt Räume bereits, die Seite darf sie nicht vermischen. |
| **S5** | Strom bricht ab: Hinweis «Verbindung getrennt, verbinde neu …», Neuverbindung mit Wartezeit (Abschnitt 4.3) und `Last-Event-ID`. Danach holt der Server das Verpasste nach, die `id`-Menge verhindert Doppelte. Bei `409` oder `400` wird der Verlauf neu geladen und ohne Header verbunden. Hinweis verschwindet bei Erfolg. | `docker compose restart chat-service` leert den Ringbuffer. Der Cursor liegt dann nur in PostgreSQL. Fehlt er dort noch (Batch-Verzögerung), hilft der Verlauf. |
| **S6** | Fremder Text wird mit `textContent` eingesetzt (Abschnitt 3.4): `<img src=x onerror=alert(1)>` steht als Text da. Langer Text ohne Leerzeichen: CSS `overflow-wrap: anywhere` und `min-width: 0` an der Blase und ihren Eltern, Liste mit `overflow-x: hidden`. Leere Nachricht: «Abschicken» ausgegraut, `Enter` ohne Wirkung. | Drei getrennte Schutzschichten gegen HTML-Einschleusung. Das lange Wort sprengt sonst die Breite von Flex-Elementen. |
| **S7** | `POST` scheitert (Netzwerkfehler oder ≥ 500): Meldung «Senden fehlgeschlagen: Der Chat-Server ist nicht erreichbar. Dein Text bleibt erhalten.», Text bleibt im Feld, Senden bleibt möglich. Bei `400` mit Grund (zu lang, leer). Nach dem Start geht dieselbe Nachricht durch. | Verständlich heisst: sagt, was passiert ist und was die Person tun kann. Der Text geht nie verloren. |
| **S8** | Kommentar über jeder Funktion und jedem Modul. Namen in ganzen Wörtern. README: Start, Test, Stand. `.env` und `node_modules` stehen in `.gitignore` und nicht im Repo. | Regeln aus `CLAUDE.md`, sinngemäss für JavaScript. |

## 6. Extras

**Im Pflichtteil gibt es keine Extras.** Die Szenarien S1 bis S8 haben Vorrang, und kein Extra darf eines davon stören. Als Reserve sind drei Extras beschrieben, die den Nachrichtenvertrag nicht ändern (6.1 bis 6.3). Sie sind rein Sache der Seite im jeweiligen Fenster. Gebaut wird davon nur, was der Plan als Schritt führt und die Abnahme besteht.

**Stand der Extras: Smileys, blinkender Tab und Ton sind nicht gebaut. Gebaut ist nur das Aussehen mit Profilbildern und wählbaren Hintergründen (6.5).**

Anstupsen, «schreibt gerade …», Status und eigene Schrift sind bewusst nicht vorgesehen (6.4).

### 6.1 Smileys

`:)` wird 🙂, `:D` wird 😀, `(y)` wird 👍 und zwei, drei weitere (`:(`, `;)`, `<3`). Die Ersetzung läuft nur beim Anzeigen. Gesendet und gespeichert wird der Originaltext. Jedes Fenster ersetzt selbst, der Vertrag bleibt gleich.

**Schutz aus S6:** Die Ersetzung arbeitet auf dem Text, nicht auf HTML. Der Text wird an den Kürzeln in Stücke geteilt, Textstücke kommen als Textknoten, Smileys als `<span>` mit dem Emoji als Text. Es entsteht nie ein HTML-String, daher gibt es nichts einzuschleusen. Ein Test mit `<img src=x onerror=alert(1)> :)` prüft beides: Der Text bleibt Text und der Smiley wird ersetzt.

**Am Vertrag:** nichts.

### 6.2 Blinkender Tab

Der Tab-Titel zeigt `(3) Neue Nachrichten`, solange das Fenster im Hintergrund ist und fremde Nachrichten eintreffen. Die Zahl zählt fremde Nachrichten seit dem Verlassen des Tabs. Beim Zurückkehren steht wieder der normale Titel `Chat – Raum A`.

**Woher weiss die Seite, dass sie im Hintergrund ist?** Die Page Visibility API: `document.visibilityState` ist `hidden`, wenn der Tab nicht sichtbar ist, und das Ereignis `visibilitychange` meldet jede Änderung.

**Am Vertrag:** nichts.

### 6.3 Ton

Ein kurzer Ton (zwei Töne mit der Web Audio API erzeugt, keine Audiodatei) bei einer fremden Nachricht, wenn das Fenster im Hintergrund ist.

**Warum erst nach einer Benutzeraktion?** Chrome erlaubt Ton erst, nachdem die Person die Seite bedient hat. Die Seite erzeugt den Audio-Kontext beim Klick auf «Ab in den Chat» (das ist die Benutzeraktion). Nach einem Neuladen der Seite ist der Kontext zunächst gesperrt: Der Ton setzt wieder ein, sobald die Person irgendwo klickt oder tippt.

**Am Vertrag:** nichts.

### 6.5 Aussehen: Frutiger Aero, Profilbilder und Hintergründe (gebaut)

Auf Wunsch der Person gestaltet im Stil von «Frutiger Aero» (um 2008): glänzende Knöpfe, milchiges Glas mit hellem Rand, aquablaue eigene und grüne fremde Nachrichten, schwebende Flächen für Kopfzeile, Liste und Eingabe. Die Zuständigkeit bleibt bei der Seite, die Szenarien S1 bis S8 ändern sich nicht.

**Profilbilder.** Beim Anmelden wählt die Person eines von acht Icons (`avatars.js`). Damit alle Fenster dasselbe sehen, hängt die Seite das Icon an die `senderId`: `<uuid>.<icon>`, zum Beispiel `0b0f…-fisch`. Am Server und in der Datenbank ändert sich nichts, denn die `senderId` ist dort ein freier Text bis 255 Zeichen (`VARCHAR(255)`). Zur Erkennung eigener Nachrichten vergleicht die Seite nur den Teil vor dem letzten Punkt, und nur dann, wenn dahinter ein bekanntes Icon steht. Nachrichten ohne Icon (zum Beispiel per `curl`) bekommen ein Icon, das sich aus der `senderId` ergibt, damit derselbe Absender immer dasselbe Icon hat. Die Wahl gilt pro Fenster (`sessionStorage`) und bleibt beim Raumwechsel erhalten. Das ist die einzige Stelle, an der die Seite den Inhalt eines Feldes im Vertrag (4.1) um eine Konvention ergänzt. Eine Abweichung davon ändert nur das angezeigte Icon, sonst nichts.

**Hintergründe.** Die Person wählt beim Anmelden oder in der Kopfzeile einen von sieben Hintergründen (`backgrounds.js`). Die Wahl gilt für den ganzen Browser (`localStorage`). Die Bilder liegen im Ordner `img/backgrounds`, auf höchstens 1920 Pixel Breite verkleinert, und werden vom `gateway` ausgeliefert, damit die Content-Security-Policy (`img-src 'self'`) unverändert bleibt. Sie füllen das Fenster (`cover`) und werden am Rand abgeschnitten, nie gestreckt.

**Bildquellen.** Bis auf den Park (Unsplash) stammen die Bilder von `frutigeraeroarchive.org/wallpapers`. Sie werden nur für dieses Projekt genutzt und danach gelöscht. Die Quellen stehen in `web-ui/public/img/CREDITS.txt`.

### 6.4 Bewusst nicht gebaut

| Extra | Grund |
|---|---|
| Anstupsen | Ein Stups braucht einen neuen Nachrichtentyp. Er müsste durch `chat-service`, Exchange, `batch-writer` und Datenbank laufen oder gesondert verteilt werden. Zu viel Risiko für diese Abgabe. Er wäre sonst auch keine Nachricht für den Verlauf. |
| «schreibt gerade …» | Neuer, flüchtiger Ereignistyp, braucht ebenfalls Eingriffe am Vertrag und an der Verteilung. |
| Status, eigene Schrift | Ändern den Nachrichtenvertrag oder brauchen Datenhaltung. Eigene Schrift würde zudem fremde Werte in Stile einsetzen (Gefahr aus S6). |

## 7. Konfiguration

| Variable | Standard | Wirkung | Wo |
|---|---|---|---|
| `CHAT_HISTORY_LIMIT_MAX` | 200 | Höchstwert für `limit` bei `GET /messages` | `chat-service` |

Der Port `8080` des `gateway` und die Raumliste sind fest und nicht konfigurierbar. Neue Variable gehört in `.env.example` und in `docker-compose.yml`.

## 8. Abnahmekriterien

Jeweils mit dem Handgriff, der sie prüft. Gemessen wird im aktuellen Chrome, auf einem frischen Klon: `.env` aus `.env.example` kopieren, `docker compose up -d --build`.

| Nr | Handgriff | Messbar bestanden, wenn |
|---|---|---|
| **S1** | `docker compose config` ausgeben und nach `published` suchen. `http://localhost:8080` öffnen. | genau ein `published:` mit Wert `"8080"`, und zwar beim Dienst `gateway`; die Anmeldeseite erscheint |
| **S2** | Mit curl in Raum A drei Nachrichten senden, dann im Browser Namen eingeben und Raum A wählen. | alle drei stehen da, älteste oben, jede mit Absendername und Uhrzeit `HH:MM` |
| **S3** | Zwei Fenster, Namen «Anna» und «Bernd», beide in Raum A. In jedem Fenster drei Nachrichten senden. | jede Nachricht steht im anderen Fenster innerhalb von 2 s, ohne Neuladen, genau einmal (6 Nachrichten in beiden Fenstern); eigene rechts blau mit «Du», fremde links grün mit Name |
| **S4** | Drittes Fenster in Raum B. Nachricht in A senden. Fenster 3 wechselt nach A. | in B erscheint nichts aus A; nach dem Wechsel stehen die Nachrichten von A da, und eine neue Nachricht aus Fenster 1 erscheint live |
| **S5** | `docker compose restart chat-service`. Während des Neustarts Hinweis beobachten. Danach aus Fenster 2 zwei Nachrichten senden, sobald das Senden wieder geht. | Fenster 1 zeigt den Hinweis «Verbindung getrennt», verbindet selbst neu, zeigt danach die zwei Nachrichten, keine doppelt, ohne Neuladen |
| **S6** | Drei Nachrichten senden: `<img src=x onerror=alert(1)>`, 2000 Zeichen `a` ohne Leerzeichen, leer. | erste steht als Text da, kein Dialog; zweite bricht um, kein waagerechter Rollbalken; bei der leeren ist «Abschicken» ausgegraut und `Enter` tut nichts |
| **S7** | `docker compose stop chat-service`. Nachricht senden. `docker compose start chat-service`. Nochmals senden. | Fehlermeldung, Text bleibt im Feld; nach dem Start geht dieselbe Nachricht durch |
| **S8** | Quelltext von `web-ui/public/js` und README lesen. `git ls-files .env web-ui/node_modules`. | Kommentar über jeder Funktion und jedem Modul; README beschreibt den Start; `git ls-files` ist leer |

**Automatische Tests:**

| Befehl | Prüft |
|---|---|
| `mvn clean test` | alle bisherigen Tests und die neuen für `GET /messages` |
| `docker compose --profile test run --rm web-ui-test` | die Tests der Seite (Abschnitt 5 des Plans): fremder Text als Text (S6), Neuverbindung ohne Doppelte (S5) und weitere |

## 9. Bekannte Grenzen

- **Nur die letzten 50 Nachrichten** sind sichtbar, kein Blättern. Ältere Nachrichten sind in der Datenbank, aber nicht abrufbar.
- **Kein Login.** Jede Person kann jeden Namen wählen, auch einen schon vergebenen. Die `senderId` liegt in `sessionStorage` und ist nicht geschützt.
- **Feste Räume.** Es gibt nur Raum A und Raum B.
- **Nachricht im Millisekunden-Fenster** bei leerem Raum (Abschnitt 3.3).
- **Verlauf hinkt etwas hinterher.** Der `batch-writer` schreibt in Stapeln. Eine ganz frische Nachricht steht kurz noch nicht in `GET /messages`. Sie erscheint dann über den Strom und das Nachholen.
- **Eine Instanz hinter dem `gateway`.** Mit `--scale chat-service=2` verteilt Docker-DNS die Verbindungen. Es wurde nicht darauf getestet. Die Szenarien gelten für eine Instanz.
- **Nur mit dem Extra Ton:** Der Ton setzt nach einem Neuladen erst nach einem Klick ein.

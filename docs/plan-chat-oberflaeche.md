# Umsetzungsplan: Chat-Oberfläche

Stand: 2026-12-18

## 1. Ziel und Ausgangslage

Zwei Browserfenster unter `http://localhost:8080` chatten miteinander: Name eingeben, Raum wählen, Verlauf lesen, schreiben, live sehen, was die anderen schreiben. Die Seite ist schlichtes HTML, CSS und JavaScript ohne Framework und ohne Build-Schritt. Ein nginx-`gateway` liefert sie aus und leitet `/api/…` an den `chat-service` weiter.

**Ausgangslage (Bewertung 2, abgeschlossen):** `chat-service` nimmt `POST /messages` an und liefert Nachrichten per `GET /stream` (SSE) live aus, mit Nachholen über `Last-Event-ID`. `batch-writer` schreibt in PostgreSQL. `postgres`, `rabbitmq`, `chat-service` und `batch-writer` laufen im Compose-Stack und veröffentlichen keinen Port. Es gibt noch **keinen Endpunkt zum Lesen des Verlaufs** und noch keinen `gateway`.

**Verbindliche Vorgabe:** `docs/spec-chat-oberflaeche.md`. Pfade, Formate, Verhalten, Extras und Abnahmekriterien stehen dort und werden hier nur verwendet.

## 2. Regeln für die Bearbeitung

- Spezifikation und Plan sind committet und gepusht, **bevor Schritt 1 beginnt**.
- Pro Schritt: Auftrag an die KI ausführen, Ergebnis lesen, Test laufen lassen, im Browser prüfen, Feld «Geprüft und korrigiert» ausfüllen, dann ein einziger Commit. Ein Thema pro Commit.
- Commit-Messages sind auf Deutsch. Commits, die die KI geschrieben hat, tragen ihre `Co-Authored-By`-Zeile.
- Nach dem Push wird bestehender Text nicht mehr geändert. Einzige Ausnahme: das Feld «Geprüft und korrigiert».
- Muss umgeplant werden, bleibt der alte Text stehen. Die Änderung kommt als eigener Eintrag mit Änderungsgrund in Abschnitt 5, in einem eigenen Commit.
- **Alter Code und alte Pläne bleiben unverändert.** Erlaubt sind nur Ergänzungen, die diese Abgabe braucht: neue Dateien, ein neuer Dienst in `docker-compose.yml`, neue Variablen in `.env.example` und im `application.yml`, die README-Tabelle «Stand».
- Für Code gilt `CLAUDE.md` sinngemäss für JavaScript: Code englisch, Kommentare deutsch, Kommentar über jedem Modul und jeder Funktion (warum sie existiert), sprechende Namen in ganzen Wörtern, ein Ergebnis pro Zeile in einer benannten Variable, `for`-Schleifen statt `map`/`filter`/`reduce`-Ketten, keine Tricks.
- **Sicherheitsregeln für die Seite:** Fremder Text kommt nur mit `textContent` oder `createTextNode` in die Seite. `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` und `new Function` kommen nicht vor. Im HTML steht kein Inline-Skript und kein `style="…"`.
- Module in `web-ui/public/js` greifen auf `document` oder `fetch` erst **beim Aufruf einer Funktion** zu, nie beim Import. So lassen sie sich in Tests laden.
- Bestehende Tests bleiben grün. `mvn clean test` im Wurzelverzeichnis läuft nach jedem Schritt, der Java oder Compose berührt, und am Schluss.
- **Pflichtteil und Reserve:** Die Schritte 1 bis 11 bringen alle acht Szenarien. Die Extras (Schritte 12 bis 14) sind Reserve und werden erst nach Schritt 11 und nur bei Bedarf gebaut.

## 3. Aufbau der Seite

```
web-ui/
├── public/
│   ├── index.html        # Gerüst beider Bildschirme, keine Inline-Skripte
│   ├── style.css
│   └── js/
│       ├── main.js           # verdrahtet alles, wechselt die Bildschirme
│       ├── rooms.js          # feste Raumliste
│       ├── identity.js       # Name und senderId in sessionStorage
│       ├── time.js           # sentAt in ein Datum, Uhrzeit HH:MM
│       ├── api.js            # fetch: Verlauf holen, Nachricht senden
│       ├── message-store.js  # Nachrichtenliste, id-Menge, Reihenfolge
│       ├── render.js         # baut die Nachrichten als DOM-Elemente
│       ├── sse.js            # liest den Strom, zerlegt in Ereignisse
│       ├── connection.js     # Verbindungsablauf: Verlauf, Strom, Neuverbindung
│       ├── composer.js       # Eingabe prüfen, senden, Fehler anzeigen
│       ├── smileys.js        # Extra
│       └── attention.js      # Extras: Tab-Titel und Ton
├── test/                 # *.test.js, laufen mit node --test und jsdom
├── package.json          # nur für die Tests (jsdom)
└── Dockerfile            # nur für die Tests (Stufe test)
gateway/
├── nginx.conf
└── Dockerfile            # kopiert web-ui/public ins Image
```

**Reihenfolge der Schritte, begründet:** Erst das Backend (ohne Verlauf gibt es nichts zu lesen), dann der `gateway` (ohne ihn erreicht der Browser nichts), dann das Test-Werkzeug zusammen mit dem ersten Bildschirm (jeder spätere Schritt hat dann einen Test), dann die Seite von innen nach aussen: Verlauf anzeigen, Senden, Strom, Raumwechsel, Neuverbindung. Der Abnahmedurchlauf am frischen Klon steht vor den Extras, damit der Pflichtteil gemessen ist, bevor etwas Zusätzliches dazukommt.

## 4. Vorbereitung (vor Schritt 1)

Drei Commits, dann Push. Erst danach beginnt Schritt 1.

| Commit-Message | Inhalt |
|---|---|
| `docs: Spezifikation für Chat-Oberfläche hinzufügen` | `docs/spec-chat-oberflaeche.md` |
| `docs: Plan für Chat-Oberfläche hinzufügen` | dieser Plan |
| `docs: README für die Chat-Oberfläche vorbereiten` | `docs/README.md` (Stand «in Arbeit») |

```bash
git add docs/spec-chat-oberflaeche.md
git commit -m "docs: Spezifikation für Chat-Oberfläche hinzufügen" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git add docs/plan-chat-oberflaeche.md
git commit -m "docs: Plan für Chat-Oberfläche hinzufügen" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git add docs/README.md
git commit -m "docs: README für die Chat-Oberfläche vorbereiten" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git push origin main
```

## 5. Umsetzungsschritte

### Schritt 1: Verlauf lesen im chat-service (`GET /messages`)

**Ziel:** `GET /messages?roomId=…&limit=…` liefert die letzten Nachrichten eines Raums, älteste zuerst, als JSON-Array im gleichen Format wie der Strom (Spezifikation 4.2).

**Warum an dieser Stelle:** Der Verlauf (S2) ist die erste Sache, die die Seite braucht, und die einzige Backend-Änderung. Sie wird zuerst gebaut und mit echtem PostgreSQL getestet, damit alles danach auf einem festen Untergrund steht.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 1.3 und 4.2) und im Modul `backend/chat-service` die Pakete `history` und `replay` sowie `controller`. Ändere keinen bestehenden Code. Ergänze: (1) eine neue Klasse `history/RoomHistoryRepository` mit der Methode `findLatest(UUID roomId, int limit)`: `SELECT id, room_id, sender_id, sender_name, content, sent_at FROM message WHERE room_id = ? ORDER BY sent_at DESC, id DESC LIMIT ?`, das Ergebnis in Java umdrehen (älteste zuerst), als Liste von `NewMessageRequest`. Verwende das vorhandene `JdbcTemplate` mit dem Zeitlimit (`historyJdbcTemplate`). (2) einen neuen `controller/HistoryController` für `GET /messages`. `roomId` ist Pflicht und eine UUID, `limit` optional (Standard 50, 1 bis `chat.history.limit-max`), sonst HTTP 400. Ein `DataAccessException` wird zu HTTP 503. Die Antwort ist ein JSON-Array, dessen Elemente mit demselben `Jackson2JsonMessageConverter` erzeugt werden wie beim Veröffentlichen (Bean ist vorhanden), damit `sentAt` als Zahl erscheint. Gib den Text als `ResponseEntity<String>` mit `application/json` zurück, ein leerer Raum ergibt `[]`. (3) die Einstellung `chat.history.limit-max: ${CHAT_HISTORY_LIMIT_MAX:200}` in `application.yml`, die Variable in `docker-compose.yml` beim `chat-service` und in `.env.example` mit Kommentar. Schreibe Tests mit echtem PostgreSQL (Testcontainers, `init-test.sql`, Muster wie `ReplayServiceTest`, Rabbit-Listener ausgeschaltet): `HistoryControllerIntegrationTest` mit (a) drei Nachrichten kommen in der Reihenfolge von `(sent_at, id)` zurück, (b) `limit=2` liefert die zwei neuesten, älteste davon zuerst, (c) leerer Raum ergibt `[]`, (d) Nachrichten anderer Räume erscheinen nicht, (e) `sentAt` ist eine Zahl im JSON (nicht Text), (f) fehlende oder ungültige `roomId` und `limit=0`, `limit=201`, `limit=abc` ergeben 400, (g) ohne Datenbank (Port 1, wie in `DatabaseUnavailableIntegrationTest`) ergibt 503. Kommentar über jeder Klasse und Methode, keine Streams.

**Test:** `mvn -pl backend/chat-service test -Dtest=HistoryControllerIntegrationTest`, danach `mvn clean test` im Wurzelverzeichnis.

**Commit-Message:** `feat(chat-service): Verlauf eines Raums über GET /messages lesen`

**Geprüft und korrigiert:**
- Beide Testklassen laufen grün: `HistoryControllerIntegrationTest` (echtes PostgreSQL über Testcontainers) und `HistoryDatabaseUnavailableIntegrationTest` (ohne Datenbank, 503).
- Korrigiert gegenüber dem Auftrag: Der Fall «ohne Datenbank» steht in einer eigenen Testklasse statt in derselben, weil er einen eigenen Spring-Start mit unerreichbarer Datenbank braucht und der andere Test einen Container.
- Ergänzt gegenüber dem Auftrag: Test für gleiche Zeitstempel (Reihenfolge nach `id` wie in PostgreSQL), Test für Sonderzeichen, Umlaute und Emoji im Text (kommt unverändert zurück), Test der Grenzen `limit=1` und `limit=200`.
- Beim ersten Lauf war Docker Desktop nicht gestartet, deshalb brach der Test mit echtem PostgreSQL ab (`Could not find a valid Docker environment`). Nach dem Start von Docker lief er grün. Das ist ein Umgebungsfehler und kein Fehler im Code.
- Bestehende Klassen sind unverändert. Geändert sind nur `application.yml`, `docker-compose.yml` und `.env.example` (je um die neue Einstellung `CHAT_HISTORY_LIMIT_MAX` ergänzt).

---

### Schritt 2: `gateway` mit Weiterleitung und Strom

**Ziel:** Ein nginx-Container `gateway` ist der einzige mit einem Host-Port (`8080`). Er liefert eine Platzhalterseite aus, leitet `/api/messages` und `/api/stream` an den `chat-service` weiter und sendet den Strom ohne Pufferung (Spezifikation 3.2, 4.4, 4.5).

**Warum an dieser Stelle:** Der Browser erreicht den `chat-service` nur über den `gateway` (kein CORS, Spezifikation 3.1). Ohne ihn lässt sich keine einzige Seite ausprobieren. Die Strom-Einstellungen sind die heikelste Stelle und werden vor jedem JavaScript geprüft.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 3.1, 3.2, 3.4, 4.4 und 4.5) und `docker-compose.yml`. Ändere keinen bestehenden Dienst. Ergänze: (1) `gateway/nginx.conf` mit `resolver 127.0.0.11 valid=5s`, `set $chat_service http://chat-service:8082`, den Pfaden `/api/messages` und `/api/stream` wie in 4.5 (mit `rewrite … break`, Query-String und Header bleiben erhalten), bei `/api/stream` zusätzlich `proxy_buffering off`, `proxy_cache off`, `proxy_http_version 1.1`, `proxy_set_header Connection ""`, `proxy_read_timeout 3700s`, `gzip off`, jeder andere Pfad `/api/…` ergibt 404, statische Dateien aus `/usr/share/nginx/html` mit `Cache-Control: no-cache`, und auf allen Antworten (`always`) den Header `Content-Security-Policy` aus 3.4. Kommentar über jedem Block, der erklärt, warum die Einstellung nötig ist. (2) `gateway/Dockerfile` (`nginx:1.27-alpine`, kopiert `gateway/nginx.conf` nach `/etc/nginx/conf.d/default.conf` und `web-ui/public` nach `/usr/share/nginx/html`; Build-Kontext ist das Wurzelverzeichnis). (3) eine Platzhalterseite `web-ui/public/index.html` mit dem Text «Chat – gateway läuft» ohne Inline-Skript. (4) den Dienst `gateway` in `docker-compose.yml`: Build mit Kontext `.`, `ports: ["8080:80"]`, Netz `chat-net`, `depends_on: [chat-service]`, mit Kommentar, dass er der einzige Dienst mit Port ist. (5) `scripts/pruefe-gateway.ps1` (PowerShell 5.1, nur ASCII, `curl.exe` statt `curl`), das prüft: `docker compose config` enthält genau ein `published:` mit `8080`; `POST /api/messages` mit gültigem JSON ergibt 202; `GET /api/messages?roomId=…` ergibt 200 und ein JSON-Array; `GET /api/gibtsnicht` ergibt 404; die Seite `/` hat den Header `Content-Security-Policy`; und der Strom wird nicht gepuffert: `curl.exe -N` auf `/api/stream` im Hintergrund starten, eine Sekunde später eine Nachricht senden, und das Ereignis (`data:`-Zeile) muss innerhalb von 3 Sekunden ankommen. Jede Prüfung gibt erwartet und gemessen aus, am Ende eine Zusammenfassung.

**Test:** `docker compose up -d --build`, danach `.\scripts\pruefe-gateway.ps1` (einmal pro Fenster vorher `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`). Dazu im Browser `http://localhost:8080` öffnen.

**Commit-Message:** `feat(gateway): nginx als einzigen offenen Port mit Weiterleitung hinzufügen`

**Geprüft und korrigiert:**
- `docker compose up -d --build` baut und startet alle Dienste, `.\scripts\pruefe-gateway.ps1` meldet alle 6 Prüfungen bestanden: genau ein `published:` mit 8080, Senden 202, Verlauf 200 mit JSON-Array, `/api/gibtsnicht` 404, Content-Security-Policy und `no-cache` auf der Seite, und das Ereignis im Strom kommt ohne Verzögerung (0 s) an.
- Korrigiert gegenüber dem Auftrag: Es gibt eine zusätzliche Datei `gateway/security-headers.conf`. nginx ersetzt Header der höheren Ebene, sobald ein Block eigene `add_header` setzt. Damit die Content-Security-Policy trotzdem auf jeder Antwort steht, wird die gemeinsame Datei in jedem Block eingebunden. Das Dockerfile kopiert sie zusätzlich.
- Korrigiert nach dem ersten Lauf des Prüfskripts: Senden und Strom meldeten 503. Ursache war das Skript, nicht der gateway: RabbitMQ braucht nach dem Start einige Sekunden, und der chat-service antwortet bis dahin mit 503 (im Log `Connection refused` zu `rabbitmq:5672`). Das Skript wartet jetzt vor den Prüfungen, bis eine Probe-Nachricht mit 202 angenommen wird (höchstens 90 Sekunden). Danach lief alles grün.
- Die Meldungen `Broken pipe` im Log des chat-service stammen vom Prüfskript, das die Strom-Verbindung nach dem Test beendet. Das ist erwartet.
- Im Kommentar von `docker-compose.yml` stand «Kein Dienst veröffentlicht einen Port». Das gilt seit dieser Abgabe nicht mehr und wurde angepasst. Sonst ist an den bestehenden Diensten nichts geändert.

---

### Schritt 3: Anmeldebildschirm und Test-Werkzeug

**Ziel:** Die Seite zeigt den Bildschirm «Anmelden» (Name, Raumauswahl, «Beitreten»). Die Tests laufen mit einem Befehl in Docker und sind grün.

**Warum an dieser Stelle:** Mit dem ersten echten Bildschirm entsteht auch das Test-Werkzeug. Jeder spätere Schritt hat dann einen Test. Der Anmeldebildschirm ist der Einstieg und braucht noch keinen Server.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 2, 5.1 und 8) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nichts ausserhalb von `web-ui/`, `docker-compose.yml` und `.env.example`. Baue: (1) `web-ui/public/index.html` mit dem Gerüst beider Bildschirme («Anmelden» sichtbar, «Chat» mit `hidden`), mit `<link rel="stylesheet" href="style.css">` und `<script type="module" src="js/main.js">`, ohne Inline-Code. (2) `style.css` mit schlichter, gut bedienbarer Gestaltung. (3) `js/rooms.js` mit der festen Raumliste (Raum A `00000000-0000-4000-8000-00000000000a`, Raum B `…00000000000b`) und einer Funktion, die einen Raum zur Id findet. (4) `js/identity.js`: prüft einen Namen (nach `trim()` 1 bis 30 Zeichen), speichert Name, Raum und eine zufällige `senderId` (`crypto.randomUUID()`) in `sessionStorage`, liest sie und löscht sie (Verlassen). (5) `js/main.js`: füllt die Raumauswahl, behandelt «Beitreten» (Meldung bei ungültigem Namen, sonst Wechsel zum Bildschirm «Chat», der vorerst nur den Raumnamen und den eigenen Namen zeigt), stellt beim Neuladen den Zustand aus `sessionStorage` wieder her. (6) die Test-Umgebung: `web-ui/package.json` (`"type": "module"`, einzige devDependency `jsdom` in einer festen, aktuellen Version, Skript `test`: `node --test test/`), `web-ui/Dockerfile` mit Stufe `test` (`node:22-alpine`, `npm install`, kopiert `public` und `test`, `CMD ["node","--test","test/"]`), und in `docker-compose.yml` den Dienst `web-ui-test` (Build-Kontext `./web-ui`, Ziel `test`, `profiles: ["test"]`), damit `docker compose up` ihn nicht startet. (7) `web-ui/test/identity.test.js` und `web-ui/test/rooms.test.js` (Namen leer, nur Leerzeichen, 31 Zeichen, 30 Zeichen; Speichern und Lesen; Raum aus Id; `jsdom` liefert `sessionStorage`). Nichts im Browser-Code greift beim Import auf `document` oder `sessionStorage` zu.

**Test:** `docker compose --profile test run --rm web-ui-test` (grün), danach `docker compose up -d --build` und im Browser `http://localhost:8080`: Namen eingeben, Raum wählen, «Beitreten», Seite neu laden (bleibt im Chat).

**Commit-Message:** `feat(web-ui): Anmeldebildschirm und Test-Werkzeug hinzufügen`

**Geprüft und korrigiert:**
- `docker compose --profile test run --rm web-ui-test` läuft grün (19 Tests, 0 Fehler). Im Browser unter `http://localhost:8080`: Namen eingeben, Raum wählen, «Beitreten», Neuladen bleibt im Chat, «Verlassen» führt zurück, leerer Name zeigt eine Meldung.
- Korrigiert gegenüber dem Auftrag: Das Dockerfile nutzt `npm ci` mit einer mitgelieferten `package-lock.json` statt `npm install`, damit auf jedem Rechner genau dieselbe `jsdom`-Version (31.3.0) installiert wird. Der Testbefehl lautet `node --test "test/*.test.js"` (in `package.json` als `npm test`), weil Node 22 ein Verzeichnis als Argument nicht mehr durchsucht.
- Ergänzt gegenüber dem Auftrag: Die Funktion `startApp(doc, storage)` bekommt Dokument und Speicher als Parameter. Dadurch lässt sich der Anmeldebildschirm mit jsdom testen (Test `login-screen.test.js`: sichtbar, leerer Name, Beitritt, Neuladen, Verlassen, kein Inline-Code in `index.html`). Zusätzlich gibt es einen «Verlassen»-Knopf im Chat-Bildschirm, weil `clearIdentity` sonst nirgends benutzt würde.
- Beim Ausprobieren im Browser kam «404 Not Found» auf `http://localhost:8080/`. Ursache war ein Fehler aus Schritt 2: `try_files $uri =404` findet für `/` nur ein Verzeichnis und antwortet 404. Dateien wie `/js/main.js` gingen. Das Prüfskript hat es nicht bemerkt, weil es bei `/` nur die Header prüfte, und die stehen dank `always` auch auf einer 404-Antwort. Korrigiert mit `try_files $uri $uri/ =404`, und das Skript prüft jetzt zusätzlich Status 200 und eine HTML-Seite. Der Fix steht in einem eigenen Commit (`fix(gateway): …`).
- Lehre daraus: Ein Prüfskript muss auch den Statuscode prüfen, nicht nur Header, und eine Seite muss einmal im Browser angesehen werden.

---

### Schritt 4: Verlauf anzeigen und fremden Text als Text darstellen (S2, S6)

**Ziel:** Nach «Beitreten» erscheint der Verlauf des Raums, älteste oben, mit Absender und Uhrzeit. Fremder Text steht immer als Text da, nie als HTML.

**Warum an dieser Stelle:** Anzeigen ist der kleinste Schritt der Seite und trägt das wichtigste Sicherheitsmerkmal (S6). Es wird jetzt gebaut und getestet, bevor Senden und Strom weitere Wege in die Seite öffnen. Die Anzeige hängt nur vom Verlauf ab, der seit Schritt 1 da ist.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 3.4, 4.2 und 5.2) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Baue: (1) `js/time.js` mit `parseSentAt(value)` (Zahl: Sekunden mit Nachkommastellen, also `Math.floor(value * 1000)`; Zeichenkette: ISO-Format; sonst `null`) und `formatTime(date)` (`HH:MM`, lokale Zeit, zweistellig). (2) `js/api.js` mit `fetchHistory(roomId)` (`GET /api/messages?roomId=…&limit=50`, wirft einen Fehler mit verständlichem Text bei Netzwerkfehler oder Antwort ausser 200). (3) `js/message-store.js`: eine Nachrichtenliste pro geöffnetem Raum mit einer Menge der gesehenen `id`; `add(message)` fügt eine Nachricht nur hinzu, wenn ihre `id` neu ist, und hält die Liste nach `(sentAt, id)` sortiert; `addAll`, `newestId()`, `clear()`, höchstens 500 Nachrichten (die ältesten fallen heraus). (4) `js/render.js`: `renderMessage(message, ownSenderId)` baut mit `createElement` und `textContent` ein Element mit Absender, Text und Uhrzeit, mit den Klassen `own` oder `other` je nach `senderId`; `renderMessageList(container, messages, ownSenderId)`. Der Text wird **nur** über `textContent` eingesetzt. (5) in `main.js` und `index.html`: Beim Betreten des Chats den Verlauf laden und anzeigen, bei einem Fehler eine Meldung in der Seite zeigen. (6) in `style.css`: Eigene Nachrichten rechts und blau, fremde links und grau, Absendername, Uhrzeit, `overflow-wrap: anywhere` und `min-width: 0`, Liste mit eigener Rollleiste. Schreibe Tests: `time.test.js` (Zahl, ISO-Text, ungültig; `1766090000.123456` ergibt das richtige Datum), `message-store.test.js` (Reihenfolge, doppelte `id` wird verworfen, gleicher Zeitstempel sortiert nach `id`, Obergrenze 500), `render.test.js` mit jsdom: **die Nachricht `<img src=x onerror=alert(1)>` erzeugt kein `img`-Element im Dokument und steht als Text im Element** (S6), eigene und fremde Nachricht haben verschiedene Klassen, und `source-rules.test.js`, das alle Dateien in `public/js` und `public/index.html` liest und prüft, dass `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(`, `new Function` und ein Inline-`style=` nicht vorkommen. Keine Streams, keine `map`/`filter`/`reduce`-Ketten.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser: mit `curl.exe` zwei Nachrichten (eine davon `<img src=x onerror=alert(1)>`) per `POST http://localhost:8080/api/messages` in Raum A senden, Seite öffnen, Raum A betreten: beide stehen als Text da, kein Dialog.

**Commit-Message:** `feat(web-ui): Verlauf anzeigen, fremden Text als Text darstellen`

**Geprüft und korrigiert:**
- Tests laufen grün. Beim Stand nach Schritt 5 sind es 73 Tests ohne Fehler, davon gehören 51 zu den Schritten 3 und 4 (Zeit, Nachrichtenspeicher, Darstellung, Quelltext-Regeln, Verlauf im Bildschirm).
- Im Browser geprüft: Zwei Nachrichten per `curl.exe` in Raum A gesendet (eine mit `<img src=x onerror=alert(1)>`), Seite neu geladen und Raum A betreten. Beide stehen mit Absender und Uhrzeit da. Der Angriffstext steht als Text da, es erscheint kein Dialog und kein Bild (S6).
- Korrigiert gegenüber dem Auftrag: Die Klasse der Nachrichtenblase heisst `chat-message` statt `message`, weil `.message` schon die Textzeilen für Meldungen (Fehler beim Anmelden, Hinweis) gestaltet. Mit demselben Namen hätte die Fehlermeldung wie eine Blase ausgesehen.
- Ergänzt gegenüber dem Auftrag: `sentAtToSeconds` in `time.js`. Der Speicher sortiert mit den Sekunden samt Nachkommastellen und nicht mit Millisekunden, damit zwei Nachrichten in derselben Millisekunde in der Reihenfolge des Servers bleiben (Test «Nachkommastellen entscheiden die Reihenfolge»). Der Speicher behält auch die ids herausgefallener Nachrichten, damit eine Nachricht nach dem Überschreiten der 500 nicht zurückkommt.
- Ergänzt gegenüber dem Auftrag: Eine laufende Nummer (`loadNumber`) in `main.js` verwirft die Antwort eines alten Ladevorgangs. Wer «Verlassen» klickt, bevor der Verlauf ankommt, bekommt ihn nicht im falschen Bildschirm (Test «zu spät eintreffende Antwort»). `renderMessage` bekommt das Dokument als ersten Parameter, damit es ohne Browser testbar bleibt.
- Beim ersten Testlauf zeigte Docker nur 19 Tests. Ursache: `docker compose run` baut ein schon vorhandenes Test-Image nicht neu. Vor dem Testen muss nach jeder Änderung unter `web-ui/` zuerst `docker compose --profile test build web-ui-test` laufen. Das gehört in die README.

---

### Schritt 5: Nachrichten senden (S3, S6 leer, S7)

**Ziel:** Ein Eingabefeld sendet Nachrichten. Leere Nachrichten lassen sich nicht senden. Bei einem Fehler erscheint eine verständliche Meldung und der Text bleibt im Feld.

**Warum an dieser Stelle:** Senden braucht noch keinen Strom. Die Nachricht lässt sich über den Verlauf (Neuladen) prüfen. So sind Fehlerfälle (S7) und Eingabeprüfung (S6) getrennt vom Strom getestet.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 4.1, 5.2 und 5.3, Zeilen S6 und S7) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Baue: (1) in `js/api.js` `sendMessage({roomId, senderId, senderName, content})` (`POST /api/messages`, JSON). Es liefert bei 202 normal zurück, wirft bei 400 einen Fehler mit dem Grund, und bei Netzwerkfehler oder Antwort 5xx einen Fehler mit dem Text «Der Chat-Server ist nicht erreichbar.». (2) `js/composer.js` mit `validateContent(text)` (nach `trim()` leer: nicht sendbar; mehr als 4096 UTF-8-Bytes mit `TextEncoder`: nicht sendbar mit Meldung) und `submit(...)`: prüft, sendet, leert das Feld **nur** bei Erfolg, zeigt sonst die Meldung «Senden fehlgeschlagen: …. Dein Text bleibt erhalten.» und lässt den Text im Feld. (3) in `index.html`, `main.js`, `style.css`: mehrzeiliges Eingabefeld, Knopf «Senden» (ausgegraut, solange der Text leer ist oder nur Leerzeichen enthält), `Enter` sendet, `Shift+Enter` macht eine neue Zeile, Fehlerzeile unter dem Feld, die verschwindet, sobald das Senden gelingt oder die Person weiter tippt. Die gesendete Nachricht wird **nicht** vorab in die Liste eingefügt (sie erscheint später über den Strom, Spezifikation 3.3). Schreibe `composer.test.js` mit einem falschen `fetch`: leer und nur Leerzeichen werden nicht gesendet und lösen keinen Aufruf aus, 4097 Bytes werden abgelehnt (auch mit Umlauten, die zwei Bytes brauchen), Erfolg leert das Feld, Netzwerkfehler und 503 lassen den Text im Feld und zeigen die Meldung, 400 zeigt den Grund.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser: eine Nachricht senden, Seite neu laden: sie steht im Verlauf. Leere Nachricht: Knopf ausgegraut. Dann `docker compose stop chat-service`, senden: Meldung, Text bleibt. `docker compose start chat-service`, nochmals senden: geht durch.

**Commit-Message:** `feat(web-ui): Nachrichten senden mit Eingabeprüfung und Fehlermeldung`

**Geprüft und korrigiert:**
- Tests laufen grün (73 Tests, 0 Fehler, davon 22 neu: `composer.test.js` und `composer-screen.test.js`).
- Im Browser geprüft: Bei leerem Feld ist «Senden» ausgegraut. Enter sendet, das Feld wird geleert, die Nachricht steht nach dem Neuladen im Verlauf. Shift+Enter macht eine neue Zeile. Mit `docker compose stop chat-service` erscheint «Senden fehlgeschlagen: Der Chat-Server ist nicht erreichbar. Dein Text bleibt erhalten.», der Text bleibt im Feld. Nach `docker compose start chat-service` geht dieselbe Nachricht durch (S7).
- Korrigiert gegenüber dem Auftrag: Bei Antwort 400 zeigt die Seite einen festen Text («Der Server hat die Nachricht abgelehnt (leer oder zu lang).»), weil der chat-service den Grund nicht im Körper der Antwort mitschickt (Spring zeigt ihn standardmässig nicht an). Leer und zu lang fängt die Seite ohnehin vorher selbst ab.
- Ergänzt gegenüber dem Auftrag: (1) Während ein Senden läuft, ist ein zweites gesperrt, damit ein doppeltes Enter keine Nachricht doppelt verschickt (Test «zweites Enter»). (2) Hat die Person während des Sendens weitergetippt, wird das Feld nach dem Erfolg nicht geleert, damit nichts verloren geht. (3) Enter sendet nicht, während eine Eingabemethode einen Vorschlag bestätigt (`isComposing`). (4) Gesendet wird der Text ohne Leerzeichen am Rand.
- Bekannte Grenze: Die Obergrenze von 4096 Bytes steht fest in `composer.js`, passend zum Standardwert von `CHAT_MAX_CONTENT_BYTES`. Würde der Wert im `.env` geändert, antwortet der Server mit 400 und die Seite zeigt den festen Text. Das ist bewusst so einfach gehalten.

---

### Schritt 6: Live-Strom und Unterscheidung eigener und fremder Nachrichten (S3)

**Ziel:** Nachrichten anderer erscheinen live im Fenster, ohne Neuladen und genau einmal. Eigene Nachrichten erscheinen, sobald sie über den Strom zurückkommen.

**Warum an dieser Stelle:** Jetzt sind Verlauf, Anzeige und Senden da. Der Strom ist der letzte Teil für das Gespräch zwischen zwei Fenstern. Der Parser wird zuerst getestet, weil Ereignisse mitten im Datenstück enden können.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 3.3, 4.3 und 5.3 Zeile S3) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Verwende **nicht** `EventSource` (Begründung in 3.3). Baue: (1) `js/sse.js` mit einem Parser `createEventParser(onEvent)`, dessen `feed(textChunk)` beliebig zerstückelten Text annimmt (ein Ereignis darf zwischen zwei Stücken enden, auch mitten in einer Zeile oder zwischen `\r` und `\n`), Zeilen mit `:` am Anfang ignoriert, `id:` und `data:` sammelt und bei einer Leerzeile `onEvent({id, data})` aufruft. Dazu `readEventStream(response, onEvent)`, das den Körper mit `response.body.getReader()` und `TextDecoder` (mit `stream: true`) liest, bis er endet. (2) `js/connection.js` mit `openStream({roomId, lastEventId, onMessage, signal})`: `fetch('/api/stream?roomId=…')` mit dem Header `Last-Event-ID`, wenn `lastEventId` gesetzt ist, und `signal` zum Abbrechen; liest den Strom und ruft für jedes Ereignis mit gültigem JSON `onMessage(nachricht)` auf, ungültiges JSON wird übersprungen. Antwort ausser 200 ergibt einen Fehler mit dem Statuscode. Die Neuverbindung kommt erst in Schritt 8, hier endet die Funktion beim Abbruch. (3) in `main.js`: Nach dem Verlauf den Strom mit `lastEventId = store.newestId()` öffnen (bei leerem Raum ohne), jede Nachricht aus dem Strom in den Speicher geben und die Liste neu zeichnen; die Liste scrollt nach unten, ausser die Person hat nach oben gescrollt (mehr als 80 px vom unteren Rand). Beim Verlassen den Strom abbrechen. Schreibe `sse.test.js` (Ereignis in einem Stück, zerstückelt an jeder möglichen Stelle, Kommentarzeilen, mehrere Ereignisse in einem Stück, `\r\n`) und `connection.test.js` mit falschem `fetch` und einem selbstgebauten `ReadableStream` (Header `Last-Event-ID` wird gesetzt und fehlt bei leerem Raum, Nachrichten kommen in der Reihenfolge an, ungültiges JSON wird übersprungen, Antwort 502 ergibt einen Fehler).

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser mit zwei Fenstern (Anna und Bernd, beide Raum A): in jedem Fenster drei Nachrichten senden. Jede erscheint im anderen Fenster innerhalb von 2 s, ohne Neuladen, genau einmal, eigene rechts blau und fremde links grau.

**Commit-Message:** `feat(web-ui): Live-Strom lesen und Nachrichten laufend anzeigen`

**Geprüft und korrigiert:**
- Tests laufen grün (107 Tests, 0 Fehler, davon 34 neu: `sse.test.js`, `connection.test.js`, `stream-screen.test.js`).
- Im Browser mit zwei Fenstern geprüft (Anna und Bernd, beide Raum A, je drei Nachrichten): Jede Nachricht erscheint im anderen Fenster ohne Neuladen und genau einmal, eigene rechts blau mit «Du», fremde links grau mit Namen (S3).
- Der Parser wird an jeder möglichen Stelle zerschnitten getestet, auch zwischen `\r` und `\n` und Zeichen für Zeichen. Ein Test mit einem in Bytes zerschnittenen Umlaut und Emoji zeigt, dass `TextDecoder` mit `stream: true` die Zeichen richtig zusammensetzt.
- Ergänzt gegenüber dem Auftrag: (1) Jede Verbindung trägt eine laufende Nummer (`streamNumber`). Eine Nachricht einer alten Verbindung wird verworfen, ebenso eine Nachricht eines anderen Raums. (2) `isNearBottom` in `render.js` entscheidet, ob die Liste mitscrollt (Grenze 80 Pixel). Getestet wird das mit von Hand gesetzten Massen, weil jsdom kein Layout kennt. (3) Die Test-Hilfe `fake-server.js` baut einen Strom aus einem echten `ReadableStream`, der wie im Browser mit einem Fehler abbricht, wenn das Signal ausgelöst wird. Die älteren Tests bekommen über `withIdleStream` einen offenen, leeren Strom, weil die Seite jetzt nach dem Verlauf immer einen Strom öffnet.
- Beim ersten Testlauf in meiner Umgebung fiel ein Test durch: Schloss der Server den Strom ohne Fehler, erschien kein Hinweis, weil nur der Fehlerfall behandelt war. Jetzt zeigen sowohl ein Fehler als auch ein Ende des Stroms den Hinweis «Verbindung getrennt», ausser der Strom wurde mit Absicht beendet.
- Bekannte Grenze: Bei einem Abbruch verbindet sich die Seite noch nicht selbst neu. Das kommt in Schritt 8.

---

### Schritt 7: Raumwechsel (S4)

**Ziel:** Der Raum lässt sich ohne Neuladen wechseln. Nachrichten bleiben in ihrem Raum.

**Warum an dieser Stelle:** Der Wechsel baut auf Verlauf und Strom auf. Er muss geprüft sein, bevor die Neuverbindung (Schritt 8) dazukommt, die denselben Verbindungsablauf wiederholt.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitt 5.2 und 5.3 Zeile S4) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Baue in `js/connection.js` eine Funktion `joinRoom(...)`, die den ganzen Ablauf für einen Raum bündelt (Verlauf laden, Strom öffnen) und einen Handle mit `leave()` zurückgibt. Jede Verbindung bekommt eine fortlaufende Nummer; Nachrichten und Fehler einer älteren Nummer werden verworfen, und `leave()` bricht den Strom mit `AbortController` ab. Der Wechsel in der Kopfzeile ruft `leave()` der alten Verbindung auf, leert die Liste, zeigt den Verlauf des neuen Raums und öffnet den neuen Strom. Der gewählte Raum bleibt nach Neuladen erhalten (`sessionStorage`). Schreibe `room-switch.test.js` mit falschem `fetch`: Nach dem Wechsel von A nach B landet eine verspätete Nachricht aus dem Strom von A **nicht** in der Liste von B, der Strom von A wird abgebrochen, und der Verlauf von B wird mit der Id von B geholt.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser: Fenster 1 und 2 in Raum A, Fenster 3 in Raum B. Nachricht in A senden: Fenster 3 zeigt nichts. Fenster 3 wechselt nach A (ohne Neuladen): Verlauf von A steht da. Eine neue Nachricht aus Fenster 1 erscheint live in Fenster 3.

**Commit-Message:** `feat(web-ui): Raumwechsel ohne Neuladen`

**Geprüft und korrigiert:**
- Tests laufen grün (119 Tests, 0 Fehler, davon 12 neu in `room-switch.test.js`: Verlauf von B mit der Id von B, Strom von A abgebrochen, verspätete Nachricht aus A landet nicht in B, gewählter Raum bleibt nach dem Neuladen, `senderId` bleibt gleich, gleicher Raum nochmals ergibt keine neue Verbindung).
- Beobachtung beim Prüfen in Raum B: Eine Nachricht kam nur in einem der beiden Fenster live an, im anderen erst nach dem Neuladen. Der Server-Log zeigte keinen Fehler. Später lief alles wieder. Im Log standen mehrere offene Ströme aus früheren Tests, und nach 30 Minuten schloss der Server sie mit `AsyncRequestTimeoutException` (so ist `CHAT_SSE_TIMEOUT` eingestellt). Vermutung, nicht bewiesen: Über HTTP/1.1 öffnet ein Browser pro Adresse nur etwa 6 Verbindungen gleichzeitig, und jeder offene Strom belegt eine. Mit vielen alten Fenstern wartete die neue Verbindung, bis eine frei wurde. Folge für die Abnahme: Vor dem Prüfen alle alten Chat-Fenster schliessen. Dass sich die Seite nach einem Abbruch selbst wieder verbindet, kommt in Schritt 8.
- Korrigiert gegenüber dem Auftrag: Statt einer fortlaufenden Nummer trägt jede Verbindung ein eigenes Flag `isLeft`, das nach `leave()` gesetzt wird und alles Spätere verwirft. Das tut dasselbe und ist einfacher zu erklären. Der Ablauf «Verlauf laden, Strom öffnen» lag in Schritt 6 noch in `main.js` und steht jetzt in `joinRoom` in `connection.js`, wie es der Auftrag verlangt.
- Ergänzt gegenüber dem Auftrag: `fetchHistory` nimmt ein `AbortSignal` an, damit ein Wechsel auch eine noch laufende Verlaufsanfrage abbricht.

---

### Schritt 8: Neuverbindung ohne Doppelte (S5)

**Ziel:** Bricht der Strom ab, zeigt die Seite einen Hinweis, verbindet sich selbst neu und zeigt danach alle verpassten Nachrichten, keine doppelt.

**Warum an dieser Stelle:** Die Neuverbindung wiederholt den Ablauf aus Schritt 6 und 7 und kann erst jetzt gebaut werden. Sie ist eine der beiden geforderten Tests (Neuverbindung ohne Doppelte).

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 3.3, 4.3 und 5.3 Zeile S5) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Erweitere `js/connection.js`: Endet der Strom (normal oder durch Fehler, Netzwerkfehler, Antwort 5xx), zeigt die Seite sofort den Hinweis «Verbindung getrennt, verbinde neu …» und verbindet nach 1 s, dann 2 s, 4 s, 8 s, danach alle 10 s erneut, mit dem Header `Last-Event-ID` der neuesten gesehenen Nachricht. Gelingt die Verbindung, verschwindet der Hinweis, und die Wartezeit beginnt wieder bei 1 s. Antwortet der Server mit 400 oder 409, holt die Seite den Verlauf neu (der Speicher nimmt nur neue `id` auf), verbindet **ohne** Header und macht normal weiter. Alle Nachrichten laufen durch den Speicher, der doppelte `id` verwirft. Ein Abbruch durch den Raumwechsel oder «Verlassen» löst **keine** Neuverbindung aus. Die Wartezeiten kommen als Parameter (damit Tests nicht warten müssen). Schreibe `reconnect.test.js` mit falschem `fetch` und selbstgebauten Strömen: (a) Der erste Strom liefert m1 und m2 und endet, der zweite wird mit `Last-Event-ID: m2` geöffnet, liefert m2 **nochmals** und m3: Die Liste zeigt m1, m2, m3 je genau einmal. (b) Antwort 502 beim ersten Neuverbindungsversuch, Erfolg beim zweiten: Hinweis erscheint und verschwindet, die Wartezeiten sind 1, 2, … (c) Antwort 409: Der Verlauf wird neu geladen, die Verbindung öffnet ohne Header, keine Doppelten. (d) Abbruch durch «Verlassen» löst keine Neuverbindung aus. (e) Der Hinweis erscheint auch ohne Fehlercode, wenn der Strom still endet.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser: Fenster 1 und 2 in Raum A. `docker compose restart chat-service` ausführen. Fenster 1 zeigt «Verbindung getrennt», verbindet selbst neu und der Hinweis verschwindet. Sobald Fenster 2 wieder senden kann, zwei Nachrichten senden: Fenster 1 zeigt beide, keine doppelt, ohne Neuladen.

**Commit-Message:** `feat(web-ui): Verbindung nach Abbruch selbst wiederherstellen ohne Doppelte`

**Geprüft und korrigiert:**
- Tests laufen grün (130 Tests, 0 Fehler, davon 11 neu in `reconnect.test.js`): kein doppelter Eintrag nach dem Abbruch, Wartezeiten 1, 2, 4, 8, 10 Sekunden, Rückkehr zu 1 Sekunde nach einem Erfolg, 400 und 409 laden den Verlauf neu und verbinden ohne Header, `leave()` löst keine Neuverbindung aus, der Hinweis erscheint auch bei stillem Ende.
- Im Browser geprüft: Nach `docker compose restart chat-service` zeigt das Fenster den Hinweis, verbindet sich selbst neu und zeigt die in der Zwischenzeit gesendeten Nachrichten (S5).
- Ergänzt gegenüber dem Auftrag: Die Wartezeiten und die Warte-Funktion sind als Parameter einstellbar (`reconnectDelaysMs`, `sleepImpl`), damit die Tests nicht echt warten müssen. Die Warte-Funktion endet sofort, wenn die Person den Raum verlässt.

---

### Schritt 9: Randfälle und Layout (S6)

**Ziel:** Ein Text mit 2000 Zeichen ohne Leerzeichen bricht um und sprengt das Layout nicht. Die Seite bleibt bei schmalem Fenster und vielen Nachrichten bedienbar.

**Warum an dieser Stelle:** Die Anzeige ist jetzt vollständig. Randfälle und Layout lassen sich erst mit echten Nachrichten im Browser beurteilen. Hier wird nur nachgebessert, es kommt keine neue Funktion dazu.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitt 5.2 und 5.3 Zeile S6) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur `web-ui/public/style.css`, `web-ui/public/index.html` und Dateien unter `web-ui/test/`. Prüfe und korrigiere im CSS: Eine Nachricht mit 2000 Zeichen `a` ohne Leerzeichen bricht um (`overflow-wrap: anywhere`, `min-width: 0` an der Blase und allen Flex-Eltern), die Nachrichtenliste hat `overflow-x: hidden` und es entsteht kein waagerechter Rollbalken auf der Seite. Die Seite füllt die Fensterhöhe (Kopfzeile oben, Eingabe unten, Liste scrollt dazwischen). Die Breite einer Blase ist höchstens 75 % der Liste. Das Eingabefeld wächst bis zu fünf Zeilen und scrollt danach. Das Layout bleibt bei 360 px Fensterbreite bedienbar. Füge `layout.test.js` hinzu, das mit jsdom prüft, was sich ohne Rendering prüfen lässt: Die Blase eines 2000-Zeichen-Wortes enthält den ganzen Text unverändert (nichts abgeschnitten), und `style.css` enthält `overflow-wrap: anywhere` und `min-width: 0`. Beschreibe im Commit-Text, was im Browser geprüft wurde.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser drei Nachrichten senden: `<img src=x onerror=alert(1)>`, 2000 Zeichen `a` ohne Leerzeichen, und eine leere (lässt sich nicht senden). Die erste steht als Text da und es erscheint kein Dialog, die zweite bricht um ohne waagerechten Rollbalken. Fenster auf 360 px Breite ziehen.

**Commit-Message:** `fix(web-ui): Layout bei langen Wörtern und schmalen Fenstern`

**Geprüft und korrigiert:**
- Tests laufen grün (135 Tests, 0 Fehler, davon 5 neu in `layout.test.js`): 2000 Zeichen ohne Leerzeichen stehen vollständig in der Blase, `<img src=x onerror=alert(1)>` bleibt Text ohne `img`-Element, `style.css` enthält `overflow-wrap: anywhere`, `min-width: 0` und `overflow-x: hidden`, die Regel für schmale Fenster ist da, die Höhe des Eingabefelds ist auf 130 Pixel begrenzt.
- Ergänzt gegenüber dem Auftrag: Die Kopfzeile bricht bei schmalen Fenstern um (`flex-wrap`), und ein langer Name bricht um. Der Chat-Bildschirm nutzt `100dvh`, damit er auch auf Geräten mit einblendbarer Adressleiste die Fensterhöhe füllt. Das Eingabefeld wächst per kleiner Funktion `growInput` bis fünf Zeilen, weil ein reines CSS-Verfahren (`field-sizing`) nicht in jedem Browser geht. Bei höchstens 480 Pixel Breite sind die Ränder kleiner und die Blasen 90 % breit.

---

### Schritt 10: Quelltext-Regeln prüfen (S8)

**Ziel:** Ein Test prüft die Regeln aus `CLAUDE.md` für den Quelltext der Seite: Kommentar über jedem Modul und jeder Funktion, keine verbotenen Aufrufe.

**Warum an dieser Stelle:** Der Pflichtteil der Seite ist gebaut. Jetzt lässt sich der ganze Quelltext prüfen, und Fehlendes wird vor dem Abnahmedurchlauf nachgetragen.

**Auftrag an die KI:**

> Lies `CLAUDE.md` und die Regeln in Abschnitt 2 von `docs/plan-chat-oberflaeche.md`. Ändere in `web-ui/public/js` nur Kommentare, kein Verhalten. Schreibe `web-ui/test/comment-rules.test.js`: Der Test liest alle Dateien in `public/js` und prüft, dass (a) jede Datei mit einem Kommentarblock beginnt, (b) über jeder `function`-Deklaration (auch `export function` und `async function`) unmittelbar eine Kommentarzeile (`//` oder `/** … */`) steht, (c) Pfeilfunktionen, die einer Konstante zugewiesen werden (`const name = (…) =>`), ebenfalls einen Kommentar darüber haben, und (d) die Dateien keine `.map(`, `.filter(`, `.reduce(` und `.forEach(`-Ketten enthalten (auch keine einzelnen Aufrufe, Schleifen mit `for`). Die Fehlermeldung nennt Datei und Zeile. Lasse den Test laufen und trage fehlende Kommentare nach. Ändere sonst nichts.

**Test:** `docker compose --profile test run --rm web-ui-test`.

**Commit-Message:** `test(web-ui): Kommentarregeln und verbotene Aufrufe im Quelltext prüfen`

**Geprüft und korrigiert:**
- Tests laufen grün (139 Tests, 0 Fehler, davon 4 neu in `comment-rules.test.js`). Es fehlten keine Kommentare, darum wurde am Quelltext nichts geändert. Zur Kontrolle wurde in einem Versuch ein Kommentar entfernt: Der Test schlug mit Datei und Zeile fehl, danach wurde der Kommentar wieder eingesetzt.
- Ergänzt gegenüber dem Auftrag: Geprüft werden auch Methoden in Klassen (`add(message) {`) und zusätzlich `.some(` und `.every(`. Zeilen, die selbst Kommentare sind, zählen bei den verbotenen Aufrufen nicht.
- Hinweis zu den Schritten 7 bis 9: Sie wurden in einem gemeinsamen Commit abgelegt, weil sich die Dateien überschneiden (`main.js`, `connection.js`, `fake-server.js`). Die Commit-Messages der drei Schritte oben gelten als Beschreibung der Teile dieses einen Commits.

---

### Schritt 11: Abnahme der Szenarien S1 bis S8 am frischen Klon

**Ziel:** Alle acht Szenarien sind von Hand an einem frischen Klon gemessen. Das README beschreibt den Start und den Stand wahrheitsgemäss. Danach ist der Stand abgabefähig.

**Warum an dieser Stelle:** Die Abnahme steht vor den Extras. Was hier nicht besteht, wird repariert, bevor etwas dazukommt. Das README kann den Stand erst jetzt als «vorhanden» nachführen, weil er gemessen ist.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 5.3 und 8) und `docs/README.md`. Ändere keinen Code. Passe in `docs/README.md` nur an: In der Tabelle «Was gebaut wird» setze `gateway`, `web-ui` und `GET /messages` auf «vorhanden», aber **nur für das, was im Abnahmedurchlauf bestanden hat** (die Ergebnisse gebe ich dir). Prüfe, dass die Befehle im Abschnitt «Chat-Oberfläche (Bewertung 3)» genau stimmen. Prüfe `.env.example` auf die neue Variable `CHAT_HISTORY_LIMIT_MAX` und `.gitignore` auf `.env` und `node_modules`. Erstelle keine Funktionen. Schreibe in `docs/README.md` eine Tabelle «Abnahme Bewertung 3: Szenarien S1 bis S8» mit dem Handgriff je Szenario (aus der Spezifikation). Gib kein Szenario als bestanden an, das nicht ausgeführt wurde.

**Test:** Frischer Klon in ein leeres Verzeichnis, `.env` aus `.env.example`, `docker compose up -d --build`, dann von Hand, mit zwei Fenstern, S1 bis S8 aus Abschnitt 8 der Spezifikation: S1 `docker compose config` (genau ein `published:` mit `8080`), S2 Verlauf, S3 zwei Fenster mit drei Nachrichten je, S4 drittes Fenster in Raum B und Wechsel, S5 `docker compose restart chat-service`, S6 drei Nachrichten, S7 `docker compose stop chat-service`, S8 `git ls-files .env web-ui/node_modules` (leer). Dazu `mvn clean test` und `docker compose --profile test run --rm web-ui-test`, beides grün, und `.\scripts\pruefe-gateway.ps1`. Die bestehende `.\scripts\pruefe-live-zustellung.ps1` läuft weiter durch (Bewertung 2 bleibt gültig).

**Commit-Message:** `docs(readme): Stand der Chat-Oberfläche und Abnahme nachführen`

**Geprüft und korrigiert:**
Abnahme am frischen Klon (`git clone`, `.env` aus `.env.example`, `docker compose up -d --build`), Stand des Commits «Frutiger-Aero-Optik, Profilbilder und wählbare Hintergründe», von Hand in Chrome:
- S1 bestanden: `docker compose ps` zeigt nur den `gateway` mit `0.0.0.0:8080->80/tcp`. `scripts/pruefe-gateway.ps1` meldet «alle 6 Pruefungen bestanden».
- S2, S4, S5, S6 bestanden.
- S3 mit Einschränkung: Alle Nachrichten kamen genau einmal an, eigene und fremde sind unterscheidbar. Im ersten Fenster erschienen sie sofort. Im zweiten Fenster dauerte es zeitweise mehrere Sekunden, danach lief es wieder flüssig. Die Grenze von höchstens 2 s ist damit nicht für jede Nachricht eingehalten. Die Ursache ist nicht geklärt. Gemessen am `gateway` mit `curl` stellt der Server die Nachricht nach etwa 10 ms zu (`scripts/pruefe-gateway.ps1`: «nach 0 s»). Die Verzögerung trat nur in einem der beiden Browserfenster auf und wurde nicht weiter eingegrenzt.
- S7 mit derselben Beobachtung: Nach `docker compose stop chat-service` erscheint eine verständliche Fehlermeldung und der Text bleibt stehen. Nach `docker compose start chat-service` und Wartezeit lässt sich senden. Das zweite Fenster brauchte wieder mehrere Sekunden. Beim ersten Versuch war nicht lange genug gewartet worden (der chat-service braucht etwa 15 s, bis RabbitMQ erreichbar ist).
- S8: `git ls-files .env web-ui/node_modules` ist leer, `.env` und `node_modules/` stehen in `.gitignore`.
- `mvn clean test`: `BUILD SUCCESS`, chat-service 72 Tests, batch-writer 2 Tests, keine Fehler. Die ERROR-Zeilen im Log stammen von den Ausfalltests, die den Broker absichtlich abschalten.
- Web-UI-Tests (`docker compose --profile test run --rm web-ui-test`): 162 Tests grün.
- `scripts/pruefe-live-zustellung.ps1`: S3, S4 und S5 grün (400 Nachrichten je Instanz ohne Doppelte, Queue-Lebenszyklus, 100 Nachrichten ohne PostgreSQL in 0,1 s). Das Ende (S6, S7) wurde nicht abgewartet und ist nicht geprüft.

---

> **Zwischenstand:** Nach Schritt 11 ist der Pflichtteil fertig und gemessen. Werden die Extras nicht gebaut, geht es direkt weiter mit Abschnitt 6 (Abschluss). Die Spezifikation, Abschnitt 6, nennt in der Zeile «Stand der Extras», was gebaut wurde. Die Schritte 12 bis 15 entfallen dann, und Abschnitt 7 hält das als Umplanung fest.

### Schritt 12: Extra Smileys

**Ziel:** `:)`, `:D`, `(y)` und einige weitere werden beim Anzeigen zu Emojis, ohne den Schutz aus S6 aufzugeben.

**Warum an dieser Stelle:** Smileys ändern nur die Anzeige und berühren weder Vertrag noch Server. Sie sind das kleinste Extra und stehen deshalb zuerst.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitte 3.4 und 6.1) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Baue `js/smileys.js` mit einer Tabelle der Kürzel (`:)` → 🙂, `:D` → 😀, `(y)` → 👍, `:(` → 🙁, `;)` → 😉, `<3` → ❤) und einer Funktion `splitIntoParts(text)`, die den Text in eine Liste von Stücken zerlegt (`{type: 'text', value}` oder `{type: 'smiley', value}`), und binde sie in `render.js` so ein, dass Textstücke mit `createTextNode` und Smileys als `<span class="smiley">` mit dem Emoji als `textContent` eingesetzt werden. Es entsteht an keiner Stelle ein HTML-String. Gesendet wird weiterhin der Originaltext. Schreibe `smileys.test.js` (Kürzel am Anfang, in der Mitte, am Ende, mehrere, Text ohne Kürzel unverändert, `:)` mitten in einem Wort) und erweitere `render.test.js`: `<img src=x onerror=alert(1)> :)` ergibt kein `img`, den Text und einen `span.smiley`.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser in beiden Fenstern: `Hallo :) :D (y)` erscheint mit Emojis.

**Commit-Message:** `feat(web-ui): Smileys beim Anzeigen durch Emojis ersetzen`

**Geprüft und korrigiert:**
entfällt, das Extra wurde nicht gebaut (siehe Abschnitt 7, Eintrag «Aussehen statt Extras 12 bis 15»).

---

### Schritt 13: Extra Blinkender Tab

**Ziel:** Ist das Fenster im Hintergrund, zeigt der Tab-Titel `(3) Neue Nachrichten`, bis man zurückkommt.

**Warum an dieser Stelle:** Gleiche Art wie Schritt 12 (nur die Seite, kein Vertrag), aber mit einem Browser-Ereignis. Der Ton in Schritt 14 baut darauf auf.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitt 6.2) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Baue `js/attention.js` mit einem Zähler für fremde Nachrichten, die eintreffen, während `document.visibilityState === 'hidden'`: Der Titel wird `(N) Neue Nachrichten`. Beim Ereignis `visibilitychange` zu `visible` wird der Zähler null und der Titel wieder `Chat – <Raumname>`. Eigene Nachrichten zählen nicht. Die Funktion nimmt die Sichtbarkeit als Parameter oder liest sie erst beim Aufruf. Schreibe `attention.test.js` (Zählen im Hintergrund, kein Zählen im Vordergrund, eigene Nachrichten zählen nicht, Rücksetzen bei Rückkehr, Titel ohne Raum nach Verlassen).

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser: Fenster 1 in den Hintergrund legen, aus Fenster 2 drei Nachrichten senden: Der Titel von Fenster 1 zeigt `(3) Neue Nachrichten`. Zurückwechseln: Titel normal.

**Commit-Message:** `feat(web-ui): Tab-Titel zählt neue Nachrichten im Hintergrund`

**Geprüft und korrigiert:**
entfällt, das Extra wurde nicht gebaut (siehe Abschnitt 7, Eintrag «Aussehen statt Extras 12 bis 15»).

---

### Schritt 14: Extra Ton

**Ziel:** Bei einer fremden Nachricht im Hintergrund spielt die Seite einen kurzen Ton.

**Warum an dieser Stelle:** Der Ton hängt an derselben Bedingung wie der Tab-Titel (fremde Nachricht im Hintergrund) und kommt deshalb zuletzt. Browser spielen Ton erst nach einer Benutzeraktion, das muss im Ablauf stimmen.

**Auftrag an die KI:**

> Lies `CLAUDE.md`, `docs/spec-chat-oberflaeche.md` (Abschnitt 6.3) und die Regeln in Abschnitt 2 und 3 von `docs/plan-chat-oberflaeche.md`. Ändere nur Dateien unter `web-ui/`. Ergänze `js/attention.js` um einen Ton mit der Web Audio API (zwei kurze Töne, keine Audiodatei). Der `AudioContext` wird beim Klick auf «Beitreten» erzeugt oder fortgesetzt (`resume()`), dem ersten Klick der Person, und bei jedem späteren Klick oder Tastendruck fortgesetzt, falls er gesperrt ist. Ein Ton spielt nur bei fremden Nachrichten im Hintergrund, nie bei eigenen, und höchstens einmal pro Sekunde. Fehlt die Web Audio API oder ist der Kontext gesperrt, bleibt die Seite stumm, ohne Fehlermeldung. Schreibe `attention.test.js` weiter: Ton nur bei fremden Nachrichten im Hintergrund, höchstens einmal pro Sekunde (falsche Uhr), kein Fehler ohne `AudioContext`.

**Test:** `docker compose --profile test run --rm web-ui-test`. Im Browser: Fenster 1 in den Hintergrund, aus Fenster 2 eine Nachricht senden: kurzer Ton.

**Commit-Message:** `feat(web-ui): Ton bei neuer Nachricht im Hintergrund`

**Geprüft und korrigiert:**
entfällt, das Extra wurde nicht gebaut (siehe Abschnitt 7, Eintrag «Aussehen statt Extras 12 bis 15»).

---

### Schritt 15: Abnahme mit Extras (nur wenn Extras gebaut wurden)

**Ziel:** Alle acht Szenarien bestehen noch mit den Extras. README und Spezifikation stimmen mit dem Gebauten überein.

**Warum an dieser Stelle:** Extras dürfen keines der Szenarien stören. Das lässt sich erst messen, wenn sie gebaut sind.

**Auftrag an die KI:**

> Lies `docs/README.md` und `docs/spec-chat-oberflaeche.md` (Abschnitt 6). Ändere keinen Code. Ergänze in `docs/README.md` einen kurzen Abschnitt «Extras» (Smileys, Tab-Titel, Ton, mit einem Satz je Extra und dem Hinweis, dass der Nachrichtenvertrag unverändert ist). Ändere in `docs/spec-chat-oberflaeche.md`, Abschnitt 6, nur die Zeile «Stand der Extras» auf die Extras, die wirklich gebaut und abgenommen sind. Stimmt sonst etwas in der Spezifikation nicht mehr mit dem Gebauten überein, schreibe mir das auf, und ändere es nicht selbst.

**Test:** Wiederholung des Abnahmedurchlaufs aus Schritt 11 am frischen Klon, jetzt mit den Extras, plus `mvn clean test` und `docker compose --profile test run --rm web-ui-test`.

**Commit-Message:** `docs: Extras beschreiben und Abnahme mit Extras nachführen`

**Geprüft und korrigiert:**
entfällt, das Extra wurde nicht gebaut (siehe Abschnitt 7, Eintrag «Aussehen statt Extras 12 bis 15»).

---

## 6. Abschluss

Erst wenn alle Schritte committet und die Szenarien gemessen sind, wird der Tag gesetzt und gepusht:

```bash
git status --short           # muss leer sein
git log --oneline -20        # alle Schritte stehen drin
git tag bewertung-3
git push origin main
git push origin bewertung-3
```

## 7. Änderungen am Plan

Hier steht jede spätere Umplanung als eigener Eintrag mit Datum, Änderung und Grund. Der ursprüngliche Text oben bleibt dabei unverändert.

### 2026-12-18: Aussehen statt Extras 12 bis 15

**Änderung:** Statt der Extras Smileys, blinkender Tab und Ton (Schritte 12 bis 15) wurde nur das Aussehen angepasst. Alle Punkte hat die Person ausgewählt: der Stil «Frutiger Aero» (Himmel-Verlauf, glänzende Knöpfe und Nachrichten mit hellem Streifen, nur leicht gerundete Ecken, Kopfzeile mit Farbverlauf), eigene Nachrichten blau und fremde grün, die Schrift Open Sans (lokal in `web-ui/public/fonts`, Lizenz SIL OFL liegt dabei), der Name «Schawarma Farm» im Seitentitel und in der Überschrift der Anmeldeseite (gewählt von der Person), weiche Lichtflecken und ein heller Schwung wie bei Windows-Vista-Hintergründen, milchiges Glas mit Glanzstreifen, als drei schwebende Flächen mit hellem Rand (Kopfzeile, Nachrichtenliste, Eingabezeile) nach dem Vorbild eines Bildes, das die Person ausgesucht hat, eine schmale blaue Rollleiste (der Balken neben den Nachrichten). Seifenblasen und grüne Hügel wurden ausprobiert und wieder entfernt, weil sie schlecht aussahen. Das Aussehen wurde zuletzt mit Bildschirmfotos einer Chrome-Vorschau geprüft, neue Nachrichten blenden sanft ein (bei «weniger Bewegung» im System nicht), ein Hinweis «Noch keiner da, schreib was!» in einem leeren Raum und Texte im Stil eines Chats um 2005 («Hallo! Wie heißt du?», «Ab in den Chat», «Abschicken», «Schreib was ...»). Die Raumnamen bleiben «Raum A» und «Raum B», weil die Aufgabe diese Namen verwendet. Ids, Nachrichtenvertrag und Ablauf sind unverändert. Geändert wurden `style.css`, `index.html`, `main.js` (Einblenden und Hinweis), die Spezifikation (Farben, Knopftexte) und das README. Neu: `test/look.test.js`.

**Grund:** Der Wunsch kam nach dem Pflichtteil, und Farbe, Schrift und Texte berühren keine Szenario-Logik. Die Schrift wird vom `gateway` selbst ausgeliefert, deshalb bleibt die Content-Security-Policy (`default-src 'self'`) unverändert. Die Schritte 12 bis 15 entfallen weiterhin.

### 2026-12-18: Profilbilder, wählbare Hintergründe und mehr Aero

**Änderung:** Auf Wunsch der Person wurde das Aussehen erweitert (Spezifikation, Abschnitt 6.5): Beim Anmelden wählt man eines von acht Profilbildern, das alle Fenster neben den Nachrichten sehen. Es hängt als Endung an der `senderId` (`<uuid>.<icon>`), am Server ändert sich nichts. Die Hintergrundbilder sind wählbar (sieben, davon einer der Farbverlauf), werden auf 1920 Pixel verkleinert und nie gestreckt. Die Nachrichten sind jetzt eine Zeile aus Icon und Blase (aquablaues beziehungsweise grünes Glas), die Hintergrundbilder und der Glas-Effekt wurden mit Bildschirmfotos aus Chrome geprüft. Neu: `js/avatars.js`, `js/backgrounds.js`, `img/`, Tests `avatars.test.js` und `backgrounds.test.js`. Geändert: `render.js`, `identity.js`, `composer.js`, `main.js`, `index.html`, `style.css` und vier Tests (der Test auf fremdes HTML prüft jetzt `.message-text img` statt aller Bilder, weil die Seite jetzt eigene Icons zeigt).

**Grund:** Wunsch der Person nach mehr Frutiger Aero. Die Icons sollen für alle sichtbar sein, deshalb die Endung an der `senderId`. Ein Eingriff am Server wäre dafür nicht nötig und ist nicht gemacht. Das Risiko liegt in der Erkennung eigener Nachrichten (S3): Sie vergleicht nur den Teil vor der Endung, und dafür gibt es Tests.

# M321 — Chat-App (Klasse IT3c)

Lernprojekt zum Modul **M321 Verteilte Systeme / Microservices**. Wir bauen gemeinsam eine
Chat-Anwendung aus mehreren Services, die über eine Message Queue miteinander reden und mit
docker-compose gestartet werden.

## Für Lernende: so startest du

1. Dieses Repository **forken** (Button «Fork» oben rechts).
2. Deinen Fork klonen:
   ```bash
   git clone https://github.com/<dein-benutzername>/it3c-m321.git
   cd it3c-m321
   ```
3. Voraussetzungen installieren: **Docker Desktop** und **Git**. Für die Backend-Tests zusätzlich **Java 21** und **Maven**.
   Die Chat-Oberfläche (Bewertung 3) braucht ausser Docker nichts, kein `npm`, kein Java.
4. Lokale Umgebungsdatei anlegen und die Werte anpassen:
   ```bash
   cp .env.example .env
   ```
5. Die Planung lesen (siehe unten) — erst verstehen, dann programmieren.

Alle Aufgaben werden in **deinem Fork** gelöst. Das Original-Repository bleibt die Referenz.

## Bauen, testen, starten

```bash
mvn test                         # alle Tests, RabbitMQ kommt per Testcontainers
docker compose up --build        # RabbitMQ, PostgreSQL, chat-service und batch-writer im Netz chat-net
```

Der `chat-service` veröffentlicht bewusst **keinen Port** auf den Host. Der einzige offene Port
des Gesamtsystems gehört dem `gateway` (`8080`, seit Bewertung 3).

## Was gebaut wird

| Baustein | Technologie | Aufgabe | Stand |
|---|---|---|---|
| chat-service | Spring Boot 3, Java 21 | `POST /messages` nimmt Nachrichten an und veröffentlicht sie auf `chat.persist` und `chat.delivery`; `GET /stream` liefert sie live per SSE aus und holt verpasste nach. Skalierbar (`--scale chat-service=2`). Bewertung 3 ergänzt `GET /messages` (Verlauf lesen) | vorhanden, auch `GET /messages` (Bewertung 3) |
| rabbitmq | RabbitMQ 3.13 | Message Queue zwischen den Services, Fanout-Exchange `chat.delivery` | vorhanden |
| batch-writer | Spring Boot 3, Java 21 | Einziger Schreiber in die Datenbank | vorhanden |
| postgres | PostgreSQL 16 | Speichert den Chat-Verlauf; der `chat-service` liest daraus nur beim Nachholen | vorhanden |
| keycloak | Keycloak | Login (OIDC) | folgt |
| gateway | nginx | Einziger nach aussen offener Port (`8080`), liefert die Chat-Oberfläche aus und leitet `/api/messages` und `/api/stream` an den `chat-service` weiter | vorhanden (Bewertung 3) |
| web-ui | HTML, CSS, JavaScript (ohne Framework) | Chat-Oberfläche im Browser: Name, Raum, Verlauf, Senden, Live-Anzeige, Neuverbindung | vorhanden (Bewertung 3) |

Alles unterhalb des Gateways läuft in einem internen Docker-Netzwerk und ist von aussen nicht
erreichbar.

## Live-Zustellung: `GET /stream`

`GET /stream?roomId=<uuid>` öffnet eine SSE-Verbindung (Server-Sent Events) für einen Raum. Jede
`chat-service`-Instanz hängt über eine eigene, exklusive Queue an der Fanout-Exchange `chat.delivery`
und verteilt eingehende Nachrichten an die Verbindungen des passenden Raums. So erreicht eine
Nachricht auch Clients, die an einer anderen Instanz hängen. Die Spezifikation steht in
[`docs/spec-live-zustellung.md`](docs/spec-live-zustellung.md).

Jedes Ereignis hat die Form `id: <uuid>` und `data: <json>`. Zeilen, die mit `:` beginnen
(`:connected`, `:heartbeat`), sind Kommentare und halten die Verbindung offen.

**Neuverbindung (Replay).** Sendet der Client den Header `Last-Event-ID` mit der `id` der letzten
erhaltenen Nachricht, liefert der Server zuerst alle späteren Nachrichten des Raums nach und wechselt
dann ohne Lücke und ohne Doppelte in den Live-Betrieb. Die Nachrichten kommen aus PostgreSQL (nur
lesend) und aus einem Ringbuffer im Arbeitsspeicher, der die jüngsten noch nicht gespeicherten
Nachrichten enthält. Fehler stehen vor dem HTTP-Status 200:

| Status | Bedeutung |
|---|---|
| 400 | `roomId` oder `Last-Event-ID` fehlt oder ist keine UUID, oder die Nachricht gehört zu einem anderen Raum |
| 409 | Die Nachricht ist weder in der Datenbank noch im Ringbuffer (zu alt) |
| 503 | PostgreSQL ist nicht erreichbar oder zu langsam |

Ohne `Last-Event-ID` läuft `/stream` auch ohne PostgreSQL und ohne `batch-writer`.

### Konfiguration

Alle Variablen stehen mit Beispielwerten in [`.env.example`](.env.example) und werden von
`docker-compose.yml` an den `chat-service` weitergegeben.

| Variable | Standard | Wirkung |
|---|---|---|
| `CHAT_MAX_CONTENT_BYTES` | 4096 | Grösste erlaubte Nachricht (UTF-8-Bytes), sonst HTTP 400 |
| `CHAT_SSE_TIMEOUT` | 1800000 | Lebensdauer einer SSE-Verbindung in Millisekunden |
| `CHAT_SSE_HEARTBEAT_INTERVAL` | 15s | Abstand der `:heartbeat`-Kommentare |
| `CHAT_DELIVERY_PREFETCH` | 10 | Unbestätigte Nachrichten pro Consumer der Zustell-Queue |
| `CHAT_DELIVERY_QUEUE_MAX_LENGTH` | 990 | Obergrenze der Zustell-Queue je Instanz (älteste Nachricht wird verworfen) |
| `CHAT_RINGBUFFER_PER_ROOM` | 5000 | Ringbuffer: Nachrichten pro Raum |
| `CHAT_RINGBUFFER_TOTAL` | 10000 | Ringbuffer: Nachrichten insgesamt je Instanz |
| `CHAT_SSE_REPLAY_DB_TIMEOUT` | 5s | Höchstdauer der Datenbankabfrage beim Nachholen |
| `CHAT_SSE_REPLAY_BUFFER_MAX` | 1000 | Zwischenspeicher je Verbindung während des Nachholens, bei Überlauf endet nur diese Verbindung |

### Bekannte Grenzen

- Die Zustellung ist schnell, aber nicht verlustfrei und nicht exactly-once. Duplikate erkennt der Client an der `id`.
- Die Zustell-Queue verwirft bei Überlast die älteste Nachricht (`drop-head`). Ein Client, der verbunden bleibt, merkt das nicht. Erst eine Neuverbindung mit `Last-Event-ID` holt die Lücke nach, soweit die Nachricht noch in PostgreSQL oder im Ringbuffer steht.
- Der Ringbuffer liegt nur im Arbeitsspeicher und geht bei einem Neustart verloren. Er ist begrenzt und ersetzt keine Historie.
- Das Nachholen hat keine Obergrenze für die Anzahl Nachrichten, begrenzt ist nur die Dauer der Datenbankabfrage.
- Ist ein Cursor weder in der Datenbank noch im Ringbuffer, kann der Server nichts nachliefern (409).
- Pausiert eine Instanz länger als etwa 60 Sekunden, schliesst RabbitMQ die Verbindung, die exklusive Queue verschwindet und ihre Nachrichten gehen verloren.
- Die Reihenfolge ist nach `(sent_at, id)` eindeutig, aber nicht global: RabbitMQ garantiert die Reihenfolge nur pro Kanal. Bei mehreren gleichzeitigen Absendern kann sie von der Sendereihenfolge abweichen.
- Weitere Einschränkungen: Abschnitt 9 der Spezifikation.

### Abnahme: Szenarien S1 bis S11

Alle Befehle laufen im Wurzelverzeichnis, Docker muss laufen. Für die Skripte muss der Stack mit
`docker compose up -d --build` laufen. In PowerShell einmal pro Fenster
`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`.

| Szenario | Prüfung |
|---|---|
| S1 Tests | `mvn clean test` |
| S2 Frischer Start | `cp .env.example .env`, `docker compose up -d --build`, `docker compose ps`; `docker compose config` darf kein `published:` enthalten (**seit Bewertung 3** genau eines: `8080` am `gateway`) |
| S3 Zwei Instanzen | `.\scripts\pruefe-live-zustellung.ps1 -Scenarios S3` und Test `TwoInstancesDeliveryIntegrationTest` |
| S4 Queue-Lebenszyklus | `.\scripts\pruefe-live-zustellung.ps1 -Scenarios S4` und Test `DeliveryQueueIntegrationTest` |
| S5 Ohne PostgreSQL und batch-writer | `.\scripts\pruefe-live-zustellung.ps1 -Scenarios S5` |
| S6 Queue-Limit | `.\scripts\pruefe-live-zustellung.ps1 -Scenarios S6` und Test `QueueLimitIntegrationTest` |
| S7 Wiederverbindung | `.\scripts\pruefe-live-zustellung.ps1 -Scenarios S7` und Test `ReconnectIntegrationTest` |
| S8 Code und Konfiguration | `git ls-files .env` (leer); Suche nach `.stream(`, `Stream<`, `.map(`, `.filter(`, `.collect(` in `backend/chat-service/src` (keine Treffer); Kommentare von Hand |
| S9 Nachrichtengrösse | `mvn -pl backend/chat-service test -Dtest=MessageSizeLimitIntegrationTest` |
| S10 Zeitstempel | `mvn -pl backend/chat-service test -Dtest=SentAtPrecisionTest` |
| S11 JSON nach dem Nachholen | `mvn -pl backend/chat-service test -Dtest=ReplayJsonFormatIntegrationTest` |

Das Skript ohne `-Scenarios` prüft S3 bis S7 nacheinander.

## Chat-Oberfläche (Bewertung 3)

Zwei Menschen, zwei Browserfenster, ein Gespräch. Die Seite läuft unter **http://localhost:8080**.

### Starten

```bash
cp .env.example .env                 # unter Windows PowerShell: copy .env.example .env
docker compose up -d --build         # baut und startet alle Dienste, auch das gateway
```

Danach `http://localhost:8080` in Chrome öffnen. Es wird nichts weiter installiert.

### Ausprobieren: zwei Fenster

1. Fenster 1 öffnen, Namen **Anna** eingeben, **Raum A** wählen, «Ab in den Chat».
2. Ein zweites Fenster öffnen (ein neuer Tab geht auch, jedes Fenster und jeder Tab hat seine eigene Identität), Namen **Bernd** eingeben, ebenfalls **Raum A** wählen.
3. In einem Fenster eine Nachricht schreiben und mit `Enter` senden (`Shift+Enter` macht eine neue Zeile). Sie erscheint im anderen Fenster ohne Neuladen. Eigene Nachrichten stehen rechts in Blau, fremde links in Grün.
4. Raum wechseln: Auswahl oben in der Kopfzeile. Nachrichten bleiben im jeweiligen Raum.
5. Beim Anmelden und in der Kopfzeile lassen sich ein Profilbild (nur beim Anmelden) und ein Hintergrund wählen. Das Profilbild sehen alle Fenster neben deinen Nachrichten. Der Hintergrund gilt für deinen Browser. Die Bildquellen stehen in `web-ui/public/img/CREDITS.txt`.

Zum Prüfen der Verbindungsabbrüche: `docker compose restart chat-service` (die Seite meldet «Verbindung getrennt» und verbindet selbst neu) und `docker compose stop chat-service` / `docker compose start chat-service` («Abschicken» meldet einen Fehler, der Text bleibt im Eingabefeld).

### Tests

```bash
docker compose --profile test build web-ui-test       # Test-Image neu bauen (nach jeder Änderung unter web-ui/ nötig)
docker compose --profile test run --rm web-ui-test    # Tests der Seite (Node läuft im Container)
mvn clean test                                        # Tests des Backends, braucht Java und Docker
```

`docker compose run` baut das Image nicht von selbst neu. Ohne den ersten Befehl laufen nach einer Änderung noch die alten Tests.

### Abnahme Bewertung 3: Szenarien S1 bis S8

Gemessen wird von Hand im aktuellen Chrome auf einem frischen Klon (`.env` aus `.env.example`, `docker compose up -d --build`).
Die Tabelle nennt den Handgriff. Ein Szenario gilt erst als bestanden, wenn es so ausgeführt wurde. Die Ergebnisse stehen im
Plan, [`docs/plan-chat-oberflaeche.md`](docs/plan-chat-oberflaeche.md), Schritt 11.

| Szenario | Handgriff |
|---|---|
| S1 Start | `docker compose config`: genau ein `published:` mit `8080` beim `gateway`; `http://localhost:8080` zeigt die Anmeldeseite |
| S2 Verlauf | Drei Nachrichten per `curl.exe` oder `Invoke-RestMethod` in Raum A senden, dann Namen eingeben und Raum A wählen: älteste oben, mit Absender und Uhrzeit |
| S3 Zwei Fenster | «Anna» und «Bernd» in Raum A, je drei Nachrichten: jede steht im anderen Fenster nach höchstens 2 s, genau einmal; eigene rechts blau mit «Du», fremde links grün |
| S4 Raumwechsel | Drittes Fenster in Raum B: nichts aus A. Wechsel nach A ohne Neuladen: Verlauf von A da, neue Nachrichten live |
| S5 Neustart | `docker compose restart chat-service`: Hinweis «Verbindung getrennt», selbst neu verbunden, zwei in der Zwischenzeit gesendete Nachrichten erscheinen einmal |
| S6 Randfälle | `<img src=x onerror=alert(1)>` erscheint als Text ohne Dialog; 2000 Zeichen ohne Leerzeichen brechen um; leere Nachricht lässt sich nicht senden |
| S7 Dienst aus | `docker compose stop chat-service`, senden: Fehlermeldung, Text bleibt im Feld; nach `docker compose start chat-service` geht dieselbe Nachricht durch |
| S8 Code und Repo | Kommentar über jeder Funktion und jedem Modul (Test `comment-rules.test.js`); `git ls-files .env web-ui/node_modules` ist leer; dieses README beschreibt den Start |

Zusätzlich: `.\scripts\pruefe-gateway.ps1` prüft das Gateway (sechs Punkte), und `.\scripts\pruefe-live-zustellung.ps1` läuft unverändert weiter (Bewertung 2).

### Aufbau

| Ordner | Inhalt |
|---|---|
| `web-ui/public/` | die Seite: `index.html`, `style.css`, `js/`, `img/` (Profilbilder und Hintergründe), `fonts/` |
| `web-ui/test/` | Tests der Seite |
| `gateway/` | nginx-Konfiguration und Dockerfile |

Der Browser spricht nur mit dem `gateway`. Seite und Schnittstelle liegen unter demselben Ursprung, darum braucht es kein CORS. Die Schnittstelle: `POST /api/messages` (senden), `GET /api/messages?roomId=…` (Verlauf) und `GET /api/stream?roomId=…` (Live-Strom). Vertrag, Bildschirme, Extras und Abnahmekriterien stehen in [`docs/spec-chat-oberflaeche.md`](docs/spec-chat-oberflaeche.md), die Umsetzung in [`docs/plan-chat-oberflaeche.md`](docs/plan-chat-oberflaeche.md).

### Bekannte Grenzen

- Kein Login: Der Name wird nur eingetippt.
- Zwei feste Räume (A und B).
- Es werden die letzten 50 Nachrichten angezeigt, ohne Blättern.
- Weitere Grenzen: Abschnitt 9 der Spezifikation.

## Dokumente

- [`PLANUNG.md`](PLANUNG.md) — Auftrag, Stack, Architektur, Nachrichtenfluss, Queues, Datenmodell,
  Umsetzungsreihenfolge. Das ist die Grundlage für alles Weitere.
- [`docs/design/2026-08-28-chat-app-planung.html`](docs/design/2026-08-28-chat-app-planung.html)
  — grafische Fassung der Planung, lokal im Browser öffnen.
- [`docs/plan-chat-service.md`](docs/plan-chat-service.md) — Schritt-für-Schritt-Plan, nach dem
  der `chat-service` gebaut wurde. Jeder Schritt mit Test.
- [`docs/spec-live-zustellung.md`](docs/spec-live-zustellung.md) und [`docs/plan-live-zustellung.md`](docs/plan-live-zustellung.md) — Spezifikation und Umsetzungsplan der Live-Zustellung.
- [`docs/spec-chat-oberflaeche.md`](docs/spec-chat-oberflaeche.md) und [`docs/plan-chat-oberflaeche.md`](docs/plan-chat-oberflaeche.md) — Spezifikation und Umsetzungsplan der Chat-Oberfläche.
- [`CLAUDE.md`](CLAUDE.md) — Codestil-Regeln für dieses Projekt. Gelten auch für dich.
- [`docs/flipchart-chat-app.png`](docs/flipchart-chat-app.png) — das Flipchart aus der Lektion,
  von dem die Planung ausgeht.

## Codestil, kurz

Der Massstab ist: **kann eine lernende Person jede Zeile vorlesen und sagen, was sie tut?**

- Eine Anweisung pro Zeile, Zwischenresultate in benannte Variablen.
- `for`-Schleife statt Stream, `if` statt verschachteltem Ternary.
- Sprechende Namen in ganzen Wörtern.
- Über jeder Methode ein bis zwei Sätze: was sie tut und warum es sie gibt.
- Kommentare auf Deutsch, als Erklärung an eine Mitlernende.

Die vollständigen Regeln stehen in [`CLAUDE.md`](CLAUDE.md).

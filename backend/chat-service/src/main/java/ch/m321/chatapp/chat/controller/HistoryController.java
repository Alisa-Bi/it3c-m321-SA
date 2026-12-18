package ch.m321.chatapp.chat.controller;

import ch.m321.chatapp.chat.dto.NewMessageRequest;
import ch.m321.chatapp.chat.history.RoomHistoryRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

/**
 * Verlauf eines Raums: GET /messages?roomId=...&limit=... (docs/spec-chat-oberflaeche.md, Abschnitt 4.2).
 *
 * Die Chat-Oberflaeche braucht den Verlauf, bevor sie den Live-Strom oeffnet. Die Antwort ist ein
 * JSON-Array der letzten Nachrichten, aelteste zuerst. Jede Nachricht hat dasselbe Format wie im
 * Live-Strom und auf der Queue chat.persist: Der JSON-Text entsteht mit demselben Jackson-Converter,
 * der auch beim Veroeffentlichen verwendet wird (sentAt ist deshalb eine Zahl).
 *
 * Fehler: 400 bei fehlender oder ungueltiger roomId oder limit, 503 wenn PostgreSQL nicht erreichbar ist.
 */
@RestController
@Slf4j
public class HistoryController {

    // Anzahl der Nachrichten, wenn der Aufruf kein limit angibt.
    private static final int DEFAULT_LIMIT = 50;

    private final RoomHistoryRepository roomHistoryRepository;
    private final Jackson2JsonMessageConverter jsonConverter;
    private final int limitMax;

    // roomHistoryRepository: liest die Zeilen. jsonConverter: derselbe Converter wie beim Veroeffentlichen.
    // limitMax: groesster erlaubter Wert fuer limit (CHAT_HISTORY_LIMIT_MAX).
    public HistoryController(RoomHistoryRepository roomHistoryRepository,
                             Jackson2JsonMessageConverter jsonConverter,
                             @Value("${chat.history.limit-max}") int limitMax) {
        this.roomHistoryRepository = roomHistoryRepository;
        this.jsonConverter = jsonConverter;
        this.limitMax = limitMax;
    }

    // Gibt die letzten Nachrichten des Raums als JSON-Array zurueck, aelteste zuerst. Der Text wird von
    // Hand zu einem Array zusammengesetzt, damit jede Nachricht genau den JSON-Text hat, den auch der
    // Live-Strom liefert.
    @GetMapping("/messages")
    public ResponseEntity<String> getHistory(@RequestParam(name = "roomId", required = false) String roomIdText,
                                             @RequestParam(name = "limit", required = false) String limitText) {
        UUID roomId = parseRoomId(roomIdText);
        int limit = parseLimit(limitText);
        List<NewMessageRequest> messages = loadMessages(roomId, limit);

        StringBuilder arrayText = new StringBuilder("[");
        for (int i = 0; i < messages.size(); i++) {
            if (i > 0) {
                arrayText.append(",");
            }
            arrayText.append(toJson(messages.get(i)));
        }
        arrayText.append("]");

        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(arrayText.toString());
    }

    // Liest die Zeilen. Ein Datenbankfehler wird zu HTTP 503, damit die Seite eine verstaendliche
    // Meldung zeigen kann und nicht auf einen unklaren Serverfehler (500) stoesst.
    private List<NewMessageRequest> loadMessages(UUID roomId, int limit) {
        try {
            return roomHistoryRepository.findLatest(roomId, limit);
        } catch (DataAccessException exception) {
            log.warn("History of room {} not readable, database unavailable", roomId);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Verlauf ist nicht verfuegbar");
        }
    }

    // Wandelt roomId in eine UUID um. Fehlt sie oder ist sie ungueltig, gibt es HTTP 400.
    private UUID parseRoomId(String roomIdText) {
        if (roomIdText == null || roomIdText.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "roomId is required");
        }
        try {
            return UUID.fromString(roomIdText.trim());
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "roomId must be a valid UUID");
        }
    }

    // Wandelt limit in eine Zahl um. Ohne Angabe gilt DEFAULT_LIMIT. Ausserhalb von 1 bis limitMax gibt es HTTP 400.
    private int parseLimit(String limitText) {
        if (limitText == null || limitText.isBlank()) {
            return DEFAULT_LIMIT;
        }
        int limit;
        try {
            limit = Integer.parseInt(limitText.trim());
        } catch (NumberFormatException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "limit must be a number");
        }
        if (limit < 1 || limit > limitMax) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "limit must be between 1 and " + limitMax);
        }
        return limit;
    }

    // Erzeugt den JSON-Text einer Nachricht mit dem Converter des Veroeffentlichens.
    private String toJson(NewMessageRequest message) {
        Message amqpMessage = jsonConverter.toMessage(message, new MessageProperties());
        return new String(amqpMessage.getBody(), StandardCharsets.UTF_8);
    }
}

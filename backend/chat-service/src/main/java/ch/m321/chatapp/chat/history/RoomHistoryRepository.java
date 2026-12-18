package ch.m321.chatapp.chat.history;

import ch.m321.chatapp.chat.dto.NewMessageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Liest die letzten Nachrichten eines Raums aus der Tabelle message, damit die Chat-Oberflaeche
 * den Verlauf anzeigen kann (docs/spec-chat-oberflaeche.md, Abschnitt 4.2).
 *
 * Wie das MessageHistoryRepository nur lesend. Das Schreiben bleibt Aufgabe des batch-writer. Ist
 * die Datenbank nicht erreichbar oder zu langsam, wirft die Methode eine DataAccessException. Der
 * Aufrufer entscheidet, was daraus wird (HTTP 503).
 */
@Repository
public class RoomHistoryRepository {

    // Die neuesten zuerst, damit LIMIT die neuesten Zeilen behaelt. Die Reihenfolge (sent_at, id)
    // ist dieselbe wie beim Nachholen. Der Index idx_message_room_sent_at deckt die Abfrage ab.
    private static final String FIND_LATEST_SQL =
            "SELECT id, room_id, sender_id, sender_name, content, sent_at FROM message "
                    + "WHERE room_id = ? ORDER BY sent_at DESC, id DESC LIMIT ?";

    private final JdbcTemplate jdbcTemplate;

    // jdbcTemplate: mit dem Zeitlimit fuer Abfragen (MessageHistoryConfig).
    public RoomHistoryRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    // Liefert die letzten limit Nachrichten des Raums, aelteste zuerst. Die Abfrage holt die neuesten
    // zuerst, denn nur so behaelt LIMIT die neuesten. Danach wird die Liste umgedreht, weil die
    // Oberflaeche die aelteste Nachricht oben anzeigt.
    public List<NewMessageRequest> findLatest(UUID roomId, int limit) {
        List<NewMessageRequest> newestFirst = jdbcTemplate.query(
                FIND_LATEST_SQL,
                (resultSet, rowNumber) -> new NewMessageRequest(
                        resultSet.getObject("id", UUID.class),
                        resultSet.getObject("room_id", UUID.class),
                        resultSet.getString("sender_id"),
                        resultSet.getString("sender_name"),
                        resultSet.getString("content"),
                        resultSet.getObject("sent_at", OffsetDateTime.class).toInstant()),
                roomId,
                limit);

        List<NewMessageRequest> oldestFirst = new ArrayList<>();
        for (int i = newestFirst.size() - 1; i >= 0; i--) {
            oldestFirst.add(newestFirst.get(i));
        }
        return oldestFirst;
    }
}

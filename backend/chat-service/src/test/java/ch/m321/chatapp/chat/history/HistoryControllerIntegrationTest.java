package ch.m321.chatapp.chat.history;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Prueft GET /messages (docs/spec-chat-oberflaeche.md, Abschnitt 4.2) mit einem echten PostgreSQL
 * (Testcontainers). Das Schema stammt aus init-test.sql. Geprueft werden die Reihenfolge (aelteste
 * zuerst, bei gleichem Zeitstempel nach id), das Begrenzen mit limit, ein leerer Raum, die Trennung
 * der Raeume, das Zahlenformat von sentAt, unveraenderter Inhalt mit Sonderzeichen und die 400-Faelle.
 * RabbitMQ wird nicht gebraucht (Listener ausgeschaltet).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "spring.rabbitmq.listener.simple.auto-startup=false")
@Testcontainers
class HistoryControllerIntegrationTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(DockerImageName.parse("postgres:16-alpine"))
            .withInitScript("init-test.sql");

    // Verbindet die Anwendung mit dem Testcontainer statt mit dem Host "postgres".
    @DynamicPropertySource
    static void registerProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @LocalServerPort
    private int port;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private final HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    // sentAt kommt als Zahl mit Nachkommastellen. Mit BigDecimal gelesen geht keine Mikrosekunde verloren.
    private final ObjectMapper objectMapper = new ObjectMapper()
            .configure(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS, true);

    // Fuegt eine Zeile ein, so wie es der batch-writer taete.
    private void insertMessage(UUID id, UUID roomId, String content, Instant sentAt) {
        jdbcTemplate.update(
                "INSERT INTO message (id, room_id, sender_id, sender_name, content, sent_at) VALUES (?, ?, ?, ?, ?, ?)",
                id, roomId, "sender-1", "Anna", content, OffsetDateTime.ofInstant(sentAt, ZoneOffset.UTC));
    }

    // Ruft GET /messages mit dem angegebenen Query-String auf.
    private HttpResponse<String> getHistory(String query) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/messages?" + query))
                .GET()
                .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    // Liest die Antwort als JSON-Array und prueft nebenbei, dass es eines ist.
    private JsonNode parseArray(HttpResponse<String> response) throws Exception {
        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode array = objectMapper.readTree(response.body());
        assertThat(array.isArray()).isTrue();
        return array;
    }

    // Die Nachrichten kommen mit der aeltesten zuerst, auch wenn sie in anderer Reihenfolge gespeichert wurden.
    @Test
    void history_returnsMessagesOldestFirst() throws Exception {
        UUID roomId = UUID.randomUUID();
        Instant start = Instant.parse("2026-01-02T03:04:05Z");
        insertMessage(UUID.randomUUID(), roomId, "drei", start.plusSeconds(2));
        insertMessage(UUID.randomUUID(), roomId, "eins", start);
        insertMessage(UUID.randomUUID(), roomId, "zwei", start.plusSeconds(1));

        JsonNode array = parseArray(getHistory("roomId=" + roomId));

        assertThat(array.size()).isEqualTo(3);
        assertThat(array.get(0).get("content").asText()).isEqualTo("eins");
        assertThat(array.get(1).get("content").asText()).isEqualTo("zwei");
        assertThat(array.get(2).get("content").asText()).isEqualTo("drei");
    }

    // Bei gleichem Zeitstempel entscheidet die id, und zwar Byte fuer Byte wie in PostgreSQL (ohne Vorzeichen).
    @Test
    void history_sameTimestamp_isSortedByIdLikeTheDatabase() throws Exception {
        UUID roomId = UUID.randomUUID();
        Instant sentAt = Instant.parse("2026-01-02T03:04:05.123456Z");
        UUID highId = UUID.fromString("ffffffff-0000-4000-8000-000000000001");
        UUID lowId = UUID.fromString("00000000-0000-4000-8000-000000000001");
        insertMessage(highId, roomId, "hoch", sentAt);
        insertMessage(lowId, roomId, "tief", sentAt);

        JsonNode array = parseArray(getHistory("roomId=" + roomId));

        assertThat(array.size()).isEqualTo(2);
        assertThat(array.get(0).get("id").asText()).isEqualTo(lowId.toString());
        assertThat(array.get(1).get("id").asText()).isEqualTo(highId.toString());
    }

    // Mit limit=2 kommen die zwei neuesten Nachrichten, die aelteste von ihnen zuerst.
    @Test
    void history_limit_returnsTheNewestMessagesOldestFirst() throws Exception {
        UUID roomId = UUID.randomUUID();
        Instant start = Instant.parse("2026-01-02T03:04:05Z");
        for (int i = 1; i <= 5; i++) {
            insertMessage(UUID.randomUUID(), roomId, "nummer-" + i, start.plusSeconds(i));
        }

        JsonNode array = parseArray(getHistory("roomId=" + roomId + "&limit=2"));

        assertThat(array.size()).isEqualTo(2);
        assertThat(array.get(0).get("content").asText()).isEqualTo("nummer-4");
        assertThat(array.get(1).get("content").asText()).isEqualTo("nummer-5");
    }

    // Ein Raum ohne Nachrichten ergibt ein leeres Array und keinen Fehler.
    @Test
    void history_emptyRoom_returnsEmptyArray() throws Exception {
        HttpResponse<String> response = getHistory("roomId=" + UUID.randomUUID());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body().trim()).isEqualTo("[]");
    }

    // Nachrichten anderer Raeume erscheinen nicht.
    @Test
    void history_otherRooms_areNotIncluded() throws Exception {
        UUID roomA = UUID.randomUUID();
        UUID roomB = UUID.randomUUID();
        Instant sentAt = Instant.parse("2026-01-02T03:04:05Z");
        insertMessage(UUID.randomUUID(), roomA, "nur-in-a", sentAt);
        insertMessage(UUID.randomUUID(), roomB, "nur-in-b", sentAt);

        JsonNode array = parseArray(getHistory("roomId=" + roomA));

        assertThat(array.size()).isEqualTo(1);
        assertThat(array.get(0).get("content").asText()).isEqualTo("nur-in-a");
    }

    // sentAt ist eine Zahl (Sekunden seit 1970 mit Nachkommastellen), wie im Live-Strom, ohne Verlust an Mikrosekunden.
    @Test
    void history_sentAtIsANumberWithMicroseconds() throws Exception {
        UUID roomId = UUID.randomUUID();
        Instant sentAt = Instant.parse("2026-01-02T03:04:05.123456Z");
        insertMessage(UUID.randomUUID(), roomId, "zeit", sentAt);

        JsonNode array = parseArray(getHistory("roomId=" + roomId));

        JsonNode sentAtNode = array.get(0).get("sentAt");
        assertThat(sentAtNode.isNumber()).isTrue();
        BigDecimal expected = BigDecimal.valueOf(sentAt.getEpochSecond()).add(BigDecimal.valueOf(sentAt.getNano(), 9));
        assertThat(sentAtNode.decimalValue()).isEqualByComparingTo(expected);
    }

    // Der Inhalt kommt unveraendert zurueck, auch mit Umlauten, Anfuehrungszeichen, HTML-Zeichen und Emoji.
    @Test
    void history_contentWithSpecialCharacters_isUnchanged() throws Exception {
        UUID roomId = UUID.randomUUID();
        String content = "Grüsse \"Anna\" <img src=x onerror=alert(1)> \\ \uD83D\uDE00";
        insertMessage(UUID.randomUUID(), roomId, content, Instant.parse("2026-01-02T03:04:05Z"));

        JsonNode array = parseArray(getHistory("roomId=" + roomId));

        assertThat(array.get(0).get("content").asText()).isEqualTo(content);
        assertThat(array.get(0).get("senderName").asText()).isEqualTo("Anna");
        assertThat(array.get(0).get("roomId").asText()).isEqualTo(roomId.toString());
    }

    // Fehlende oder ungueltige Parameter ergeben 400.
    @Test
    void history_invalidParameters_answer400() throws Exception {
        UUID roomId = UUID.randomUUID();
        String[] invalidQueries = {
                "",
                "roomId=",
                "roomId=keine-uuid",
                "roomId=" + roomId + "&limit=0",
                "roomId=" + roomId + "&limit=-1",
                "roomId=" + roomId + "&limit=201",
                "roomId=" + roomId + "&limit=abc",
        };

        for (String query : invalidQueries) {
            HttpResponse<String> response = getHistory(query);
            assertThat(response.statusCode()).as("Query '%s'", query).isEqualTo(400);
        }
    }

    // Die Grenzen von limit (1 und 200) sind erlaubt.
    @Test
    void history_limitAtTheBounds_isAccepted() throws Exception {
        UUID roomId = UUID.randomUUID();

        assertThat(getHistory("roomId=" + roomId + "&limit=1").statusCode()).isEqualTo(200);
        assertThat(getHistory("roomId=" + roomId + "&limit=200").statusCode()).isEqualTo(200);
    }
}

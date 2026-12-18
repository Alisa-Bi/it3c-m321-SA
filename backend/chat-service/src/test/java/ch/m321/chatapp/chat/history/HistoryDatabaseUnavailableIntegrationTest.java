package ch.m321.chatapp.chat.history;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Prueft GET /messages ohne erreichbare Datenbank (docs/spec-chat-oberflaeche.md, Abschnitt 4.2):
 * Der Dienst startet trotzdem, und der Aufruf antwortet mit HTTP 503 statt mit einem unklaren
 * Serverfehler, und zwar innerhalb des Zeitlimits. PostgreSQL ist absichtlich unerreichbar
 * (Port 1, Verbindung wird sofort abgelehnt). RabbitMQ wird nicht gebraucht.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "spring.rabbitmq.listener.simple.auto-startup=false")
class HistoryDatabaseUnavailableIntegrationTest {

    // Die Datenbank ist nicht erreichbar, das Verbindungs-Timeout bleibt kurz.
    @DynamicPropertySource
    static void registerProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> "jdbc:postgresql://localhost:1/chat");
        registry.add("spring.datasource.hikari.connection-timeout", () -> "1000");
    }

    @LocalServerPort
    private int port;

    private final HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    // Ohne Datenbank antwortet der Verlauf mit 503, und zwar schnell.
    @Test
    void history_whenDatabaseDown_answers503InTime() throws Exception {
        HttpRequest request = HttpRequest.newBuilder(
                URI.create("http://localhost:" + port + "/messages?roomId=" + UUID.randomUUID())).GET().build();
        long start = System.nanoTime();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        long elapsedMillis = (System.nanoTime() - start) / 1_000_000;
        assertThat(response.statusCode()).isEqualTo(503);
        assertThat(elapsedMillis).isLessThan(10_000);
    }
}

package com.amex.air.controller;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.sql.DataSource;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.time.Duration;
import java.util.Map;

@RestController
public class HealthController {

    private final DataSource dataSource;
    private final String agentBaseUrl;

    public HealthController(DataSource dataSource,
                            @Value("${air.agent.base-url}") String agentBaseUrl) {
        this.dataSource = dataSource;
        this.agentBaseUrl = agentBaseUrl;
    }

    @GetMapping("/api/health")
    public Map<String, String> health() {
        return Map.of(
            "status", "ok",
            "db", checkDb(),
            "agent", checkAgent()
        );
    }

    private String checkDb() {
        try (Connection conn = dataSource.getConnection()) {
            return conn.isValid(1) ? "connected" : "error";
        } catch (Exception e) {
            return "error";
        }
    }

    private String checkAgent() {
        try {
            var request = HttpRequest.newBuilder()
                .uri(URI.create(agentBaseUrl + "/health"))
                .timeout(Duration.ofSeconds(2))
                .GET()
                .build();
            var response = HttpClient.newHttpClient()
                .send(request, HttpResponse.BodyHandlers.discarding());
            return response.statusCode() == 200 ? "reachable" : "unreachable";
        } catch (Exception e) {
            return "unreachable";
        }
    }
}

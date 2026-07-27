package com.amex.air.dto;

import com.amex.air.domain.AlertGroup;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public record AlertGroupDto(
    UUID id,
    @JsonProperty("dedup_key") String dedupKey,
    String service,
    @JsonProperty("first_seen") OffsetDateTime firstSeen,
    @JsonProperty("last_seen") OffsetDateTime lastSeen,
    @JsonProperty("occurrence_count") int occurrenceCount,
    @JsonProperty("linked_incident_id") UUID linkedIncidentId,
    List<AlertDto> alerts
) {
    public static AlertGroupDto from(AlertGroup g, List<AlertDto> alerts) {
        return new AlertGroupDto(
            g.getId(), g.getDedupKey(), g.getService(),
            g.getFirstSeen(), g.getLastSeen(), g.getOccurrenceCount(),
            g.getLinkedIncidentId(), alerts
        );
    }
}

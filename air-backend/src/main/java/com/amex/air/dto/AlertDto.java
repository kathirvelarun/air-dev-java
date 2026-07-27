package com.amex.air.dto;

import com.amex.air.domain.Alert;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.OffsetDateTime;
import java.util.UUID;

public record AlertDto(
    UUID id,
    String source,
    @JsonProperty("source_id") String sourceId,
    String summary,
    String service,
    String metric,
    @JsonProperty("error_signature") String errorSignature,
    @JsonProperty("severity_hint") String severityHint,
    @JsonProperty("dedup_key") String dedupKey,
    @JsonProperty("alert_group_id") UUID alertGroupId,
    @JsonProperty("reported_at") OffsetDateTime reportedAt,
    @JsonProperty("created_at") OffsetDateTime createdAt
) {
    public static AlertDto from(Alert a) {
        return new AlertDto(
            a.getId(), a.getSource(), a.getSourceId(), a.getSummary(), a.getService(),
            a.getMetric(), a.getErrorSignature(), a.getSeverityHint(), a.getDedupKey(),
            a.getAlertGroupId(), a.getReportedAt(), a.getCreatedAt()
        );
    }
}

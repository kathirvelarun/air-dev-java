package com.amex.air.domain;

import jakarta.persistence.*;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "alerts")
public class Alert {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false)
    private String source;

    @Column(name = "source_id")
    private String sourceId;

    @Column(nullable = false)
    private String summary;

    @Column(nullable = false)
    private String service;

    private String metric;

    @Column(name = "error_signature")
    private String errorSignature;

    @Column(name = "severity_hint")
    private String severityHint;

    @Column(name = "dedup_key")
    private String dedupKey;

    @Column(name = "alert_group_id")
    private UUID alertGroupId;

    @Column(name = "raw_payload", columnDefinition = "text")
    private String rawPayload;

    @Column(name = "reported_at", nullable = false)
    private OffsetDateTime reportedAt = OffsetDateTime.now();

    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt = OffsetDateTime.now();

    protected Alert() {}

    public Alert(String source, String sourceId, String summary, String service,
                 String metric, String errorSignature, String severityHint) {
        this.source = source;
        this.sourceId = sourceId;
        this.summary = summary;
        this.service = service;
        this.metric = metric;
        this.errorSignature = errorSignature;
        this.severityHint = severityHint;
    }

    public UUID getId() { return id; }
    public String getSource() { return source; }
    public String getSourceId() { return sourceId; }
    public String getSummary() { return summary; }
    public String getService() { return service; }
    public String getMetric() { return metric; }
    public String getErrorSignature() { return errorSignature; }
    public String getSeverityHint() { return severityHint; }
    public String getDedupKey() { return dedupKey; }
    public UUID getAlertGroupId() { return alertGroupId; }
    public String getRawPayload() { return rawPayload; }
    public OffsetDateTime getReportedAt() { return reportedAt; }
    public OffsetDateTime getCreatedAt() { return createdAt; }

    public void setDedupKey(String dedupKey) { this.dedupKey = dedupKey; }
    public void setAlertGroupId(UUID alertGroupId) { this.alertGroupId = alertGroupId; }
    public void setRawPayload(String rawPayload) { this.rawPayload = rawPayload; }
}

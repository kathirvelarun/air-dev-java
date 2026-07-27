package com.amex.air.domain;

import jakarta.persistence.*;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "alert_groups")
public class AlertGroup {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "dedup_key", nullable = false)
    private String dedupKey;

    @Column(nullable = false)
    private String service;

    @Column(name = "first_seen", nullable = false)
    private OffsetDateTime firstSeen = OffsetDateTime.now();

    @Column(name = "last_seen", nullable = false)
    private OffsetDateTime lastSeen = OffsetDateTime.now();

    @Column(name = "occurrence_count", nullable = false)
    private int occurrenceCount = 1;

    @Column(name = "linked_incident_id")
    private UUID linkedIncidentId;

    protected AlertGroup() {}

    public AlertGroup(String dedupKey, String service) {
        this.dedupKey = dedupKey;
        this.service = service;
    }

    public UUID getId() { return id; }
    public String getDedupKey() { return dedupKey; }
    public String getService() { return service; }
    public OffsetDateTime getFirstSeen() { return firstSeen; }
    public OffsetDateTime getLastSeen() { return lastSeen; }
    public int getOccurrenceCount() { return occurrenceCount; }
    public UUID getLinkedIncidentId() { return linkedIncidentId; }

    public void setLastSeen(OffsetDateTime lastSeen) { this.lastSeen = lastSeen; }
    public void setOccurrenceCount(int occurrenceCount) { this.occurrenceCount = occurrenceCount; }
    public void setLinkedIncidentId(UUID linkedIncidentId) { this.linkedIncidentId = linkedIncidentId; }
}

package com.amex.air.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.UUID;

public record IngestAlertResponse(
    @JsonProperty("alert_id") UUID alertId,
    CorrelationInfo correlation
) {
    public record CorrelationInfo(
        @JsonProperty("group_id") UUID groupId,
        @JsonProperty("is_new_group") boolean isNewGroup,
        @JsonProperty("occurrence_count") int occurrenceCount
    ) {}
}

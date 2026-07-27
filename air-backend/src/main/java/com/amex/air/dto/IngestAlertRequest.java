package com.amex.air.dto;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;

public record IngestAlertRequest(
    @NotBlank String source,
    String sourceId,
    @NotBlank String summary,
    @NotBlank String service,
    String severityHint,
    String metric,
    String errorSignature,
    JsonNode rawPayload
) {}

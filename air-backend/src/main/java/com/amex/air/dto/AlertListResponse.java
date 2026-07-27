package com.amex.air.dto;

import java.util.List;

public record AlertListResponse(List<AlertDto> alerts, long total) {}

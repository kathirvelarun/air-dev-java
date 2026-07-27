package com.amex.air.controller;

import com.amex.air.dto.*;
import com.amex.air.service.AlertService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api")
public class AlertController {

    private final AlertService alertService;

    public AlertController(AlertService alertService) {
        this.alertService = alertService;
    }

    @PostMapping("/alerts")
    @ResponseStatus(HttpStatus.CREATED)
    public IngestAlertResponse ingestAlert(@RequestBody @Valid IngestAlertRequest request) {
        return alertService.ingest(request);
    }

    @GetMapping("/alerts")
    public AlertListResponse listAlerts(
        @RequestParam(required = false) String source,
        @RequestParam(required = false) String service,
        @RequestParam(defaultValue = "50")  int limit,
        @RequestParam(defaultValue = "0")   int offset
    ) {
        return alertService.list(source, service, limit, offset);
    }

    @GetMapping("/alert-groups/{id}")
    public AlertGroupDto getAlertGroup(@PathVariable UUID id) {
        return alertService.getGroup(id);
    }
}

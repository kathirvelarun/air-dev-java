package com.amex.air.service;

import com.amex.air.domain.Alert;
import com.amex.air.domain.AlertGroup;
import com.amex.air.dto.*;
import com.amex.air.repository.AlertGroupRepository;
import com.amex.air.repository.AlertRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.List;

@Service
public class AlertService {

    private final AlertRepository alertRepository;
    private final AlertGroupRepository alertGroupRepository;
    private final AlertRateLimiter rateLimiter;

    @Value("${air.correlation.window-minutes:5}")
    private int correlationWindowMinutes;

    public AlertService(AlertRepository alertRepository,
                        AlertGroupRepository alertGroupRepository,
                        AlertRateLimiter rateLimiter) {
        this.alertRepository = alertRepository;
        this.alertGroupRepository = alertGroupRepository;
        this.rateLimiter = rateLimiter;
    }

    @Transactional
    public IngestAlertResponse ingest(IngestAlertRequest request) {
        if (!rateLimiter.tryAcquire(request.source())) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Rate limit exceeded for source: " + request.source());
        }

        // Idempotency: if source_id provided and alert already exists, return existing correlation
        if (StringUtils.hasText(request.sourceId())) {
            var existing = alertRepository.findBySourceAndSourceId(request.source(), request.sourceId());
            if (existing.isPresent()) {
                Alert alert = existing.get();
                AlertGroup group = alertGroupRepository.findById(alert.getAlertGroupId())
                    .orElseThrow(() -> new IllegalStateException("Alert group missing for alert " + alert.getId()));
                return new IngestAlertResponse(alert.getId(),
                    new IngestAlertResponse.CorrelationInfo(group.getId(), false, group.getOccurrenceCount()));
            }
        }

        String dedupKey = computeDedupKey(request);
        OffsetDateTime windowStart = OffsetDateTime.now().minusMinutes(correlationWindowMinutes);

        List<AlertGroup> openGroups = alertGroupRepository.findOpenGroups(dedupKey, windowStart);

        AlertGroup group;
        boolean isNew;
        if (!openGroups.isEmpty()) {
            group = openGroups.get(0);
            group.setLastSeen(OffsetDateTime.now());
            group.setOccurrenceCount(group.getOccurrenceCount() + 1);
            group = alertGroupRepository.save(group);
            isNew = false;
        } else {
            group = alertGroupRepository.save(new AlertGroup(dedupKey, request.service()));
            isNew = true;
        }

        Alert alert = new Alert(
            request.source(), request.sourceId(), request.summary(), request.service(),
            request.metric(), request.errorSignature(), request.severityHint()
        );
        alert.setDedupKey(dedupKey);
        alert.setAlertGroupId(group.getId());
        if (request.rawPayload() != null) {
            alert.setRawPayload(request.rawPayload().toString());
        }

        try {
            alert = alertRepository.save(alert);
        } catch (DataIntegrityViolationException e) {
            // Concurrent duplicate with same source+source_id — fetch and return existing
            if (StringUtils.hasText(request.sourceId())) {
                Alert found = alertRepository.findBySourceAndSourceId(request.source(), request.sourceId())
                    .orElseThrow(() -> e);
                AlertGroup g = alertGroupRepository.findById(found.getAlertGroupId()).orElseThrow(() -> e);
                return new IngestAlertResponse(found.getId(),
                    new IngestAlertResponse.CorrelationInfo(g.getId(), false, g.getOccurrenceCount()));
            }
            throw e;
        }

        return new IngestAlertResponse(alert.getId(),
            new IngestAlertResponse.CorrelationInfo(group.getId(), isNew, group.getOccurrenceCount()));
    }

    public AlertListResponse list(String source, String service, int limit, int offset) {
        String srcFilter  = StringUtils.hasText(source)  ? source  : null;
        String svcFilter  = StringUtils.hasText(service) ? service : null;
        int clampedLimit  = Math.max(1, Math.min(limit, 200));
        int pageNum       = offset / clampedLimit;
        var pageable      = PageRequest.of(pageNum, clampedLimit, Sort.by("createdAt").descending());

        Page<Alert> page = alertRepository.findFiltered(srcFilter, svcFilter, pageable);
        List<AlertDto> dtos = page.getContent().stream().map(AlertDto::from).toList();
        return new AlertListResponse(dtos, page.getTotalElements());
    }

    public AlertGroupDto getGroup(java.util.UUID id) {
        AlertGroup group = alertGroupRepository.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert group not found"));
        List<AlertDto> alerts = alertRepository.findByAlertGroupIdOrderByCreatedAtDesc(id)
            .stream().map(AlertDto::from).toList();
        return AlertGroupDto.from(group, alerts);
    }

    private String computeDedupKey(IngestAlertRequest request) {
        String metric   = request.metric()         != null ? request.metric()         : "";
        String errorSig = request.errorSignature() != null ? request.errorSignature() : "";
        return request.service() + ":" + metric + ":" + errorSig;
    }
}

CREATE TABLE alert_groups (
    id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    dedup_key          TEXT        NOT NULL,
    service            TEXT        NOT NULL,
    first_seen         TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen          TIMESTAMPTZ NOT NULL DEFAULT now(),
    occurrence_count   INT         NOT NULL DEFAULT 1,
    linked_incident_id UUID        NULL
);

CREATE INDEX idx_alert_groups_dedup ON alert_groups(dedup_key, last_seen DESC);

CREATE TABLE alerts (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    source          TEXT        NOT NULL,
    source_id       TEXT,
    summary         TEXT        NOT NULL,
    service         TEXT        NOT NULL,
    metric          TEXT,
    error_signature TEXT,
    severity_hint   TEXT,
    dedup_key       TEXT,
    alert_group_id  UUID        REFERENCES alert_groups(id),
    raw_payload     TEXT,
    reported_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_alerts_dedup     ON alerts(dedup_key, created_at DESC);
CREATE INDEX idx_alerts_service   ON alerts(service);
CREATE INDEX idx_alerts_source    ON alerts(source);
CREATE INDEX idx_alerts_group     ON alerts(alert_group_id);
CREATE UNIQUE INDEX idx_alerts_idempotency ON alerts(source, source_id) WHERE source_id IS NOT NULL;

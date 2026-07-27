CREATE TABLE users (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT        NOT NULL,
    email         TEXT        NOT NULL UNIQUE,
    password_hash TEXT        NOT NULL,
    role          TEXT        NOT NULL CHECK (role IN ('SRE_ENGINEER', 'INCIDENT_COMMANDER')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
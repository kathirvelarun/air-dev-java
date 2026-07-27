# AIR Roadmap

Phases are feature-sized: one major deliverable per phase, completable in 1–3 days. Each phase has a clear goal, a definition of done, and enough context for an AI coding agent to know what to build next.

Phases are sequential. Each phase assumes the prior one's deliverables are in place.

---

## Phase 1 — Project Scaffolding

**Goal:** Three runnable services, wired together, with no application logic yet.

- `air-web`: Vite + React + TypeScript, React Router shell with placeholder routes, TanStack Query provider
- `air-backend`: Spring Boot 3.x + Gradle, health endpoint (`GET /api/health`), CORS configured for local dev
- `air-agent`: FastAPI + Uvicorn, health endpoint (`GET /health`), Pydantic settings, placeholder router
- `docker-compose.yml`: PostgreSQL (with pgvector extension), Ollama, `air-backend`, `air-agent` — `air-web` runs via `npm run dev`
- Flyway configured in `air-backend`; first migration creates the `users` table only
- All three services start cleanly; `GET /api/health` returns `{ status: "ok", db: "connected", agent: "reachable" }`

---

## Phase 2 — Authentication

**Goal:** Login/logout, JWT, and role-based access control end to end.

- `users` table seeded with two demo users: one `SRE_ENGINEER`, one `INCIDENT_COMMANDER`
- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- JWT issued at login; Spring Security validates Bearer token on all `/api/*` routes except `/api/health`
- `@PreAuthorize("hasRole('INCIDENT_COMMANDER')")` wired on relevant controllers (enforced at API layer, not just UI)
- `air-web`: Login page, auth context, protected routes, redirect to login on 401

---

## Phase 3 — Alert Ingestion and Correlation

**Goal:** Alerts flow in, get normalized, and deduplicate into alert groups.

- Flyway migrations: `alerts`, `alert_groups`
- `POST /api/alerts` — normalize incoming alert into canonical schema, compute dedup key (`service + metric/alert_type + error_signature`)
- Five-minute correlation window: attach to existing group or create new; `SELECT ... FOR UPDATE` prevents duplicate groups under concurrent ingestion
- `GET /api/alerts`, `GET /api/alert-groups/:id`
- Idempotency: replays on the same `alert_source_id + source` are no-ops
- `RATE_LIMIT_ALERTS_PER_MINUTE` enforced, returns `429` on breach
- `air-web`: Alerts page — searchable/filterable list with expandable correlated groups

---

## Phase 4 — Incident Creation

**Goal:** Incidents can be created from alert groups (Scenario 1) or directly from the UI (Scenario 2).

- Flyway migrations: `incidents`, `audit_events`
- `POST /api/alert-groups/:id/create-incident` — promotes an alert group; links the group; no duplicate incidents per group (`409`)
- `POST /api/incidents` — manual creation (`source: 'MANUAL'`), no `alert_group_id` required
- Incident ID generation: `INC-CASE-XXXXXXX` format, unique constraint
- `GET /api/incidents`, `GET /api/incidents/:id`, `PATCH /api/incidents/:id` (state transitions only: `INVESTIGATING → IDENTIFIED → MONITORING → RESOLVED`; invalid transitions return `409`)
- `GET /api/incidents/:id/timeline` — chronological event log
- Audit event written on every incident create and state transition
- `air-web`: Incidents page (list with severity, SLA countdown), Create Incident modal, Incident Detail page (status stepper, Overview tab)

---

## Phase 5 — Investigation Agent and SSE

**Goal:** On incident creation, `air-backend` calls `air-agent` to start an investigation; the browser watches live progress via SSE.

- Flyway migrations: `investigations`, `evidence`
- `air-agent`: Investigation Agent — deterministic fan-out across four mock adapters (logs, metrics, deployments, dependencies); each returns seeded realistic evidence records
- `air-agent`: POST callbacks to `air-backend` per evidence record
- `air-backend`: receives callbacks, persists `Evidence` rows, emits `investigation_progress` SSE events
- `air-backend`: calls `air-agent` on incident creation (`POST /internal/v1/investigations`); marks investigation `FAILED_TO_START` with retry UI action if the call fails
- Internal API authenticated via `X-Internal-Api-Key` shared secret
- `GET /api/incidents/:id/investigation`, `GET /api/incidents/:id/investigation/events` (SSE), `GET /api/incidents/:id/evidence`
- `air-web`: AI Investigation page — live progress bar, evidence cards streaming in via SSE

---

## Phase 6 — RCA Agent

**Goal:** After evidence is gathered, the RCA Agent produces ranked, cited hypotheses.

- Flyway migration: `hypotheses`
- `air-agent`: RCA Agent — Ollama call; prompt instructs model to cite only present evidence, boost confidence for patterns matching prior incidents, return `insufficient_evidence: true` with `missing_evidence[]` when no hypothesis is well-supported
- `air-agent`: JSON-mode + retry-once fallback for structured output reliability
- `air-agent`: calls back to `air-backend` with hypotheses; `air-backend` persists and emits `hypotheses_ready` SSE event
- `GET /api/incidents/:id/hypotheses` — returns ranked hypotheses array, `insufficient_evidence` flag
- `air-web`: RCA tab in Incident Detail — confidence bars, cited evidence, `INSUFFICIENT_EVIDENCE` state rendered explicitly

---

## Phase 7 — Runbook Agent and Knowledge Base

**Goal:** The Runbook Agent retrieves relevant runbooks via RAG and proposes risk-classified remediation options.

- Flyway migrations: `runbooks`, `runbook_steps`, `runbook_executions`, `runbook_step_executions`, `knowledge_chunks` (with `VECTOR(768)` column + IVFFlat/HNSW index), `recommendations`
- Seed 3–5 runbooks with step lists; embed them into `knowledge_chunks` at startup via the knowledge ingestion endpoint
- `air-agent`: Runbook Agent — embeds top hypothesis, queries pgvector (read-only), re-ranks by vector similarity + historical `success_rate`, Ollama call selects and risk-classifies 1–3 remediation options; attaches top runbook's step list
- `air-agent`: calls back with recommendations + runbook; `air-backend` emits `investigation_complete` SSE event
- `GET /api/incidents/:id/recommendations`, `GET /api/incidents/:id/runbook`
- `POST /api/runbook-executions/:id/steps/:stepId/complete` — manual step completion tracking
- `air-web`: Runbook page — step checklist with manual check-off, recommendation cards with risk badges

---

## Phase 8 — Communication Agent and Slack View

**Goal:** An in-app Slack channel is created per incident and stays synchronized with status changes.

- Flyway migration: `slack_messages`
- `air-agent`: Communication Agent — Ollama call drafts incident-created message and status-transition summaries; triggered by `air-backend` code paths, not by the agent itself
- `air-backend`: mock Slack adapter — in-memory channel rendered in `air-web`; channels created automatically for P1/P2 per policy toggle
- `GET /api/incidents/:id/slack`, `POST /api/incidents/:id/slack/messages`
- `POST /api/integrations/slack/commands` — parses `/incident-status <status> <incident_id>`, routes through the same state-transition service the UI uses
- `air-web`: Slack view — incident channel messages, status stepper, in-app message input

---

## Phase 9 — Postmortem Agent and Retrospective

**Goal:** On resolution, a retrospective is drafted, reviewed, edited, and saved to the knowledge base.

- Flyway migration: `retrospectives`
- `air-backend`: on `RESOLVED` transition, calls `POST /internal/v1/postmortems` synchronously; persists response as `DRAFT`
- `air-agent`: Postmortem Agent — Ollama call; input is full incident context (evidence, hypotheses, runbook execution log, Slack history); output is the four retrospective sections + action items; always lands as `DRAFT`
- `POST /api/incidents/:id/retrospective/generate`, `GET /api/incidents/:id/retrospective`, `POST /api/retrospectives/:id/save`
- On save: `air-backend` calls `POST /internal/v1/knowledge/ingest`; `air-agent` embeds and writes to `knowledge_chunks` — the only governed write path into the knowledge base
- `air-web`: Retrospective tab in Incident Detail — editable draft, "Save Retrospective" action

---

## Phase 10 — Dashboard and Analytics

**Goal:** The Dashboard surfaces the four key operational metrics in real time.

- `GET /api/analytics/overview` — `openIncidents`, `mttr7d`, `triagedCount`, `slaPercent`
- SLA deadline computed from `sla_deadline` on the incident row (set at creation from `SLA_P1_MINUTES` / `SLA_P2_MINUTES`)
- `air-web`: Dashboard page — stat cards (open incidents, MTTR 7d, triaged count, SLA %), compact incident list, SLA countdown per row

---

## Phase 11 — Integrations and Settings

**Goal:** Incident Commander screens are wired up and role-gated at the API layer.

- `GET /api/integrations`, `POST /api/integrations/:key/connect` — ELF, Slack, JIRA, ServiceNow (all mock mode)
- `GET /api/settings/users`, `GET /api/settings/policy`, `PUT /api/settings/policy`, `GET /api/settings/audit-log` — Incident Commander only; `@PreAuthorize` enforced
- `air-web`: Integrations page (connection status cards), Settings page (General, Users & Roles, Policy Engine with "require manual approval" toggle, Audit Log)
- Role gating verified: SRE Engineer calling `GET /api/settings/users` returns `403`

---

## Phase 12 — Hardening and End-to-End Tests

**Goal:** Full Scenario 1 walkthrough passes automated tests; edge cases are handled explicitly.

- Testcontainers integration test: Scenario 1 smoke test (3 alerts → alert group → incident → investigation `COMPLETE` → resolve → retrospective `PUBLISHED` → `knowledge_chunks` row created)
- Testcontainers integration test: Scenario 2 smoke test (`source: 'MANUAL'`, same downstream path)
- Testcontainers integration test: `INSUFFICIENT_EVIDENCE` — mocked adapters return no anomalous evidence → `insufficient_evidence: true`, UI renders the state explicitly
- Testcontainers integration test: correlation window boundary (4 min apart → same group; 6 min apart → new group)
- Internal API isolation: direct call without `X-Internal-Api-Key` returns `401`
- Playwright E2E: Scenario 1 full walkthrough in the UI
- Measure Ollama structured-output failure rate against the chosen model; tune retry strategy if needed

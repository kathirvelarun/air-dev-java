# AIR Tech Stack

## System Design

AIR MVP is a **three-service full-stack application**: a React + TypeScript single-page application, a **Spring Boot backend** that owns the REST API, persistence, and business/incident state, and a **Python agent service** that hosts the five-agent investigation pipeline via LangChain, calling a **self-hosted Ollama** model for all LLM inference. This is the organization's standard split — Spring Boot for backend services, Python for agentic AI — applied to AIR's governed-agent design.

**Three surfaces:**
- **`air-web`** — the operator interface. React SPA, communicates only with `air-backend`. Never talks to the database, the LLM, or any integration adapter directly.
- **`air-backend`** — the system of record. Spring Boot REST API (`/api/*`), persistence (JPA/Hibernate + Flyway + PostgreSQL), the incident state machine, auth, correlation logic, runbook execution tracking, integration adapters (Slack/JIRA/ServiceNow/ELF), audit log, and SSE relay to the browser.
- **`air-agent`** — the AI runtime. FastAPI service hosting the five LangChain-orchestrated agents. Calls a self-hosted Ollama instance for every LLM call. Has read-only database access for RAG retrieval; it does **not** write incident, alert, or runbook-execution state.

**Governance principle, preserved across the service boundary:** the platform's core rule is that AI orchestration must never directly mutate production incident state. With the earlier single-process design this was an internal module boundary; with `air-agent` as a genuinely separate service, it becomes a **network boundary**, which is a stronger guarantee, not a weaker one. `air-agent` returns structured findings only, via an internal API. `air-backend` is the only writer for incidents, alerts, evidence, hypotheses, recommendations, runbook executions, and audit events. `air-agent` has direct (read-only) database access strictly for RAG retrieval against `knowledge_chunks`, `runbooks`, and `runbook_steps` — it never issues a write to any table outside the internal knowledge-ingestion endpoint described below, which is itself only invoked by `air-backend` after a human approves the content.

**Agent pipeline (five agents, sequential with one async fan-out), all running inside `air-agent`:**

```
Investigation Agent  →  RCA Agent  →  Runbook Agent
        │
        └── (evidence gathering fans out across
             mocked/real log, metric, deploy, and
             dependency adapters in parallel)

Communication Agent — invoked on incident create + every status transition
Postmortem Agent    — invoked on incident resolve
```

**Architectural layers:**

```
Frontend:    React + TypeScript SPA (air-web)
Backend:     Spring Boot 3.x / Java 21 REST API (/api/*) — air-backend
Agents:      FastAPI + LangChain, Python 3.12+ — air-agent
LLM:         Self-hosted Ollama (chat model + embedding model)
Storage:     PostgreSQL + pgvector — air-backend owns via JPA/Flyway;
             air-agent has read-only access for RAG, plus one
             governed write path for knowledge ingestion
Realtime:    Server-Sent Events, emitted by air-backend to air-web
Internal API:air-backend <-> air-agent, synchronous REST + async callbacks
Adapters:    ELF, Slack, JIRA, ServiceNow — owned by air-backend,
             mocked for local dev, real for staging/prod
```

## Configuration

Environment variables, split by service.

**`air-backend` (`application.yml` / environment overrides)**

| Variable | Default | Description |
|----------|---------|--------------|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://localhost:5432/air` | PostgreSQL connection string (pgvector extension enabled) |
| `SPRING_DATASOURCE_USERNAME` / `_PASSWORD` | `air` / `air` | Database credentials |
| `JWT_SECRET` | (required) | Secret for signing access tokens |
| `JWT_EXPIRY_MINUTES` | `60` | Access token lifetime |
| `AIR_AGENT_BASE_URL` | `http://air-agent:8000` | Base URL for the internal agent-service API |
| `AIR_INTERNAL_API_KEY` | (required) | Shared secret validated on both sides of the internal API |
| `CORRELATION_WINDOW_MINUTES` | `5` | Alert correlation window |
| `SLA_P1_MINUTES` | `15` | Default P1 SLA target |
| `SLA_P2_MINUTES` | `60` | Default P2 SLA target |
| `ELF_ADAPTER_MODE` | `mock` | `mock` \| `live` — switches the ELF ingestion adapter |
| `SLACK_BOT_TOKEN` | (none — mock mode) | Slack bot token; unset falls back to an in-memory mock channel |
| `SERVICENOW_INSTANCE_URL` | (none — mock mode) | ServiceNow instance; unset falls back to a mock adapter |
| `JIRA_BASE_URL` | (none — mock mode) | JIRA base URL; unset falls back to a mock adapter |
| `RATE_LIMIT_ALERTS_PER_MINUTE` | `60` | Per-source alert ingestion rate limit |

**`air-agent` (`.env`)**

| Variable | Default | Description |
|----------|---------|--------------|
| `OLLAMA_BASE_URL` | `http://ollama:11434` | Ollama server endpoint |
| `OLLAMA_MODEL` | *(TBD — see Open Questions)* | Chat model used by all five agents |
| `OLLAMA_EMBED_MODEL` | *(TBD — see Open Questions)* | Embedding model used for RAG (e.g. `nomic-embed-text`, 768-dim) |
| `OLLAMA_REQUEST_TIMEOUT_SECONDS` | `60` | Per-call timeout; self-hosted inference is slower and more variable than a hosted API |
| `DATABASE_URL` | `postgresql+asyncpg://air:air@localhost:5432/air` | Read-only role for RAG queries; write access limited to the knowledge-ingestion path |
| `AIR_BACKEND_BASE_URL` | `http://air-backend:8080` | Base URL for posting investigation callbacks |
| `AIR_INTERNAL_API_KEY` | (required) | Must match `air-backend`'s value |

## Investigation Pipeline

Alert-driven auto-creation (Scenario 1) and UI-reported creation (Scenario 2) both converge in `air-backend` at incident creation. `air-backend` persists the incident, then calls `air-agent`'s internal API to start the investigation; `air-agent` runs the pipeline and reports results back via callbacks as they complete, which `air-backend` persists and relays to the browser over SSE. Expected latency: 8-20 seconds end to end — higher than a hosted-API design, since self-hosted Ollama inference is generally slower per call than a hosted frontier model, and there are now two service hops plus three LLM calls in the critical path.

### Pipeline Steps

```
1. VALIDATE & CORRELATE (alert path only) — air-backend
   |-- Normalize incoming alert into canonical schema
   |-- Compute dedup key: service + metric/alert_type + error_signature
   |-- Find open alert group with matching dedup key within
   |   CORRELATION_WINDOW_MINUTES -> attach; else create new group
   |-- If group has no linked incident and occurrence_count >= 1 -> auto-create incident
   `-- Idempotency: alert_source_id + source is unique; replays are no-ops

2. CREATE INCIDENT — air-backend
   |-- Generate incident_id (INC-CASE-XXXXXXX)
   |-- Persist incident row: status = 'INVESTIGATING', created_at = now
   |-- Create (or reuse, per policy) a Slack channel for the incident
   `-- Communication Agent call (air-agent) drafts the channel-created message

3. START INVESTIGATION — air-backend calls air-agent
   POST {AIR_AGENT_BASE_URL}/internal/v1/investigations
     Body: { investigationId, incidentId, service, severity, alertContext,
             priorResolvedIncidents: [last 5 for this service] }
     Response: 202 Accepted — air-agent runs the pipeline asynchronously

4. INVESTIGATION AGENT — air-agent
   |-- Fans out across log/metric/deploy/dependency adapter tools in parallel
   |-- Each adapter returns evidence records: { sourceType, timestamp, summary, reference }
   `-- air-agent calls back per evidence record:
       POST {AIR_BACKEND_BASE_URL}/internal/v1/investigations/{id}/evidence
       air-backend persists it and emits SSE event: investigation_progress

5. RCA AGENT (Ollama call 1) — air-agent
   |-- Input: incident context, all evidence records, prior-incident summaries
   |-- Output: ranked hypotheses (rank, text, confidence 0-100, cited evidence, impact note)
   |-- If no hypothesis reaches the confidence floor -> insufficient_evidence, missing_evidence[] populated
   `-- Callback: POST .../investigations/{id}/hypotheses
       air-backend persists; emits SSE event: hypotheses_ready

6. RUNBOOK AGENT (Ollama call 2, RAG) — air-agent
   |-- Embeds top hypothesis text (Ollama embedding model), queries pgvector directly
   |   (read-only) for nearest runbook chunks, filtered by service
   |-- Ranks candidates by vector similarity + historical execution success rate
   |-- Generates 1-3 risk-classified remediation options (LOW / MEDIUM / NOT_RECOMMENDED)
   |-- Attaches the top-ranked runbook's step list
   `-- Callback: POST .../investigations/{id}/recommendations
       air-backend persists recommendations + runbook link; emits SSE event: investigation_complete

7. FINALIZE — air-backend
   |-- Update investigation.status = 'COMPLETE' (or 'PARTIAL' on any stage error)
   |-- Communication Agent call drafts and posts the RCA summary to Slack
   `-- Incident remains in INVESTIGATING until the engineer moves it to IDENTIFIED
```

### Resolve and Retrospective Sub-Pipeline

```
1. Engineer marks incident RESOLVED (PATCH /api/incidents/:id or Slack /incident-status) — air-backend
2. air-backend calls air-agent synchronously (single request, not part of a live SSE stream):
   POST {AIR_AGENT_BASE_URL}/internal/v1/postmortems
     Body: { incidentId, evidence, hypotheses, runbookExecutionLog, slackMessages }
     Response: 200 { keyInformation, timeline[], impact, rootCauseAnalysis, actionItems[] }
3. air-backend persists as retrospective row, status = 'DRAFT'
4. Engineer reviews in air-web, edits freely, clicks "Save Retrospective"
5. On save, air-backend:
   |-- retrospective.status = 'PUBLISHED'
   `-- Calls air-agent to embed and store the approved content:
       POST {AIR_AGENT_BASE_URL}/internal/v1/knowledge/ingest
         Body: { sourceType: 'retrospective', sourceId, service, content }
         air-agent computes the embedding and writes to knowledge_chunks —
         the ONLY write path air-agent has to the database
```

### Error Handling

**LLM call failures:** each Ollama call in `air-agent` is wrapped with one retry (exponential backoff, max 2 attempts) plus a longer timeout than a hosted-API design would need (`OLLAMA_REQUEST_TIMEOUT_SECONDS`, default 60s), since self-hosted inference latency is more variable and load-dependent. On final failure, `air-agent` calls back `POST .../investigations/{id}/error`; `air-backend` marks the investigation `PARTIAL` with an `errors[]` array. Evidence and hypotheses gathered before the failure are preserved and shown in the UI rather than discarded.

**Structured-output reliability:** unlike a hosted model with a dedicated tool-use API, Ollama's structured-output reliability depends heavily on the specific model. `air-agent` uses LangChain's `ChatOllama` with `format="json"` and a Pydantic schema/output parser as the primary path. As a defensive fallback — carried over from the pattern proven in the AgentClinic reference implementation — the response is stripped of markdown fencing and parsed; on a parse failure, the call is retried once with an explicit "respond only with valid JSON matching this schema" instruction appended. This fallback is expected to matter more here than it would with a hosted frontier model, and its actual failure rate should be measured against the chosen model in Sprint 2-3 (see Open Questions).

**Internal API failures:** if `air-backend` cannot reach `air-agent` when starting an investigation (network error, timeout, non-202 response), the incident is still created and visible, but its investigation is marked `status: 'FAILED_TO_START'` with a retry action surfaced in the UI — the incident is never silently left without any investigation record.

**Concurrent alert ingestion:** correlation-key lookup and alert-group upsert run inside a single database transaction with a pessimistic row lock (`SELECT ... FOR UPDATE`) on the alert group row, preventing two near-simultaneous alerts from creating duplicate groups.

## Agents

All five agents run inside `air-agent` and call the shared Ollama instance. None of them has write access to `air-backend`'s tables.

### Investigation Agent

Not an LLM call itself — a deterministic fan-out coordinator that calls four adapter interfaces in parallel and normalizes their output into evidence records. Adapters (log, metric, deployment, dependency) are defined as Python `Protocol` interfaces with mock implementations returning realistic seeded data for local development, and real implementations behind the same interface for staging/production (ELF for logs, an internal metrics API, a CI/CD deploy history API). These adapters live in `air-agent`, not `air-backend`, since they feed directly into the agent's tool-calling loop.

### RCA Agent

**Ollama call.** Input: incident metadata, all evidence records from the Investigation Agent, and up to 5 prior resolved incidents for the same service (recurrence-weighting context, fetched from `air-backend` as part of the investigation-start payload). Output: ranked hypotheses array, each with confidence, cited evidence references, and a short impact note. The prompt instructs the model to:

- Only cite evidence actually present in the evidence records — never invent a log line, metric, or deploy
- Boost confidence for hypotheses matching a pattern seen in prior resolved incidents for this service
- Return `insufficient_evidence: true` with a `missing_evidence[]` list when no hypothesis is well-supported, rather than forcing a low-confidence guess to the top

### Runbook Agent

**Ollama call, RAG-backed.** Embeds the top hypothesis with the Ollama embedding model and queries pgvector directly (read-only connection) for the nearest runbook chunks, filtered by `service` and `approval_status = 'approved'`. Deterministic re-ranking blends vector similarity with each runbook's historical execution success rate before the LLM call selects and risk-classifies the final 1-3 remediation options and attaches the chosen runbook's step list. The LLM does not invent runbook steps — it selects and orders from retrieved, human-authored content only.

### Communication Agent

**Ollama call for message drafting, deterministic for triggers.** Triggers are code-driven inside `air-backend` (incident created, status transition, investigation complete); `air-backend` calls `air-agent`'s communication endpoint with the triggering event and current incident state, and the LLM call drafts the message text. `air-backend` posts the returned text through the Slack adapter it owns (mock in dev: an in-memory channel rendered in `air-web`'s Slack view). `air-backend` also parses the `/incident-status` Slack slash command and routes it through the same status-transition service method the UI uses — no separate code path for Slack-originated transitions, and no agent involvement in the transition itself.

### Postmortem Agent

**Ollama call.** Input: the complete incident record — evidence, hypotheses, runbook execution log (which steps were completed, by whom, when), and Slack message history — assembled by `air-backend` and sent in one request. Output: the four retrospective sections plus action items with suggested owners. Never auto-publishes; the response always lands in `air-backend` as `DRAFT` status pending human save.

## LLM Prompt Design

Prompts are unchanged in structure from a hosted-model design; the meaningful difference with Ollama is stricter reliance on explicit JSON-schema instructions and the retry-on-parse-failure fallback described above, since there is no dedicated tool-use API to lean on for guaranteed schema conformance.

### RCA Prompt (abridged)

```
You are the root-cause analysis agent for AIR, an incident response platform.
Given the evidence gathered so far, produce ranked, cited hypotheses.

## Incident
{service}, {severity}, opened {created_at}

## Evidence
{for each evidence record: sourceType, timestamp, summary, reference}

## Prior Resolved Incidents (same service, last 5)
{for each: date, confirmed root cause, resolution}

## Instructions
1. Propose 1-3 hypotheses, ranked by confidence (0-100).
2. Every hypothesis MUST cite specific evidence records by reference. Do not
   cite anything not present in the Evidence section above.
3. If a hypothesis matches a prior resolved incident's root cause for this
   service, note the match and weight confidence accordingly.
4. If no hypothesis can be supported with confidence >= 30, set
   insufficient_evidence=true and list what evidence is missing instead.
5. Include a one-line impact note per hypothesis (affected service scope only
   — do not fabricate customer or revenue figures beyond what evidence shows).

Respond ONLY with JSON matching the schema below — no preamble, no markdown
fencing, no commentary before or after the JSON object.
{schema}
```

### Runbook Selection Prompt (abridged)

```
You are the runbook selection agent for AIR. Given the top hypothesis and
retrieved runbook candidates, select and risk-classify remediation options.

## Top Hypothesis
{text}, confidence {confidence}%

## Retrieved Runbook Candidates (from knowledge base, ranked by relevance)
{for each: title, service, steps summary, historical success_rate, n_executions}

## Instructions
1. Select up to 3 remediation options drawn ONLY from retrieved candidates —
   never invent a remediation not backed by a retrieved runbook.
2. Classify each option's risk: LOW, MEDIUM, or NOT_RECOMMENDED.
3. Rank the lowest-risk, highest-relevance option first.
4. Attach the full step list of the top-ranked runbook for manual execution.
5. If no candidate has success_rate data (new runbook), state that
   explicitly rather than implying a track record.

Respond ONLY with JSON matching the schema below — no preamble, no markdown
fencing, no commentary before or after the JSON object.
{schema}
```

### Retrospective Prompt (abridged)

```
You are the postmortem agent for AIR. Draft a Retrospective from the
complete incident record below. This is a DRAFT for human review — do not
present it as final.

## Incident, Evidence, Hypotheses, Runbook Execution Log, Slack History
{full incident context}

## Instructions
1. Key information: affected services, reported/resolved timestamps, creator.
2. Timeline: chronological, factual, timestamped — derive only from evidence,
   runbook execution log, and Slack messages actually present.
3. Impact: summarize what evidence supports; do not fabricate figures.
4. Root cause analysis: state the confirmed (human-selected) hypothesis, not
   just the highest-confidence one if they differ.
5. Action items: propose 2-4, each with a suggested owning team based on
   which system was implicated.

Respond ONLY with JSON matching the schema below — no preamble, no markdown
fencing, no commentary before or after the JSON object.
{schema}
```

## API Reference

### Public API (`air-web` <-> `air-backend`)

All routes live under `air-backend`'s `/api/*`, implemented as Spring `@RestController` classes. Auth via `Authorization: Bearer <access_token>` (JWT), issued by `/api/auth/login`. All `/api/*` routes except `/api/health` require a valid token; role checks (`INCIDENT_COMMANDER`-only routes) are enforced by a Spring Security method/URL rule, not just hidden in the UI. The route shapes below are unchanged from the API contract `air-web` was built against — only what implements them has changed.

**Auth**

```
POST /api/auth/login
  Body:     { email, password, role: "SRE_ENGINEER"|"INCIDENT_COMMANDER" }
  Success:  200 { access_token, user: { id, name, role } }
  Error:    401 (invalid credentials)

GET /api/auth/me
  Success:  200 { id, name, role }
  Error:    401
```

**Alerts**

```
POST /api/alerts
  Body:     { source, summary, service, severity_hint?, metric?, error_signature?, raw_payload? }
  Success:  201 { alert_id, correlation: { group_id, is_new_group, occurrence_count } }
  Error:    400, 429 (rate limited per source)

GET /api/alerts
  Query:    ?source=&status=&service=&limit=50&offset=0
  Success:  200 { alerts: [...], total: N }

GET /api/alert-groups/:id
  Success:  200 { group with member alerts, linked_incident_id }
  Error:    404

POST /api/alert-groups/:id/create-incident
  Success:  200 { incident_id }
  Error:    404, 409 (already linked to an incident)
```

**Incidents**

```
POST /api/incidents
  Body:     { title, service, severity, description, alert_group_id? }
  Success:  201 { incident record; investigation starts async via air-agent }
  Error:    400

GET /api/incidents
  Query:    ?status=&severity=&service=&sort=age|severity|status&limit=50&offset=0
  Success:  200 { incidents: [...], total: N, stats: { open, critical, avgResolutionMinutes } }

GET /api/incidents/:id
  Success:  200 { full incident record }
  Error:    404

PATCH /api/incidents/:id
  Body:     { status: "IDENTIFIED"|"MONITORING"|"RESOLVED" }
  Success:  200 { updated incident }
  Error:    404, 409 (invalid transition — e.g. skipping a state or resolving twice)

GET /api/incidents/:id/timeline
  Success:  200 { events: [{ time, actor, text }] }
```

**Investigation**

```
GET /api/incidents/:id/investigation
  Success:  200 { status: "RUNNING"|"COMPLETE"|"PARTIAL"|"FAILED_TO_START", stages: [...], errors: [...] }

GET /api/incidents/:id/investigation/events
  Response: SSE stream (text/event-stream), relayed by air-backend from air-agent callbacks
  Events:   investigation_progress, hypotheses_ready, investigation_complete

GET /api/incidents/:id/evidence
  Success:  200 { evidence: [{ sourceType, timestamp, summary, reference }] }

GET /api/incidents/:id/hypotheses
  Success:  200 { hypotheses: [...], insufficient_evidence: bool, missing_evidence?: [...] }

GET /api/incidents/:id/recommendations
  Success:  200 { recommendations: [{ id, title, riskLevel, description, supportingHypothesisId }] }
```

**Runbooks**

```
GET /api/incidents/:id/runbook
  Success:  200 { runbook_id, title, steps: [{ id, order, title, description, completed, completedBy, completedAt }] }
  Error:    404 (no runbook retrieved — insufficient RAG match)

POST /api/runbook-executions/:id/steps/:stepId/complete
  Success:  200 { updated step }
  Error:    404, 409 (step already complete)
```

**Communication**

```
GET /api/incidents/:id/slack
  Success:  200 { messages: [{ who, tag, time, text }] }

POST /api/incidents/:id/slack/messages
  Body:     { text }
  Success:  201 { message }

POST /api/integrations/slack/commands  (Slack slash command webhook)
  Body:     Slack command payload (/incident-status <status> <incident_id>)
  Success:  200 (posts confirmation back to channel)
  Error:    400, 404
```

**Retrospective**

```
POST /api/incidents/:id/retrospective/generate
  Success:  202 { retrospective_id, status: "GENERATING" }
  Error:    409 (incident not RESOLVED)

GET /api/incidents/:id/retrospective
  Success:  200 { retrospective record, status: "DRAFT"|"PUBLISHED" }
  Error:    404

POST /api/retrospectives/:id/save
  Body:     { key_information?, timeline?, impact?, root_cause_analysis?, action_items? } (edits, optional)
  Success:  200 { status: "PUBLISHED" }
  Error:    404, 409 (already published)
```

**Analytics, Integrations, Settings**

```
GET /api/analytics/overview
  Success:  200 { openIncidents, mttr7d, triagedCount, slaPercent }

GET /api/integrations
  Success:  200 { integrations: [{ key, name, connected, description }] }

POST /api/integrations/:key/connect
  Success:  200 { key, connected: true }
  Error:    404 (unknown integration key)

GET /api/settings/users            [INCIDENT_COMMANDER only]
GET /api/settings/policy           [INCIDENT_COMMANDER only]
PUT /api/settings/policy           [INCIDENT_COMMANDER only]
  Body:     { requireManualApproval?: bool, autoCreateSlackChannel?: bool }

GET /api/settings/audit-log        [INCIDENT_COMMANDER only]
  Query:    ?limit=50&offset=0
```

**Health**

```
GET /api/health
  Response: 200 { status: "ok", db: "connected", agent: "reachable"|"unreachable" }
```

### Internal API (`air-backend` <-> `air-agent`)

Not exposed to `air-web`. Both directions authenticate with a shared-secret header: `X-Internal-Api-Key: {AIR_INTERNAL_API_KEY}`.

**`air-backend` -> `air-agent`**

```
POST /internal/v1/investigations
  Body:     { investigationId, incidentId, service, severity, alertContext, priorResolvedIncidents: [...] }
  Success:  202 { investigationId, status: "ACCEPTED" }
  Error:    400, 401 (bad/missing internal API key)

POST /internal/v1/postmortems
  Body:     { incidentId, evidence, hypotheses, runbookExecutionLog, slackMessages }
  Success:  200 { keyInformation, timeline, impact, rootCauseAnalysis, actionItems }
  Error:    400, 502 (Ollama call failed after retry)

POST /internal/v1/knowledge/ingest
  Body:     { sourceType: "retrospective"|"runbook", sourceId, service, content }
  Success:  200 { chunksCreated: N }
  Error:    400, 502
```

**`air-agent` -> `air-backend`** (investigation progress callbacks)

```
POST /internal/v1/investigations/:id/evidence
  Body:     { sourceType, timestamp, summary, reference }
  Success:  200

POST /internal/v1/investigations/:id/hypotheses
  Body:     { hypotheses: [...], insufficient_evidence: bool, missing_evidence?: [...] }
  Success:  200

POST /internal/v1/investigations/:id/recommendations
  Body:     { recommendations: [...], runbook: { id, title, steps: [...] } }
  Success:  200

POST /internal/v1/investigations/:id/complete
  Body:     { status: "COMPLETE"|"PARTIAL", errors?: [...] }
  Success:  200

POST /internal/v1/investigations/:id/error
  Body:     { stage, message }
  Success:  200
```

### Auth (Spring Security)

```
FOR every request to /api/* except /api/health:
  Extract Bearer token from Authorization header
  Verify JWT signature and expiry against JWT_SECRET
  If missing/invalid/expired -> 401 { error: "unauthorized" }
  Populate SecurityContext with user + role (GrantedAuthority)

FOR routes annotated @PreAuthorize("hasRole('INCIDENT_COMMANDER')"):
  Spring Security rejects with 403 before the controller method runs

FOR every request to /internal/v1/*:
  Require X-Internal-Api-Key header matching AIR_INTERNAL_API_KEY exactly
  If missing/mismatched -> 401
```

Role checks are declared once via Spring Security annotations on controller methods, not re-implemented per route — and never left only in `air-web` conditional rendering, so the API itself remains the authority.

## Data Layer

`air-backend` owns schema migrations (Flyway, `src/main/resources/db/migration/`) for every table except `knowledge_chunks`, which `air-agent` is the sole writer of via the internal ingestion endpoint (though it is defined in the same Flyway migration set, since it lives in the same PostgreSQL instance).

### Tables

```
users
  id UUID PK, name TEXT, email TEXT UNIQUE, password_hash TEXT,
  role TEXT CHECK (role IN ('SRE_ENGINEER','INCIDENT_COMMANDER')),
  created_at TIMESTAMPTZ

alerts
  id UUID PK, source TEXT, summary TEXT, service TEXT,
  metric TEXT, error_signature TEXT, severity_hint TEXT,
  dedup_key TEXT, alert_group_id UUID FK -> alert_groups,
  raw_payload JSONB, reported_at TIMESTAMPTZ, created_at TIMESTAMPTZ

alert_groups
  id UUID PK, dedup_key TEXT, service TEXT,
  first_seen TIMESTAMPTZ, last_seen TIMESTAMPTZ, occurrence_count INT,
  linked_incident_id UUID FK -> incidents NULL

incidents
  id UUID PK, display_id TEXT UNIQUE,          -- INC-CASE-XXXXXXX
  title TEXT, service TEXT, severity TEXT CHECK (severity IN ('P1','P2','P3')),
  status TEXT CHECK (status IN ('INVESTIGATING','IDENTIFIED','MONITORING','RESOLVED')),
  created_by UUID FK -> users, source TEXT CHECK (source IN ('ALERT','MANUAL')),
  alert_group_id UUID FK -> alert_groups NULL,
  slack_channel TEXT, sla_deadline TIMESTAMPTZ,
  created_at TIMESTAMPTZ, resolved_at TIMESTAMPTZ NULL

investigations
  id UUID PK, incident_id UUID FK -> incidents,
  status TEXT CHECK (status IN ('RUNNING','COMPLETE','PARTIAL','FAILED_TO_START')),
  errors JSONB, started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ NULL

evidence
  id UUID PK, investigation_id UUID FK -> investigations,
  source_type TEXT CHECK (source_type IN ('LOG','METRIC','DEPLOY','DEPENDENCY')),
  summary TEXT, reference TEXT, timestamp TIMESTAMPTZ, created_at TIMESTAMPTZ

hypotheses
  id UUID PK, investigation_id UUID FK -> investigations,
  rank INT, text TEXT, confidence INT, evidence_refs JSONB,
  impact_note TEXT, created_at TIMESTAMPTZ

recommendations
  id UUID PK, investigation_id UUID FK -> investigations,
  hypothesis_id UUID FK -> hypotheses,
  title TEXT, description TEXT, risk_level TEXT CHECK (risk_level IN ('LOW','MEDIUM','NOT_RECOMMENDED')),
  rank INT, created_at TIMESTAMPTZ

runbooks
  id UUID PK, title TEXT, service TEXT, approval_status TEXT DEFAULT 'approved',
  success_rate FLOAT, n_executions INT, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ

runbook_steps
  id UUID PK, runbook_id UUID FK -> runbooks, "order" INT, title TEXT, description TEXT

runbook_executions
  id UUID PK, incident_id UUID FK -> incidents, runbook_id UUID FK -> runbooks,
  started_at TIMESTAMPTZ

runbook_step_executions
  id UUID PK, execution_id UUID FK -> runbook_executions, step_id UUID FK -> runbook_steps,
  completed BOOLEAN DEFAULT false, completed_by UUID FK -> users NULL, completed_at TIMESTAMPTZ NULL

slack_messages
  id UUID PK, incident_id UUID FK -> incidents,
  who TEXT, tag TEXT, text TEXT, is_agent BOOLEAN, created_at TIMESTAMPTZ

retrospectives
  id UUID PK, incident_id UUID FK -> incidents UNIQUE,
  status TEXT CHECK (status IN ('DRAFT','PUBLISHED')),
  key_information JSONB, timeline JSONB, impact TEXT,
  root_cause_analysis TEXT, action_items JSONB,
  generated_at TIMESTAMPTZ, published_at TIMESTAMPTZ NULL

knowledge_chunks                                -- air-agent is the sole writer
  id UUID PK, source_type TEXT CHECK (source_type IN ('runbook','retrospective')),
  source_id UUID, service TEXT, content TEXT,
  embedding VECTOR(768),                        -- dimension depends on OLLAMA_EMBED_MODEL, see Open Questions
  approval_status TEXT DEFAULT 'approved',
  created_at TIMESTAMPTZ

integrations
  key TEXT PK, name TEXT, connected BOOLEAN DEFAULT false, config JSONB

audit_events
  id UUID PK, actor_type TEXT CHECK (actor_type IN ('HUMAN','AGENT')),
  actor_id TEXT, action TEXT, target_type TEXT, target_id UUID,
  outcome TEXT, metadata JSONB, created_at TIMESTAMPTZ
```

### Indexes and Constraints Worth Calling Out

- `alerts(dedup_key, created_at)` — supports the correlation-window lookup
- `incidents(display_id)` unique — human-facing ID must never collide
- `knowledge_chunks` uses an IVFFlat (or HNSW, PostgreSQL >= 16 with pgvector >= 0.5) index on `embedding` for RAG query performance
- `runbook_step_executions(execution_id, step_id)` unique — a step can only be completed once per execution

### Database Access Boundary

`air-backend` connects with a role that has full read/write on every table. `air-agent` connects with a separate, narrower role: read-only on `knowledge_chunks`, `runbooks`, and `runbook_steps` (for RAG retrieval), and write access to `knowledge_chunks` only through the application code path reached via `/internal/v1/knowledge/ingest` — enforced by granting that role `INSERT` on `knowledge_chunks` alone, with no grant on any other table. This makes the "Python cannot mutate incident state" governance rule a database-enforced fact, not just a code convention.

## Concurrency and Consistency

**Alert correlation race:** two near-simultaneous alerts with the same dedup key must not create two alert groups. The upsert runs inside a transaction with `SELECT ... FOR UPDATE` on any existing matching group row, implemented via Spring Data JPA's `@Lock(LockModeType.PESSIMISTIC_WRITE)`.

**Investigation idempotency:** re-triggering investigation on an incident that already has a `RUNNING` investigation is a no-op in `air-backend` (returns the existing investigation record) rather than calling `air-agent` a second time.

**Internal API retries:** `air-backend`'s call to start an investigation uses Resilience4j's retry and circuit-breaker support — a transient failure to reach `air-agent` is retried before the incident is marked `FAILED_TO_START`.

**Rate limiting:** alert ingestion is limited per source via a sliding-window counter (`RATE_LIMIT_ALERTS_PER_MINUTE`); exceeding it returns `429` rather than silently dropping alerts.

## Dashboard Pages

Implemented as React Router routes under `air-web/src/pages/`, gated by role where noted. All data sources are `air-backend`'s public `/api/*` routes — unchanged by the internal architecture split.

| Route | Page | Data source |
|-------|------|-------------|
| `/dashboard` | Dashboard | `GET /analytics/overview`, `GET /incidents?limit=3&sort=age` |
| `/alerts` | Alerts | `GET /alerts`, `GET /alert-groups/:id` |
| `/investigation/:incidentId` | AI Investigation | `GET /incidents/:id/investigation/events` (SSE) + REST fallback |
| `/incidents` | Incidents | `GET /incidents` |
| `/incidents/:id` | Incident Detail | `GET /incidents/:id`, `/evidence`, `/hypotheses`, `/recommendations`, `/timeline` |
| `/incidents/:id/runbook` | Runbook | `GET /incidents/:id/runbook` |
| `/incidents/:id/slack` | Slack view | `GET /incidents/:id/slack` |
| `/incidents/:id/retrospective` | Retrospective | `GET /incidents/:id/retrospective` |
| `/integrations` | Integrations | `GET /integrations` — Incident Commander only |
| `/settings` | Settings | `GET /settings/*` — Incident Commander only |

## Testing

### Smoke Test: Scenario 1 (ELF Ingestion -> Resolution)

Post 3 alerts sharing a dedup key within the correlation window -> assert one alert group, occurrence_count = 3 -> assert one auto-created incident -> poll `GET /api/incidents/:id/investigation` until `COMPLETE` -> assert >=1 hypothesis with cited evidence -> assert >=1 recommendation -> complete all runbook steps -> PATCH status through IDENTIFIED -> MONITORING -> RESOLVED -> assert retrospective auto-generates in `DRAFT` -> save it -> assert a `knowledge_chunks` row is created (verifies the `air-backend` -> `air-agent` ingestion call round-trips correctly).

### Smoke Test: Scenario 2 (UI-Reported)

`POST /api/incidents` with no `alert_group_id` -> assert `source: 'MANUAL'` -> assert investigation still runs identically -> same downstream assertions as Scenario 1.

### Smoke Test: Insufficient Evidence

Trigger an investigation where mocked adapters return no anomalous evidence -> assert `hypotheses.insufficient_evidence = true` and `missing_evidence` is non-empty -> assert the UI's RCA tab renders the insufficient-evidence state rather than a fabricated hypothesis.

### Smoke Test: Correlation Window Boundary

Post two alerts with the same dedup key, timestamps 4 minutes apart -> assert same group. Post a third with the same key, 6 minutes after the first -> assert a new group (outside `CORRELATION_WINDOW_MINUTES`).

### Smoke Test: Role Gating

Authenticate as `SRE_ENGINEER`, call `GET /api/settings/users` -> assert `403`. Authenticate as `INCIDENT_COMMANDER` -> assert `200`.

### Smoke Test: Internal API Isolation

Attempt to call `POST /internal/v1/investigations` directly (no `X-Internal-Api-Key`, or from outside the internal network in staging) -> assert `401`. Attempt a direct database write to `runbooks` or `incidents` using `air-agent`'s database role -> assert the grant does not permit it.

### `air-backend` (Spring Boot)

JUnit 5 + Mockito for unit tests; `@WebMvcTest` for controller tests; `@DataJpaTest` for repository tests; Testcontainers (PostgreSQL with pgvector) for integration tests; WireMock to stub `air-agent`'s internal API responses in backend-only test runs.

### `air-agent` (Python)

Pytest + pytest-asyncio for agent-node and adapter unit tests; a WireMock or `respx`-based stub for `air-backend`'s callback endpoints so agent-pipeline tests don't require a running backend; golden-dataset tests asserting the JSON-parse fallback path actually recovers from a malformed first response.

### Frontend

Component tests for status stepper, hypothesis confidence bars, and runbook checklist; SSE-progress test simulating the three investigation events; role-based rendering test for Integrations/Settings nav items; Playwright end-to-end test covering the Scenario 1 walkthrough end to end in the UI.

## Dependencies

**`air-backend` (Java 21, Spring Boot 3.x)**
- Spring Web (REST controllers, SSE via `SseEmitter`)
- Spring Security (JWT-based auth, method-level `@PreAuthorize` role checks)
- Spring Data JPA + Hibernate
- Flyway (migrations)
- PostgreSQL JDBC driver
- Resilience4j (retry + circuit breaker on calls to `air-agent`)
- Micrometer + OpenTelemetry (metrics/tracing)
- Bean Validation (request body validation)
- JUnit 5, Mockito, Testcontainers, WireMock
- Maven (or Gradle)

**`air-agent` (Python 3.12+)**
- FastAPI, Uvicorn
- Pydantic v2 (request/response + LLM structured-output schemas)
- LangChain (`langchain-ollama` integration)
- Ollama Python client (fallback/direct calls where LangChain's wrapper is insufficient)
- httpx (calling back to `air-backend`'s internal API)
- asyncpg (read-only RAG queries + the single knowledge-ingestion write path)
- pgvector (Python client bindings)
- pytest, pytest-asyncio, ruff, mypy

**`air-web` (React + TypeScript)**
- React, React Router, TanStack Query
- Internal design-system component library (matches the American Express design language used in the prototype)
- Zod (form + API response validation)
- Axios or typed fetch client
- Vitest, React Testing Library, Playwright

## Project Layout

```
air/
├── air-web/
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Dashboard.tsx
│   │   │   ├── Alerts.tsx
│   │   │   ├── Investigation.tsx
│   │   │   ├── Incidents.tsx
│   │   │   ├── IncidentDetail.tsx
│   │   │   ├── Runbook.tsx
│   │   │   ├── SlackView.tsx
│   │   │   ├── Retrospective.tsx
│   │   │   ├── Integrations.tsx
│   │   │   └── Settings.tsx
│   │   ├── components/          # status stepper, confidence bars, evidence cards, etc.
│   │   ├── lib/
│   │   │   ├── api-client.ts    # typed fetch wrapper
│   │   │   ├── auth.ts
│   │   │   └── sse.ts
│   │   └── types/
│   ├── tests/
│   ├── playwright/
│   └── package.json
├── air-backend/
│   ├── src/main/java/com/amex/air/
│   │   ├── controller/
│   │   │   ├── AuthController.java
│   │   │   ├── AlertController.java
│   │   │   ├── IncidentController.java
│   │   │   ├── InvestigationController.java
│   │   │   ├── RunbookController.java
│   │   │   ├── CommunicationController.java
│   │   │   ├── RetrospectiveController.java
│   │   │   ├── AnalyticsController.java
│   │   │   ├── IntegrationController.java
│   │   │   ├── SettingsController.java
│   │   │   └── internal/InternalCallbackController.java   # receives air-agent callbacks
│   │   ├── service/
│   │   │   ├── CorrelationService.java
│   │   │   ├── IncidentStateService.java
│   │   │   ├── RunbookExecutionService.java
│   │   │   ├── RetrospectiveService.java
│   │   │   ├── AgentClient.java                            # calls air-agent's internal API
│   │   │   └── SseEmitterRegistry.java
│   │   ├── adapter/
│   │   │   ├── elf/
│   │   │   ├── slack/
│   │   │   ├── jira/
│   │   │   └── servicenow/
│   │   ├── domain/               # JPA entities
│   │   ├── repository/           # Spring Data JPA repositories
│   │   ├── security/
│   │   │   ├── JwtAuthFilter.java
│   │   │   └── SecurityConfig.java
│   │   └── AirBackendApplication.java
│   ├── src/main/resources/
│   │   ├── db/migration/         # Flyway SQL migrations
│   │   └── application.yml
│   ├── src/test/java/...
│   └── pom.xml
├── air-agent/
│   ├── agents/
│   │   ├── investigation.py
│   │   ├── rca.py
│   │   ├── runbook.py
│   │   ├── communication.py
│   │   └── postmortem.py
│   ├── adapters/
│   │   ├── logs.py               # mock + real
│   │   ├── metrics.py
│   │   ├── deployments.py
│   │   └── dependencies.py
│   ├── rag/
│   │   ├── retrieval.py          # pgvector read-only queries
│   │   └── ingestion.py          # the one governed write path
│   ├── llm/
│   │   └── ollama_client.py      # ChatOllama wrapper, JSON-mode + retry fallback
│   ├── routes/
│   │   ├── investigations.py
│   │   ├── postmortems.py
│   │   └── knowledge.py
│   ├── schemas/                  # Pydantic request/response + LLM output schemas
│   ├── callbacks.py              # posts progress back to air-backend
│   ├── db.py                     # read-only-role async engine
│   ├── main.py
│   └── pyproject.toml
├── docker-compose.yml              # air-web, air-backend, air-agent, postgres+pgvector, ollama
├── docs/
│   ├── AIR-Mission.md
│   ├── AIR-Tech-Stack.md
│   └── AIR-TDD.md
└── README.md
```

## Open Questions

1. **Which Ollama model, for which agent.** All five agents currently share one `OLLAMA_MODEL`. RCA and Postmortem need the strongest reasoning and instruction-following (multi-source evidence synthesis, faithful citation); Communication is comparatively low-stakes drafting. Should the smaller/cheaper agents use a lighter model while RCA/Postmortem use the largest model the infrastructure can serve, or is one model simpler to operate for MVP? This needs an answer before Sprint 2's RCA Agent work starts.
2. **Embedding model and vector dimension.** `VECTOR(768)` assumes an embedding model in the `nomic-embed-text` family. Confirm the actual `OLLAMA_EMBED_MODEL` before the Sprint 3 knowledge-base migration is written — changing the dimension after data is embedded requires a full re-embed.
3. **Ollama hosting and capacity.** Self-hosted inference needs GPU capacity sized to expected concurrent investigation volume (up to 3 sequential LLM calls per investigation, potentially several investigations in parallel). Is this hosted on shared internal infrastructure with capacity guarantees, or dedicated to AIR? This affects the `OLLAMA_REQUEST_TIMEOUT_SECONDS` default and whether investigation latency (8-20s estimate) is realistic under load.
4. **Structured-output failure rate.** The JSON-mode + retry-once fallback is a defensive default, not a validated number. This should be measured against the chosen model with realistic prompts in Sprint 2, and if the failure rate after retry is non-trivial, a stricter approach (grammar-constrained decoding, or a smaller/simpler output schema per call) may be needed.
5. **Internal API transport for staging/prod.** MVP internal auth is a shared static API key over plain REST. Is this acceptable for the staging/production network AIR will run on, or does organizational policy require mTLS between internal services regardless of network segmentation?
6. **Database role separation enforcement.** The design assumes `air-agent` connects with a narrower PostgreSQL role than `air-backend`. Confirm this is provisionable in the target environment (some managed Postgres setups make per-service role grants more work than a shared superuser connection string) before Sprint 1's schema/infra task closes.
7. **Slack channel lifecycle.** The prototype shows one channel per incident (`#inc-case-XXXXXXX`), created automatically for P1/P2 per the policy toggle. Should channels be archived automatically on resolve, and after how long?
8. **SSE reconnection.** No event replay is specified — if the browser disconnects mid-investigation, does it need to reconnect and receive missed events, or is a REST poll-on-reconnect (`GET /investigation`) sufficient for MVP?
9. **ServiceNow/JIRA data ownership.** If ServiceNow auto-creates a linked ticket, which system is authoritative for incident status if they diverge — does AIR only push status one-way, or does it also read back?

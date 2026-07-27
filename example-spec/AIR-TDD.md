# AIR TDD (Technical Design & Delivery Plan)

## Overview

This document is the build plan for the AIR MVP: who is building it, in what order, against what acceptance criteria, on what timeline. It assumes `AIR-Mission.md` (product/domain scope) and `AIR-Tech-Stack.md` (architecture and API contracts) as prerequisites — this document does not repeat their content, it sequences delivery against them.

Delivery window: **27 Jul 2026 – 30 Sep 2026**, five two-week sprints, ending in UAT sign-off. MVP release scope ends at UAT sign-off — anything not delivered by Sprint 5 moves to the post-MVP backlog in `AIR-Mission.md`'s [Scope](./AIR-Mission.md#scope) section.

## Team and Roles

| Person | Role | Primary ownership |
|--------|------|--------------------|
| Rajakumari | UI & UX — Designer & Dev | Design system application, `air-web` page layout and UX flows |
| Narmada | UI Dev | `air-web` components and pages |
| Vignesh | UI Dev | `air-web` components and pages |
| Ragul | Backend and AI | `air-backend` routes and services, or `air-agent` agents — assigned per sprint |
| Nishant | Backend and AI | `air-backend` routes and services, or `air-agent` agents — assigned per sprint |
| Arunkumar | Backend and AI | `air-backend` routes/services/integration adapters, or `air-agent` agents — assigned per sprint |

Three UI engineers, three backend/AI engineers. The backend/AI engineers split across two runtimes per the organization's standard stack: **Spring Boot for backend services, Python for agentic AI** (see `AIR-Tech-Stack.md`'s [System Design](./AIR-Tech-Stack.md#system-design)). Because the team is small and all three engineers need to be productive on both sides of the internal API, sprint tasks below assign people to `air-backend` or `air-agent` work per sprint rather than fixing one engineer permanently to one service — the internal API contract (defined in Sprint 1) is what lets that split happen without constant cross-service coordination.

## Scenario Definitions

### Scenario 1 — ELF Ingestion

**Given** three related alerts arrive from the ELF adapter within the correlation window
**When** they share the same service, metric, and error signature
**Then** they are grouped into one alert group, and one incident is auto-created and linked, and the investigation pipeline starts without human intervention.

### Scenario 2 — UI-Reported

**Given** a support engineer observes a user-facing issue with no corresponding alert
**When** they submit the "Create Incident" form in `air-web`
**Then** an incident is created with `source: 'MANUAL'`, and the same investigation pipeline starts, producing the same evidence/hypothesis/recommendation shape as Scenario 1.

Both scenarios must be demonstrable end-to-end (alert or report → resolved incident → published retrospective) before UAT sign-off.

## Delivery Timeline

| Sprint | Dates | Theme |
|--------|-------|-------|
| Sprint 1 | 27 Jul – 09 Aug | Foundation |
| Sprint 2 | 10 Aug – 23 Aug | Scenario 1 + Investigation Agent |
| Sprint 3 | 24 Aug – 06 Sep | Scenario 2 + RCA Agent + Knowledge Base |
| Sprint 4 | 07 Sep – 20 Sep | Runbook + Communication Agent + Manual Approval Flow |
| Sprint 5 | 21 Sep – 30 Sep | Hardening, Security Review, UAT |

## Sprint 1 — Foundation

**Goal:** repo, infrastructure, schema, auth, and a running (empty-state) UI shell.

Tasks:
- Initialize monorepo: `air-web/`, `air-backend/`, `air-agent/`, `docker-compose.yml`, `README.md`
- `docker-compose.yml` brings up `air-web`, `air-backend`, `air-agent`, Ollama, and PostgreSQL with the pgvector extension enabled
- Database schema and initial migration (Flyway, owned by `air-backend`) for `users`, `incidents`, `alerts`, `alert_groups` (full schema per `AIR-Tech-Stack.md` lands incrementally as later sprints need each table)
- Public OpenAPI spec drafted for the full `/api/*` route surface described in `AIR-Tech-Stack.md`'s [API Reference](./AIR-Tech-Stack.md#api-reference), even for routes not yet implemented — this is the contract the frontend builds against starting Sprint 1
- Internal API contract (`air-backend` ↔ `air-agent`) drafted and agreed — this is what lets the three backend/AI engineers move between both services without blocking each other
- `air-agent` skeleton: FastAPI app, health check, Ollama connectivity check against `OLLAMA_BASE_URL`
- Spring Security + JWT: `POST /api/auth/login`, `GET /api/auth/me`; two seeded demo users (one per role)
- CI/CD: lint, type-check/compile, unit test, and container build on every push, for all three services
- `air-web` shell: login screen with role selection (matches the prototype), authenticated app shell with nav, Dashboard page rendering empty-state stats

**Definition of done:** `docker compose up --build` brings up a working app; logging in as either role lands on an empty Dashboard; CI is green.

## Sprint 2 — Scenario 1 + Investigation Agent

**Goal:** an alert can travel from ELF (mocked) to a correlated, auto-created incident with a completed investigation.

Tasks:
- `alert_groups`, `evidence`, `investigations`, `hypotheses` tables
- ELF mock adapter with realistic seeded log-alert payloads (at minimum, the checkout `error_rate > 5%` scenario used throughout the prototype, arriving as 3 near-simultaneous alerts)
- Correlation service: dedup-key computation, five-minute window matching, alert-group upsert with the `SELECT ... FOR UPDATE` race guard
- Auto-incident-creation on new alert group
- Investigation Agent: mock log/metric/deploy/dependency adapters, parallel fan-out, evidence persistence, SSE emission
- RCA Agent (first version): produces ranked, cited hypotheses; `INSUFFICIENT_EVIDENCE` handling
- `air-web`: Alerts page (list, expandable correlated groups, quick-create-incident), Investigation page (live SSE progress, Key Findings / RCA tabs)
- Core Dashboard: real open-incident count, compact incident list

**Definition of done:** posting the three seeded ELF alerts produces one incident whose investigation completes with at least one cited, confidence-scored hypothesis, visible live in the UI via SSE.

## Sprint 3 — Scenario 2 + RCA Refinement + Knowledge Base

**Goal:** the UI-reported entry point works identically to the alert-driven one, and RAG-backed retrieval is live.

Tasks:
- `POST /incidents` (manual creation) triggering the same pipeline as the alert path
- "Create Incident" modal in `air-web`, matching the prototype's form (summary, status, affected services, severity, notify toggle)
- `knowledge_chunks` table, pgvector index, embedding pipeline
- Seed the knowledge base with an initial set of authored runbooks (at minimum: DB connection pool exhaustion, deploy rollback, disk I/O latency — the three failure modes referenced in the prototype)
- RCA Agent refinement: prior-resolved-incident history weighting (last 5 incidents per service)
- Incidents page (list, stats, sort by age/severity/status) and Incident Detail page — Overview and Key Factors tabs

**Definition of done:** a manually-created incident produces the same evidence/hypothesis shape as an ELF-driven one; a hypothesis's confidence visibly increases when a matching prior incident exists for that service.

## Sprint 4 — Runbook + Communication Agent + Manual Approval Flow

**Goal:** the full loop closes — recommendation to manual execution to resolution to retrospective.

Tasks:
- Runbook Agent: RAG retrieval against seeded runbooks, risk classification, remediation ranking
- `runbooks`, `runbook_steps`, `runbook_executions`, `runbook_step_executions` tables and routes
- Runbook page in `air-web`: step checklist with manual completion tracking (matches the prototype's check-off UX)
- Incident status transition endpoint and status-stepper UI (Investigating → Identified → Monitoring → Resolved), with transition validation (no skipping states, no re-resolving)
- Slack integration (live, not just mock): channel creation on P1/P2 incident, Communication Agent posts on create and on status transition, `/incident-status` slash command wired to the same transition service the UI uses
- Slack view page in `air-web`
- Policy Engine settings: "require manual approval for all remediations" toggle (default on — MVP has no automated execution path to gate regardless, but the toggle and its persistence must exist for the long-term platform to build on)
- Postmortem Agent: Retrospective generation on resolve, Retrospective page with save-to-knowledge-base action
- Audit log: every status transition, step completion, and retrospective save writes an `audit_events` row

**Definition of done:** a P1 incident can be taken from creation through a manually-executed runbook to Resolved, with a Slack channel reflecting every status change, ending in a saved retrospective that is queryable in a subsequent investigation's RAG retrieval.

## Sprint 5 — Hardening, Security Review, UAT

**Goal:** the two scenarios are demo-ready, secure, and signed off.

Tasks:
- Security review: JWT handling, role-check coverage on every protected route (not just UI-hidden), input validation on all POST/PATCH bodies, rate limiting on alert ingestion
- Load testing: concurrent alert ingestion (correlation race conditions), concurrent investigation runs
- JIRA and ServiceNow adapters wired to real endpoints (or confirmed mock-only per the [Open Questions](./AIR-Mission.md#open-questions) resolution), Integrations page reflecting live connection status
- Settings page completed: General, Users & Roles, Policy Engine, Audit Log tabs
- Full regression pass on both scenarios end-to-end, including the insufficient-evidence and correlation-boundary edge cases
- Accessibility pass on `air-web`
- Documentation: README quick-start, `.env.example`, seed-data walkthrough
- UAT session with stakeholders against the acceptance criteria below

**Definition of done:** UAT sign-off.

## Acceptance Criteria (MVP)

The MVP is acceptable only when:

- `docker compose up --build` starts `air-web`, `air-backend`, `air-agent`, Ollama, and the database successfully
- `air-web` communicates only with `air-backend` — never directly with the database, `air-agent`, Ollama, or any adapter
- `air-agent` never writes incident, alert, or runbook-execution state — enforced by both code path and database role grants
- Three related ELF alerts produce one correlated incident (Scenario 1)
- A UI-submitted report produces an incident with the same investigation shape (Scenario 2)
- Investigation runs asynchronously and its progress is visible live in the UI via SSE
- Every hypothesis includes a confidence score and cited evidence; missing evidence is reported as `INSUFFICIENT_EVIDENCE`, never fabricated
- Relevant runbooks are retrieved via RAG against pgvector
- Runbook execution is tracked step-by-step and requires a human to check off each step — no automated execution path exists in this release
- Every status transition, step completion, and retrospective save produces an audit event
- A resolved incident produces a draft retrospective that a human must explicitly save before it affects the knowledge base
- Role gating (`SRE_ENGINEER` vs `INCIDENT_COMMANDER`) is enforced server-side, not just in UI rendering
- Both scenarios are demonstrable end-to-end from a single `docker compose up`

## Test Plan Summary

Full test specifications live in `AIR-Tech-Stack.md`'s [Testing](./AIR-Tech-Stack.md#testing) section. Per-sprint testing responsibility:

| Sprint | New tests introduced |
|--------|------------------------|
| 1 | Auth flow, health check, CI pipeline itself |
| 2 | Correlation window boundary, alert-group upsert race, Investigation Agent evidence fan-out, RCA insufficient-evidence path |
| 3 | Manual incident creation parity with alert-driven creation, RAG retrieval relevance, history-weighted confidence |
| 4 | Runbook step-completion idempotency, status transition validation (invalid transitions rejected), Slack slash command routing, retrospective draft-then-save flow |
| 5 | Full Scenario 1 and Scenario 2 Playwright end-to-end runs, role-gating on every `INCIDENT_COMMANDER`-only route, load test on concurrent alert ingestion |

## Risks and Mitigations

| Risk | Mitigation |
|------|------------|
| Self-hosted Ollama inference is slower and more variable than a hosted LLM API, and the pipeline now crosses two service hops | Investigation runs fully async with SSE progress, so a slow agent call degrades perceived latency, not API availability; timeouts and retry are tuned explicitly for self-hosted inference (see `AIR-Tech-Stack.md` Configuration) |
| Three backend/AI engineers now split attention across two runtimes (Java and Python) instead of one | The internal API contract is fixed in Sprint 1 specifically so `air-backend` and `air-agent` work can proceed independently after that point — no engineer needs deep context in both codebases simultaneously past Sprint 1 |
| Mocked ELF adapter may not match live ELF's schema | ELF adapter is isolated behind the same `LogAdapter` interface used for the mock; schema mismatches are a contained swap, not a pipeline rewrite (see `AIR-Tech-Stack.md`) |
| Retrospective quality depends on Slack discussion richness, which varies per incident | Retrospective always lands in `DRAFT`; a human edits before saving, so a thin draft is a rework cost, not a data-quality risk to the knowledge base |
| Three backend/AI engineers own routes, services, agents, and adapters simultaneously | Sprint sequencing deliberately front-loads the pipeline skeleton (Sprint 2) before adding agents incrementally (Sprints 2–4), so no single sprint requires building the full agent set from scratch |
| Five-sprint timeline is fixed while scope (RAG quality, adapter fidelity) is inherently uncertain | Sprint 5 is explicitly hardening/UAT, not new-feature — any Sprint 1–4 slip should cut scope from Sprint 4 (JIRA/ServiceNow live wiring is the first candidate to fall back to mock-only) rather than compress Sprint 5 |

## Post-MVP Backlog

Carried from `AIR-Mission.md`'s [Deferred](./AIR-Mission.md#deferred-post-mvp--long-term-platform) scope, sequenced roughly by likely priority for a follow-on phase:

1. Automated remediation execution (Automation Agent + automation adapters), gated by the Policy Engine toggle already built in Sprint 4
2. Formal approval workflow (approve / reject / request-changes), replacing the current implicit-approval-via-manual-execution model
3. Standalone Impact Agent with dependency-graph-aware blast-radius estimation
4. Fuzzy/multi-signal alert correlation
5. Replace the direct REST + callback pattern between `air-backend` and `air-agent` with Kafka-mediated messaging, per the long-term platform architecture, if/when investigation volume or reliability requirements justify the added operational complexity
6. Multi-tenancy
7. Kubernetes/OpenShift deployment and Prometheus/Grafana observability stack
8. Full 10-state incident state machine with backend-enforced per-transition policy checks

See `AIR-Mission.md` for product rationale and `AIR-Tech-Stack.md` for how each item's provider-abstraction and evidence-first foundations are already in place to support it without rework.

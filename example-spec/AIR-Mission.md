# AIR Mission

## Overview

**AIR (Agentic Incident Response)** is a web application and API service that:

1. **Ingests** operational alerts from log feeds, monitoring tools, APIs, and Slack, and **correlates** them into deduplicated alert groups
2. **Creates incidents** automatically from correlated alert groups, or when an engineer reports a user-facing issue directly from the UI
3. **Investigates** each incident using a pipeline of specialized AI agents that gather logs, metrics, deploy history, and dependency signals
4. **Diagnoses** probable root causes — ranked hypotheses, each carrying a confidence score and cited evidence
5. **Recommends** remediation options, risk-classified, with the top option deep-linked to a runbook
6. **Keeps a human in the loop** — every runbook is executed manually by an engineer in this phase of the product; AIR never changes production state on its own
7. **Generates a Retrospective** once an incident is resolved — key information, timeline, impact, root-cause analysis, and action items — for human review before it is published
8. **Enriches its own knowledge base** — approved retrospectives and runbooks are embedded and become evidence for the next investigation

The core metaphor is a **governed investigation**: every incident accumulates an evidence trail from alert to resolution, and every AI-generated conclusion is explainable and traceable back to a source. AIR augments the SRE's judgment — it never replaces it.

AIR is being built by American Express as an internal SRE platform. This document describes the **MVP scope**: what a six-person team can build, harden, and bring through UAT in five sprints (27 Jul – 30 Sep 2026). It adopts the organization's standard backend/AI service split — a Java Spring Boot backend and a Python agent service — from the original product specification, but does not attempt the rest of the full enterprise platform (Kafka-mediated service messaging, Kubernetes deployment, seven agents, automated remediation execution, multi-tenancy). That full vision is preserved as the long-term target — see [Relationship to the Long-Term Platform Vision](#relationship-to-the-long-term-platform-vision) — but is explicitly out of scope for this build.

## Motivation

Traditional incident response is reactive and manual. An engineer gets paged, then has to read the alert, check dashboards, search logs, review traces, inspect recent deployments, check dependent services, search runbooks, compare previous incidents, and only then start forming a hypothesis — all before writing a single line of remediation. Every one of those steps is repeatable, and today every one of them starts from zero.

Three specific gaps motivate AIR:

- **Fragmented context.** Alerts, dashboards, logs, deploy history, and runbooks live in disconnected tools. An engineer opening a page has to manually assemble the picture that AIR can assemble automatically before they even open it.
- **No standardized evidence trail.** When an engineer says "I think it's the connection pool," that's usually informed judgment, not a documented chain of evidence. There is no structured record of what was checked, what was ruled out, and why a hypothesis was trusted.
- **Repeated effort, no institutional memory.** The same failure modes recur — a bad deploy config, a pool exhaustion pattern, a known-flaky dependency — but without a retrospective knowledge base, each recurrence is investigated as if for the first time.

AIR closes these gaps for two concrete entry points:

- **Scenario 1 — ELF-sourced alerts.** Alerts arrive from the Enterprise Log Feed (ELF), get normalized, correlated, and deduplicated into alert groups, and are auto-converted into incidents that the agent pipeline investigates.
- **Scenario 2 — UI-reported incidents.** A support engineer or user-facing team reports an issue directly from the AIR UI, creating an incident that triggers the same agent pipeline as Scenario 1.

Both scenarios converge on the same investigation, root-cause, and remediation flow — the entry point differs, the governed pipeline does not.

## Business Goals

AIR is designed to move measurably against:

- **Mean Time to Resolution (MTTR)** — target: 50% reduction versus current baseline
- **SLA compliance** — evidence-backed resolution reduces breach risk
- **Operating cost** — less senior-engineer time spent on repetitive investigation and triage
- **SRE capacity** — handle more incidents without proportional headcount growth
- **Customer trust** — faster recovery protects customer experience

Treat all KPI figures shown in the prototype and dashboard (MTTR values, SLA percentages, confidence scores) as **configurable demonstration data**, not committed production outcomes.

## Incident Response Workflow

```
┌──────────┐        ┌─────────────┐        ┌──────────┐        ┌───────────┐        ┌────────────┐
│  ALERT   │───────▶│ CORRELATION │───────▶│ INCIDENT │───────▶│INVESTIGATE│───────▶│ ROOT CAUSE │
│          │        │             │        │          │        │           │        │            │
│ ELF, API,│ 5-min  │ dedup key = │ one    │ created  │ async  │ evidence  │ ranked │ hypotheses │
│ Slack,   │ window │ service +   │ shared │ or linked│ agent  │ gathered  │ by     │ + confidence│
│ Monitoring│       │ metric +    │ record │ to alert │pipeline│ from logs,│ conf-  │ + citations│
│ or UI    │        │ error sig   │        │ group    │ starts │ metrics,  │ idence │            │
└──────────┘        └─────────────┘        └──────────┘        │ deploys   │        └─────┬──────┘
                                                                 └───────────┘              │
                     ┌──────────────────────────────────────────────────────────────────────┘
                     ▼
              ┌────────────┐        ┌───────────┐        ┌────────────┐        ┌─────────────┐
              │   IMPACT   │───────▶│ RUNBOOK &  │───────▶│   HUMAN    │───────▶│  RESOLVE &  │
              │            │        │REMEDIATION │        │            │        │    LEARN    │
              │ estimated  │        │ risk-tagged│        │ manually   │        │ retrospective│
              │ from       │        │ options,   │        │ executes   │        │ drafted,     │
              │ evidence   │        │ top option │        │ runbook    │        │ reviewed,    │
              │            │        │ ranked     │        │ steps      │        │ published    │
              └────────────┘        └───────────┘        └────────────┘        └─────────────┘
```

AIR keeps people in control at every stage: evidence is organized, options are compared, and a human always executes the final action.

### Incident States

| State | Trigger | Meaning |
|-------|---------|---------|
| **INVESTIGATING** | Incident created (from alert group or UI report) | Investigation and RCA agents run automatically. Evidence, hypotheses, and remediation options accumulate. |
| **IDENTIFIED** | Engineer confirms a hypothesis / opens the recommended runbook | Root cause is confirmed by a human; remediation is in progress or about to start. |
| **MONITORING** | Runbook steps completed | Remediation applied; the engineer is watching for recovery confirmation before closing. |
| **RESOLVED** | Engineer marks resolved (in UI or via `/incident-status resolved` in the incident's Slack channel) | Incident closed. Retrospective generation starts automatically. |

Status is owned by the engineer who created the incident, and transitions are manual in this phase — AIR proposes, it does not auto-transition incident status. `CLOSED` and `CANCELLED` states, and backend-enforced role/policy checks on every transition, are deferred to a post-MVP phase (see [Scope](#scope)).

### Severity Levels

| Severity | Label | Default SLA target | Example |
|----------|-------|---------------------|---------|
| **P1** | Critical | 15 minutes to resolution | Checkout errors spiking 8x baseline |
| **P2** | High | 60 minutes to resolution | API p99 latency > 4s |
| **P3** | Medium | No strict SLA (tracked for trend only) | Search indexing lag |

SLA targets are configurable per severity in Settings. The dashboard shows remaining time (`Xm left`), breach state (`Breached`), or completion (`Met`) relative to these targets.

### Alert Sources

| Source | Description | Scenario |
|--------|-------------|----------|
| **ELF** (Enterprise Log Feed) | Primary automated ingestion source | Scenario 1 |
| **Monitoring** (ELK / Kibana) | Metric- and log-threshold alerts | Scenario 1 |
| **API** | Programmatic alert submission from other systems | Scenario 1 |
| **Slack** | Alerts or reports surfaced in monitored channels | Scenario 1 or 2 |
| **Manual (UI)** | Support engineer or user-facing team reports an issue directly | Scenario 2 |

### Alert Correlation and Deduplication

A configurable **five-minute correlation window** groups alerts sharing the same **service + metric/alert type + error signature** into one alert group. The engineer sees one actionable item — already linked to its incident if one exists — instead of three separate pages.

Correlation is exact-match for MVP (same dedup key within the window). Fuzzy matching, multi-signal correlation (deployment ID, resource identifier), and configurable correlation strategies are deferred (see [Scope](#scope)).

Each alert group tracks: member alerts (never discarded), a canonical summary, first-seen / last-seen timestamps, occurrence count, and the linked incident (if any).

### Investigation

The **Investigation Agent** starts automatically the moment an incident is created. It gathers evidence from mocked/adapted sources — logs, metrics, recent deploys, and dependency status — and produces evidence records, each with a source type, a timestamp, and a summary. By the time an engineer opens the incident, the threshold breach, the correlated deploy, and an initial confidence-scored root cause are already documented, with evidence attached.

### Root Cause Analysis

The **RCA Agent** consumes investigation evidence and produces 1–3 ranked hypotheses. Every hypothesis includes:

- Hypothesis text
- Confidence score (0–100%)
- Cited evidence (log lines, metric readings, deploy diffs)
- Whether it is the top-ranked hypothesis

When evidence is insufficient to support any hypothesis with reasonable confidence, the agent returns `INSUFFICIENT_EVIDENCE` rather than fabricating a cause. Missing evidence is reported explicitly, never silently omitted.

### Impact

Impact is estimated from available evidence (affected service, rough customer/revenue exposure where data exists) and clearly marked as an estimate. It is not a separate agent in MVP scope — it is folded into the RCA Agent's output as part of the incident summary, and is not backed by a dedicated blast-radius calculation service. A standalone Impact Agent with dependency-graph-aware blast-radius analysis is deferred (see [Relationship to the Long-Term Platform Vision](#relationship-to-the-long-term-platform-vision)).

### Runbook and Remediation

The **Runbook Agent** retrieves the most relevant runbook from the knowledge base (via RAG over pgvector) and ranks remediation options by risk level (Low / Medium / Not recommended) and estimated resolution time. The top-ranked, lowest-risk option is proposed with its supporting hypothesis.

**Execution is manual in this phase.** A runbook is a checklist of steps; the engineer works through it and checks off each step as they complete it. AIR does not invoke any automation adapter or change production state on its own — this is a deliberate governance choice carried over from the platform's long-term design principles, made explicit rather than partially implemented.

### Communication

The **Communication Agent** keeps the incident's Slack channel synchronized with status changes and posts a summary when the incident is created. It also processes the `/incident-status` slash command as the mechanism for status transitions from Slack. It drafts messages; it does not send stakeholder-facing or customer-facing communications without a human posting them.

### Resolve and Learn

When an engineer marks an incident **Resolved**, the **Postmortem Agent** automatically drafts a **Retrospective**: key information, a factual timeline built from the investigation and Slack history, impact summary, root-cause analysis, and action items with suggested owners. The engineer reviews the draft, edits as needed, and explicitly saves it. Only on save is the retrospective embedded and added to the pgvector knowledge base — unapproved AI output never enters the knowledge base automatically.

## Agents

Five specialized agents make up the governed pipeline. All agents return structured, evidence-cited output — no bare assertions.

| Agent | Responsibilities | Never does |
|-------|-------------------|-------------|
| **Investigation Agent** | Parses the alert/incident, gathers logs, metrics, deploy history, and dependency signals; produces evidence records | Fabricate missing evidence |
| **RCA Agent** | Consumes evidence, generates ranked root-cause hypotheses with confidence and citations; folds in impact estimate | Return a hypothesis without cited evidence |
| **Runbook Agent** | Retrieves and ranks relevant runbooks via RAG; proposes remediation options with risk level | Execute any step itself |
| **Communication Agent** | Drafts and posts incident-channel updates; processes `/incident-status` | Send external/customer-facing communication unprompted |
| **Postmortem Agent** | Drafts the Retrospective (timeline, impact, RCA, action items) on resolution | Publish or embed the retrospective without human approval |

Early planning materials referred to the first two stages as "Intake Agent" and "Diagnostic Agent" — these map directly onto the Investigation Agent and RCA Agent above and are the same components under earlier working names.

An **Impact Agent** and an **Automation Agent** exist in the platform's long-term seven-agent design but are not part of this MVP's agent set (see [Relationship to the Long-Term Platform Vision](#relationship-to-the-long-term-platform-vision)).

## API Design

All endpoints return JSON and live under `/api`. Authentication is via a short-lived bearer token issued at login. Two roles: `SRE_ENGINEER` (view and triage alerts and incidents) and `INCIDENT_COMMANDER` (all engineer access, plus Integrations and Settings).

### Authentication

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/auth/login` | Authenticate, select role, return access token |
| `GET` | `/auth/me` | Current user and role |
| `POST` | `/auth/logout` | Invalidate session |

### Alerts

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/alerts` | Ingest an alert (used by ELF/monitoring/API adapters) |
| `GET` | `/alerts` | List alerts, filterable by source, status, service |
| `GET` | `/alert-groups/:id` | Retrieve an alert group and its member alerts |
| `POST` | `/alert-groups/:id/create-incident` | Manually promote an alert group to an incident |

### Incidents

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/incidents` | Create an incident (Scenario 2: UI-reported) |
| `GET` | `/incidents` | List incidents, filterable by severity, status, service |
| `GET` | `/incidents/:id` | Full incident record |
| `PATCH` | `/incidents/:id` | Update status (`INVESTIGATING` → `IDENTIFIED` → `MONITORING` → `RESOLVED`) |
| `GET` | `/incidents/:id/timeline` | Chronological event log |

### Investigation and Evidence

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/incidents/:id/investigation` | Investigation status and progress |
| `GET` | `/incidents/:id/investigation/events` | Server-Sent Events stream of live investigation progress |
| `GET` | `/incidents/:id/evidence` | Evidence records gathered so far |
| `GET` | `/incidents/:id/hypotheses` | Ranked root-cause hypotheses |
| `GET` | `/incidents/:id/recommendations` | Risk-classified remediation options |

### Runbooks

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/incidents/:id/runbook` | Retrieved runbook and its steps |
| `POST` | `/runbook-executions/:id/steps/:stepId/complete` | Mark a step complete (manual execution) |

### Communication

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/incidents/:id/slack` | Slack channel messages for this incident |
| `POST` | `/incidents/:id/slack/messages` | Post a message to the incident's Slack channel |

### Retrospective

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/incidents/:id/retrospective/generate` | Trigger draft generation (auto-invoked on resolve) |
| `GET` | `/incidents/:id/retrospective` | Retrieve the current draft or published retrospective |
| `POST` | `/retrospectives/:id/save` | Publish and embed into the knowledge base |

### Analytics and Administration

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/analytics/overview` | Dashboard stats: open incidents, MTTR, triaged count, SLA % |
| `GET` | `/integrations` | Integration connection status (ELF, Slack, JIRA, ServiceNow) |
| `POST` | `/integrations/:key/connect` | Connect an integration |
| `GET` | `/settings/users` | User and role directory (Incident Commander only) |
| `GET` | `/settings/policy` | Policy toggles (e.g., require manual approval for all remediations) |
| `GET` | `/settings/audit-log` | Human and agent audit trail |

### Sample Hypothesis Response

```json
{
  "id": "hyp-001",
  "rank": 1,
  "text": "DB connection pool exhaustion after 14:02 deploy",
  "confidence": 82,
  "evidence": "340 pool-exhaustion log entries · deploy diff shows max-connections lowered 200→50 · matches incident INC-CASE-2318802",
  "supportingRecommendation": "rem-001"
}
```

### Sample Remediation Response

```json
{
  "id": "rem-001",
  "title": "Rollback deploy #4471",
  "riskLevel": "LOW",
  "description": "Restores max-connections to 200. Estimated resolution: 4 min.",
  "supportingHypothesisId": "hyp-001"
}
```

### Error Responses

Standard error shape: `{ "error": "<code>", "message": "<human-readable>" }`. Notable cases: `404` (incident/alert/runbook not found), `409` (invalid state transition, e.g. resolving an already-resolved incident), `422` (investigation could not produce a hypothesis — `INSUFFICIENT_EVIDENCE`), `429` (rate limited on alert ingestion).

## Scenario Walkthroughs

### Scenario 1 — ELF Ingestion

```
ELF emits 3 related log alerts (checkout error_rate > 5%)
        │
        ▼
Alerts normalized, correlated (same service+metric+error sig, 5-min window)
        │
        ▼
One alert group created; incident auto-created and linked (INC-CASE-2323223)
        │
        ▼
Investigation Agent gathers evidence → RCA Agent ranks hypotheses (82% top)
        │
        ▼
Runbook Agent retrieves "DB pool exhaustion" runbook, proposes rollback
        │
        ▼
Engineer opens incident, reviews evidence, opens runbook, executes steps manually
        │
        ▼
Engineer marks Resolved → Postmortem Agent drafts Retrospective
        │
        ▼
Engineer reviews, edits, saves → Retrospective embedded into knowledge base
```

### Scenario 2 — UI-Reported Incident

A support engineer notices a user-facing issue not yet flagged by any alert. They open **Create Incident** in the AIR UI, describe the issue, and select affected services and severity. AIR creates the incident directly (no alert group), and the same investigation → RCA → runbook → resolve → retrospective pipeline runs identically from that point forward. The only difference from Scenario 1 is the entry point.

## Knowledge Base

AIR retrieves relevant runbooks and prior incidents via retrieval-augmented generation over a **pgvector** store. Only human-approved content is embedded:

- **Runbooks** — authored/maintained by the SRE team, versioned
- **Published retrospectives** — added only after an engineer explicitly saves them
- **Nothing else** — raw alerts, unreviewed AI drafts, and in-progress investigations are never embedded

This mirrors the platform's evidence-first principle at the knowledge layer: the knowledge base can only get better through human-reviewed additions, never through unreviewed AI output feeding itself.

## Incident Data Model

Simplified for MVP scope — see `AIR-Tech-Stack.md` for full field-level schema.

| Entity | Purpose |
|--------|---------|
| `User` | SRE Engineer or Incident Commander, with role-based access |
| `Alert` | Raw or normalized signal from ELF, monitoring, API, or Slack |
| `AlertGroup` | Deduplicated cluster of related alerts sharing a dedup key |
| `Incident` | The governed record from creation through resolution |
| `Investigation` | Async agent-pipeline run tied to one incident |
| `Evidence` | Source-cited fact gathered during investigation |
| `Hypothesis` | Ranked, confidence-scored root-cause candidate |
| `Recommendation` | Risk-classified remediation option |
| `Runbook` / `RunbookStep` | Retrieved response plan and its manually-tracked steps |
| `SlackMessage` | Communication Agent and human messages in the incident channel |
| `Retrospective` | Draft or published postmortem document |
| `KnowledgeChunk` | Embedded runbook or retrospective content in pgvector |
| `Integration` | Connection status/config for ELF, Slack, JIRA, ServiceNow |
| `AuditEvent` | Immutable record of every human and agent action |

## Dashboard

Screens, matching the built prototype:

- **Dashboard** — open incidents, MTTR (7d), triaged count, SLA %, compact incident list
- **Alerts** — searchable, filterable, with expandable correlated groups and quick-create-incident action
- **AI Investigation** — live progress, key findings, RCA, recommendation, log evidence, and deployment status tabs; starts automatically on alert receipt
- **Incidents** — open/critical/avg-resolution stats, sortable list with severity, SLA countdown, and linked Slack channel
- **Incident Detail** — Overview, Key Factors, RCA and Recommendation, Timeline, and (once resolved) Retrospective tabs, with a visual status stepper (Investigating → Identified → Monitoring → Resolved)
- **Runbook** — step checklist with manual completion tracking, link to open the incident's Slack channel
- **Slack view** — incident channel messages and status stepper, in-app
- **Retrospective** — generated document with save-to-knowledge-base action
- **Integrations** — ELF, Slack, JIRA, ServiceNow connection status (Incident Commander only)
- **Settings** — General, Users & Roles, Policy Engine (e.g. require manual approval toggle), Audit Log (Incident Commander only)

## Scope

### MVP Delivers

- Alert ingestion from ELF (mocked for local dev), with API and Slack as secondary sources
- Five-minute exact-match correlation and deduplication
- Auto-incident-creation from alert groups (Scenario 1) and manual incident creation from the UI (Scenario 2)
- Async, SSE-visible investigation pipeline: Investigation → RCA → Runbook agents
- Evidence-backed, confidence-scored, cited hypotheses; `INSUFFICIENT_EVIDENCE` handling
- Manually-executed runbooks with step-level tracking
- Slack synchronization and `/incident-status` command
- Retrospective generation, human review, and save-to-knowledge-base
- RAG over pgvector for runbooks and published retrospectives
- Two roles (SRE Engineer, Incident Commander) with role-gated screens
- Dashboard, Alerts, Investigation, Incidents, Incident Detail, Runbook, Slack, Retrospective, Integrations, Settings
- Audit log of human and agent actions

### Deferred (Post-MVP / Long-Term Platform)

- Automated remediation execution (Automation Agent, automation adapters)
- Standalone Impact Agent with dependency-graph blast-radius analysis
- Formal multi-step approval workflow (approve/reject/request-changes with policy engine enforcement)
- Fuzzy/multi-signal alert correlation
- Multi-tenancy
- Kafka-mediated messaging between the backend and agent service (MVP uses direct internal REST calls with progress callbacks instead)
- Kubernetes/OpenShift deployment, Grafana/Prometheus observability stack
- CLOSED/CANCELLED incident states and full backend-enforced state machine with per-transition policy checks
- JIRA/ServiceNow bi-directional sync beyond incident creation

## Success Metrics

- **MTTR** — trailing 7-day average, target 50% reduction versus pre-AIR baseline
- **SLA compliance** — % of incidents reaching Resolved before their severity's SLA deadline, trailing 7 days
- **Triage automation rate** — % of incidents where AIR's top hypothesis matched the confirmed root cause
- **Retrospective adoption** — % of resolved incidents with a saved (not just drafted) retrospective
- **Alert noise reduction** — ratio of raw alerts to alert groups (deduplication effectiveness)

## Open Questions

1. **ELF adapter fidelity.** Local development uses a mocked ELF feed with realistic seeded log lines. How closely does the mock need to match ELF's actual schema before Sprint 4 integration testing, and who owns that schema documentation?
2. **Manual runbook execution audit strength.** Checking off a step is a self-attestation, not a verified state change. Is that sufficient for UAT, or does compliance require a stronger record (e.g., screenshot/paste-in evidence per step)?
3. **Retrospective quality floor.** The Postmortem Agent drafts from investigation evidence and Slack history — if Slack discussion is sparse or off-topic, draft quality degrades. Should there be a minimum-evidence gate before offering "Generate Retrospective"?
4. **SLA default values.** 15 minutes for P1 and 60 minutes for P2 are demonstration defaults from the prototype. What are American Express's actual internal SLA targets by severity, and should they be configurable per-service rather than global?
5. **JIRA scope.** JIRA appears in Integrations as connect-only in the prototype with no further behavior defined. Does MVP need JIRA issue creation, or is the connection surface sufficient for UAT?
6. **Confidence threshold for `INSUFFICIENT_EVIDENCE`.** What confidence floor should trigger this state rather than showing a low-confidence hypothesis? The prototype shows hypotheses as low as 7% confidence displayed rather than suppressed — should there be a display cutoff?

## Relationship to the Long-Term Platform Vision

The original AIR product specification describes a considerably larger system: a Java Spring Boot business backend, a Python/LangGraph agent microservice communicating over Kafka, seven specialized agents (adding Impact and Automation agents), automated remediation with policy-engine-enforced approvals, full multi-tenancy, and a Kubernetes-deployed observability stack with Prometheus/Grafana. That specification remains the platform's long-term north star. This MVP adopts its backend/agent service split — Java Spring Boot (`air-backend`) and Python/LangChain (`air-agent`), per organizational tech-stack standards, with a self-hosted Ollama model rather than a hosted LLM API — and is a deliberately scoped subset everywhere else, built to prove the governed-agent investigation loop end-to-end within one team's five-sprint capacity.

| Long-term concept | MVP realization |
|---|---|
| Java backend + Python agent service | Adopted as designed: `air-backend` (Spring Boot) owns state and the REST API, `air-agent` (Python/LangChain) owns the five-agent pipeline |
| Kafka-mediated service messaging | Direct internal REST calls with progress callbacks between `air-backend` and `air-agent` |
| Hosted LLM API | Self-hosted Ollama, called from `air-agent` |
| Seven agents | Five agents (Investigation, RCA, Runbook, Communication, Postmortem); Impact folded into RCA output, Automation omitted entirely |
| Automated remediation with policy engine | Manually-executed runbooks; approval is implicit in the human performing each step |
| Full incident state machine (10 states, backend-enforced transitions) | Four states (Investigating, Identified, Monitoring, Resolved), engineer-owned transitions |
| Multi-tenant | Single organization (American Express) |
| Kubernetes, Prometheus/Grafana | Single-environment deployment, application-level metrics only |
| Provider abstraction for logs/metrics/traces/deployments/tickets | Mocked adapters behind the same interface shape, so real providers can be swapped in without changing agent logic |

Nothing in the MVP design contradicts the long-term architecture — every abstraction (provider interfaces, evidence-first hypotheses, human-in-the-loop gating, structured AI output) is built so that the deferred capabilities can be added without reworking what ships in Sprint 5.

See `AIR-Tech-Stack.md` for the technical architecture and `AIR-TDD.md` for the sprint-by-sprint build plan.

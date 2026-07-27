# AIR Mission

## What AIR Is

**AIR (Agentic Incident Response)** is an AI-powered incident investigation and response platform. It:

1. **Ingests** operational alerts from log feeds, monitoring tools, APIs, and Slack, and **correlates** them into deduplicated alert groups
2. **Creates incidents** automatically from correlated alert groups, or when an engineer reports a user-facing issue directly from the UI
3. **Investigates** each incident using a pipeline of specialized AI agents that gather logs, metrics, deploy history, and dependency signals
4. **Diagnoses** probable root causes — ranked hypotheses, each with a confidence score and cited evidence
5. **Recommends** remediation options, risk-classified, with the top option deep-linked to a runbook
6. **Keeps a human in the loop** — every runbook is executed manually by an engineer; AIR never changes production state on its own
7. **Generates a Retrospective** once an incident is resolved — timeline, impact, root-cause analysis, and action items — for human review before it is published
8. **Enriches its own knowledge base** — approved retrospectives and runbooks are embedded and become evidence for the next investigation

The core metaphor is a **governed investigation**: every incident accumulates an evidence trail from alert to resolution, and every AI-generated conclusion is explainable and traceable back to a source. AIR augments the engineer's judgment — it never replaces it.

## Target Audience

AIR is designed for — and built with — two overlapping audiences in mind:

### Production Users
| Role | How they use AIR |
|------|-----------------|
| **SRE Engineers** | Primary operators — triage alerts, review investigation evidence, execute runbooks, resolve incidents |
| **Incident Commanders** | Oversee active P1/P2 incidents, manage integrations and policy, access the audit log |
| **Engineering Leaders** | Track MTTR trends, triage automation rate, retrospective adoption |

### Course & Demo Audiences
| Audience | Purpose |
|----------|---------|
| **Course students learning spec-driven development with AI coding agents** | AIR is a reference implementation of how to write tight, buildable specs and use AI agents to execute them — the codebase is as much a teaching artifact as a working product |
| **Developers giving AI coding demos at conference booths** | AIR is a realistic, visually compelling full-stack app purpose-built for live AI coding demonstrations — every screen has enough complexity to show off agentic coding, and every spec file is a prompt waiting to be handed to an AI agent |

## Why AIR Exists

Traditional incident response is reactive and manual. An engineer gets paged, then has to read the alert, check dashboards, search logs, review traces, inspect recent deployments, check dependent services, search runbooks, and compare previous incidents — all before forming a hypothesis. Every one of those steps is repeatable, and today every one starts from zero.

Three gaps motivate AIR:

- **Fragmented context.** Alerts, dashboards, logs, deploy history, and runbooks live in disconnected tools. An engineer opening a page assembles by hand what AIR can assemble automatically before the page opens.
- **No standardized evidence trail.** When an engineer says "I think it's the connection pool," that is informed judgment, not a documented chain of evidence. There is no structured record of what was checked, what was ruled out, and why a hypothesis was trusted.
- **Repeated effort, no institutional memory.** The same failure modes recur — a bad deploy config, a pool exhaustion pattern, a known-flaky dependency — but without a retrospective knowledge base, each recurrence is investigated as if for the first time.

## Reference Implementation Context

This build is modeled on an internal SRE platform for a large enterprise. The reference organization uses a standard backend/AI service split: **Java Spring Boot** for business logic and state, **Python** for agentic AI workloads. AIR adopts that split as a deliberate teaching choice — the architecture reflects what enterprise AI engineering looks like in practice, not a minimized toy.

For the course and demo context, all external integrations (ELF log feed, Slack, JIRA, ServiceNow) run in **mock mode** by default, seeded with realistic data, so the full investigation pipeline runs end-to-end without any external accounts or API keys.

## Success Metrics

- **MTTR** — trailing 7-day average; target 50% reduction versus pre-AIR baseline
- **SLA compliance** — % of incidents reaching Resolved before their severity deadline
- **Triage automation rate** — % of incidents where AIR's top hypothesis matched the confirmed root cause
- **Retrospective adoption** — % of resolved incidents with a saved (not just drafted) retrospective
- **Alert noise reduction** — ratio of raw alerts to alert groups (deduplication effectiveness)

## Core Principles

1. **Evidence first.** Every AI-generated conclusion cites its sources. No bare assertions.
2. **Human in the loop.** AIR proposes; engineers decide and act.
3. **Explainability over magic.** Confidence scores, cited evidence, and `INSUFFICIENT_EVIDENCE` states are as important as the answers themselves.
4. **Governed knowledge base.** Only human-approved content enters the knowledge base — unapproved AI output never feeds back into itself.

See `tech-stack.md` for the architectural design and `roadmap.md` for the implementation plan.
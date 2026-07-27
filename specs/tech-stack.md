# AIR Tech Stack

## Architecture Overview

AIR is a **three-service full-stack application**:

```
air-web        React + TypeScript SPA — operator interface
air-backend    Spring Boot REST API — system of record
air-agent      FastAPI + LangChain — AI investigation pipeline
```

`air-web` talks only to `air-backend`. `air-backend` calls `air-agent` over an internal REST API. `air-agent` never writes incident state — it returns structured findings via callbacks, and `air-backend` persists them.

**Governance rule:** AI orchestration must never directly mutate production incident state. `air-agent` is the sole writer to `knowledge_chunks` (via one governed ingestion endpoint), and has read-only access to all other tables.

**Realtime:** `air-backend` relays investigation progress to `air-web` via Server-Sent Events (SSE). The browser connects once per investigation and receives `investigation_progress`, `hypotheses_ready`, and `investigation_complete` events as agents report back.

## Services

### `air-web` — React SPA

| Concern | Choice |
|---------|--------|
| Framework | React 18 + TypeScript |
| Routing | React Router v6 |
| Data fetching | TanStack Query |
| API types | Zod validation on responses |
| HTTP | Axios or typed fetch client |
| Testing | Vitest, React Testing Library, Playwright |

### `air-backend` — Spring Boot

| Concern | Choice |
|---------|--------|
| Runtime | Java 21 |
| Framework | Spring Boot 3.x |
| Auth | Spring Security + JWT (Bearer token) |
| Persistence | Spring Data JPA + Hibernate + Flyway |
| Database | PostgreSQL (pgvector extension for RAG) |
| Resilience | Resilience4j (retry + circuit breaker on calls to `air-agent`) |
| Realtime | `SseEmitter` (SSE relay to browser) |
| Build | Gradle |
| Testing | JUnit 5, Mockito, Testcontainers, WireMock |

### `air-agent` — Python Agent Service

| Concern | Choice |
|---------|--------|
| Runtime | Python 3.12+ |
| API framework | FastAPI + Uvicorn |
| Agent orchestration | LangChain (`langchain-ollama`) |
| LLM | Self-hosted Ollama (chat model + embedding model) |
| Structured output | Pydantic v2 + LangChain structured output parser |
| Database (RAG) | asyncpg (read-only) + pgvector Python bindings |
| HTTP callbacks | httpx |
| Testing | pytest, pytest-asyncio |
| Linting/types | ruff, mypy |

### Infrastructure (local dev)

| Component | How |
|-----------|-----|
| PostgreSQL + pgvector | Docker (via docker-compose) |
| Ollama | Docker, GPU passthrough if available |
| All three services | `docker-compose.yml` at repo root |
| External integrations | Mock mode by default — no external accounts needed |

## Agent Pipeline

Five agents run inside `air-agent`, all calling the shared Ollama instance:

```
Investigation Agent  →  RCA Agent  →  Runbook Agent
       │
       └── fans out to log / metric / deploy / dependency adapters in parallel

Communication Agent  — triggered on incident create + every status transition
Postmortem Agent     — triggered on incident resolve
```

- **Investigation Agent** — deterministic fan-out (no LLM call); normalizes adapter output into evidence records
- **RCA Agent** — Ollama call; ranked hypotheses with confidence + cited evidence
- **Runbook Agent** — Ollama call + pgvector RAG; retrieves and risk-classifies runbooks
- **Communication Agent** — Ollama call for message drafting; deterministic triggers
- **Postmortem Agent** — Ollama call; drafts retrospective from full incident record

## Project Layout

```
air/
├── air-web/
│   ├── src/
│   │   ├── pages/          # one file per screen
│   │   ├── components/     # shared UI components
│   │   ├── lib/            # api-client.ts, auth.ts, sse.ts
│   │   └── types/
│   ├── playwright/
│   └── package.json
├── air-backend/
│   ├── src/main/java/com/amex/air/
│   │   ├── controller/     # REST controllers + internal callback controller
│   │   ├── service/        # CorrelationService, IncidentStateService, AgentClient, ...
│   │   ├── adapter/        # elf/, slack/, jira/, servicenow/
│   │   ├── domain/         # JPA entities
│   │   ├── repository/     # Spring Data JPA repos
│   │   └── security/       # JwtAuthFilter, SecurityConfig
│   ├── src/main/resources/
│   │   ├── db/migration/   # Flyway SQL migrations
│   │   └── application.yml
│   └── build.gradle.kts
├── air-agent/
│   ├── agents/             # investigation.py, rca.py, runbook.py, communication.py, postmortem.py
│   ├── adapters/           # logs.py, metrics.py, deployments.py, dependencies.py
│   ├── rag/                # retrieval.py, ingestion.py
│   ├── llm/                # ollama_client.py (ChatOllama wrapper + JSON retry fallback)
│   ├── routes/             # investigations.py, postmortems.py, knowledge.py
│   ├── schemas/            # Pydantic request/response + LLM output schemas
│   ├── callbacks.py
│   ├── db.py
│   ├── main.py
│   └── pyproject.toml
├── docker-compose.yml
└── specs/                  # ← you are here
```

## Key Design Decisions

- **Ollama over hosted LLM API** — keeps the project self-contained and runnable without API keys; accepts higher latency (8–20s investigation end-to-end)
- **Direct REST between services over Kafka** — simpler for MVP; Kafka-mediated messaging is deferred
- **pgvector for RAG** — no separate vector database; pgvector runs in the same PostgreSQL instance
- **Gradle** — project build system (see `build.gradle.kts` at repo root)

## Open Questions (to resolve before implementation)

1. Which Ollama chat model? (RCA/Postmortem need strongest reasoning; Communication is lower-stakes)
2. Which Ollama embedding model, and confirm vector dimension before writing the Flyway migration
3. Ollama GPU capacity — affects `OLLAMA_REQUEST_TIMEOUT_SECONDS` default

For full schema, API contracts, env variables, and detailed agent design see `example-spec/AIR-Tech-Stack.md`.

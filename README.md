# AIR — Agentic Incident Response

An AI-powered incident investigation and response platform for SRE engineers, incident commanders, and engineering leaders. AIR is also a reference implementation of **spec-driven development with AI coding agents** — every spec file in `specs/` is a prompt ready to hand to an agent.

---

## What AIR Does

1. **Ingests** operational alerts from log feeds, monitoring tools, APIs, and Slack, and **correlates** them into deduplicated alert groups
2. **Creates incidents** from correlated alert groups or directly from the UI
3. **Investigates** each incident using a pipeline of specialized AI agents (logs, metrics, deploy history, dependencies)
4. **Diagnoses** probable root causes — ranked hypotheses, each with a confidence score and cited evidence
5. **Recommends** remediation options, risk-classified, with the top option deep-linked to a runbook
6. **Keeps a human in the loop** — runbooks are executed manually; AIR never changes production state on its own
7. **Generates a Retrospective** on resolution — timeline, impact, root-cause analysis, and action items
8. **Enriches its own knowledge base** — approved retrospectives and runbooks are embedded for future investigations

The core metaphor is a **governed investigation**: every incident accumulates an evidence trail from alert to resolution, and every AI-generated conclusion is explainable and traceable back to a source.

---

## Architecture

Three services, two communication channels:

```
Browser ──HTTP──▶ air-web (React SPA, :5173)
                       │
                    /api proxy
                       │
                       ▼
               air-backend (Spring Boot, :8080)
                       │
               Internal REST API
                       │
                       ▼
               air-agent (FastAPI, :8000)
                       │
                  pgvector RAG
                       │
                       ▼
               PostgreSQL (:5432)
```

`air-web` talks only to `air-backend`. `air-backend` calls `air-agent` for AI work. `air-agent` returns findings via callbacks and never mutates incident state.

**Realtime:** Investigation progress streams to the browser via Server-Sent Events (SSE).

| Service | Stack |
|---------|-------|
| `air-web` | React 18, TypeScript, Vite, React Router v6, TanStack Query |
| `air-backend` | Java 21, Spring Boot 3.4.1, Spring Security 6, Spring Data JPA, Flyway, PostgreSQL |
| `air-agent` | Python 3.12+, FastAPI, LangChain, Ollama (self-hosted LLM), pgvector |

---

## What's Been Built

### Phase 1 — Project Scaffolding ✅

Three runnable services wired together with health checks.

- **`air-backend`**: Spring Boot with Gradle multi-project build, `GET /api/health` (checks DB + agent reachability), Flyway configured
- **`air-web`**: Vite + React + TypeScript, React Router shell with placeholder routes, TanStack Query provider, `/api` proxy to backend
- **`air-agent`**: FastAPI with Pydantic settings, `GET /health` endpoint
- **`docker-compose.yml`**: PostgreSQL (pgvector), Ollama, air-backend, air-agent with health-check dependencies
- **Flyway V1**: `users` table — UUID primary key, email (unique), BCrypt password hash, role check constraint

**Smoke test:** `GET http://localhost:8080/api/health` → `{"status":"ok","db":"connected","agent":"reachable"}`

---

### Phase 2 — Authentication ✅

JWT-based auth with role-based access control end to end.

**Backend:**
- `POST /api/auth/login` — validates email + BCrypt password + role match → issues HS256 JWT (1h expiry)
- `GET /api/auth/me` — returns user from `@AuthenticationPrincipal`
- `POST /api/auth/logout` — stateless 200
- `JwtAuthFilter` (`OncePerRequestFilter`) — validates Bearer token on every request, sets `ROLE_` prefixed authorities
- `SecurityConfig` — stateless sessions, CORS for `localhost:5173`, `@EnableMethodSecurity` for future `@PreAuthorize`
- `DataInitializer` — seeds `sre@air.dev` (SRE_ENGINEER) and `commander@air.dev` (INCIDENT_COMMANDER) with password `password`

**Frontend:**
- Login page — AmEx deep navy full-page, white card form, role selector, pre-filled demo credentials
- `AuthProvider` / `useAuth()` — token + user persisted to `localStorage`
- `ProtectedLayout` — wraps all authenticated routes with sidebar; redirects to `/login` on 401

**Demo credentials:**

| Email | Password | Role |
|-------|----------|------|
| `sre@air.dev` | `password` | SRE Engineer |
| `commander@air.dev` | `password` | Incident Commander |

---

### Phase 3 — Alert Ingestion and Correlation ✅

Alerts flow in, get normalized, and deduplicate into correlated alert groups.

**Flyway V2** — two new tables:

```sql
alert_groups  (id, dedup_key, service, first_seen, last_seen, occurrence_count, linked_incident_id)
alerts        (id, source, source_id, summary, service, metric, error_signature,
               severity_hint, dedup_key, alert_group_id, raw_payload, reported_at, created_at)
```

**Backend endpoints:**

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/alerts` | Ingest alert → normalize → compute dedup key → correlate into group → `201` |
| `GET` | `/api/alerts` | List alerts, filter by `source` / `service`, paginate with `limit` / `offset` |
| `GET` | `/api/alert-groups/:id` | Group detail with all member alerts |

**Correlation logic:**
- Dedup key = `service + ":" + metric + ":" + errorSignature`
- 5-minute window: new alert attaches to the most recent open group with the same dedup key, or starts a new group
- Concurrent ingestion protected by `@Lock(PESSIMISTIC_WRITE)` (`SELECT ... FOR UPDATE`) on the group lookup
- Idempotency: same `source + source_id` combination is a no-op — returns existing alert's correlation

**Rate limiting:**
- In-memory fixed-window counter per `source`
- Configurable via `RATE_LIMIT_ALERTS_PER_MINUTE` (default 60); returns `429` on breach

**Frontend — Alerts page (`/alerts`):**
- Filter bar: source dropdown + service text filter
- Table view with severity badge (colored dot + label), service chip, source, summary, time-ago
- Expandable rows: click any row to see group stats (occurrence count, first/last seen, dedup key) and all sibling alerts
- Empty state with ready-to-paste `curl` command for quick testing

**New shared component — `Layout.tsx`:**
- Dark navy sidebar (`#00175a`) with AIR branding
- Role-aware navigation: Incident Commander sees Integrations + Settings
- User name, role label, and Sign out button in the footer
- All protected routes now use `<ProtectedLayout>` → `<Outlet>` pattern

---

## Running Locally (No Docker Required)

**Prerequisites:** Java 21, Node.js 20+, Python 3.12+, PostgreSQL 17

### 1. Database

```bash
# Create the database and user (first time only)
psql -c "CREATE USER air WITH PASSWORD 'air';"
psql -c "CREATE DATABASE air OWNER air;"
```

### 2. Backend

```bash
# From repo root — Flyway migrations run automatically on startup
./gradlew :air-backend:bootRun
# Listening on http://localhost:8080
```

### 3. Agent

```bash
cd air-agent
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --reload --port 8000
# Listening on http://localhost:8000
```

### 4. Web

```bash
cd air-web
npm install
npm run dev
# Listening on http://localhost:5173
```

Open `http://localhost:5173` — you will be redirected to the login page.

### Verify everything is up

```bash
curl http://localhost:8080/api/health
# {"status":"ok","db":"connected","agent":"reachable"}
```

### Ingest a test alert

```bash
# Get a token
TOKEN=$(curl -s -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"sre@air.dev","password":"password","role":"SRE_ENGINEER"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")

# Ingest alert
curl -s -X POST http://localhost:8080/api/alerts \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"source":"ELF","summary":"DB connection pool exhausted","service":"checkout-service","severityHint":"P2","metric":"db.pool.size","errorSignature":"HikariPool-1"}' \
  | python3 -m json.tool
```

---

## Environment Variables

All have sensible local defaults. Override in production:

| Variable | Default | Description |
|----------|---------|-------------|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://localhost:5432/air` | PostgreSQL JDBC URL |
| `SPRING_DATASOURCE_USERNAME` | `air` | DB username |
| `SPRING_DATASOURCE_PASSWORD` | `air` | DB password |
| `JWT_SECRET` | `air-dev-jwt-secret-…` | HS256 signing key (min 32 bytes) |
| `JWT_EXPIRY_MINUTES` | `60` | Token lifetime |
| `AIR_AGENT_BASE_URL` | `http://localhost:8000` | air-agent base URL |
| `CORRELATION_WINDOW_MINUTES` | `5` | Alert correlation window |
| `RATE_LIMIT_ALERTS_PER_MINUTE` | `60` | Max alerts per source per minute |

---

## Project Structure

```
air/
├── specs/
│   ├── mission.md          # What AIR is, why it exists, core principles
│   ├── tech-stack.md       # Architecture, service breakdown, design decisions
│   └── roadmap.md          # 12 feature-sized phases with definitions of done
├── air-web/
│   └── src/
│       ├── components/
│       │   └── Layout.tsx          # Sidebar navigation shell
│       ├── lib/
│       │   ├── api.ts              # Typed fetch client with 401 handling
│       │   └── auth.tsx            # AuthProvider + useAuth hook
│       └── pages/
│           ├── Login.tsx           # Auth page
│           └── Alerts.tsx          # Alert ingestion + correlated groups
├── air-backend/
│   └── src/main/
│       ├── java/com/amex/air/
│       │   ├── controller/         # HealthController, AuthController, AlertController
│       │   ├── domain/             # User, Alert, AlertGroup (JPA entities)
│       │   ├── dto/                # Request/response records
│       │   ├── repository/         # JPA repos (AlertGroupRepository has PESSIMISTIC_WRITE lock)
│       │   ├── security/           # JwtService, JwtAuthFilter, SecurityConfig
│       │   └── service/            # AlertService (correlation + rate limiting)
│       └── resources/
│           ├── application.yml
│           └── db/migration/
│               ├── V1__create_users.sql
│               └── V2__create_alerts.sql
└── air-agent/
    ├── main.py             # FastAPI app
    └── config.py           # Pydantic settings
```

---

## Roadmap

| Phase | Title | Status |
|-------|-------|--------|
| 1 | Project Scaffolding | ✅ Done |
| 2 | Authentication | ✅ Done |
| 3 | Alert Ingestion and Correlation | ✅ Done |
| 4 | Incident Creation | Pending |
| 5 | Investigation Agent and SSE | Pending |
| 6 | RCA Agent | Pending |
| 7 | Runbook Agent and Knowledge Base | Pending |
| 8 | Communication Agent and Slack View | Pending |
| 9 | Postmortem Agent and Retrospective | Pending |
| 10 | Dashboard and Analytics | Pending |
| 11 | Integrations and Settings | Pending |
| 12 | Hardening and End-to-End Tests | Pending |

See `specs/roadmap.md` for the full definition of done for each phase.

---

## Design Principles

1. **Evidence first.** Every AI-generated conclusion cites its sources. No bare assertions.
2. **Human in the loop.** AIR proposes; engineers decide and act.
3. **Explainability over magic.** Confidence scores, cited evidence, and `INSUFFICIENT_EVIDENCE` states are as important as the answers themselves.
4. **Governed knowledge base.** Only human-approved content enters the knowledge base — unapproved AI output never feeds back into itself.

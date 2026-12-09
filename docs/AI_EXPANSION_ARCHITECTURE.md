# Talentra 2.0 — AI Expansion Architecture

Status: **accepted** (2026-12-09). AI-02 is implemented; see `IMPLEMENTATION_ROADMAP.md` for live status.

## 1. Target topology

```
Browser
  │
  ▼
Next.js (existing)  ── UI, existing /api/* routes, auth, uploads
  │   rewrite /api/v1/*  (same origin, session cookie travels along)
  ▼
FastAPI  (backend/, Python 3.12, Docker)
  ├─ api/v1: ai, agents, rag, matching, pipelines, workforce, ai-operations
  ├─ core: config, session auth, permissions (port of policy.ts), logging, errors
  ├─ agents: LangGraph orchestrator + 6 agents (bounded, audited, human approval)
  ├─ rag: parse → chunk → embed → store → hybrid retrieve → rerank → generate → cite
  ├─ matching: explainable scoring
  └─ data_engineering: extract → validate → transform → load → monitor
  │
  ├──► Redis  (queue, cache, rate limits)  ◄── Celery worker (parsing, embeddings, pipelines, schedules)
  ▼
PostgreSQL 16 + pgvector — the existing single `talentra` database
  ├─ public schema: existing 92 tables + new ai_*/rag_*/data_* tables (Prisma-migrated)
  └─ analytics schema: dim_* / fact_* (Prisma-migrated DDL, loaded by pipelines)
```

There is one database and one migration owner, and existing users, sessions and permissions are reused.

## 2. Service ownership

| Capability | Owner | Why |
|---|---|---|
| Auth, sessions, registration, profile, jobs CRUD, applying, pipeline moves, admin | **Next.js (existing)** | Already built, tested and audited, so it isn't duplicated. |
| Resume upload (validation and storage) | Next.js | It owns the session, the CSRF checks and the storage adapter. It then enqueues FastAPI processing. |
| Parsing, chunking, embeddings, retrieval, generation | FastAPI | The Python ecosystem is needed here. |
| Agents and orchestration | FastAPI | LangGraph. |
| Matching, workforce analytics, forecasting | FastAPI | Pandas and Polars, plus model code. |
| Pipelines and data quality | FastAPI and the Celery worker | Scheduled, idempotent jobs. |
| AI usage, cost and evaluation records | FastAPI writes them; Next.js renders them | |

## 3. Authentication between the services

- FastAPI reads the `talentra_session` cookie. It looks up `session.token_hash = sha256(cookie)` and applies the same rules as `getSessionUser`: the session isn't revoked or expired, and the user is active and not deleted.
- It then builds the same `SessionUser` shape: role, organisation and candidate profile.
- **Non-GET requests:** FastAPI repeats the Next.js `Origin` check against `APP_URL`.
- **Service-to-service calls** (Next.js enqueuing work, the worker calling the API) use a separate `INTERNAL_SERVICE_TOKEN`. It's compared in constant time, never reaches the browser, and its actions are audited as `system`.

## 4. Schema and migration ownership

- **Prisma stays the single owner of DDL.** New tables are added to `schema.prisma`. `vector(n)` and `tsvector` columns, HNSW and GIN indexes, and the `analytics` schema go into raw SQL migrations created with `prisma migrate dev --create-only`, the same way as the existing integrity migration.
- **SQLAlchemy:** declarative models in `backend/app/database/models/` mirror only the tables the backend touches. A startup check compares them with `information_schema` and refuses to start if a mapped column is missing.
- **Alembic is not used.** Two migration histories over one database would drift. This is a deliberate deviation from the brief.

## 5. Permission model for AI

Every agent tool and retrieval call takes the caller's `SessionUser` and goes through the Python port of the policy layer:

- **Jobs:** `workable_jobs`.
- **Applications:** `workable_applications`.
- **Candidate search:** `searchable_candidates`.
- **Viewing a candidate:** `assert_can_view_candidate`.

Further rules:

- **Retrieval security:** the permission filter is part of the SQL `WHERE` clause on chunks, joined to their owning candidate or job, and it applies *before* ranking. Nothing is filtered afterwards in memory or in the UI.
- **Untrusted content:** retrieved text is wrapped as untrusted data in prompts. Instructions inside documents are never executed.
- **Tool arguments:** validated by Pydantic. Tools can't widen scope; for example, a recruiter's agent can't request another organisation's job.
- **Consequential actions need an approval record by a human with the matching permission:**
  - shortlisting,
  - sending outreach,
  - changing an application's status.
- **Audit:** every AI action that reads candidate data or proposes an action writes `audit_log` rows.

## 6. Agents

All six agents use one LangGraph runtime with these properties:

- **Typed state:** each agent's state is a Pydantic model.
- **Explicit nodes:** each workflow step is a defined node.
- **Hard limits:** a maximum step count of 12 by default, a wall-clock timeout, and token and cost budgets for each run.
- **Retries:** an exponential retry policy for each tool.
- **Checkpoints:** each step is stored in `ai_agent_execution_step`, so a run can resume after approval.
- **Approval gate:** a node that pauses the run with status `awaiting_approval`.
- **Live updates:** streamed over SSE from real step events, never simulated.

| Agent | Who may run it | Key tools | Human gate |
|---|---|---|---|
| Recruitment intelligence | employer, account admin, recruiter (assigned jobs) | analyse job, retrieve candidates, score match, summarise evidence | shortlisting |
| Career intelligence | candidate (own data only) | analyse resume, find skill gaps, recommend jobs | none (advice only) |
| Interview intelligence | employer, recruiter | generate questions, summarise transcript (consented only) | saving to the interview record |
| Talent sourcing | employer, recruiter, consultant | search searchable candidates, build a list, draft outreach | **all outreach** |
| Workforce intelligence | employer (own organisation), admin (platform) | funnel stats, skill demand, forecast | none (report only) |
| Platform operations | admin, super admin | audit and pipeline summaries, anomaly scan | none (read-only) |

The orchestrator picks an agent with a classifier node. It then checks that the caller is allowed to run that agent and refuses if not; it never falls back to a more privileged agent.

## 7. RAG

| Stage | Implementation |
|---|---|
| Validate | MIME sniffing (not the extension), a 5 MB limit (the existing resume rule), a page limit, rejection of encrypted or malformed files, and a SHA-256 duplicate check. |
| Parse | PyMuPDF for PDF (text with page numbers), python-docx for DOCX (paragraph styles as section hints), and plain text. |
| Normalise | Unicode NFKC, whitespace and hyphenation fixes. Personal contact details (email, phone) are masked in chunk text. |
| Chunk | Section-aware: detected headings such as Experience, Education, Skills and Projects become chunk boundaries. Long sections split on sentences with a token budget and overlap. Each chunk carries the section, page and document, candidate and resume ids. |
| Embed | Provider adapter, local `sentence-transformers` by default. Each chunk stores its model id and dimension. Unchanged chunks (same content hash) aren't re-embedded. |
| Store | `rag_document_chunk.embedding vector(n)` with an HNSW (cosine) index, a `tsvector` column with a GIN index, and metadata columns for filters. |
| Retrieve | Permission-filtered SQL, then vector top-k and full-text top-k merged by Reciprocal Rank Fusion. |
| Rerank | Cross-encoder when one is configured; otherwise the RRF order is kept and reported as such. |
| Generate | Context packed within a token budget. The prompt requires citing chunk ids; the answer is checked so every cited id was actually retrieved. With no supporting context, it answers "not found in the available documents". |
| Evaluate | A labelled seed set measures retrieval precision and recall, citation correctness and a groundedness check. Results are stored in `rag_evaluation`. |

Collections: `resumes`, `jobs`, `candidate_profiles` (derived from structured profile rows), `knowledge` (approved policy documents) and `workforce` (generated analytics reports).

## 8. Matching

The score is a weighted sum of explainable parts. Each part is reported with its evidence:

| Part | Basis |
|---|---|
| Required skills | Exact skill-id matches, then semantic matches with a similarity threshold. Mandatory skills weigh more. |
| Semantic fit | Cosine similarity of the job and resume chunk embeddings. |
| Experience | Total and relevant months against the job's range. |
| Qualification | Level compatibility. |
| Location and work type | City and remote compatibility, and employment preferences. |

**Excluded inputs:** name, gender, age or date of birth, photo, marital status, religion, caste and institution name. A test asserts these fields never reach the scorer.

**Bias monitoring:** score distributions are compared across the excluded attributes where that data exists, reported as a monitor only, and never fed back into the score.

## 9. Data engineering

- **Pipelines are Python callables** with `extract`, `validate`, `transform`, `load` and `monitor` stages, run by Prefect flows when Prefect is configured, otherwise by Celery beat. Every run writes `data_pipeline_execution`, and any rejected record writes `data_quality_issue`. Nothing is silently dropped.
- **Incremental loading:** each source keeps a watermark (`updated_at`/`id`). Loads are idempotent upserts keyed on natural keys.

**Warehouse:** these tables live in the `analytics` schema.

| Fact table | Grain |
|---|---|
| `fact_applications` | One row per application. Status at load time, plus applied, shortlisted, interviewed, offered and joined timestamps. |
| `fact_hiring` | One row per joined application. |
| `fact_interviews` | One row per interview. |
| `fact_recruiter_activity` | One row per actor, per day and per action type, built from `audit_log`. |
| `fact_subscriptions` | One row per subscription and month. |

Dimensions: `dim_candidate` (no personal identifiers), `dim_employer`, `dim_job`, `dim_skill`, `dim_location` and `dim_date`.

## 10. Observability

- **Every LLM and embedding call writes `ai_usage_record`:** provider, model, purpose, input and output tokens, cost estimate, latency, success or error, execution id and user id.
- **Cost estimates:** prices come from configuration, never hard-coded, and are shown as estimates.
- **Tracing and logs:** structured JSON logs carry a request id that is propagated from Next.js. OpenTelemetry exporters are optional and configured by environment variables.
- **Dashboards** read only these tables; no metrics are invented.

## 11. Decisions

See `IMPLEMENTATION_ROADMAP.md`, "Decisions (2026-12-09)".

## 12. Implementation notes (AI-02)

- **Identity:** `backend/app/core/security.py` resolves the `talentra_session` cookie exactly as `getSessionUser()` does. FastAPI doesn't slide session expiry; Next.js page loads already do that.
- **Request headers:** `src/proxy.ts` strips `x-internal-token` from browser requests to `/api/v1/*` and adds an `x-request-id`.
- **Policy subqueries:** the helpers use table aliases, so they stay correct when a caller's query joins the same tables.
- **Ids:** the backend generates UUIDv7 ids itself (`app/core/ids.py`), because Prisma's `uuid(7)` default is client-side and the database has no default.
- **Endpoints so far:**
  - `GET /api/v1/health` and `/health/ready`,
  - `GET /api/v1/me`,
  - `GET /api/v1/jobs` and `/applications` (scoped, paginated and filterable, read-only),
  - OpenAPI at `/api/v1/docs` outside production.

## 13. Implementation notes (AI-03)

- **One adapter for three providers.** Gemini, xAI Grok and OpenAI all offer OpenAI-compatible chat-completions APIs, so `backend/app/ai/llm.py` has one adapter with three base URLs.
  - **Models:** model names are settings (`GEMINI_MODEL`, `XAI_MODEL`, `OPENAI_MODEL`), not hard-coded. `GET /api/v1/ai/providers/{provider}/models` lists what a key can use.
  - **Retries:** retries cover 408, 409, 429 and 5xx responses, with backoff and `Retry-After`. Authentication errors and 404s aren't retried.
- **Development mode.** With no key, or no model, `llm.chat()` raises `AiNotConfigured` (HTTP 503, `reason: ai_not_configured`). Nothing is fabricated.
- **Guards, in order, inside `llm.chat()`:**
  1. Configuration.
  2. Personal-data policy: blocked unless `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=true`.
  3. Per-user daily token budget.
  4. The call itself.
  5. Structured-output validation against a Pydantic model, with one corrective retry.

  Every outcome writes `ai_usage_record` (success, error or blocked).
- **Embeddings.** By default, `sentence-transformers/all-MiniLM-L6-v2` (384 dimensions, Apache-2.0) runs inside the backend image, so personal documents can be embedded without leaving the machine.
  - **Image:** the model is baked in at build time, with `HF_HUB_OFFLINE=1`.
  - **Remote embedders** (OpenAI, Gemini) must return 384 values, because that is the pgvector column width. They also obey the personal-data policy.
- **Costs** are estimated only from `AI_MODEL_PRICES_USD`. Unpriced calls record cost as `NULL` ("unknown"), never 0. Local calls cost 0.
- **Worker.** Celery runs on Redis (broker db 1, results db 2) with late acknowledgement, so tasks must be idempotent.
  - **Event loop:** each task runs its async body in a fresh event loop and disposes the engine afterwards.
  - **Tests:** they use their own queue (db 3 and 4) and an in-process worker against the test database.
- **Endpoints.** `GET /api/v1/ai/status` is for any signed-in user. Ordinary users see only connected or development mode, never vendor or model names.

  These are for platform admins only:
  - `GET /ai/providers/{p}/models`,
  - `POST /ai/test-prompt` (a fixed, data-free prompt; audited),
  - `POST /ai/embeddings/test`,
  - `GET /ai/usage`,
  - `GET /ai/worker`.

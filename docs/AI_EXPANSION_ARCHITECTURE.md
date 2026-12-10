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

## 14. Implementation notes (AI-04)

**Tables** (migration `20261209140000_document_intelligence`):

- `rag_collection` holds five fixed collections: resumes, jobs, candidate_profiles, knowledge and workforce.
- `rag_document` has one row per processed source, with owner columns for permission filtering, status, error code and message, and derived metadata (sections, matched skills, injection warnings). It never stores raw text.
- `rag_chunk` holds passages with `vector(384)` embeddings (HNSW, cosine) and a generated `tsvector` (GIN) for hybrid search. `candidate_profile_id` is copied onto each chunk so retrieval can filter without a join.
- `rag_ingestion_job` has one row per processing attempt, with per-stage timings.

**Changes from the plan:**

- **No separate document-version table.** The `resume` table already versions uploads, so each resume version gets its own `rag_document`. A second version table would have duplicated it.
- **Upload is in FastAPI, not Next.js** (gap B1 planned Next.js). One service now owns the file write, the database rows and the hand-off to the worker, so there is a single place to validate files. Next.js reaches it through the existing `/api/v1` rewrite. Files are stored in `storage/uploads`, the same folder as `UPLOAD_DIR`. It is mounted read-write into the backend and read-only into the worker.

**Pipeline:**

1. Validate: the file type is decided from its bytes, not its name; macros, more than 20 pages and files over 5 MB are refused.
2. Read the file and check its SHA-256.
3. Parse with PyMuPDF (PDF) or python-docx (Word).
4. Normalise: NFKC, remove invisible and bidirectional control characters, join hyphenated line breaks.
5. Mask email addresses and phone numbers.
6. Chunk by section: chunks never cross a heading, aim for 220 tokens (320 at most) and overlap by one sentence.
7. Match skills against the platform's `skill` catalogue.
8. Flag injection-like text.
9. Embed locally.
10. Replace the document's chunks in one transaction.

An unchanged document is skipped. Rejected files fail with a stable code and a plain message, and are not retried. Unexpected errors retry up to 3 times with backoff.

**Who sees what:**

- **Candidates** see their own passages and skills. Adding found skills to their profile is always their own action.
- **Administrators** see processing facts only: no text and no file names.
- **Recruiters** get resume content only through permission-aware retrieval (AI-05).

**Removing a resume** deletes its passages and vectors. The `resume` row is soft-deleted and the file kept, because applications already submitted reference it.

**Migration drift:** `prisma migrate diff` reports dropping the HNSW and GIN indexes and the generated `search_vector` default, because Prisma cannot express them. Remove those lines when generating future migrations, as is already done for the trigram indexes.

**Personal data:** resume text is embedded by the local model only. The pipeline marks it as personal data, so a remote embedding provider is refused unless `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=true`. The Resumes page tells candidates their resume is not sent to outside AI services; that statement stays true only while the flag is `false`.

**Not yet done:**

- Scanned (image-only) PDFs need OCR; for now they fail with a message asking for a text-based file.
- ~~Job descriptions and profile documents are not ingested yet.~~ Done in AI-05 (§15).
- ~~The worker loads the embedding model on its first job.~~ Since AI-05 both services load the local models at start-up (§15).

## 15. Implementation notes (AI-05)

**Migration** `20261209160000_rag_retrieval`: `rag_chunk.job_requirement_id` (indexed); partial unique indexes so each profile and each job has at most one indexed document; and the `rag_evaluation` table.

**What is indexed:**

- **Candidate profiles** (`app/rag/sources.py`): headline, experience, city, open-to-work, summary, work history, education (qualification, field and year), projects, certifications and skills. **Never indexed:** name, email, phone, date of birth, gender, salary and institution name. Institution is left out so ranking cannot reward institution prestige (risk D2).
- **Jobs:** title, employment and work type, city, experience range, required and preferred skills, description and responsibilities.
- **Sync:** a Celery beat task, `talentra.rag.sync_index`, runs every `RAG_SYNC_INTERVAL_SECONDS` (default 120). It picks up profiles and jobs whose rows, or child rows, changed since they were last indexed, and removes documents for deleted jobs. A source whose text fingerprint and embedding model are unchanged is skipped.

**Retrieval** (`app/rag/retrieval.py`):

1. **Permission filter in SQL.** It is part of both queries, so nothing the viewer may not see is ranked, counted or returned:
   - **Resumes:** the owner, admins, and anyone who may work an application that the resume was attached to.
   - **Profiles:** `viewable_candidates`, meaning own, searchable, or applicants the viewer may work.
   - **Jobs:** public (published, not expired, active organisation) or workable.
   - **Knowledge and workforce:** admins only.
2. **Vector search:** top 40 by cosine distance, with HNSW iterative scan so filters don't starve results.
3. **Keyword search:** top 40 with `ts_rank_cd`. Query words are OR-ed; requiring every word missed good matches.
4. **Fusion:** Reciprocal Rank Fusion (k=60).
5. **Rerank:** the local cross-encoder `ms-marco-MiniLM-L6` reranks the top 30, then the top k are returned.

**Answers** (`app/rag/answer.py`):

- Passages are packed within about 1,800 tokens and wrapped in escaped `<source id="S#">` tags. The prompt says sources are untrusted data.
- The model must return `found`, `answer` and `citations`. An answer that cites a label that was not supplied, or cites nothing, is withheld as `ungrounded`.
- With no passages, the answer is "not found", and no model is called.
- Candidate passages count as personal data, so they are not sent to an outside provider unless `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=true`. The answer is `personal_data_blocked`, and the sources are still returned.
- With no model connected, the answer is `development_mode` with sources.

**API** (`/api/v1/rag`):

- `POST /search` and `POST /answer` are open to any signed-in user; results are filtered per user.
- When other people's candidate data is returned, an audit row records counts only, never the query.
- Model names are shown to administrators only.
- Admin only: `GET /index`, `POST /index/sync`, `POST /evaluations` and `GET /evaluations[/{id}]`.

**Evaluation** (`app/rag/evaluation.py`, dataset `app/rag/eval/dataset_v1.json`):

- The dataset is 14 fictional documents and 16 labelled queries.
- Each run loads them into the knowledge collection inside a transaction and scores four modes: recall, precision, R-precision, hit rate, MRR and nDCG.
- Answer checks run only when a model is connected.
- The transaction is rolled back, so no corpus is left behind.
- A run that stays `running` for 30 minutes (its worker stopped) is marked failed.

**Policy fix found while testing:** the "applicants to my jobs are visible" exception in both `policy.ts` and `permissions.py` used *any* application to a workable job. That let a consultancy open the profile of a candidate who applied to the employer directly, contrary to `workableApplicationsWhere`. Both now use workable applications (`viewableCandidatesWhere` / `viewable_candidates`), and the parity test compares the new rule for every seeded role.

**Start-up warm-up:** the backend and each worker process load the embedding model and the reranker in the background at start-up (about 17 s), so the first search no longer waits for them.

**Not yet done:**

- No live-model answers have been verified, because no keys are set.
- There is no search screen; AI-06 agents will consume retrieval.
- The knowledge and workforce collections are still empty. AI-09 builds workforce reports on the page, but does not yet index them into the `workforce` collection.

## 16. Implementation notes (AI-06)

**Migration** `20261209180000_candidate_match`: one row per job and candidate with the score (0–100, checked), each part's explanation (`components`), the scorer version and a hash of the inputs.

**Parts and weights** (`app/matching/scorer.py`, version `match-v1`):

| Part | Weight | Rule |
|---|---|---|
| Skills | 40% | Required skills weigh 2, preferred 1. Credit: on the profile 1.0, found in the resume attached to the application 0.75, a closely related skill 0.5, missing 0. |
| Overall fit | 25% | Mean cosine similarity of the candidate's 3 closest passages (profile and attached resume) to the job's mean vector, mapped from 0.30–0.65 onto 0–1. |
| Experience | 20% | 70% total experience against the range (below: proportional; above 1.5× the maximum: 0.8), 30% months in roles whose title shares a word with the job title. |
| Qualification | 10% | The candidate's highest level against the lowest accepted level: meets 1.0, one level below 0.5, else 0. |
| Location | 5% | Remote or no city 1.0, same city 1.0, same state 0.6, elsewhere 0.2. |

- A part the job does not use (no skills, no range, no qualification) is left out and the other weights are rescaled; the explanation shows each part's real share.
- A fact the candidate has not stated (city, qualification) counts as neutral (0.5), never as a failure.

**Calibration, with evidence:**

- **Overall fit range:** taken from the labelled AI-05 evaluation set. Known job–resume matches scored 0.44–0.76; other pairs a median of 0.29 (90th percentile 0.38).
- **Related skills:** need a skill-name similarity of at least 0.60. Name similarity is noisy across the catalogue (Digital Marketing ~ Sales 0.55 scores above PostgreSQL ~ SQL 0.51), so only very close pairs, such as JavaScript ~ Node.js (0.62), earn credit.
- **Seed data cannot validate ranking:** seeded applications are random; applicants share no more skills with their job than with a random job. Useful ranking quality needs labelled, consented hiring outcomes.

**Fairness:**

- The scorer only sees `JobFacts` and `CandidateFacts`. They have no field for name, gender, age or date of birth, photo, marital status, religion, caste or institution.
- `app/matching/facts.py` is the only loader and selects named columns. Tests capture its SQL and change protected fields to prove they have no effect.

**Bias monitor** (`GET /api/v1/match/monitor`, platform admins):

- Score distributions by gender and age band, where candidates provided them.
- Groups under 5 are suppressed.
- A group whose share of scores of 60 or more is under 0.8 of the best group's is flagged for review.
- It never feeds the score. On seed data it reports `insufficient_data`.

**Freshness:**

- A Celery beat task, `talentra.match.sync`, runs every `MATCH_SYNC_INTERVAL_SECONDS` (default 180).
- It re-scores jobs whose applicants' inputs changed: new application, profile or child rows, re-indexed passages, a job edit or a new scorer version.
- Unchanged inputs (same hash) are not rewritten.
- `POST /match/jobs/{id}/refresh` queues one job now.

**Who sees scores:**

- The same people who may work the application (`workable_applications`), so assignments, consultancy sourcing and blocks all apply.
- Candidates do not see scores.
- Passage text in explanations is read at request time after the permission check; stored matches hold no candidate text.
- Viewing an explanation (`match.view`) and listing suggestions (`match.suggestions`) are audited with counts only.

**Suggestions** (`GET /match/jobs/{id}/suggestions`, needs `candidate:search`):

- Open-to-work, searchable candidates who have not applied, picked by vector similarity inside the permission-filtered SQL, then scored.
- Not stored. Names are not returned.

**UI:**

- Pipeline cards show the score, with a "Sort by match" toggle.
- The score opens an explanation drawer with each part, its share, skill evidence, the closest passages and similar roles.
- "Suggested candidates" opens a drawer for users who may search candidates.
- Every view says scores are advisory.

**Not yet done:**

- No validation against real hiring outcomes.
- No candidate-facing score view. The AI-07 career agent shows candidates their matches to open jobs.
- No relocation or work-type preferences: the schema has none, so location uses city and state only.

## 17. Implementation notes (AI-07)

**Migration** `20261209200000_ai_agents`:

- `ai_agent_execution`: one run, holding its status, input, checkpointed state, report and token counts.
- `ai_agent_execution_step`: one row per finished step, numbered from 1.
- `ai_tool_execution`: each tool call, with ids and options as arguments, the attempt count and the outcome.
- `ai_approval`: what a person was asked to approve, the decision, who made it and when, and the result.
- `interview.preparation`: a saved interview kit.

A check constraint makes every decided approval record who decided and when.

**Runtime** (`app/agents/runtime.py`):

- Each agent is a LangGraph `StateGraph` with a typed Pydantic state and named nodes in a fixed order.
- Checkpoints are stored in `ai_agent_execution.state`, which Prisma owns. LangGraph's own Postgres checkpointer is not used, because it would create tables outside the schema.
- Each finished node is written in its own transaction, so the live stream can show it straight away.
- Limits for every run (settings): at most 12 steps (`AGENT_MAX_STEPS`), 120 seconds (`AGENT_TIMEOUT_SECONDS`) and 20,000 model tokens (`AGENT_MAX_TOKENS`).
- Tools retry transient errors with exponential backoff. Permission refusals and bad input are never retried.
- Model calls go through the AI-03 client with every guard in place. When no model is connected, personal data is blocked, or the budget is spent, the agent uses wording from a template and says so in the report.

**Orchestrator** (`app/agents/service.py`):

- An explicit agent choice wins.
- Otherwise the request text is classified by the model when one is connected and policy allows. The text is the user's own and may name people, so it counts as personal data, and with `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=false` the keyword rules decide instead.
- Unclear requests are refused rather than guessed.
- The chosen agent is then permission-checked. A refusal is stored as a `refused` run and audited as `denied`; the request never falls back to another, more privileged agent.
- Runs execute in the worker (`talentra.agents.run`). Before each run and each resume, the principal is rebuilt from the database (`load_user_principal`), so a suspension or role change since queuing stops the run.

**The six agents:**

| Agent | Who | Steps | Human gate |
|---|---|---|---|
| Recruitment | `application:manage` (jobs they work) | Job check, refresh match scores, rank applicants, evidence, propose a shortlist | Shortlist |
| Career | Candidates (own data) | Own profile, open jobs near the profile scored with the AI-06 scorer, skill gaps, next steps | None |
| Interview | `interview:manage` | Application check, questions from the job (non-personal, so the model may write them), summary of structured feedback | Save the kit to the scheduled interview |
| Sourcing | `candidate:search` | Job check, searchable open-to-work non-applicants (AI-06 suggestions), outreach draft from job details only | Queue outreach |
| Workforce | Employers and account admins (own organisation), platform admins (platform) | Funnel, skill demand against supply, whether there is enough history to forecast | None |
| Platform operations | Platform admins | Audit, failed sign-ins, indexing, match backlog and AI usage over 24 hours and 7 days, with anomaly rules | None, read-only |

Every agent returns the same report shape: metrics, tables, lists and text, plus notes and `generatedBy`, which is `data`, `model` or `template`. The UI renders it without agent-specific code.

**Approvals:**

- A run that needs approval is checkpointed as `awaiting_approval`. Only the person who started it, or a platform admin, with the approval's permission, may decide.
- Outreach and interview kits are carried out in the backend, after scope is checked again for the approver. A candidate who has since blocked the organisation or changed visibility is dropped.
- A shortlist is carried out by the approver's browser through the existing status endpoint, so there is one implementation of the state machine, history, notifications and audit. The backend then checks each application's actual status and records what moved.
- After a decision the run resumes from its checkpoint and records the outcome.
- Approvals expire after `AGENT_APPROVAL_TTL_HOURS` (72), and the run is closed. A crashed worker's runs are failed as `interrupted`.
- Approved outreach becomes an `outreach_batch` with status `queued`, recipients `pending` and 0 credits. Delivery is not built, so nothing is sent [CONFIRM: outreach delivery channel and credit pricing].

**API** (`/api/v1/agents`):

- `GET /agents`: the agents your role may run, and whether a model is connected. Vendor and model names are not shown.
- `POST /executions`: start a run.
- `GET /executions` and `GET /executions/{id}`: your runs, with steps, tool calls and approvals.
- `GET /executions/{id}/events`: server-sent events, polled from the steps table every 0.5 s, with resume support through `Last-Event-ID`.
- `POST /executions/{id}/cancel`.
- `GET /approvals`, `POST /approvals/{id}/decision` and `POST /approvals/{id}/complete`.

**Streaming through Next.js:** the `/api/v1` rewrite compresses responses, which buffered the whole stream until the run ended. Event streams now carry `Cache-Control: no-store, no-transform`, so the proxy passes them through as they arrive; a test checks the header. Measured through `localhost:3000`, steps arrived at 250, 800 and 1,279 ms rather than all at once.

**UI:** AI Intelligence (`/app/intelligence`) has:

- the agent list for your role;
- a form for each agent, with job and application pickers limited to records you may work;
- "Let Talentra choose" routing;
- the live step list;
- the approval panel, with outreach preview, shortlist names and scores, and expiry;
- the report and recent runs.

**Not yet done:**

- `ai_conversation` and `ai_message` (gap B3): agents run as single requests, with no chat history.
- Outreach delivery and credits.
- Forecasting: built in AI-09 (§19). The workforce agent now reports the warehouse forecast, or the reason there is none.
- Long first runs: the first sourcing run after a worker restart took 26 s, mostly embedding skill names on the CPU.

## 18. Implementation notes (AI-08)

**Code:** `backend/app/data_engineering/` holds `framework.py` (the run loop), `pipelines.py` (the 11 pipelines) and `service.py` (scheduling, history, reviews). The API is `/api/v1/pipelines`; the page is `/app/admin/pipelines`. Both need `analytics:platform`, because the warehouse spans every organisation.

**Schema:** migration `20261210090000_data_pipelines` adds the four records tables (gap B4) and creates the `analytics` schema in raw SQL. Prisma does not model `analytics`, so `migrate diff` stays clean. The warehouse has no foreign keys, so any pipeline can be re-run on its own.

**Run loop** (`extract → validate → transform → load → monitor`):
- **Extract** reads named columns only. No name, contact detail, gender, date of birth, institution, salary or free text reaches the warehouse; candidates appear by profile id with an experience band, the highest qualification level and skill ids. A test asserts these columns are absent.
- **Validate** applies each pipeline's rules. An `error` rejects the record: it is not loaded, and an older copy is removed. A `warning` loads it and flags it. Each becomes a `data_quality_issue`, at most one open per rule and record (partial unique index). A record that passes on a later check has its issue resolved automatically.
- **Load** is one transaction: idempotent upserts on natural keys, removal of rows whose source is gone, issues and the watermark.
- **Monitor** records per-stage timings and the target's row count on the execution.
- Every run, including failures, writes `data_pipeline_execution`. A failure records only the error type, never the message, and loads nothing.
- One run per pipeline at a time (Postgres advisory lock); an overlapping run is skipped, not queued. A run still `running` after an hour is closed as failed ("interrupted").

**Watermarks:** each pipeline reads rows changed after its watermark. The watermark is never moved past "extract start minus 5 minutes", so a row stamped just before a read but committed after it is read next time; older rows are not read again. Change detection includes child rows where they carry timestamps (status history for applications, feedback for interviews, skills and education for candidates). `job_requirement_skill` has no timestamp, so job skill edits are picked up when the job is saved or by the daily full refresh.

**Schedule:** Celery beat calls `talentra.pipelines.run_due` every 5 minutes (`PIPELINE_CHECK_INTERVAL_SECONDS`). It runs each enabled pipeline whose interval (`schedule_seconds`, default 900) has passed, in dependency order, with a full refresh once a day. Prefect was not added: beat already runs the other schedules, and this needs no extra service. [CONFIRM: whether Prefect is still wanted]

**Rules:**

| Pipeline | Errors (rejected) | Warnings (flagged) |
|---|---|---|
| Jobs | minimum experience above maximum | salary range inverted; published without a date; published without skills |
| Candidates | experience negative or over 50 years; completion outside 0 to 100 | — |
| Applications | applied in the future | stage missing from history; stage before application; joined before offer; joined without offer |
| Hires | joined before applied | no joining move (status date used) |
| Interviews | length outside 1 to 480 minutes; rating outside 1 to 5 | dated before application; completed without feedback |
| Subscriptions | period ends before it starts | cancelled without a date |

**Review:** an administrator can mark an open issue resolved or ignored, with a note; both are audited. Ignoring an error does not load the record; only a passing check does.

**Not built:**
- Prefect (see above).
- Use of the warehouse: AI-09 (workforce intelligence, §19) is its first reader.
- `fact_recruiter_activity` counts audited actions only, because there is no other activity log; actions that are not audited are not counted.

## 19. Implementation notes (AI-09)

Workforce intelligence reads only the `analytics` warehouse loaded in AI-08. It writes nothing and makes no decision about any person.

**Where it lives.** `backend/app/workforce/analysis.py` holds the statistics (pure functions). `backend/app/workforce/service.py` holds the warehouse queries and the scope rule. `backend/app/api/v1/workforce.py` exposes `GET /api/v1/workforce/insights`, `/recruitment-trends`, `/skill-demand` and `/forecast`. The page is `/app/workforce`.

**Who sees what.**

| User | Scope |
|---|---|
| Platform admins (`analytics:platform`) | The whole platform, or one organisation through `organisationId`. Also see the per-organisation table. |
| Employers and account admins (`analytics:organisation` and `job:manage_org`) | Their own organisation only. Asking for another organisation returns 403. |
| Everyone else | 403. |

The page and the API apply the same rule. Every figure is an aggregate. The service SQL selects no personal columns, and a test checks this.

**Observed and estimated are kept apart.** The API returns them under separate keys (`observed`, `estimates`, `forecast`), and the page labels estimates as such.

- **Funnel.** An application counts at every stage it reached. A step's conversion leaves out applications still waiting at the earlier stage, so recent intake does not look like a bottleneck. Each rate has a 95% Wilson interval, which is hidden below 30 applications. The lowest step is called *clearly lowest* only when its interval sits entirely below the others'.
- **Chance of joining from each stage (estimate).** This uses resolved applications only (joined, rejected, withdrawn, offer declined), with at least 30 per stage. It is a planning figure for a stage and is never applied to an individual candidate.
- **Skill demand.**
  - Open jobs and positions per skill are compared with open-to-work candidates whose profiles employers can see.
  - *Shortage* means fewer than 3 such candidates per open position.
  - The trend compares jobs published in the two halves of the period. It is shown only when the job history covers the whole period, there are at least 6 jobs, and the change is statistically clear. Otherwise it reads "Not enough data".
- **Forecasts.**
  - **Series:** weekly applications and hires (complete weeks only), and monthly jobs published for the five most requested skills.
  - **Minimum history:** 26 complete weeks or 12 complete months, and an average of at least 3 per period. Otherwise the state is `insufficient_history` or `too_sparse`, with the reason, and no number is shown.
  - **Model:** recent level, or a linear trend when its one-step backtest error is at least 10% lower. The backtest covers the last 8 periods and is compared with the naive baseline of repeating the previous period.
  - **Range:** an empirical 80% band from the backtest errors.
  - **Drift:** a level-shift check flags drift.
  - **Not used:** seasonality and external market data.
- **Freshness.** Every response says when the warehouse tables it uses last loaded successfully, and lists any table that has never loaded.

**Seed data.**
- The seed holds 12 complete weeks of history, so every forecast reports *Not enough history* (12 of 26 weeks).
- The skill trend reads "Not enough data" for periods that start before September 2026.
- The forecasting path is tested on synthetic series instead.

**Not built.**
- Indexing workforce reports into the `workforce` RAG collection.
- Exporting a report.
- Recruiter-level performance, which is deliberately left out: ranking individual staff needs a policy decision. `[CONFIRM: whether recruiter-level performance should be shown, and to whom]`

## 20. Implementation notes (AI-10)

AI operations covers usage, cost, latency, errors, request history, provider routing and health.

**Data.**
- `ai_usage_record` already records every model call, including refusals. It now also records `fallback_from`.
- `ai_provider_config` holds one row per approved provider (Gemini, xAI Grok, OpenAI): enabled, model, priority, whether it can return structured output, and prices per million tokens.
- `ai_provider_health_check` records explicit connectivity checks.
- API keys are never stored in the database. They stay in the server environment, and the API rejects any attempt to send one.

**Routing and fallback** (`app/ai/llm.py`).
- A call goes to the enabled providers that have a key, in priority order.
- A call that needs a structured answer skips providers marked as unable to return one.
- If a provider fails (a timeout, an HTTP error, a malformed answer, or invalid structured output after one corrective retry), the next provider is tried. Both calls are recorded, and the second carries `fallback_from`.
- Refusals are not provider failures and are never retried elsewhere. These are the personal-data policy and the daily token budget.
- An explicit provider (used by health checks) is called on its own.
- With no provider enabled, the environment default `LLM_PROVIDER` is used, as before AI-10.
- Routing is read from the database and cached for 15 seconds per process.

**Cost.**
- A call is priced from `ai_provider_config` when it used the configured model. Otherwise `AI_MODEL_PRICES_USD` applies.
- An unknown price stays empty and is counted as *unpriced*, never as free.
- Local embedding and reranking models cost nothing per call.

**Health.**
- **Passive** health comes from the last hour of real traffic, at no cost. A provider is *degraded* above a 20% error rate. The other states are *no recent traffic* and *no API key*.
- **Active** checks send a fixed, data-free prompt. They run on *Check now*, or on a schedule when `AI_HEALTH_CHECK_INTERVAL_SECONDS` is above 0 (it defaults to 0, because each check spends a few tokens).

**API** (`/api/v1/ai-operations`).
- Readable with `analytics:platform`: `overview`, `usage` (per day), `costs`, `latency`, `errors`, `requests` (paginated metadata, never prompt or answer text), `providers` and `providers/{p}/check`.
- `PATCH providers/{p}` needs `billing:manage_all` (super administrators only), because routing changes spend. Enabling a provider requires a model and a configured key. Priorities stay unique: the provider holding the requested priority swaps with it.
- Changes and checks are audited.

**Page:** `/app/admin/ai-operations`.

**Evaluations.** Retrieval evaluations (AI-05) and the matching fairness monitor (AI-06) keep their own endpoints. The AI operations page does not duplicate them.


# Talentra — Technical Gap Analysis for Talentra 2.0 (2026-12-09)

This compares the existing code (`docs/EXISTING_ARCHITECTURE.md`) with the Talentra 2.0 brief. Each gap states what's missing, why it matters and how it will be closed.

## A. Infrastructure gaps

| # | Gap | Impact | Resolution |
|---|---|---|---|
| A1 | ~~**pgvector is not available**~~ **Resolved 2026-12-09**: the database moved to the pgvector Docker image. in the native Windows PostgreSQL 16, and Windows has no official pre-built pgvector. | Vector storage and semantic retrieval can't be built. | **Decision needed.** Recommended: run the same single database from the `pgvector/pgvector:pg16` image through the existing `docker-compose.yml`, after a `pg_dump`/restore of `talentra`. The alternative is to compile pgvector for the native install, which needs the Visual Studio build tools. |
| A2 | ~~There is no Python service.~~ **Resolved (AI-02)**: `backend/` FastAPI in Docker. | FastAPI, LangGraph, RAG and the data pipelines have nowhere to run. | Add `backend/`, a FastAPI service run in Docker (Python 3.12), because Python 3.14 on the host is too new for parts of the ML stack. |
| A3 | ~~There is no Redis, queue or worker.~~ **Resolved (AI-03)**: Redis plus a Celery worker. | Long work, like resume parsing, embedding and pipelines, would block requests. | Add Redis and a Celery worker to Docker Compose. |
| A4 | Fonts come from Google at build time. | Offline or CI builds fail, which already happened once. | Self-host the fonts during the design-system milestone. |
| A5 | Rate limiting is in-memory. | It isn't shared across instances. | Move it to Redis once Redis exists. |

## B. Data and schema gaps

| # | Gap | Resolution |
|---|---|---|
| B1 | ~~**Resumes:** the `resume` model exists, but there's no upload API, storage adapter UI or text extraction.~~ **Resolved (AI-04)**: upload, text extraction and a Resumes page; see `AI_EXPANSION_ARCHITECTURE.md` §14 for where upload lives. | AI-04: build upload in Next.js (validation, storage), then hand off to FastAPI for parsing. |
| B2 | ~~There's no document, chunk or embedding storage.~~ **Resolved (AI-04)**: `rag_collection`, `rag_document`, `rag_chunk`, `rag_ingestion_job`. | Add `rag_collection`, `rag_document`, `rag_document_version` and `rag_document_chunk` (with a `vector` column and a `tsvector` column). Resumes link to `rag_document`; they aren't duplicated. |
| B3 | There are no AI execution records. | Add `ai_agent_execution`, `ai_agent_execution_step`, `ai_tool_execution`, `ai_approval`, `ai_conversation`, `ai_message` and `ai_usage_record`. Agent definitions live in code, so there's no `ai_agent` table. **Partly done in AI-07:** execution, step, tool-call and approval tables exist; `ai_usage_record` came in AI-03. `ai_conversation` and `ai_message` are not built yet. |
| B4 | ~~There are no pipeline or data-quality records.~~ **Resolved (AI-08)**: `data_pipeline`, `data_pipeline_execution`, `data_quality_issue`, `data_ingestion_watermark`. | Add `data_pipeline`, `data_pipeline_execution`, `data_quality_issue` and `data_ingestion_watermark`. |
| B5 | ~~There's no analytical model.~~ **Resolved (AI-08)**: the `analytics` schema with 6 dimensions and 5 facts. | Add an `analytics` **schema** in the same database, with dimension and fact tables loaded incrementally. Transactional entities stay where they are. |
| B6 | **Migration ownership:** two ORMs could compete. | **Prisma stays the only owner of schema migrations**, including the new AI tables and `vector` columns, through raw SQL migrations. SQLAlchemy maps the existing tables and never migrates. Alembic isn't used, to avoid competing migration histories (see `AI_EXPANSION_ARCHITECTURE.md` §4). |

## C. Application gaps

| # | Gap | Resolution |
|---|---|---|
| C1 | ~~FastAPI can't identify the user.~~ **Resolved (AI-02).** | FastAPI checks the **same session cookie** against the shared `session` table, with the same hash, expiry and revocation rules. Next.js forwards `/api/v1/*` to FastAPI through a rewrite. There's no second auth system and no JWT minting. |
| C2 | ~~The policy rules exist only in TypeScript.~~ **Resolved (AI-02)**: `backend/app/core/permissions.py`, checked by parity tests. | Port `policy.ts` to `backend/app/core/permissions.py` with the same rules, and add **cross-language parity tests** that run both against the same seeded users and records. |
| C3 | ~~There's no LLM or embedding provider.~~ **Resolved (AI-03)**: adapters, development mode and a local embedding model. No API keys are configured. | Use provider adapters (Anthropic, OpenAI, local). When no key is set, a **development-mode** provider is clearly labelled in the UI and never claims to be an LLM. Embeddings come from a local sentence-transformers model, which needs a one-off model download. |
| C6 | ~~The applicant exception in the candidate-view and contact checks let consultancies open direct applicants' profiles.~~ **Resolved (AI-05)**: both languages now use workable applications; see `AI_EXPANSION_ARCHITECTURE.md` §15. | One shared `viewableCandidatesWhere` / `viewable_candidates` rule, compared by the parity test. |
| C4 | There are no interview, sourcing, analytics or organisation screens. | They're built where an agent needs them (interviews and sourcing for agents 3 and 4). Everything else stays in the existing backlog. |
| C5 | The UI has a light theme only, no motion library, and Radix primitives rather than shadcn. | AI-11: design-system tokens for light and dark, a no-flash theme script, and Framer Motion with reduced-motion support. The existing Radix primitives are restyled, not replaced. |

## D. Risks and constraints

1. **Personal data and third-party LLMs (DPDP Act, 2023).** Sending candidate data to an external LLM is processing by a third party. Before any real provider is switched on, the purpose, the consent wording and the provider's data terms need a decision. Until then, real candidate data is never sent anywhere external.
2. **Fairness.** (Implemented in AI-06; see `AI_EXPANSION_ARCHITECTURE.md` §16.) Matching must not use protected or proxy attributes. The matching engine reads only skills, experience, qualifications, location and preferences. Name, gender, age, photo and institution prestige are excluded and tested for.
3. **Thin history for forecasting.** The seed covers about 4 months of fictional data. Forecasts must show a data-availability state rather than invent trends. **Handled in AI-09:** forecasts need 26 complete weeks (or 12 months for skills), and otherwise show the reason and no number.
4. **Scale of the brief.** The brief spans many weeks of work. Milestones are delivered and verified one at a time, and `IMPLEMENTATION_ROADMAP.md` records the real status.
5. **IP.** Prompts, model choices and agent internals are confidential. They stay server-side and are never shown to non-admin users.
6. **OneDrive and Docker builds.** The project folder is inside OneDrive. OneDrive turns files it has not touched recently into cloud placeholders, and `docker build` then fails with "invalid file request". The workaround is to rewrite the affected file locally. Moving the repository out of OneDrive, or marking the folder "Always keep on this device", avoids it.

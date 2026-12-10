# Talentra 2.0 — Implementation Roadmap and Status

This is the record to resume from. A milestone counts as **Done** only when its implementation exists **and** its verification (tests plus a browser or API check) has passed.

_Last updated: 2026-12-10_

| Milestone | Scope | Status | Verification evidence |
|---|---|---|---|
| AI-01 | Architecture audit: these four documents | **Done** | `EXISTING_ARCHITECTURE.md`, `TECHNICAL_GAP_ANALYSIS.md`, `AI_EXPANSION_ARCHITECTURE.md` |
| AI-02 | FastAPI foundation: config, session auth, policy port with parity tests, errors, logging, OpenAPI, health, Next.js rewrite, Docker | **Done** (2026-12-09) | `npm run test:backend`: 26 passed, including Python/TypeScript policy parity for 17 seeded users across 7 roles. Through Next.js: `/api/v1/health/ready` reports database, pgvector, schema and Redis ok. Signed-in `/api/v1/me` and `/api/v1/jobs` checked in the browser as super admin. Existing suite: 47 passed; lint and typecheck clean. |
| AI-03 | AI infrastructure: LLM adapters (Gemini, xAI Grok, OpenAI), embedding adapter, development mode, pgvector, usage records, Celery | **Done** (2026-12-09) | `npm run test:backend`: 56 passed. These include adapter behaviour against a local stand-in server (retries, key errors, structured output, personal-data and budget blocks), real local embeddings (related pair 0.64 vs unrelated 0.09), and a real Celery round trip. Through Next.js as super admin: `/ai/status` shows development mode, `/ai/worker` is online, `/ai/embeddings/test` works (first call 11.8 s while the model loads, then about 1 s), and `/ai/test-prompt` refuses with 503 `ai_not_configured`. Not verified: a live call to Gemini, Grok or OpenAI, because no keys are set yet. |
| AI-04 | Document intelligence: resume upload UI and API, parsing, chunking, embeddings, storage | **Done** (2026-12-09) | `npm run test:backend`: 83 passed (27 new). These cover parsing real PDF and Word files, encrypted, scanned, oversized, corrupt and macro files, section chunking, skill matching, storage-path safety, ingestion into pgvector with real local embeddings, contact-detail masking, permissions, and a real Celery run. End to end through `localhost:3000` as a demo candidate: upload accepted (202), the worker container read it in 13 s (10.7 s of that was the first model load), with 5 sections and 5 catalogue skills found, email and phone masked, then removed and cleaned up. Lint, typecheck and 47 Vitest tests pass. Not verified: the Resumes page has not been checked visually in a browser by a signed-in candidate. |
| AI-05 | RAG engine: hybrid retrieval, permission filters, reranking, grounded answers, citations, evaluation | **Done** (2026-12-09), except live answers | `npm run test:backend`: 105 passed (22 new). These cover permission filtering for candidates, employers, consultants and admins, applied inside SQL before ranking; blocks; document restriction; hybrid fusion and cross-encoder reranking; indexing that leaves out names, contact details and institutions; citation checks, escaping and packing; development mode; the personal-data block; the evaluation run; interrupted runs; and API permissions with audit rows. Evaluation on the fictional 14-document, 16-query set at k=5, recall / R-precision: vector 1.00 / 0.88, keyword 0.97 / 0.91, hybrid 1.00 / 0.91, hybrid + rerank 1.00 / 0.94. Dev database: 120 profiles (466 passages) and 42 jobs (168 passages) indexed by the scheduled sync. Through `localhost:3000` as super admin: search 200 in 1.3 s (query embedding 126 ms after start-up warm-up), answer returns `development_mode` with 6 sources, admin index and evaluation endpoints work. Not verified: grounded answers from a live model, because no LLM key is set; the answer path is tested only against a local stand-in server. No search UI yet; it arrives with the agents (AI-06). |
| AI-06 | Explainable matching engine, integrated with jobs and the pipeline | **Done** (2026-12-09) | `npm run test:backend`: 126 passed (21 new). These cover scorer arithmetic for every part, weight rescaling, neutral handling of unstated facts, fairness (the scorer's inputs have no protected or proxy field; the fact loader's SQL never reads gender, date of birth, institution, name, email or phone; changing gender, date of birth and institution leaves facts, hash and score unchanged), stored scores with unchanged inputs skipped, a profile change making the job stale and raising the score, per-role API permissions (other employers 404, candidates 403, consultancies never see direct applicants), suggestions limited to searchable non-applicants, and the bias monitor's grouping. Dev database: all 375 applications scored by the scheduled sync (14 to 80, average 43); re-scoring an unchanged job of 16 applicants takes 0.15 s. Through `localhost:3000` as super admin: pipeline cards show scores, the explanation drawer and suggestions drawer work, both reads are audited, and the monitor reports `insufficient_data` because no seeded profile states gender or age. Limitation: seeded applications are random (applicants share no more skills with their job than with a random job), so dev scores cannot show whether the ranking is useful; that needs real, consented hiring outcomes [CONFIRM: source of labelled outcomes]. |
| AI-07 | Orchestrator and six agents, approvals, SSE execution stream | **Done** (2026-12-09), except chat history and outreach delivery | `npm run test:backend`: 146 passed (20 new). These cover the step limit, tool retries (transient errors retried, refusals not), the token budget, all six agents on seeded data, refusals (wrong role, a job outside a recruiter's scope, a candidate running sourcing), a user suspended after queuing, routing by rules and by model (only when personal data is allowed), outreach queued only after approval with 0 credits and nothing sent, rejection changing nothing, only the requester or a platform admin deciding, a shortlist moved by the pipeline and verified, an interview kit saved only after approval, expiry, the API, the event stream with its headers, cancellation, and other users' runs hidden. Dev database: all six agents ran against seed data. Through `localhost:3000` as super admin, steps stream live, and a sourcing run was rejected in the UI and resumed to record "Not approved". Not done: `ai_conversation`/`ai_message` (B3), outreach delivery [CONFIRM: outreach delivery channel and credit pricing]. |
| AI-08 | Pipelines, data quality, `analytics` warehouse, pipeline dashboard | **Done** (2026-12-09), except Prefect | `npm run test:backend`: 164 passed (18 new). These cover rejected records kept out and flagged records loaded, one open issue per rule and record, a fixed record resolving its issue, a record that breaks after loading being removed, deleted sources removed, the watermark (no re-reading of old rows, recent rows re-read safely), failures recorded with no internals and nothing loaded, one run at a time, stale runs closed, the rules of every fact pipeline, no personal identifiers in the warehouse, the real pipelines reconciled with their sources on seeded data, scheduling order and intervals, and the API (platform admins only, audited runs and reviews, one review per issue). Dev database: all 11 pipelines loaded (375 applications, 25 hires, 101 interviews; shortlist dates match the status history exactly), no quality issues in the seed, and incremental runs read nothing when nothing changed. The worker's schedule runs them every 15 minutes. Through `localhost:3000` as super admin: *Run all* queued 11 runs and the dashboard showed each result. Not done: Prefect (Celery beat is used; see §18). |
| AI-09 | Workforce intelligence and forecasting, with data-availability states | **Done** (2026-12-09), except report indexing and export | `npm run test:backend`: 179 passed (15 new). These cover Wilson intervals and small-sample suppression, no forecast without enough history or with sparse counts, trend and level selection on synthetic series, non-negative ranges, level-shift detection, trend evidence, insights reconciled with the source tables (platform and one organisation), monthly totals, skill demand against published jobs, no forecast from the short seed history, no personal columns, and the API scope rules (403 for candidates and for another organisation, 404 for an unknown organisation, 422 for a bad period). Through `localhost:3000` as super admin: the page showed 375 applications and 25 hires, every forecast as *Not enough history* (12 of 26 weeks), and the organisation filter matched the employer scope (69 applications). Not done: indexing reports into the `workforce` RAG collection and report export (see §19). |
| AI-10 | AI Operations: usage, cost, latency, errors, evaluations | **Done** (2026-12-10) | `npm run test:backend`: 190 passed (11 new). These cover routing by priority and capability, keyless providers being skipped, fallback after a failure (both calls recorded, the second with `fallback_from`), the last error being raised when every provider fails, policy refusals never retried elsewhere, configured prices (only for the configured model, otherwise unpriced), overview, cost, error and history figures reconciled with inserted usage rows, request history without text fields, health checks (success, failure, no key; key never returned), and the API rules (403 for candidates, 403 for admins changing routing, 422 without a model or key, 422 for an API key in the body, unique priorities after a swap, audit). Vitest 47 passed; typecheck and lint clean. Browser as super admin: the page showed 407 calls, 1 user, 28,287 tokens and no failures, matching `ai_usage_record` for 30 days; all three providers disabled with no key; enabling Gemini without a model was refused ("Choose a model before enabling this provider.") and the routing rows were unchanged. A narrow-screen overflow (table cards not shrinking in the grid) was found and fixed. Evaluations stay on their AI-05 and AI-06 endpoints (see §20). |
| AI-11 | Design system: light and dark themes, motion, AI Intelligence module UI | Not started | — |
| AI-12 | Integration and QA across all modules | Not started | — |
| AI-13 | Production readiness: docs, deployment, security and performance review | Not started | — |

## Core business modules

These complete the product around the AI platform, in dependency order. Same definition of Done.

| Milestone | Scope | Status | Verification evidence |
|---|---|---|---|
| BM-01 | Organisation management: profile, GSTIN/CIN, offices, verification requests and decisions, team invitations, member roles and removal, recruiter assignment, platform organisation list | **Done** (2026-12-10) | Vitest: 59 passed (12 new in `tests/organisations.test.ts`). These cover scope (404 for outsiders, 403 for non-administrators with the refusal audited), emails hidden from non-administrators, identifier formats and unknown fields rejected, verification needing legal identity, decided only by platform administrators, notified and re-opened after an identity change, a single headquarters, invitations stored as hashes with the email kept out of the audit, the matching platform role on acceptance, refusals for wrong roles, duplicates, revoked links, another person's email and members of another organisation, at least one administrator, removal ending sessions, assignments and job access, and assignment limited to the job's own active recruiters with notification and audit. Backend 190 passed; typecheck and lint clean. Browser as super admin: the invalid-invitation page rendered; `/app/admin/organisations` listed the 2 pending organisations; the Ironleaf detail page showed its 3 members, assignment counts and headquarters; `/app/organisation` showed the no-organisation state; the recruiters dialog for a Saffron Retail job showed the assigned recruiter and offered only the other active recruiter, matching the database. Invitation acceptance and saving were covered by tests, not repeated in the browser, to leave the demo data unchanged. Not done: email delivery of invitations (no email provider is configured; the inviter copies a one-time link) and licence seat assignment (next, with billing). |
| BM-02 | Licences and seats, plans, wallet and billing | Not started | — |
| BM-03 | Interviews and offers | Not started | — |
| BM-04 | Candidate search, profile views and downloads | Not started | — |
| BM-05 | Sourcing requests and outreach (consultants) | Not started | — |
| BM-06 | Placement officer and institution workflows | Not started | — |
| BM-07 | Gig marketplace | Not started | — |
| BM-08 | Community, support tickets and reference-data administration | Not started | — |

## Order of work

```
AI-02 → AI-03 → AI-04 → AI-05 → AI-06 → AI-07 → AI-08 → AI-09 → AI-10 → AI-12 → AI-13
                     └──────────── AI-11 (design system) runs alongside from AI-04 ───────────┘
```

- **Why AI-11 runs alongside:** it starts once there are real AI screens to design. The tokens and themes come first, so new screens aren't built twice.
- **Why AI-02 comes first:** it is the base that every later milestone uses.

## Each milestone follows this sequence

UI → validation → API → authentication → authorisation → business logic → database → response → UI update → tests → documentation → commit.

## Rules carried over from the existing build

- The Next.js test suite (59 tests at BM-01) must pass before and after every milestone.
- No dashboard shows a number that doesn't come from a database query.
- With no LLM key configured, the UI says "Development mode: no language model connected", never a fabricated answer.
- Nothing is committed or pushed without the product owner's go-ahead.

## Decisions (2026-12-09)

1. **pgvector:** the single dev database now runs in Docker (`pgvector/pgvector:pg16`) on port 5434. Data was copied by `pg_dump`/`pg_restore`, and row counts were verified equal. The previous instance is untouched; `.env.native-backup` holds the old connection settings.
2. **Downloads:** approved: Docker images, Python packages, CPU PyTorch and an embedding model.
3. **Providers:** adapters for Gemini (free tier), xAI Grok and OpenAI, with keys supplied by the product owner in `.env`.
   - With no key, the app runs in development mode.
   - Personal data is never sent to a provider unless `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=true`. That should stay `false` until a DPDP purpose and consent basis is recorded, and always on free tiers, which may use prompts to improve the provider's models.

## Local ports

| Service | Port |
|---|---|
| Next.js | 3000 |
| FastAPI | 8010 |
| PostgreSQL (pgvector) | 5434 |
| Redis | 6381 |
| Celery worker | (none; it connects to Redis) |

Ports 5432, 5433, 6379, 6380, 8000 and 8001 are used by other projects on this machine.

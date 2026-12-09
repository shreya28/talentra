# Talentra — Implementation Plan & Status

Living record of what is done, pending and blocked. Updated at the end of every working session.

_Last updated: 2026-12-08_

## Decisions (confirmed by product owner, 2026-12-08)

| Topic | Decision |
|---|---|
| Brand | Talentra is a standalone brand. No StudAI One or Zolra names, logos or pricing anywhere. Legal entity shown as `[CONFIRM: legal entity]` until provided. |
| Entity catalogue | No prior catalogue was supplied. The schema is derived from the master brief (11 modules + naming rules) and documented in `docs/DATA_MODEL.md` for later reconciliation. |
| Database | PostgreSQL 16, installed natively on the development machine (`postgresql-x64-16` Windows service, localhost only). `docker-compose.yml` remains as an optional alternative. |
| First delivery | Foundation (design system, shell, auth/RBAC, full schema, seed) + Candidate → Jobs → Applications end to end with tests. Remaining modules follow in later passes. |

## Stack

- Next.js 16 (App Router, Turbopack) + TypeScript + React 19
- Tailwind CSS 4 with a token-based theme, Radix primitives, Lucide icons, sonner toasts
- React Hook Form + Zod 4 (schemas shared between forms and API routes), TanStack Query
- PostgreSQL 16 + Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`), snake_case tables via `@@map`/`@map`
- Auth: first-party sessions — argon2id hashing, opaque tokens stored as SHA-256 hashes, HttpOnly SameSite=Lax cookies, device records with licence-based limits
- Tests: Vitest integration tests against a dedicated `talentra_test` database

No external services are called. Payments, email/SMS, file storage and gig fulfilment sit behind clearly labelled **development-mode** adapters.

## Milestones

| # | Stage | Status |
|---|---|---|
| 1 | Inspection & architecture | Done |
| 2 | Design system & app shell | Done — tokens, primitives, sidebar/top bar, command palette (Ctrl+K), notifications bell, landing page |
| 3 | Authentication & permissions | Done — register, sign-in, lockout, device/session limits, sign-out, session & device management, RBAC map for 9 roles, policy layer |
| 4 | Database foundation | Done — ~85 models, 2 migrations (schema + integrity constraints/triggers), deterministic seed |
| 5 | Core flow: Candidate profile, Jobs, Applications | Done — job search & detail, apply with screening questions, saved jobs, my applications (withdraw / accept / decline offer), profile editor with completion score, privacy & blocking, employer job list / create / publish / pause / close, pipeline board |
| 6 | Administration (first slice) | Done — user list with suspend/reactivate (revokes sessions, audited), audit trail viewer |
| 6b | Organisations, Gig Marketplace | Later pass (schema and seed in place) |
| 7 | Licences/Seats UI, Sourcing UI, Subscriptions/Wallet UI, Community | Later pass (schema in place; licence limits already enforced at sign-in) |
| 8 | Analytics (Recharts dashboards) | Later pass — overview pages already use live queries |
| 9 | QA & optimisation | Ongoing — typecheck, ESLint and 47 integration tests pass; production build succeeds; candidate, employer, recruiter, consultant and admin pages checked in the browser |
| 10 | Final delivery docs | README, DATA_MODEL, SCALING written; OpenAPI pending |

## Verification evidence (2026-12-08)

- `npm run typecheck` — passes
- `npm run lint` — 0 errors, 0 warnings
- `npm test` — 6 files, 47 tests passing (auth, access control, admin user management, applications/jobs, database integrity, profile strength)
- `npm run build` — succeeds
- Browser walk-through — candidate role checked (dashboard, job search, job detail, apply, withdraw, saved, profile, privacy, notifications, settings). Employer role checked (dashboard, jobs list with expired label, create and publish a job with screening questions, close a job, pipeline move with status history and audit). Recruiter role checked (assigned jobs only, no job status controls, pipeline move recorded, unassigned job links return 404 and are audited). Consultant role checked (consultant-open jobs across companies, own submissions only, no recruiter names, jobs not open to consultants and drafts return 404, no job status controls). Admin role checked (platform dashboard, user search and filters, suspend and reactivate with sessions revoked and audited, administrator accounts protected, audit trail, jobs and pipeline across companies). Super admin checked (can suspend and reactivate admins, audited; no action on own account; workspace labelled "Platform administration").

This is a development build. It is **not** production-ready: see "Before production" in the README.

## Pending next

- Interviews & offers UI (schema ready), resume upload with a storage adapter
- Organisation management, recruiter assignment UI (new jobs currently show no recruiter), licence seats UI
- Candidate search for hiring roles (policy functions ready)
- Gig marketplace, sourcing, billing/wallet screens
- Master-data admin screens; analytics dashboards
- OpenAPI description of the API; Playwright end-to-end tests
- Redis-backed rate limiter for multi-instance deployments
- Seed realism: job skills should match the job title, seeded notifications should reflect each candidate's real applications
- Applications table: card layout on narrow screens (the table currently scrolls sideways)

## Security rules applied everywhere

- Every API route: authenticate → authorise (server-side policy functions) → validate (Zod) → act → audit where sensitive.
- Recruiter queries are scoped by `organisation_id` **and** recruiter assignment; consultant queries by `is_open_to_consultants` and, for applications, by the submitting consultancy.
- Candidate blocks are enforced in the data-access layer for every profile read; a block always wins.
- Out-of-scope records return 404, and the denied attempt is audited.
- No secrets in source; `.env.example` documents required variables.
- Money: `Decimal(18,2)` + ISO 4217 `currency_code`; no card or bank credentials stored.

## Blocked / needs input

- `[CONFIRM: legal entity]` for footer, terms and invoices.
- Real payment gateway, email/SMS provider and object storage — dev adapters only until chosen.

# Talentra

Recruitment and talent-management platform for candidates, employers, recruiters, consultants, placement officers and platform administrators.

> **Status:** development build. Candidate, employer, recruiter, consultant, placement-officer and administrator modules work end to end against a real PostgreSQL database, with server-side access control and integration tests. Community, support tickets and the gig marketplace are not built yet; see [docs/IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md). It is **not** production-ready.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix primitives · React Hook Form + Zod · TanStack Query · PostgreSQL 16 (pgvector) · Prisma 7 · Python FastAPI · Celery + Redis · Vitest · pytest

**New here, or taking over the project?** Start with [docs/HANDOVER.md](docs/HANDOVER.md): what you own, the features by role, how to run, change and deploy it.

## Getting started

### 1. Prerequisites

- Node.js 24
- Docker Desktop. `docker-compose.yml` runs PostgreSQL 16 with pgvector (port 5434), Redis (6381) and the FastAPI backend (8010), all bound to localhost only.

### 2. Environment

```powershell
Copy-Item .env.example .env
```

Fill in every value in `.env`. Never commit it. The required values are:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | App database, e.g. `postgresql://talentra:<password>@localhost:5432/talentra?schema=public` |
| `TEST_DATABASE_URL` | Separate database for tests. Its name **must** end in `_test`; the test runner refuses anything else. |
| `SESSION_SECRET` | 32+ random characters |
| `APP_URL` | Origin the app is served from (used for the CSRF origin check) |
| `UPLOAD_DIR` | Local folder for the development storage adapter |
| `DEMO_PASSWORD` | Password given to every seeded demo account (10+ characters) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` / `POSTGRES_PORT` | Credentials and host port for the Docker database |
| `REDIS_URL`, `REDIS_PORT` | Redis for the backend (rate limits now; queues later) |
| `BACKEND_URL` | Where Next.js forwards `/api/v1/*` (the FastAPI service) |
| `INTERNAL_SERVICE_TOKEN` | 32+ random characters for service-to-service calls |
| `GEMINI_API_KEY`, `XAI_API_KEY`, `OPENAI_API_KEY`, `LLM_PROVIDER` | Optional. Blank means development mode: no language model is called. |
| `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS` | Keep `false` until a DPDP purpose and consent basis is recorded. |

### 3. Database

Start the database and Redis (the database container creates the role and the `talentra` database from `.env`):

```powershell
docker compose up -d db redis
```

Create the test database once:

```powershell
docker exec talentra-db createdb -U talentra talentra_test
```

Then apply the migrations and seed:

```powershell
npm install
```

```powershell
npm run db:migrate
```

```powershell
npm run db:seed
```

There are two migrations. The first is the schema. The second holds the integrity rules Prisma cannot express: CHECK constraints, exactly-one-owner rules, partial unique indexes, trigram search indexes and append-only triggers on `audit_log` and `wallet_ledger_entry`. Their source of truth is `prisma/sql/constraints.sql`.

> Because of those raw-SQL objects, `prisma migrate dev` may report drift and offer a reset after future schema changes. Create new migrations with `prisma migrate dev --create-only`, review the SQL, then run `npm run db:migrate`.

### 4. Run

```powershell
docker compose up -d backend worker
```

The first build downloads CPU-only PyTorch and the local embedding model, about 2.3 GB in total, and takes 10–15 minutes.

```powershell
npm run dev
```

Open http://localhost:3000. The backend's API documentation is at http://localhost:3000/api/v1/docs, and its readiness check is at http://localhost:3000/api/v1/health/ready.

### 5. Resumes

Candidates upload resumes on **Resumes** (`/app/resumes`). Files are stored in `storage/uploads`, which is git-ignored and mounted into the backend and worker containers. The `worker` container must be running for resumes to be read.

The seeded demo resumes have no files behind them, so they show "Not read yet". Choosing **Read again** on one of them reports that the file is missing.

### 6. Connecting a language model (optional)

Without a key, Talentra runs in development mode: AI screens say so, and search, matching and analytics still use real data. To connect a provider:

1. Put its key in `.env`: `GEMINI_API_KEY`, `XAI_API_KEY` or `OPENAI_API_KEY`.
2. Set `LLM_PROVIDER`, then restart: `docker compose up -d backend worker`.
3. As a platform admin, open `/api/v1/ai/providers/<provider>/models` to see which models the key can use. Set `<PROVIDER>_MODEL` and restart again.
4. Check the connection with `POST /api/v1/ai/test-prompt`, which sends a fixed prompt containing no data.

Keep `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=false` unless a DPDP purpose and consent basis has been recorded. Always keep it `false` on free tiers.

### 7. Backend tests

```powershell
npm run test:backend
```

This first records what the TypeScript access policy allows for seeded users in the test database. It then runs the Python tests in the backend container, and the parity test fails if the Python port disagrees with the TypeScript policy.

## Demo accounts

The seed creates fictional organisations and people with reserved `.test` email addresses. Every account uses the `DEMO_PASSWORD` from your `.env`. The seed refuses to run when `NODE_ENV=production`.

| Role | Email |
|---|---|
| Super admin | `superadmin@demo.talentra.test` |
| Admin | `admin@demo.talentra.test` |
| Employer (account admin) | `employer@demo.talentra.test` (also `employer2@` … `employer6@`) |
| Recruiter | `recruiter@demo.talentra.test` (same company: `recruiter1-2@`; others `recruiterN-M@`) |
| Consultant | `consultant@demo.talentra.test`, `consultant2@demo.talentra.test` |
| Placement officer | `tpo@demo.talentra.test` |
| Candidate | `candidate@demo.talentra.test` (119 more candidates are seeded) |

Useful checks:

- The demo candidate has blocked `recruiter1-2@`, which therefore cannot find or open that profile.
- Recruiters see only jobs assigned to them, so `recruiter@` and `recruiter1-2@` see different job lists.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | Generates route types, then runs `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Integration tests (migrates and seeds `TEST_DATABASE_URL` first) |
| `npm run test:backend` | FastAPI tests in Docker (190), including Python/TypeScript access-policy parity, document ingestion, permission-filtered retrieval, matching fairness, agent approvals, data pipelines, workforce intelligence and AI provider routing |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Seed reference data, plus demo data if not already present |
| `npm run db:reset` | **Destructive:** drop all data, re-apply migrations, re-seed |
| `npm run db:studio` | Prisma Studio |

## Tests

`npm test` runs 68 integration tests against the test database. They cover:

- **Auth:** registration, duplicate emails, password rules, generic sign-in errors, lockout after five failures, suspended accounts, the device limit, and a concurrent-login race.
- **Access control:** recruiter company and assignment scoping (denials audited), consultant restrictions (open jobs only, own submissions only), "Employers only" visibility hidden from consultants, user and organisation blocks.
- **Admin user management:** suspension revokes sessions and is audited, reactivation lifts restrictions, administrators can't change their own status, and only a super admin can change an administrator (refusals audited).
- **Profile strength:** always derived from stored data.
- **Applications:** apply, duplicate applications, answer types, resume ownership, state-machine transitions, shortlist entries, candidate withdrawal, and job create/publish.
- **Organisations:** members see their own organisation only (outsiders get 404, non-administrators 403, audited), colleagues' emails hidden from non-administrators, GSTIN/CIN format checks, verification decided only by platform administrators and re-opened when legal identity changes, one headquarters, invitations stored as hashes and accepted only by the invited email with the matching role, at least one administrator kept, removal ending sessions, seats and job access, and recruiter assignment limited to the job's own active recruiters.
- **Billing:** billing visible only to organisation administrators and super administrators, seats within the licence limit (one winner when two requests race for the last seat), licence and plan changes by super administrators only and audited, subscriptions matched to the organisation type, manual payments recorded once and attributed, and a wallet that never goes negative, with append-only entries enforced by the database.
- **Database:** append-only audit and ledger tables, wallet balance and salary checks, one primary resume, and secret redaction in audit metadata.

## Project layout

```
prisma/            schema, migrations, seed, raw SQL constraints
src/app/(auth)     sign-in and registration
src/app/app        signed-in application (role-aware navigation)
src/app/api        JSON API — { data, meta } or { error: { code, message, details } }
src/server         domain services (applications, jobs, auth)
src/lib/auth       sessions, passwords, permissions (RBAC), policy (row-level scoping)
src/lib/api        route wrapper (CSRF origin check, error mapping), rate limiter, client
src/components     UI primitives, app shell, brand
tests/             Vitest integration tests
docs/              plan and status, data model, scaling notes
```

## Security model

- **Sessions:** opaque 256-bit tokens; only their SHA-256 hash is stored. Cookies are HttpOnly and SameSite=Lax (Secure in production). Sessions slide for 7 days. Device and session limits come from the user's licence seat.
- **Passwords:** argon2id. Five failures lock the account for 15 minutes. Errors are generic, with uniform timing for unknown accounts. Login events store a hash of the email, never the address.
- **Authorisation:** checked on the server for every request, through permission checks plus row-level policy functions. Records out of scope return 404 and the attempt is audited. Hiding UI is never relied on.
- **CSRF:** every non-GET API request must carry a matching `Origin`.
- **Audit:** sensitive actions write to an append-only `audit_log` (enforced by a database trigger). Secret-looking metadata keys are redacted.
- **Data:** money uses `Decimal(18,2)` with a currency code. No card or bank credentials are stored. Payments use a `dev-sandbox` provider only.

### Before production

These are not done yet:

- Choose and integrate real payment, email/SMS and object-storage providers; the adapters are development-only.
- Replace the in-memory rate limiter with a shared store such as Redis.
- Add password reset and email verification.
- Complete a security review and add end-to-end tests.
- Set up backups, monitoring and secret management for the hosting environment.
- Add the legal entity name and legal pages (currently `[CONFIRM: legal entity]`).
- Before connecting an outside LLM, decide purpose, consent wording and provider data terms (DPDP). Keep `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=false` until then.

## Further reading

- [docs/HANDOVER.md](docs/HANDOVER.md): ownership, features by role, running, changing and deploying
- [docs/PLAN.md](docs/PLAN.md): decisions, milestones, done / pending / blocked
- [docs/DATA_MODEL.md](docs/DATA_MODEL.md): entities by module and the rules the database enforces
- [docs/SCALING.md](docs/SCALING.md): indexing, partitioning and multi-instance notes

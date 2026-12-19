# Talentra handover guide

This guide lets anyone run, change, deploy and demo Talentra using only this repository. Nothing here depends on a particular laptop or on any AI assistant account.

> **Status:** development build. The modules below work end to end against PostgreSQL and are covered by integration tests. It is **not** production-ready; see [Before production](#before-production).

## 1. What you own and where it lives

| Thing | Where | Notes |
|---|---|---|
| All source code | GitHub `shreya28/talentra` (private) | The single source of truth. Clone it anywhere. |
| Documentation | `docs/` in the repo | This guide, architecture, data model, roadmap, hackathon deliverables (`docs/ddd/`). |
| Hackathon docs page | `docs/ddd/site/index.html` | A self-contained page. Open it in any browser or host it as a static file. A copy was once published on claude.ai; the repo copy is the original. |
| Database schema | `prisma/schema.prisma`, `prisma/migrations/`, `db/` | Migrations rebuild the database from empty. |
| Demo data | `prisma/seed.ts` | Fictional people and companies only. |
| Secrets | **Not in git.** Your own `.env` locally, and each host's secret settings in production ([DEPLOY_FREE.md](DEPLOY_FREE.md) lists which goes where) | `.env.example` lists every variable with placeholders. |

Accounts you should hold yourself (never share passwords in chat or commit them):

- **GitHub** for the code.
- **Hosting** account(s) for the live site (see section 6).
- **LLM provider** keys (Gemini, xAI or OpenAI) if you turn the AI features on. They are optional; without keys the AI features fall back to development mode.
- A **Google Cloud** project with an OAuth client, if you use "Continue with Google" (optional; see [DEPLOY_FREE.md](DEPLOY_FREE.md)).
- A **domain name**, if you want one.

## 2. Technical stack

| Layer | Technology |
|---|---|
| Web app | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, Radix UI, React Hook Form + Zod, TanStack Query |
| Web app data access | Prisma 7 with `@prisma/adapter-pg` |
| AI and data API | Python FastAPI (`backend/`), SQLAlchemy + asyncpg |
| Background jobs | Celery worker with Redis as broker |
| Database | PostgreSQL 16 with the `pgvector`, `pg_trgm` and `citext` extensions |
| Cache and queues | Redis 7 |
| Tests | Vitest (web, `tests/`), pytest (backend, `backend/tests/`) |

How the parts talk: the browser only talks to the Next.js app. Next.js forwards `/api/v1/*` to FastAPI (see `next.config.ts`). FastAPI and Next.js share one PostgreSQL database. The worker picks up long jobs (document parsing, embeddings, data pipelines, AI agent runs) from Redis.

More detail: [EXISTING_ARCHITECTURE.md](EXISTING_ARCHITECTURE.md), [AI_EXPANSION_ARCHITECTURE.md](AI_EXPANSION_ARCHITECTURE.md), [DATA_MODEL.md](DATA_MODEL.md).

## 3. Features by role

Every rule below is enforced on the server. Hiding a button is never the only protection.

**Candidate**
- Find jobs, save them, and apply with screening answers and a chosen resume.
- Applications: track status, see the next step (interview time and place, or offer with ₹ salary and reply-by date), accept or decline offers.
- My profile with a strength score; resumes (upload, parsed by the backend); a placement-cell link to share the profile with a college.
- Assessments: timed tests scored on the server, one attempt per 30 days; the latest score shows to hiring teams.
- Privacy and blocking (hide from a company or person), notifications, AI career intelligence.

**Employer / company administrator**
- Jobs: create, publish and close, with screening questions; open a job to consultants.
- Pipeline board: shortlist, reject, schedule interviews, make offers.
- Interviews (upcoming and past, feedback, reschedule, done, no-show, cancel) and offers (withdraw).
- Candidate search and profiles; contact details only with the candidate's consent; profile downloads, counted once per company per 30 days.
- Sourcing requests to consultants, outreach messages to candidates, workforce intelligence.
- Company profile, team and invitations, verification, billing (plans, seats, wallet).

**Recruiter**: assigned jobs, pipeline, interviews, candidate search and outreach.

**Consultant**: open requirements, sourcing requests (accept, decline, submit candidates, complete), outreach, consultancy profile and billing.

**Placement officer**: students linked to the institution (filters, placement status), recommend jobs to students, remove wrongly linked students.

**Platform administrator / super administrator**
- Users (suspend, reactivate), organisations (verification decisions), all jobs.
- Governance: audit trail, data pipelines, AI operations, hackathon database explorer, reference data (skills, cities, qualifications, industries, job roles), restrictions (people and organisations).
- Plans and billing (super administrator only).

Status of each module and its test evidence: [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md).

## 4. Run it on any computer

Needs Node.js 24, Docker (for PostgreSQL, Redis, FastAPI and the worker), and Git.

```bash
git clone https://github.com/shreya28/talentra.git
cd talentra
cp .env.example .env          # then fill in your own secrets (see README)
npm install
docker compose up -d          # db, redis, backend, worker
npm run db:migrate
npm run db:seed
npm run dev                   # http://localhost:3000
```

Full instructions, demo accounts and troubleshooting: [README.md](../README.md).

Without Docker locally: install PostgreSQL 16 with pgvector and Redis 7 natively, point `DATABASE_URL` and `REDIS_URL` at them, and run the backend with `uvicorn app.main:app` and the worker with `celery -A app.workers.celery_app:celery worker -B` from `backend/` (Python 3.12, `pip install -r requirements.txt`).

## 5. Making changes safely

- Work on a branch, open a pull request, merge into `master`.
- Before merging: `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:backend`. Don't run the two test suites at the same time, because both use the `talentra_test` database.
- Database changes: edit `prisma/schema.prisma`, then `npx prisma migrate dev --name <change> --create-only`. **Always read the generated SQL before applying it.** Prisma does not know about the hand-made trigram, HNSW and full-text indexes or the generated `search_vector` column, so it adds statements that drop them. Delete those lines (earlier migrations show the pattern), then `npx prisma migrate deploy`.
- Business rules live in `src/server/*.ts` (one file per area). Access rules: `src/lib/auth/permissions.ts` (who may do what) and `src/lib/auth/policy.ts` (which rows they may see).
- The menu per role: `src/components/shell/nav-config.ts`.
- This Next.js version has breaking changes; read `node_modules/next/dist/docs/` before relying on older Next.js knowledge (see `AGENTS.md`).

## 6. Deploying (always on, independent of any laptop)

**Free, no-card setup (Vercel + Supabase + Hugging Face):** follow [DEPLOY_FREE.md](DEPLOY_FREE.md) step by step. The rest of this section describes the general requirements for any host.

Talentra is five processes. Any host that can run them works:

| Process | Build / start | Needs |
|---|---|---|
| Web (Next.js) | `npm ci && npx prisma generate && npm run build`, then `npm run start` | `DATABASE_URL`, `SESSION_SECRET`, `APP_URL`, `BACKEND_URL`, `INTERNAL_SERVICE_TOKEN`, `REDIS_URL`, `UPLOAD_DIR` |
| API (FastAPI) | `backend/Dockerfile` | the database, Redis, `INTERNAL_SERVICE_TOKEN`, optional LLM keys |
| Worker (Celery) | same image as the API, worker command (see `docker-compose.yml`) | same as the API |
| PostgreSQL 16 | managed service | extensions `vector`, `pg_trgm`, `citext` |
| Redis 7 | managed service | |

Release steps on every deploy: `npm run db:migrate` (applies new migrations), then start the new version. Seed only once, and only on a demo copy.

Production checklist:
- Generate new secrets for production (`SESSION_SECRET`, `INTERNAL_SERVICE_TOKEN`). Never reuse the development ones.
- Set the demo password to something new, or don't seed demo accounts at all on a public copy. Anyone with the demo super-admin password can administer the site.
- Keep `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS=false` until consent wording and provider data terms are settled (DPDP Act, 2023).
- Resume uploads are written to `UPLOAD_DIR` on local disk. On hosts with temporary disks, attach a persistent volume or move uploads to object storage (not yet built).
- Turn on database backups at the host.

Production container files (a web `Dockerfile` and a production compose file) exist in draft but are **not in the repo yet**, because they have not been tested. They will be added once a deployment has been proven with them.

## 7. Before production

Also listed in the README: real payment, email/SMS and object-storage providers; a shared rate limiter; password reset and email verification; a security review and end-to-end tests; backups and monitoring; the legal entity name and legal pages (`[CONFIRM: legal entity]`); prices still marked `[CONFIRM: ___]` (profile downloads, outreach credits). Community, support tickets (BM-08) and the gig marketplace (BM-07) are not started.

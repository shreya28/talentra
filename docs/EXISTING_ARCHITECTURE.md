# Talentra — Existing Architecture (audit, 2026-12-09)

Audit of the code at commit `e9cabb8` (branch `master`, pushed to the private GitHub repository). It describes what exists and works, so the Talentra 2.0 expansion builds on it rather than replacing it.

## 1. Runtime topology

```
Browser ──► Next.js 16 (App Router, Turbopack)  ──►  PostgreSQL 16 (native Windows service, localhost)
             ├─ React server components (pages)        └─ one database: `talentra` (+ `talentra_test` for tests)
             ├─ Route handlers  /api/*  (JSON)
             └─ proxy.ts  (optimistic cookie gate)
```

- One application process, Next.js, serves both the UI and the JSON API.
- There is no separate backend service, no queue, no cache and no worker yet.
- Files go to a local development storage adapter (`UPLOAD_DIR`). There is no object storage.

## 2. Frontend

| Area | Implementation |
|---|---|
| Framework | Next.js 16.5 App Router, React 19.3, TypeScript, React Compiler lint rules |
| Styling | Tailwind CSS 4 with tokens in `src/app/globals.css` (65 custom properties). **Light theme only**: no dark theme. |
| Fonts | `next/font/google`: Inter (body) and Plus Jakarta Sans (display). Fetched at build time. |
| Primitives | `src/components/ui/*`: button, surface (Card, Badge, EmptyState, Progress, Avatar), form controls, overlay (Dialog, Menu), data table. Built on Radix (`radix-ui`), not shadcn/ui. |
| Shell | `src/components/shell/*`: sidebar, mobile drawer, top bar, Ctrl+K command search, page header. Role-aware navigation in `nav-config.ts`; unbuilt items render as disabled "Not yet" entries. |
| Forms | React Hook Form + Zod 4, with schemas shared with the API (`src/lib/validation`). |
| Data | Server components query Prisma directly. Client mutations go through `src/lib/api/client.ts`. TanStack Query is installed but barely used. |
| Charts | Recharts is installed but not used yet. |
| Motion | No animation library. Framer Motion is not installed. |

### Pages (16)

- **Auth:** `/sign-in`, `/register`.
- **Candidate:** `/app` (dashboard), `/app/jobs`, `/app/jobs/[slug]`, `/app/applications`, `/app/saved`, `/app/profile`, `/app/privacy`.
- **Shared:** `/app/notifications`, `/app/settings`.
- **Hiring:** `/app/employer/jobs`, `/app/employer/jobs/new`, `/app/employer/pipeline`.
- **Admin:** `/app/admin/users`, `/app/admin/audit`.

## 3. Backend (Next.js route handlers)

There are 20 route files under `src/app/api`. Every handler is wrapped by `route()` in `src/lib/api/handler.ts`, which provides:
- a CSRF `Origin` check on non-GET requests,
- error mapping to `{ error: { code, message, details } }`,
- `{ data, meta }` responses.

| Domain | Routes |
|---|---|
| Auth | `auth/register`, `auth/sign-in`, `auth/sign-out`, `auth/me`, `auth/session-ended` |
| Self-service | `me/profile`, `me/privacy`, `me/blocks`, `me/blocks/[id]`, `me/security`, `me/sessions/[id]`, `me/devices/[id]` |
| Jobs | `jobs` (search), `jobs/[id]/applications` (apply), `jobs/[id]/bookmark` |
| Employer | `employer/jobs` (create), `employer/jobs/[id]/state` |
| Applications | `applications/[id]/status` (state machine) |
| Admin | `admin/users/[id]/status` |
| Notifications | `notifications` |

Domain services sit in `src/server/*`:
- `applications`, `jobs`, `employer-jobs`, `auth-service`, `profile`, `notify`, `users`.

## 4. Authentication and authorisation

- **Sessions:**
  - The session token is opaque and 256-bit, and only its SHA-256 hash is stored in `session`.
  - Cookies are HttpOnly and SameSite=Lax, with a 7-day sliding expiry.
  - Device records apply licence-based device and session limits.
- **Passwords:** hashed with argon2id. Five failures lock the account for 15 minutes, and login events are recorded.
- **RBAC:** 9 roles and 38 permissions in `src/lib/auth/permissions.ts`.
- **Row-level policy:** `src/lib/auth/policy.ts`.
  - **Jobs:** `workableJobsWhere`. Recruiters see only jobs they're assigned to in their own organisation. Consultants see only jobs open to consultants that are published or paused.
  - **Applications:** `workableApplicationsWhere`. Consultants see only their own consultancy's submissions. Blocked candidates are excluded.
  - **Candidate search and profiles:** `searchableCandidatesWhere` and `assertCanViewCandidate` apply the visibility settings (public / employers only / private) and blocks.
- **Denials:** out-of-scope records return 404 and the attempt is audited (`audit_log`).
- **Session gate:**
  - `src/proxy.ts` only checks that a cookie exists.
  - `app/layout.tsx` validates the session. A dead cookie is cleared through `/api/auth/session-ended`.

## 5. Database

- **Size:** PostgreSQL 16 through Prisma 7.10, with the `@prisma/adapter-pg` driver adapter and the `prisma-client` generator writing to `src/generated/prisma`. There are **92 models** across 11 modules; see `docs/DATA_MODEL.md`.
- **Migrations:** the Prisma schema migration plus the raw SQL migration `integrity_constraints`. The raw SQL adds:
  - 38 CHECK constraints,
  - exactly-one-owner rules,
  - partial unique indexes,
  - `pg_trgm` GIN indexes,
  - append-only triggers on `audit_log` and `wallet_ledger_entry`.
- **Extensions installed:** `pg_trgm`. **`vector` (pgvector) is not available** in this native Windows install.
- **Seed:** `prisma/seed.ts` is deterministic and idempotent. It creates fictional data:
  - 6 employers and 1 consultancy,
  - 120 candidates and 42 jobs,
  - about 375 applications.

  Every email address uses the reserved `.test` domain.
- **Entities relevant to the AI expansion that already exist:**
  - `resume`, which is versioned and carries the storage key, SHA-256, MIME type and size,
  - `candidate_skill`, `candidate_experience`, `candidate_education`, `candidate_project`, `candidate_certification`,
  - `job_requirement` with `job_requirement_skill` and `job_question`,
  - `application` with `application_status_history`,
  - `interview` and `interview_feedback`,
  - `sourcing_request`, `outreach_batch` and `outreach_recipient`,
  - `skill`, `job_role`, `industry` and `city`,
  - `audit_log`, `notification`, `subscription` and `wallet_ledger_entry`.

## 6. Quality gates

- `npm run typecheck`: `next typegen` followed by `tsc`.
- `npm run lint`: ESLint, with 0 errors.
- `npm test`: Vitest runs **47 integration tests** across 6 files against `talentra_test`, which is migrated and seeded first.
- `npm run build`: succeeds, but needs network access for Google Fonts.
- **Browser walk-through:** six of the nine roles exercised on 2026-12-08 and 09: candidate, employer, recruiter, consultant, admin and super admin. Account admin, placement officer and guest have not been walked through. See `docs/PLAN.md`.

## 7. Working vs incomplete

**Working end to end:**
- registration and sign-in, sessions and devices, lockout,
- candidate profile, privacy and blocking,
- job search and detail, applying with typed screening questions, saved jobs, withdrawing, accepting or declining offers,
- employer job create, publish, pause and close, and the pipeline board with drag and drop and an audited state machine,
- recruiter and consultant scoping,
- notifications,
- admin user management and the audit trail.

**Schema only, with no UI or API:**
- resumes (upload and storage) and assessments,
- interviews and offers screens,
- organisations admin and recruiter assignment,
- gig marketplace,
- licences and seats UI,
- sourcing and outreach,
- subscriptions, wallet and invoices,
- community and support,
- master-data administration,
- analytics dashboards.

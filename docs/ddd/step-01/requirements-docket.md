# Step 1 · Requirements analysis docket (D3)

> **Claude-drafted, awaiting review** (decision D-006). Structure: the schema in
> [claude-run-2-structure.md](discover/claude-run-2-structure.md), with the author's Q1 decision
> (keep `req_type`) and one change: `module` may be `X` (cross-cutting).

## S1 · Document control

| Field | Value |
|---|---|
| docket_version | 1.0-draft |
| source_document | Northbridge Workforce Systems, *Talentra: Database Design Hackathon* docket (12 pages, Sections 1–7; Sections 8–12 referenced but not supplied) |
| author | Claude (drafted), for the team |
| reviewer | UNKNOWN: to be assigned (a person who did not write it) |

**Codes used below**
- `req_type`: FUN functional · DAT data · BR business rule · PRV privilege · INT integration · NFR non-functional · STD data standard · DEL deliverable
- `module`: M01 Master data · M02 Profile · M03 Jobs and applications · M04 Administration · M05 Organisation and account · M06 Gig marketplace · M07 Licences, seats, devices and sessions · M08 Sourcing and consultant requests · M09 Subscriptions, wallet, payments and downloads · M10 Notifications, preferences and community · M11 Analytics · X cross-cutting
- `actor`: see [step 2](../step-02/actors-and-roles.md) (ACT-01 Super Admin … ACT-14)
- `verification`: DBC database constraint · QRY query · TD test data · DOC document · PNL panel

## S2 · Goals

| goal_id | Goal | source_ref |
|---|---|---|
| G-01 | One operational and analytical database for job search and demand management, serving nine actor types. | §1 Purpose |
| G-02 | Replace inconsistent legacy formats with one consistent model and a single view of the hiring pipeline. | §1 Problem statement |
| G-03 | Prove the design meets its non-functional requirements at 10 million candidate profiles. | §1 Purpose, §6 Sizing |
| G-04 | Support candidate retention, measurably. | §1 Problem statement |

## S3 · Scope

| scope_id | Type | Statement | source_ref | Consequence for the design |
|---|---|---|---|---|
| IS-01 | in | Logical and physical data model | §1 Scope | `db/` DDL and ER model |
| IS-02 | in | Seed data generation | §1 | Seeded, reproducible generator |
| IS-03 | in | Performance validation | §1 | Query set, plans, p50/p95/p99 |
| IS-04 | in | Security design | §1 | PII handling, threat model, access tests |
| IS-05 | in | Analytics layer | §1 | Star schema and marts (M11) |
| IS-06 | in | Licence and device management | §1 | M07 |
| IS-07 | in | Payments and subscriptions | §1 | M09 |
| IS-08 | in | Multilingual UI data support | §1 | Translation tables (RG7) |
| IS-09 | in | Panel defence | §1 | Panel pack |
| OOS-01 | out | Building the user interface | §1 | Existing app code is not assessed |
| OOS-02 | out | Live integration with external services | §1 | Integrations modelled as boundaries only (§6) |
| OOS-03 | out | Loading 10 million profiles on a laptop | §1, §6 | Measure at 1 million, extrapolate |
| OOS-04 | deferred | ETL and data migration (to be issued separately) | §1 | Legacy sync columns and conflict rules still designed (§6) |
| OOS-05 | out | Sub-roles inside an employer organisation | §3 | Extension plan documented (permission sets on organisation membership) |

## S4 · Requirements

### §2 Business context and workflows

| req_id | Requirement | type | actor | module | priority | source_ref | goal | ambiguity_note | verify |
|---|---|---|---|---|---|---|---|---|---|
| REQ-001 | A gig request has a start and end window, and the end is not earlier than the start. | BR | ACT-06 | M06 | must | §2 Gig | G-01 | Timestamp with requester time zone (assumption A-04). | DBC |
| REQ-002 | A gig request has a price that is either fixed or rate-based, with a currency. | BR | ACT-06 | M06 | must | §2 Gig | G-01 | Rate unit (hour, day, item) held as a lookup. | DBC |
| REQ-003 | Gig workers apply to gig requests and the requester accepts or rejects; requesters do not bid or invite bids. | BR | ACT-10, ACT-06 | M06 | must | §2 Gig | G-01 | Worker may withdraw before a decision (A-05). | DBC |
| REQ-004 | A gig worker has a profile separate from the candidate profile, with availability, services offered and charge rates. | DAT | ACT-10 | M06 | must | §2 Gig | G-01 | One person may hold both profiles under one login (D-010). | DBC |
| REQ-005 | A requester can keep favourite and blacklisted gig workers; a worker cannot be both for the same requester. | BR | ACT-06 | M06 | must | §2 Gig | G-01 | "Both" rule is an assumption (A-06). | DBC |
| REQ-006 | After acceptance the platform stores the fulfilment handoff reference and reconciles assignment status; it does not run fulfilment. | INT | ACT-13 | M06 | must | §2 Gig, §6 | G-01 | Reconciliation frequency: daily (A-07). | QRY |
| REQ-007 | Estimated, total and projected earnings are stored as reconciled references from the fulfilment system, with source and refresh time. | INT | ACT-13 | M06 | must | §2 Gig, §6 | G-01 | — | DBC |
| REQ-008 | A requester can rate a completed gig once, on a 1–5 scale. | BR | ACT-06 | M06 | must | §2 Gig | G-04 | Scale and "once" are assumptions (A-08). | DBC |
| REQ-009 | A gig worker cannot hold two active assignments whose windows overlap. | BR | ACT-10 | M06 | must | §7 B35 | G-01 | Windows are half-open, so back-to-back gigs are allowed. | DBC |
| REQ-010 | The design decides whether gigs share the core job and application model or form a separate subsystem, with trade-offs for reporting, integrity and future change. | DEL | — | M06 | must | §2 Gig | G-02 | Decision D-009. | DOC |
| REQ-011 | Job requirements are classified into the eight job categories in scope (gig, general staffing, professional staffing, permanent, apprentice, campus and fresher, consultant marketplace, managed remote workforce). | DAT | ACT-06 | M03 | must | §2 Job categories | G-02 | Categories are a lookup, not free text (RG3). | DBC |
| REQ-012 | Candidates can register and log in. | FUN | ACT-05 | M04 | must | §2 Workflows | G-01 | — | TD |
| REQ-013 | Candidates build a profile: personal and contact details, education, work experience, skills and languages. | FUN | ACT-05 | M02 | must | §2, §4 T1 | G-02 | — | TD |
| REQ-014 | Candidates create resumes as versions, optionally from templates. | FUN | ACT-05 | M02 | should | §2, §4 T2 | G-04 | — | TD |
| REQ-015 | Candidates take self-assessments and their scores are kept. | FUN | ACT-05 | M02 | should | §2, §4 T2 | G-04 | — | TD |
| REQ-016 | Candidates and guests search jobs; candidates' searches are kept as history. | FUN | ACT-05, ACT-04 | M03 | must | §2, §4 T2 | G-04 | Guests' searches are not stored (no identity). | QRY |
| REQ-017 | Candidates apply to published job requirements and track application status. | FUN | ACT-05 | M03 | must | §2 | G-02 | One active application per candidate per requirement (A-09). | DBC |
| REQ-018 | Employers and clients register and are verified before posting. | FUN | ACT-06, ACT-02 | M05 | must | §2 | G-02 | — | DBC |
| REQ-019 | Employers post job requirements with status, number of positions, requirements, publish state and consultant openness. | FUN | ACT-06, ACT-07 | M03 | must | §2, §4 T1 | G-02 | — | DBC |
| REQ-020 | Questionnaires can be attached to job requirements and answered on application. | FUN | ACT-06, ACT-05 | M03 | must | §2 | G-02 | — | TD |
| REQ-021 | Employers and recruiters source candidates, including bulk outreach. | FUN | ACT-06, ACT-07 | M08 | must | §2 | G-02 | Outreach consumes credits (REQ-025). | TD |
| REQ-022 | A consultant can request to source for a job requirement; the employer accepts or declines. | FUN | ACT-08, ACT-06 | M08 | must | §2 | G-02 | — | DBC |
| REQ-023 | Users can block other users and companies. | FUN | ACT-05 | M04 | must | §2 | G-01 | Who may block whom: see REQ-033. | DBC |
| REQ-024 | Organisations recharge a wallet. | FUN | ACT-03, ACT-06 | M09 | must | §2 | G-01 | — | TD |
| REQ-025 | Credits are consumed for postings, profile downloads and outreach. | BR | ACT-06, ACT-07 | M09 | must | §2 | G-01 | Prices per action held in a rate lookup (A-10). | DBC |
| REQ-026 | Users receive notifications and job alerts. | FUN | ACT-05 | M10 | must | §2 | G-04 | — | TD |
| REQ-027 | Users raise support tickets and read FAQs. | FUN | ACT-05, ACT-06 | M10 | should | §2, §4 T2 | G-04 | — | TD |
| REQ-028 | The design states which workflows are central to the schema and which are secondary, with reasons. | DEL | — | X | must | §2 note | G-02 | Decision D-008. | DOC |

### §3 Actors and privileges

| req_id | Requirement | type | actor | module | priority | source_ref | goal | ambiguity_note | verify |
|---|---|---|---|---|---|---|---|---|---|
| REQ-029 | The system distinguishes nine actors: Super Admin, Admin, Account Admin, Guest, Candidate, Employer, Recruiter, Consultant, Placement Officer. | PRV | all | M04 | must | §3 | G-01 | Guest has no account (A-11). | DBC |
| REQ-030 | Every privilege is enforced in the database or the access layer, and the design states where and how. | PRV | all | X | must | §3 | G-01 | Enforcement via row-level security (D-011). | DOC |
| REQ-031 | A recruiter sees and acts only on job requirements of their own company. | PRV | ACT-07 | M03 | must | §3 | G-01 | "Own company" = active, effective-dated recruiter mapping (REQ-092). | DBC |
| REQ-032 | A consultant works only on job requirements open to consultants. | PRV | ACT-08 | M08 | must | §3 | G-01 | And only after the employer accepts their request (A-12). | DBC |
| REQ-033 | A candidate may block employers, recruiters or consultants, and a blocked party cannot see that candidate. | PRV | ACT-05 | M04 | must | §3 | G-01 | "See" covers search, profile view, download and outreach (A-13). | DBC |
| REQ-034 | Recruiters cannot register candidates on a candidate's behalf; they may only contact them. | PRV | ACT-07 | M04 | must | §3 | G-01 | Enforced by who may create a candidate account (self-registration only). | DBC |
| REQ-035 | Every sensitive action is recorded in an append-only audit trail. | PRV | ACT-12 | M04 | must | §3, §5 RG4 | G-01 | "Sensitive" list in step 12 (A-14). | DBC |

### §4 Data domains

| req_id | Requirement | type | actor | module | priority | source_ref | goal | ambiguity_note | verify |
|---|---|---|---|---|---|---|---|---|---|
| REQ-036 | Model identity and accounts: users, credentials, roles, sessions, consent records. | DAT | ACT-01 | M04 | must | §4 T1 | G-01 | — | DBC |
| REQ-037 | Model the candidate profile core: personal, contact, education, work experience, skills, languages. | DAT | ACT-05 | M02 | must | §4 T1 | G-02 | — | DBC |
| REQ-038 | Model employer and client organisations: company details, locations, tax and registration identifiers, verification status, mapped recruiters. | DAT | ACT-06 | M05 | must | §4 T1 | G-02 | — | DBC |
| REQ-039 | Model the job requirement lifecycle: posting, status, positions, requirements, publish state, consultant openness. | DAT | ACT-06 | M03 | must | §4 T1 | G-02 | — | DBC |
| REQ-040 | Model applications and the pipeline: applied, shortlisted, interviewed, offered, joined, rejected. | DAT | ACT-07 | M03 | must | §4 T1 | G-02 | Also withdrawn (A-05). | DBC |
| REQ-041 | Model sourcing and consultant requests: requests, acceptance or decline, candidate shortlists. | DAT | ACT-08 | M08 | must | §4 T1 | G-02 | — | DBC |
| REQ-042 | Model wallet and credits: balances, recharges, consumption, transactions. | DAT | ACT-03 | M09 | must | §4 T1 | G-01 | — | DBC |
| REQ-043 | Model the audit trail of sensitive actions and a system error log. | DAT | ACT-12 | M04 | must | §4 T1 | G-01 | — | DBC |
| REQ-044 | Model master data: countries, states, cities, skills, qualifications, industries, job roles, employment types, work types. | DAT | ACT-02 | M01 | must | §4 T1 | G-02 | — | DBC |
| REQ-045 | Model notifications and alert preferences. | DAT | ACT-05 | M10 | must | §4 T1 | G-04 | — | DBC |
| REQ-046 | Model the gig marketplace (requests, worker profiles, availability, applications, assignments, handoff references, lists, ratings, earnings references). | DAT | ACT-10 | M06 | must | §4 T1 | G-01 | — | DBC |
| REQ-047 | Model licences and seats: users allowed per licence, devices allowed per user, seat allocation. | DAT | ACT-03 | M07 | must | §4 T1 | G-01 | — | DBC |
| REQ-048 | Model devices and sessions: registered devices, active sessions, login history, and the rule when a device limit is reached. | DAT | ACT-05 | M07 | must | §4 T1 | G-01 | — | DBC |
| REQ-049 | Model subscriptions and plans: plans, periods, renewals, cancellations, entitlements. | DAT | ACT-03 | M09 | must | §4 T1 | G-01 | — | DBC |
| REQ-050 | Model payments and history: payment orders, status, invoices, refunds, wallet ledger entries. | DAT | ACT-03 | M09 | must | §4 T1 | G-01 | — | DBC |
| REQ-051 | Model account and organisation: account profiles, account administrators, account status, organisation hierarchy. | DAT | ACT-03 | M05 | must | §4 T1 | G-01 | — | DBC |
| REQ-052 | Model preferences: notification, language, job alert and privacy settings. | DAT | ACT-05 | M10 | must | §4 T1 | G-04 | — | DBC |
| REQ-053 | Model profile projects (candidate and gig projects) with role, duration and outcome. | DAT | ACT-05, ACT-10 | M02 | must | §4 T1 | G-02 | — | DBC |
| REQ-054 | Model profile download history: who downloaded which profile, when, and under which credit deduction. | DAT | ACT-07 | M09 | must | §4 T1, §5 RG10 | G-01 | — | DBC |
| REQ-055 | Model resume versions and templates. | DAT | ACT-05 | M02 | should | §4 T2 | G-04 | — | DBC |
| REQ-056 | Model community posts and reactions. | DAT | ACT-05 | M10 | should | §4 T2 | G-04 | — | DBC |
| REQ-057 | Model assessments and scores, and course enrolments. | DAT | ACT-05 | M02 | should | §4 T2 | G-04 | — | DBC |
| REQ-058 | Model support tickets and FAQs. | DAT | ACT-05 | M10 | should | §4 T2 | G-04 | — | DBC |
| REQ-059 | Model referral tracking. | DAT | ACT-05 | M02 | should | §4 T2 | G-04 | §7 lists referrals under both M02 and M10; M02 owns, M10 holds events (D-012). | DBC |
| REQ-060 | Model blocking lists. | DAT | ACT-05 | M04 | should | §4 T2 | G-01 | Also required by REQ-033 (must). | DBC |
| REQ-061 | Model profile completion scoring. | DAT | ACT-05 | M02 | should | §4 T2 | G-04 | Stored score plus the rule version used. | DBC |
| REQ-062 | Model profile view history (who viewed which profile, when). | DAT | ACT-07 | M02 | should | §4 T2, §5 RG10 | G-04 | Append-only. | DBC |
| REQ-063 | Model candidate job search and application history. | DAT | ACT-05 | M03 | should | §4 T2 | G-04 | — | DBC |
| REQ-064 | Model a candidate activity log: login, profile update and resume download events. | DAT | ACT-05 | M02 | should | §4 T2 | G-04 | — | DBC |
| REQ-065 | Model shortlist and bookmark history for employers and recruiters. | DAT | ACT-07 | M02 | should | §4 T2 | G-02 | — | DBC |
| REQ-066 | Optionally model salary benchmarks, company ratings, trending job snapshots, dashboard aggregates and feature flags, as a separate labelled module. | DAT | ACT-02 | M11 | could | §4 T3, §7 | G-03 | Taken: feature flags and dashboard aggregates only (D-013). | DOC |
| REQ-067 | Compare data coverage against Naukri, Monster and LinkedIn for candidate and employer profiles, showing where the design matches, exceeds or falls short. | DEL | — | X | must | §4 benchmark | G-02 | Public information only. | DOC |

### §5 Data standards

| req_id | Requirement | type | actor | module | priority | source_ref | goal | ambiguity_note | verify |
|---|---|---|---|---|---|---|---|---|---|
| REQ-068 | Names are snake_case, tables singular, primary keys `id`, foreign keys `<table>_id`, indexes `idx_table_column`, unique constraints `uq_table_column`; no reserved words in either engine. | STD | — | X | must | §5 RG1 | G-02 | — | QRY |
| REQ-069 | Every entity has a surrogate key of one stated type, used consistently. | STD | — | X | must | §5 RG2 | G-02 | `bigint` identity (D-014). | QRY |
| REQ-070 | Natural keys are unique constraints, never primary keys. | STD | — | X | must | §5 RG2 | G-02 | — | QRY |
| REQ-071 | Every foreign key is a database constraint with a stated update and delete rule. | STD | — | X | must | §5 RG2 | G-02 | — | QRY |
| REQ-072 | Business rules expressible in the database are check constraints. | STD | — | X | must | §5 RG2 | G-02 | — | DBC |
| REQ-073 | Concurrency and licence limits are enforced in the database by constraints or transactional locking, with the mechanism stated. | STD | — | M07 | must | §5 RG2 | G-01 | — | DBC |
| REQ-074 | Device limits are enforced at login; the design states how sessions are counted and released. | BR | ACT-05 | M07 | must | §5 RG2, RG9 | G-01 | — | DBC |
| REQ-075 | Columns use the standard domains (person name 150, email 254 lowercase, phone E.164 plus country, money decimal plus currency, UTC timestamps, date ranges with checks, enumerations as lookups with translations, non-null booleans with defaults, coordinates with stated precision and source). | STD | — | X | must | §5 RG3 | G-02 | — | QRY |
| REQ-076 | Every business table has `created_at`, `created_by`, `updated_at`, `updated_by`. | STD | — | X | must | §5 RG4 | G-01 | — | QRY |
| REQ-077 | Each entity is classified soft- or hard-deleted; soft-deleted entities have `deleted_at` and are excluded from default queries. | STD | — | X | must | §5 RG4 | G-01 | Default exclusion via views (D-015). | QRY |
| REQ-078 | Audit records are append-only; application users cannot update or delete them. | STD | — | M04 | must | §5 RG4 | G-01 | — | DBC |
| REQ-079 | Retention rules for candidate data, including deletion on request and on inactivity, are stated per entity and implemented. | STD | ACT-14 | X | must | §5 RG4 | G-01 | Inactivity period: 3 years (A-15). | QRY |
| REQ-080 | Every nullable column has a written justification; "unknown" and "not applicable" are distinguished; no sentinel values. | STD | — | X | must | §5 RG5 | G-02 | — | DOC |
| REQ-081 | Every column is classified public, internal, personal or sensitive; sensitive data is encrypted, tokenised or masked. | STD | ACT-14 | X | must | §5 RG6 | G-01 | — | DOC |
| REQ-082 | All text is UTF-8; UI strings are stored by key and language with a defined fallback; user content is stored once with its language. | STD | — | M01 | must | §5 RG7 | G-01 | Default language `en` (A-16). | DBC |
| REQ-083 | Partitions, views and materialised views follow a stated naming pattern; analytical objects carry a prefix. | STD | — | M11 | must | §5 RG8 | G-03 | Prefixes in D-016. | QRY |
| REQ-084 | Every licence stores a maximum user count and a maximum devices-per-user count, both positive. | STD | — | M07 | must | §5 RG9 | G-01 | — | DBC |
| REQ-085 | A user cannot hold more active sessions than their licence's device limit; a refused attempt is audited. | BR | ACT-05 | M07 | must | §5 RG9 | G-01 | — | DBC |
| REQ-086 | Sessions store device, start, last activity and end; expired or revoked sessions do not count; revocation is audited. | STD | ACT-03 | M07 | must | §5 RG9 | G-01 | — | DBC |
| REQ-087 | Payment and wallet ledgers are append-only; a correction is a new entry referencing the original. | STD | — | M09 | must | §5 RG10 | G-01 | — | DBC |
| REQ-088 | Subscription periods for the same licence never overlap, enforced by an exclusion constraint. | STD | — | M09 | must | §5 RG10 | G-01 | — | DBC |
| REQ-089 | Download and view history are append-only and carry actor, subject, time and any credit deduction. | STD | — | M09 | must | §5 RG10 | G-01 | — | DBC |
| REQ-090 | A rule compliance table lists every rule group, whether the design complies, and any deviation with reason and risk. | DEL | — | X | must | §5 Compliance | G-02 | — | DOC |

### §6 Integration boundaries and sizing

| req_id | Requirement | type | actor | module | priority | source_ref | goal | ambiguity_note | verify |
|---|---|---|---|---|---|---|---|---|---|
| REQ-091 | For each of the nine external boundaries, document data ownership, stored versus referenced data, failure behaviour, idempotency and audit. | INT | ACT-13 | X | must | §6 | G-01 | — | DOC |
| REQ-092 | Card and bank data are never stored; raw identity numbers are never stored in clear text; message bodies are kept only as long as audit needs. | INT | ACT-13 | X | must | §6 | G-01 | — | DBC |
| REQ-093 | For legacy systems, state the sync direction for each field and the conflict rule. | INT | ACT-13 | X | must | §6 | G-02 | Field list depends on the deferred ETL requirement (OOS-04). | DOC |
| REQ-094 | Seed at laptop scale: 1,000,000 candidate profiles, 100,000 job requirements, 5,000,000 applications. | NFR | — | X | must | §6 Sizing | G-03 | — | QRY |
| REQ-095 | Extrapolate measured results to 10,000,000 profiles, 1,000,000 requirements and 100,000,000 applications with a stated model, naming the query that degrades first and why. | NFR | — | X | must | §6, §7 B74 | G-03 | — | DOC |
| REQ-096 | The data generator is a deliverable and produces data that respects the schema, the known data-quality issues and the stated distributions. | DEL | — | X | must | §6 | G-03 | Includes deliberate duplicates and multilingual names (B60). | TD |

### §7 Delivery plan (constraints named only in the backlog)

| req_id | Requirement | type | actor | module | priority | source_ref | goal | ambiguity_note | verify |
|---|---|---|---|---|---|---|---|---|---|
| REQ-097 | State the database engine choice with a reason. | DEL | — | X | must | B1 | G-01 | Decision D-003. | DOC |
| REQ-098 | Recruiter mapping to an organisation is effective-dated. | BR | ACT-07 | M05 | must | B34 | G-01 | No overlapping mappings for the same recruiter and organisation. | DBC |
| REQ-099 | The device limit holds under concurrent logins. | NFR | ACT-05 | M07 | must | B45 | G-01 | — | TD |
| REQ-100 | Notification deliveries have a high-volume write path. | NFR | ACT-12 | M10 | must | B57 | G-03 | Partitioned by month (D-017). | QRY |
| REQ-101 | Analytics dimensions use slowly changing dimension keys, and aggregates have refresh rules. | DAT | — | M11 | must | B58 | G-03 | — | DOC |
| REQ-102 | Credentials are unique per user and login identifier. | STD | — | M04 | must | B59 | G-01 | — | DBC |
| REQ-103 | A fixed query set of about twelve queries (functional, transactional, lookup, performance) is run, with execution plans for the top ten. | DEL | — | X | must | B65 | G-03 | — | QRY |
| REQ-104 | Seeded data is validated against the Section 5 standards and the coverage gap register. | DEL | — | X | must | B66–B69 | G-02 | — | QRY |
| REQ-105 | Baseline latency is measured for the top ten queries: hardware, dataset size, query text, runs, p50, p95, p99. | NFR | — | X | must | B70 | G-03 | Method in §10 not supplied (Q-01). | QRY |
| REQ-106 | One index per module is justified with a before-and-after measurement. | NFR | — | X | must | B71–B73 | G-03 | — | QRY |
| REQ-107 | The application and notification tables have a partitioning strategy. | NFR | — | M03, M10 | must | B73 | G-03 | — | DOC |
| REQ-108 | PII handling (encryption, tokenisation or masking) is defined per module. | NFR | ACT-14 | X | must | B75–B77 | G-01 | — | DOC |
| REQ-109 | A threat model for the schema lists controls: role-based access, audit trail, password hashing, session controls. | DEL | — | X | must | B78 | G-01 | — | DOC |
| REQ-110 | Tests show a user cannot read or change data outside their role, and the audit trail records every sensitive action. | NFR | — | X | must | B79 | G-01 | — | TD |
| REQ-111 | A backup and restore of the seeded database is timed against the recovery time objective. | NFR | — | X | must | B80 | G-03 | RTO in §10 not supplied (Q-01); assumed 1 hour (A-17). | QRY |
| REQ-112 | A security design note combines module notes, the threat model and the audit design. | DEL | — | X | must | B81 | G-01 | — | DOC |
| REQ-113 | Sub-roles inside an employer organisation are noted as out of scope, with an extension plan. | DEL | — | M05 | must | §3 | G-01 | See OOS-05. | DOC |

## S5 · Quantified targets

| target_id | Vague phrase | source_ref | metric | value | unit | basis |
|---|---|---|---|---|---|---|
| T-01 | "at a scale of 10 million candidate profiles" | §1 | candidate profiles, full scale | 10,000,000 | rows | given_in_brief |
| T-02 | full-scale job requirements | §6 | job requirements | 1,000,000 | rows | given_in_brief |
| T-03 | full-scale applications | §6 | applications | 100,000,000 | rows | given_in_brief |
| T-04 | laptop-scale seed | §6 | profiles / requirements / applications | 1,000,000 / 100,000 / 5,000,000 | rows | given_in_brief |
| T-05 | "high-volume write path for deliveries" | B57 | notification deliveries at full scale | 60,000,000 | rows per month | derived: 10 M profiles × 30 % monthly active × 20 deliveries |
| T-06 | "low" candidate retention | §1 | 90-day returning-candidate rate | UNKNOWN | % | no baseline in the brief (Q-04) |
| T-07 | search performance | B70 | job search p95 at laptop scale | ≤ 300 | ms | assumed (A-18) until §10 is supplied |
| T-08 | recovery time objective | B80 | restore of the laptop-scale database | ≤ 60 | minutes | assumed (A-17) |

## S6 · Assumptions

| assumption_id | Statement | Rationale | Risk if wrong | Confirm with |
|---|---|---|---|---|
| A-01 | The team works as one unit; module ownership (Member A/B/C) is recorded but one person may own several. | The workbook is prepared by one author. | Re-split ownership. | Organisers |
| A-04 | Gig windows are UTC timestamps with the requester's time zone recorded. | RG3 timestamp rule. | Date-only windows would be simpler. | Northbridge |
| A-05 | Applicants (job and gig) may withdraw before a final decision. | Common practice; needed for retention. | One fewer state. | Northbridge |
| A-06 | A gig worker cannot be both favourite and blacklisted by the same requester. | Contradictory otherwise. | — | Northbridge |
| A-07 | Fulfilment status and earnings are reconciled daily. | No frequency given. | Staleness up to a day. | Northbridge |
| A-08 | Gig ratings are integers 1–5, one per completed assignment, editable for 7 days. | Common practice. | Scale change. | Northbridge |
| A-09 | A candidate has at most one non-withdrawn application per job requirement. | Prevents duplicates; allows re-apply after withdrawal. | — | Northbridge |
| A-10 | Credit prices per action come from the subscription plan or a default rate card. | Plans carry entitlements (§4). | — | Northbridge |
| A-11 | Guests have no account and leave no personal data. | "Guest" implies anonymous browsing. | Guest tracking would need consent. | Northbridge |
| A-12 | A consultant may act on a requirement only after their sourcing request is accepted. | §2 acceptance workflow. | Wider consultant access. | Northbridge |
| A-13 | "Blocked party cannot see the candidate" covers search, profile view, download and outreach. | Strictest reading protects the candidate. | — | Northbridge |
| A-14 | Sensitive actions: login, failed login, role change, block, download, export, verification decision, licence and session changes, payment and refund, deletion. | Derived from §3–§5. | Missing actions. | Panel |
| A-15 | Candidate personal data is deleted after 3 years of inactivity, after a 30-day notice. | DPDP storage limitation; no period given. | Different period. | Northbridge |
| A-16 | UI default language is English (`en`); Hindi and Tamil are seeded as additional languages. | Multilingual requirement; Indian market. | Other languages. | Northbridge |
| A-17 | Recovery time objective is 60 minutes for the laptop-scale database. | §10 not supplied. | Target too loose or strict. | Organisers |
| A-18 | Job search must return within 300 ms at p95 at laptop scale. | §10 not supplied. | Target too loose or strict. | Organisers |

## S7 · Open questions

| question_id | Question | raised_by | design_impact | addressed_to | status | answer_ref |
|---|---|---|---|---|---|---|
| Q-01 | Sections 8–12 (KPIs, performance method, RTO, laptop limits) are referenced but missing. Please supply them. | §4, B49, B70, B80 | high | Organisers | open | — |
| Q-02 | Can one person be both candidate and gig worker? | REQ-004 | high | Northbridge | open (assumed yes, D-010) | — |
| Q-03 | Which legacy fields sync in which direction? | REQ-093 | medium | Northbridge | open | — |
| Q-04 | How is candidate retention defined and measured today? | G-04 | medium | Northbridge | open | — |
| Q-05 | Is there a required list of UI languages? | REQ-082 | low | Northbridge | open (assumed A-16) | — |

## S8 · Source coverage (done-when test)

| source_section | covered_by | coverage_status |
|---|---|---|
| §1 Overview | G-01–G-04, IS-01–IS-09, OOS-01–OOS-04 | complete |
| §2 Job categories | REQ-011 | complete |
| §2 Gig rules | REQ-001–REQ-010 | complete |
| §2 Core workflows | REQ-012–REQ-028 | complete |
| §3 Actors and privileges | REQ-029–REQ-035, OOS-05, REQ-113 | complete |
| §4 Tier 1 / Tier 2 / Tier 3 | REQ-036–REQ-066 | complete |
| §4 Competitor benchmark | REQ-067 | complete |
| §5 Rule groups 1–10 and compliance | REQ-068–REQ-090 | complete |
| §6 Integration boundaries | REQ-091–REQ-093 | complete |
| §6 Environment and sizing | REQ-094–REQ-096, T-01–T-04 | complete |
| §7 Modules and backlog B1–B82 | REQ-097–REQ-113 (constraints); the rest are deliverables tracked in the workbook | complete |
| §8–§12 | Q-01 | blocked |

**Counts:** 4 goals · 14 scope lines · 113 requirements (98 must, 14 should, 1 could) · 8 targets · 16 assumptions · 5 open questions.

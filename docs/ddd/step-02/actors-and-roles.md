# Step 2 · Stakeholders, personas and roles

> **Claude-drafted, awaiting review** (D-006).
> **Done when:** every requirement names at least one actor. Checked in the step 1 docket: every
> functional, privilege and business-rule requirement has an `actor`; data standards and
> deliverables are owned by the team (`—`).

## Actors

| ID | Actor | Kind | Goal | Uses the system | Account? | Source |
|---|---|---|---|---|---|---|
| ACT-01 | Super Admin | platform staff | Run the platform: plans, licences, money, global settings | daily | yes | §3 |
| ACT-02 | Admin | platform staff | Verify organisations, moderate content, manage master data | daily | yes | §3 |
| ACT-03 | Account Admin | customer staff | Manage their organisation: members, seats, wallet, subscription | weekly | yes | §3 |
| ACT-04 | Guest | anonymous | Browse public jobs before registering | occasional | no (A-11) | §3 |
| ACT-05 | Candidate | end user | Find and get a job; manage profile and privacy | weekly | yes | §3 |
| ACT-06 | Employer | customer | Post requirements, hire, request gigs (as requester) | daily | yes | §3 |
| ACT-07 | Recruiter | customer staff | Source and move candidates for their company's requirements | daily | yes | §3 |
| ACT-08 | Consultant | freelance partner | Source candidates for requirements open to consultants | daily | yes | §3 |
| ACT-09 | Placement Officer (TPO) | institution staff | Place their students through campus and fresher hiring | weekly | yes | §3 |
| ACT-10 | Gig worker | end user (a candidate login with a gig profile, D-010) | Find short gigs, get paid | weekly | yes | §2 Gig |
| ACT-11 | Support agent | platform staff (edge actor) | Resolve tickets without seeing more personal data than needed | daily | yes | §2 workflows (support) |
| ACT-12 | Scheduled job | system (edge actor) | Expire sessions, reconcile gigs, apply retention, refresh marts | continuous | service role | §5 RG4, §6 |
| ACT-13 | External system | system (edge actor) | Payment gateway, identity and tax verification, fulfilment, messaging | event-driven | service role | §6 |
| ACT-14 | Data protection officer | regulator-facing (edge actor) | Handle erasure requests and audits under the DPDP Act 2023 | monthly | yes | §5 RG4, RG6 |

**Edge actors.** The docket lists nine actors (§3). ACT-10 to ACT-14 are added because requirements
need someone to trigger them: gig work (§2), support tickets, scheduled retention (§5 RG4), external
boundaries (§6) and erasure on request (§5 RG4). They are roles of an existing account type or
service roles, not new user types (D-018).

## Persona cards (short)

- **Priya, Candidate (ACT-05).** 24, Coimbatore, applies on mobile in Tamil and English. Wants to know
  where each application stands. Fear: her current employer seeing her profile, so she blocks them.
- **Arjun, Recruiter (ACT-07).** Works for one employer. Needs fast search over a million profiles and
  only his company's requirements. Downloads profiles, which costs credits.
- **Meera, Consultant (ACT-08).** Freelance. Asks to source for jobs open to consultants; works only
  after the employer accepts.
- **Ravi, Account Admin (ACT-03).** Buys seats and credits, assigns seats, revokes a lost laptop's
  session.
- **Lakshmi, Placement Officer (ACT-09).** Uploads a batch of students for a campus drive; never sees
  other institutions' students.
- **Karthik, Gig worker (ACT-10).** Weekend photographer; sets availability and rates; cannot take two
  gigs in overlapping windows.

## Role–permission matrix

C create · R read · U update · D delete or deactivate · A approve or decide · — none.
Scope in brackets: *own* = their own records; *org* = their organisation; *assigned* = requirements
mapped to their company; *open* = requirements open to consultants and accepted.

| Data area | ACT-01 Super Admin | ACT-02 Admin | ACT-03 Account Admin | ACT-04 Guest | ACT-05 Candidate | ACT-06 Employer | ACT-07 Recruiter | ACT-08 Consultant | ACT-09 TPO |
|---|---|---|---|---|---|---|---|---|---|
| Master data | CRUD | CRU | R | R | R | R | R | R | R |
| Candidate profile | R (audited) | R (audited) | — | — | CRUD (own) | R (not blocked) | R (not blocked) | R (not blocked, open) | R (own institution) |
| Organisation | CRUDA | RUA (verify) | RU (org) | R (public fields) | R (public) | RU (org) | R (org) | R (public) | RU (own institution) |
| Recruiter mapping | CRUD | R | CRUD (org) | — | — | CRU (org) | R (own) | — | — |
| Job requirement | R | RU (moderate) | R (org) | R (published) | R (published) | CRUD (org) | CRU (assigned) | R (open) | R (campus) |
| Application | R | R | R (org) | — | CR, withdraw (own) | RU (org) | RU (assigned) | C (on behalf, open), R | R (own students) |
| Sourcing / outreach | R | R | R (org) | — | — | CRU (org) | CRU (assigned) | CRU (open) | — |
| Consultant request | R | R | R (org) | — | — | A (org) | R | C (own) | — |
| Gig request / application | R | RU | R (org) | R (published) | C (gig profile) | CRUDA (org) | — | — | — |
| Wallet / ledger | R, C (adjustment) | R | R (org) | — | — | R (org) | — | R (own) | — |
| Payment / subscription / licence | CRUD | R | R, seats U (org) | — | — | R (org) | — | R (own) | R (own) |
| Sessions / devices | R, revoke | R, revoke | R, revoke (org) | — | R, revoke (own) | R, revoke (own) | R, revoke (own) | R, revoke (own) | R, revoke (own) |
| Blocking list | R | R | — | — | CRUD (own) | — | — | — | — |
| Audit trail | R | R | R (org events) | — | — | — | — | — | — |
| Download / view history | R | R | R (org) | — | R (who viewed or downloaded me) | R (org) | R (own) | R (own) | — |

Edge actors: ACT-11 support agent reads tickets and the minimum profile fields linked to a ticket
(masked contact details); ACT-12 scheduled job has a service role limited to its tables; ACT-13
external systems write only their inbound event tables; ACT-14 DPO reads consent and erasure records
and triggers erasure.

## Where each privilege is enforced (REQ-030)

| Rule | Requirement | Enforcement point |
|---|---|---|
| Recruiter sees only their own company's requirements | REQ-031 | Row-level security on `job_requirement` and `job_application` through `app_org_ids()`, which reads the active, effective-dated `organisation_member` rows (D-011); tests T-061, T-062 |
| Consultant only on open, accepted requirements | REQ-032 | RLS on `job_requirement` (`is_open_to_consultant`) plus a check that an accepted `consultant_request` exists |
| Blocked party cannot see the candidate | REQ-033 | RLS on `candidate_profile` excluding rows where a `user_block` links the viewer (or their organisation) to the candidate |
| Recruiters cannot register candidates | REQ-034 | Row-level security on `user_account` (policy `pol_user_account_insert`): the application role may insert only self-registrations, placement-officer bulk registrations by an active placement officer, or rows created by platform staff; tests T-063, T-064 |
| Every sensitive action audited | REQ-035 | `audit_event` inserted in the same transaction; table is insert-only for every application role |

## Sub-roles inside an employer (out of scope, OOS-05, REQ-113)

Extension plan: add `organisation_role` (posting, interviewing, pipeline) and `organisation_member_role`
linking a member to one or more of them; RLS policies test the member's roles instead of the single
membership role. No existing table changes shape, so the extension is additive.

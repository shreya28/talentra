# Security design note (REQ-112)

> Claude-drafted, awaiting review (D-006). Combines the privilege design (REQ-030), personal-data handling per module
> (REQ-108), the threat model (REQ-109), the audit design (REQ-035), the access-test evidence (REQ-110) and the
> sub-role extension plan (REQ-113). Every control named here is in `db/schema/` and is exercised by
> `db/tests/rule_tests.sql` (89 tests, all passing on 2026-12-17). Nothing here describes the Talentra application
> code; the database must hold even if the application has a bug.

## 1 Where privileges are enforced (REQ-030)

| Layer | What it enforces | Objects |
|---|---|---|
| Database roles | Which tables and columns a connection may touch at all. | `talentra_app` (the application; NOLOGIN, used with `SET ROLE`): SELECT, INSERT, UPDATE on all tables, DELETE only on the 39 `delete:hard` tables, no UPDATE on `wallet.balance_credits`, no UPDATE or DELETE on any append-only table. `talentra_analyst`: SELECT on the 8 analytics objects (`an_*`, `mv_an_*`) only, no personal data (T-066). |
| Row-level security | Which rows a person may see or change. The application sets `app.user_id` per transaction; helpers resolve it. | 26 tables: `user_account`, `candidate_profile` with its 7 detail tables and its activity log, `job_requirement`, `job_application` and its 4 child tables, `profile_view`, `profile_download`, `audit_event`, and 7 per-person tables (consent, alerts, searches, notifications and preferences, devices, erasure requests). Files `91_views_security.sql`, `94_rls_profile_details.sql`. |
| Security-definer functions | Actions that must lock, count or charge before writing, so the caller cannot skip a step. | `start_session` (device limit), `revoke_session`, `record_profile_download` (wallet, free 30-day rule, audit), the RLS helpers (`app_org_ids`, `app_is_staff`, `app_candidate_blocked_me`, ...). With the audit trigger, all 14 pin `search_path = public` (checked: 0 without). |
| Constraints and triggers | Rules that hold for every writer, including the owner: transitions, limits, append-only, money. | 196 checks, 7 exclusion constraints, `trg_check_transition`, `trg_append_only`, seat and device limits, ledger trigger ([rule traceability](../step-11/rule-traceability.md)). |
| Application (not in this deliverable) | Authentication (verifying the password, issuing the token), rate limiting, the `data_exported` audit row, and setting `app.user_id` only after authentication. | Stated as an assumption: the database trusts `app.user_id`, so the connection pool must reset it per transaction (`set_config(..., true)` is transaction-local). |

The nine actors (REQ-029) map to these as follows. Super Admin, Admin and the data protection officer are
`user_role` rows that make `app_is_staff()` true. Account Admin, Employer and Recruiter are
`organisation_member` rows with an `org_member_role`, effective-dated (`valid_during`), so a recruiter who leaves
loses access at once (T-061, T-062). Candidate, Consultant and Placement Officer are identified by their own
rows (a profile, an accepted consultant request, an institution link). A guest has no account and no
`app.user_id`, so every RLS policy returns no personal rows.

## 2 Personal data per module (REQ-108, REQ-081, REQ-092)

Counts come from the `class:` tags in column comments ([classification register](../step-12/classification-register.md)):
42 personal, 3 sensitive, 9 confidential columns. **In production** every one of them is protected by grants and
row-level security; the 3 sensitive columns also never hold the secret itself. **In non-production copies**
`mask_personal_data()` (`93_masking.sql`) rewrites every classified column by its `mask:` tag. It refuses to run
unless the database name ends in `_masked` (T-083). Column-level encryption at rest is not used; see threat T-07.

| Module | Classified columns | Protection in production | Mask in copies | Retention |
|---|---|---|---|---|
| M01 Master data | none | — | — | — |
| M02 Profile | Name, birth year (year only, by design), city, headline, education, experience, enrolment year, scores, résumé file reference, activity log, referral contact (hashed); expected salary (confidential) | RLS: owner, staff, employers allowed by visibility and blocks, the organisation applied to, the placement officer of the institution. Detail tables follow the profile (T-084, T-085). Activity log: owner and staff only. | Name to `Person <id>`, birth year to its decade, salary to 2 significant digits, free text to `[redacted]`, dates to 1 January. | 3 years after last activity (BR-043), then erasure (BR-042). |
| M03 Jobs and applications | Cover note, screening answers, rejection reasons, search text; interview notes and offered salary (confidential) | RLS on `job_application` and its children: the candidate, the posting organisation, staff (T-089). | Redacted; salary rounded. | 3 years after the candidate's last activity; status history 7 years with reasons redacted on erasure. |
| M04 Administration | E-mail, phone, display name, login identifier; password hash (sensitive); IP, device and identifier hashes; audit detail | `user_account` under RLS. Credentials and login attempts are read by the login path before the user is known, so they hold only an Argon2id hash (`ck_` check on `$argon2id$`) and SHA-256 hashes. Audit rows hold ids and codes only. | E-mail to `masked.<id>@example.invalid`, phone to `+91` and the padded id, password to a fixed dummy hash. | Account life; login attempts 2 years; audit 7 years. |
| M05 Organisation and account | Billing e-mail; tax and registration identifiers (sensitive, stored as HMAC-SHA-256 token plus last 4 characters) | Raw identity numbers are never stored (REQ-092). The HMAC key is held outside the database. | E-mail masked; token and last 4 kept (already safe). | Organisation life; billing 8 years (tax law). |
| M06 Gig marketplace | Worker headline and base city, rating comments; earnings (confidential) | Grants; workers' public profile is meant to be seen. | Redacted; amounts rounded. | 3 years inactive; earnings 8 years. |
| M07 Licences, seats, devices and sessions | Device label, device fingerprint (hashed); session token (sensitive, SHA-256 only) | Devices: owner and staff (RLS). Sessions: token hash only, 64-hex check, so a stolen table gives no usable token. | Token re-hashed from the id; label redacted. | Sessions 1 year; devices until revoked. |
| M08 Sourcing and consultant requests | Request message; outreach body (confidential) | Grants; consultants act only through accepted requests (BR-016, BR-041). | Redacted. | Outreach bodies 90 days (REQ-092: message bodies only as long as audit needs). |
| M09 Subscriptions, wallet, payments and downloads | Invoice and refund amounts (confidential); download and view history | Card and bank data are never stored: only the gateway's reference and a SHA-256 of the event payload (REQ-092). Downloads and views under RLS; a candidate sees who downloaded them (T-065). | Amounts kept (not personal). | 8 years (tax law). |
| M10 Notifications, preferences and community | Notification payload, alert names, support tickets, community posts | Notifications, preferences and alerts: owner and staff (T-088). | Redacted. | Read notifications 1 year (`retention_purge`); posts 3 years inactive. |
| M11 Analytics | none: the facts hold ids, dates and codes | Analyst role sees only `an_*` and `mv_an_*` (T-066). | — | Refreshed from the source; erased people stay as anonymous counts. |

## 3 Threat model (REQ-109)

Scope: the PostgreSQL database and the roles that connect to it. The likelihood and impact ratings are the
author's judgement for review, not measured values.

| ID | Threat | Likelihood / impact | Control | Evidence | Residual risk |
|---|---|---|---|---|---|
| T-01 | A recruiter reads or changes another company's requirements, applications or candidates. | High / high | RLS on `job_requirement`, `job_application` and children, keyed on `app_org_ids()`, which reads effective-dated membership. | T-057, T-058, T-061, T-062, T-089 | The application must set `app.user_id` correctly; a wrong value is a full impersonation. |
| T-02 | A blocked employer or recruiter still finds the candidate (REQ-033, A-13). | Medium / high | `app_candidate_blocked_me()` in the profile policy; downloads and views check blocks; exclusion constraint stops duplicate blocks. | T-053 to T-055; seed validation V11 | Outreach already sent before the block is not recalled. |
| T-03 | Personal detail leaks through a side table even though the profile is hidden. | Medium / high | Detail tables (skills, education, experience, languages, institution, résumés, scores) defer to the profile policy; application children defer to the application policy. | T-084, T-085, T-089 | Tables outside RLS (`candidate_shortlist`, `outreach_recipient`, gig tables) rely on grants and the application. |
| T-04 | Stolen database copy or backup exposes passwords. | Low / critical | Argon2id hashes only, enforced by a check constraint; no reversible encryption of passwords. | `ck_credential_password_hash`; NFR-14 | Weak user passwords can still be guessed offline; Argon2id parameters slow this. |
| T-05 | Stolen session table lets an attacker reuse a session. | Low / high | Only SHA-256 of the token is stored (64-hex check); sessions expire and are revocable; revocations audited. | `ck_user_session_token_hash`; T-036 | A token stolen from the client is valid until it expires or is revoked. |
| T-06 | Account sharing beyond the licence: more devices than allowed, including under a race. | High / medium | `start_session` locks the user row, counts live devices and refuses above the limit; a trigger also blocks direct inserts. Refusals are audited. | T-032 to T-037; 1,000 concurrent logins ([concurrency report](../evidence/concurrency-and-recovery.md)) | None found in the test. |
| T-07 | A database administrator or a compromised superuser reads personal data. | Low / high | Not prevented: personal columns are not encrypted in the database. Mitigations: superuser access limited to operations staff, masked copies for everyone else, and the audit trail. | `mask_personal_data()`; T-083 | **Accepted deviation.** Column encryption would break search and RLS predicates on those columns. Revisit if the docket or the data protection officer requires it. |
| T-08 | A sensitive action leaves no trace because a caller forgot to log it. | Medium / high | The database writes the audit row itself, by trigger or inside the security-definer function, for every A-14 action it can see (section 4). `audit_event` is append-only. | T-006, T-033, T-086, T-087 | Data exports and successful logins are application events; logins are in `login_attempt`, exports must be written by the application. |
| T-09 | Money is created or lost: double debit, negative balance, edited ledger. | Medium / high | Ledger is append-only; the balance is written only by the ledger trigger under a row lock; refunds cannot exceed payments. | T-007, T-040 to T-046; 1,000 concurrent debits (NFR-08) | None found in the test. |
| T-10 | SQL injection through a security-definer function or a search-path trick. | Low / critical | All definer functions pin `search_path`; dynamic SQL uses `format(%I, %L)` only on catalogue names. | Catalogue check: 0 definer functions without a pinned path | The application's own queries are out of scope. |
| T-11 | Personal data kept longer than allowed. | Medium / medium | `retain:` tag on every personal column; `erasure_open_inactive`, `erasure_execute_due` and `retention_purge` (`92_retention.sql`). | T-078 to T-082 | The jobs must be scheduled by operations; a missed schedule delays erasure. |
| T-12 | Developers or testers see real people in a copy of the database. | Medium / high | Masking by tag, refused outside `_masked` copies. | T-083; trial run on a copy (14 names, 11 e-mails, 218 tokens rewritten) | A copy that is restored but not masked; the operations runbook must mask before access is granted. |

## 4 Audit design (REQ-035, A-14)

One append-only, monthly-partitioned table, `audit_event`, records who (actor), what (`audit_action` code),
on which row (`entity_table`, `entity_id`), for which organisation, and a small `detail` with ids and codes only.
It is kept 7 years. Status changes are in per-entity history tables instead (D-020).

| A-14 sensitive action | Recorded by | Action code |
|---|---|---|
| Login, failed login | `login_attempt` row (append-only, hashed identifier and IP) | — |
| Login refused at the device limit | `start_session` | `login_refused_device_limit` |
| Session revoked | `revoke_session` | `session_revoked` |
| Role change (platform role or organisation membership) | trigger `trg_audit_sensitive` | `role_granted`, `role_revoked` |
| Block, unblock | trigger | `user_blocked`, `user_unblocked` |
| Download | `record_profile_download` | `profile_downloaded` |
| Export | the application | `data_exported` |
| Verification decision | trigger, on a change of status only | `organisation_verified`, `organisation_rejected` |
| Licence and seat changes | trigger | `licence_changed`, `seat_assigned`, `seat_released` |
| Payment, refund, wallet adjustment | trigger | `payment_recorded`, `refund_recorded`, `wallet_adjusted` |
| Consent given or withdrawn | trigger (the consent row itself is also kept) | `consent_changed` |
| Password change | trigger, on update only | `password_changed` |
| Deletion | trigger on the 6 soft-delete tables; `erase_user` for erasure | `record_deleted`, `erasure_completed` |

The application role may insert audit rows but never update or delete them (T-006). It reads only rows about
itself or its organisation, unless it is staff.

## 5 Sub-roles inside an employer organisation (REQ-113, OOS-05)

**Out of scope.** Today an organisation member has one `org_member_role` (for example account admin or
recruiter), and the RLS helpers treat every active member of an organisation alike: any recruiter of
Northwind sees every Northwind requirement.

**Extension plan: permission sets on organisation membership.**

1. Add `permission` (lookup: `requirement.view_all`, `requirement.edit`, `candidate.download`, `wallet.spend`, ...)
   and `permission_set` with `permission_set_permission`, both owned by the organisation, with the usual audit
   columns.
2. Add `organisation_member_permission_set (organisation_member_id, permission_set_id, valid_during)`,
   effective-dated like membership, with an exclusion constraint against overlaps.
3. Add a helper `app_has_permission(p_org bigint, p_code text)`, security definer and STABLE like `app_org_ids()`.
   Change the policies from `organisation_id = ANY (app_org_ids())` to also require the permission, and add
   `job_requirement_assignee` for "only my requirements".
4. Seed one default permission set per existing `org_member_role`, so behaviour does not change when it is
   switched on.
5. Audit `permission_set` changes through `trg_audit_sensitive` as `role_granted` and `role_revoked`.

Cost: one more lookup per policy check. `app_org_ids()` is already evaluated once per statement through
`(SELECT ...)`, and the same pattern keeps the new helper cheap.

## 6 Access-test evidence (REQ-110, NFR-13)

`db/tests/rule_tests.sql` runs each access test as `talentra_app` with a real `app.user_id`, inside a transaction
that is rolled back. Read and write refusals: T-054 to T-066, T-084, T-085, T-088, T-089. Audit: T-006, T-033,
T-086, T-087. All pass; every `build.py --test` run writes the full result table to `docs/ddd/evidence/rule-tests-<database>.md`.

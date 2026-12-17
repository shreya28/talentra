# Step 5 · Business workflow analysis

> **Claude-drafted, awaiting review** (D-006).
> **Done when:** every must-have feature appears in at least one workflow (checked at the end).

Each workflow: trigger → steps (actor) → decisions → exceptions → outputs (tables written).

## WF-01 Candidate registration and login
- **Trigger:** a guest chooses to register.
- **Steps:** enter email or phone (ACT-04) → verify OTP → set password (hashed) → record consent per purpose → create `user_account`, `credential`, `candidate_profile` → login creates `user_session` on a registered `user_device`.
- **Decisions:** email already registered? device limit reached?
- **Exceptions:** duplicate email → refuse, no account created · OTP expired → resend, max 3 per hour · device limit reached → refuse the login, audit `login_refused_device_limit` (REQ-085) · 5 failed passwords → lock for 15 minutes, audit.
- **Outputs:** `user_account`, `credential`, `consent_record`, `user_device`, `user_session`, `login_attempt`, `audit_event`.

## WF-02 Profile building
- **Trigger:** candidate opens their profile.
- **Steps:** add education, experience, skills, languages, projects → upload or build a resume version → completion score recalculated.
- **Exceptions:** end date before start date → refused (check) · skill not in master data → saved as a pending suggestion for an Admin, not as free text.
- **Outputs:** `candidate_education`, `candidate_experience`, `candidate_skill`, `candidate_language`, `profile_project`, `resume_version`, `profile_completion`, `candidate_activity`.

## WF-03 Employer registration and verification
- **Trigger:** an employer registers an organisation.
- **Steps:** create `organisation` (status pending) → add locations and tax/registration identifiers → external verification (ACT-13) → Admin decides (ACT-02).
- **Exceptions:** verification service down → stays pending, retried with the same idempotency key · identifier already used by another organisation → flagged for Admin · rejected → reason recorded, may resubmit.
- **Outputs:** `organisation`, `organisation_location`, `organisation_identifier`, `verification_check`, `audit_event`.

## WF-04 Job requirement posting
- **Trigger:** employer or mapped recruiter creates a requirement.
- **Steps:** draft (positions, salary range, skills, questionnaire, consultant openness) → publish (debits a posting credit if the plan requires) → pause / close / fill.
- **Decisions:** organisation verified? wallet balance or entitlement available?
- **Exceptions:** unverified organisation → cannot publish · insufficient credits → stays draft · salary min > max → refused (check) · positions filled → auto-close.
- **Outputs:** `job_requirement`, `job_requirement_skill`, `questionnaire`, `questionnaire_question`, `job_requirement_status_history`, `wallet_ledger_entry`.

## WF-05 Application and pipeline
- **Trigger:** candidate applies, or a consultant submits an accepted candidate.
- **Steps:** apply with questionnaire answers → applied → shortlisted → interviewed → offered → joined; rejected possible from any open state; candidate may withdraw before offer acceptance.
- **Exceptions:** already applied (non-withdrawn) → refused (partial unique index) · requirement closed → refused · candidate has blocked the employer → the employer cannot see the application (RLS) · offer declined → rejected with reason.
- **Outputs:** `job_application`, `application_answer`, `application_status_history`, `interview`, `offer`, `notification`.

## WF-06 Sourcing and bulk outreach
- **Trigger:** recruiter searches candidates for a requirement.
- **Steps:** search (blocked candidates excluded) → shortlist → bulk outreach batch → each recipient debits an outreach credit → delivery status returns.
- **Exceptions:** insufficient credits → batch truncated to what the balance covers, rest marked `skipped_no_credit` · candidate blocked the organisation after shortlisting → recipient skipped · provider failure → retried 3 times, then `failed`.
- **Outputs:** `candidate_shortlist`, `outreach_batch`, `outreach_recipient`, `wallet_ledger_entry`, `notification_delivery`.

## WF-07 Consultant sourcing request
- **Trigger:** a consultant asks to source for a requirement open to consultants.
- **Steps:** request → employer accepts or declines → if accepted, the consultant sources and submits candidates.
- **Exceptions:** requirement not open to consultants → refused (check) · employer withdraws openness → open requests auto-declined · consultant request expires after 7 days without decision.
- **Outputs:** `consultant_request` (its status changes are checked by BR-003 and recorded in `audit_event`, D-020), `job_application` (submitted by consultant, BR-016).

## WF-08 Profile view and download
- **Trigger:** recruiter opens or downloads a profile.
- **Steps:** check not blocked → log view (append-only) → download debits a credit and logs actor, subject, time, ledger entry.
- **Exceptions:** blocked → not visible at all · insufficient credits → download refused · same profile downloaded again within 30 days → no second charge (entitlement rule, assumed).
- **Outputs:** `profile_view`, `profile_download`, `wallet_ledger_entry`.

## WF-09 Wallet recharge and refund
- **Trigger:** account admin recharges.
- **Steps:** create `payment_order` → gateway callback (idempotent by gateway reference) → on success, ledger credit → invoice.
- **Exceptions:** callback received twice → second ignored (unique gateway event id) · gateway down → order stays `pending`, expires after 30 min · refund → new negative ledger entry referencing the original; never an update.
- **Outputs:** `payment_order`, `payment_event`, `wallet_ledger_entry`, `invoice`, `refund`.

## WF-10 Licence, seats and sessions
- **Trigger:** account admin buys a subscription.
- **Steps:** subscription period created (no overlap per licence) → licence with max users and devices per user → seats assigned → each login counts active sessions.
- **Exceptions:** overlapping period → refused (exclusion constraint) · seat limit reached → assignment refused · lost device → admin revokes sessions (audited) · session idle > 30 days → expired by job.
- **Outputs:** `subscription_period`, `licence`, `licence_seat`, `user_session`, `audit_event`.

## WF-11 Gig request to rating
- **Trigger:** employer posts a gig request.
- **Steps:** gig request (window, price) → workers apply → requester accepts one → assignment + handoff reference to fulfilment → status reconciled → completed → requester rates.
- **Exceptions:** worker has an overlapping assignment → acceptance refused (exclusion constraint) · blacklisted worker → cannot apply · fulfilment cancels → assignment `cancelled_external` · earnings feed late → previous reconciled value kept with its timestamp.
- **Outputs:** `gig_request`, `gig_application`, `gig_assignment`, `gig_handoff`, `gig_earning_snapshot`, `gig_rating`, `gig_worker_list_entry`.

## WF-12 Blocking
- **Trigger:** candidate blocks a person or an organisation.
- **Steps:** create `user_block` → effective immediately for search, profile, download and outreach.
- **Exceptions:** unblock → `ended_at` set, history kept · blocked party had already downloaded the profile → the download record stays (audit) but no new access.
- **Outputs:** `user_block`, `audit_event`.

## WF-13 Notifications, alerts and support
- **Trigger:** a status change, a matching new job, or a user raises a ticket.
- **Steps:** notification created → delivery per channel by preference → status from provider; tickets move open → in progress → resolved → closed.
- **Exceptions:** user opted out of a channel → not sent · provider bounce → `failed`, no retry for hard bounces.
- **Outputs:** `notification`, `notification_delivery`, `job_alert`, `support_ticket`, `support_ticket_message`.

## WF-14 Erasure and retention
- **Trigger:** candidate requests deletion, or 3 years of inactivity (A-15).
- **Steps:** DPO-visible request → 30-day window → personal columns anonymised, profile soft-deleted, sessions revoked; audit, ledger and download history keep pseudonymous ids.
- **Exceptions:** open dispute or legal hold → paused with reason.
- **Outputs:** `erasure_request`, updated profile rows, `audit_event`.

## Exception catalogue (summary)

| Kind | Examples | Count |
|---|---|---|
| Cancel / withdraw | WF-05 withdraw, WF-07 auto-decline, WF-11 external cancel, WF-12 unblock | 4 |
| Refund / reversal | WF-09 refund entry | 1 |
| Retry | WF-03 verification, WF-06 provider, WF-01 OTP | 3 |
| Timeout / expiry | WF-07 7-day expiry, WF-09 30-min order expiry, WF-10 idle session | 3 |
| Limit reached | WF-01 device limit, WF-04 credits, WF-06 credits, WF-08 credits, WF-10 seats | 5 |
| Constraint refusal | WF-02 dates, WF-04 salary, WF-05 duplicate, WF-10 overlap, WF-11 overlap | 5 |
| Duplicate event | WF-09 callback twice | 1 |
| Privacy | WF-05 and WF-06 blocked, WF-12 prior download, WF-14 legal hold | 4 |

## Must-have feature coverage

| Must-have feature | Workflow |
|---|---|
| FEAT-01 profile | WF-02 |
| FEAT-04 search and alerts | WF-06, WF-13 |
| FEAT-05 apply with questionnaire | WF-05 |
| FEAT-06 pipeline tracking | WF-05 |
| FEAT-07 employer verification | WF-03 |
| FEAT-08 recruiter mapping | WF-04, WF-06 |
| FEAT-09 bulk outreach | WF-06 |
| FEAT-11 blocking | WF-12 |
| FEAT-12 wallet | WF-09 |
| FEAT-16 licences and devices | WF-01, WF-10 |
| FEAT-17 subscriptions | WF-10 |
| FEAT-20 notifications | WF-13 |
| FEAT-25 consent and erasure | WF-01, WF-14 |

All 13 must-have features appear in at least one workflow.

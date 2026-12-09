# Talentra — Data Model

The source of truth is `prisma/schema.prisma` (92 models), plus `prisma/sql/constraints.sql` for rules Prisma cannot express. No prior entity catalogue was supplied. This model is derived from the master brief and should be reconciled with one if it exists.

## Conventions

- Tables are snake_case and singular (`job_requirement`); each primary key is `id` (UUIDv7, which is time-ordered); each foreign key is `<table>_id`.
- Timestamps are `timestamptz`, stored in UTC. The UI displays them in the viewer's locale.
- Money is `Decimal(18,2)` paired with a `currency_code` (ISO 4217, checked by a regex). Card and bank credentials are never stored.
- Soft deletes use `deleted_at` where records must survive for audit, such as user accounts and resumes.
- Enums are PostgreSQL enums with snake_case names.

## Entities by module

| Module | Tables |
|---|---|
| 1. Master data | country, state, city, skill, qualification, industry, job_role, employment_type, work_type, language, reference_code, translation_key, translation |
| 4. Administration / identity | role, permission, role_permission, user_account, session, device, login_event, consent_record, audit_log, account_restriction |
| 5. Organisations | organisation (employer, consultancy, institution; parent hierarchy), organisation_location, organisation_member |
| 2. Candidate profile | candidate_profile, candidate_education, candidate_experience, candidate_skill, candidate_language, candidate_project, candidate_certification, resume_template, resume, assessment, candidate_assessment, course, course_enrolment, profile_view, candidate_activity, job_bookmark, referral, candidate_block |
| 3. Jobs & applications | job_requirement, job_requirement_skill, job_requirement_qualification, job_question, recruiter_assignment, application, application_answer, application_status_history, shortlist_entry, interview, interview_feedback, job_offer, job_search_history |
| 6. Gig marketplace | gig_request, gig_request_skill, gig_worker_profile, gig_worker_skill, gig_service_offering, gig_availability, gig_application, gig_assignment, gig_favourite, gig_blacklist, gig_rating |
| 7. Licences, seats, devices, sessions | licence, licence_seat (plus session and device above) |
| 8. Sourcing | sourcing_request, outreach_batch, outreach_recipient |
| 9. Subscriptions, wallet, payments | subscription_plan, plan_entitlement, subscription, wallet, wallet_ledger_entry, payment_order, invoice, refund, profile_download |
| 10. Notifications & community | notification_preference, job_alert, notification, notification_delivery, community_post, post_reaction, support_ticket, support_ticket_message, faq, referral_event |
| 11. Analytics | Read models are computed from the tables above. There are no separate tables yet. |

## Key relationships and rules

- **Who may work a job.**
  - Employers and account admins can work any job in their own organisation.
  - Recruiters need the same organisation **and** a `recruiter_assignment` row.
  - Consultants need `is_open_to_consultants = true` and status `published` or `paused`.
  - Within those jobs, a consultant sees only applications submitted by a member of their own consultancy (`application.sourced_by_id`). Direct applicants are never shown to consultancies, whatever their visibility setting.
  - Enforced in `src/lib/auth/policy.ts`.
- **Profile visibility.** `public`: any hiring role can find the profile in search. `employers_only`: employers and their recruiters only, not consultancies. `private`: not searchable, but visible to employers the candidate applied to. Profile strength (`completion_score`) is always derived from stored data (`src/lib/profile-score.ts`).
- **Candidate blocks.** `candidate_block` targets exactly one of `blocked_user_id` or `blocked_organisation_id` (database CHECK). A block overrides every other visibility rule.
- **Applications.**
  - Unique per (job, candidate).
  - Status changes follow the state machine in `src/lib/applications/status.ts`: applied → shortlisted → interview → offered → joined, with exits to rejected, withdrawn, cancelled and offer_declined.
  - Every change writes `application_status_history` and an audit row, and uses optimistic concurrency.
- **Wallets.** Each wallet belongs to exactly one owner: an organisation or a user. The balance must be ≥ 0. `wallet_ledger_entry` is append-only, carries a unique `idempotency_key` and records `balance_after`.
- **Licences.** `licence.seat_limit`, `devices_per_user` and `sessions_per_user` drive the limits at sign-in. A partial unique index allows one active seat per user per licence.
- **Resumes.** At most one primary resume per candidate (partial unique index). Each file is at most 5 MB.

## Rules enforced by the database (migration `integrity_constraints`)

- CHECK constraints:
  - Salary, experience and date ranges.
  - Positions > 0, and `published_at` must be set unless the job is a draft.
  - Scores within their range.
  - Non-zero ledger amounts and positive payments; invoice total = subtotal + tax.
  - Currency code format.
- Exactly-one-owner or target checks using `num_nonnulls(...) = 1`.
- Partial unique indexes (primary resume, active licence seat).
- `pg_trgm` GIN indexes on job title, user full name, organisation name and skill name, for fuzzy search.
- Append-only triggers on `audit_log` and `wallet_ledger_entry`. The only update allowed is the foreign key's `ON DELETE SET NULL`, with every other column unchanged.

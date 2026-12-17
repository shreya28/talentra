-- 95 Definitions for columns whose meaning is conventional (flags, ordering, dates). Kept in one file
-- so the main DDL stays readable; the dictionary generator reads them like any other comment.

-- Generic flags on master data: inactive values stay for history but are hidden from pick-lists.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['assessment', 'city', 'country', 'course', 'currency', 'industry', 'job_role', 'language', 'plan',
                           'qualification', 'resume_template', 'skill', 'state_region']
  LOOP
    EXECUTE format('COMMENT ON COLUMN %I.is_active IS %L', t,
      'Whether the value can be chosen for new records; inactive values stay so old records keep their meaning. e.g. true');
  END LOOP;
END $$;

COMMENT ON COLUMN language.sort_order IS 'Position in language pick-lists. e.g. 30';
COMMENT ON COLUMN faq.sort_order IS 'Position within its category. e.g. 10';
COMMENT ON COLUMN questionnaire_option.sort_order IS 'Position of the option under its question. e.g. 2';
COMMENT ON COLUMN questionnaire_question.sort_order IS 'Position of the question in the questionnaire. e.g. 1';
COMMENT ON COLUMN faq.is_published IS 'Whether the FAQ is shown to users. e.g. true';

COMMENT ON COLUMN organisation.public_ref IS 'Random identifier used in links and APIs instead of the sequential id (D-014). e.g. 9b2f1c7e-1d1a-4c55-9a0e-2f8d9c3b6a10';
COMMENT ON COLUMN job_requirement.public_ref IS 'Random identifier used in job links and APIs (D-014). e.g. 3c9d2a41-6f0e-4d7b-8a5c-1e2f3a4b5c6d';
COMMENT ON COLUMN gig_request.public_ref IS 'Random identifier used in gig links and APIs (D-014). e.g. 7e1a9c22-0b3d-4f5e-9a8b-6c7d8e9f0a1b';

COMMENT ON COLUMN assessment.code IS 'Stable identifier of the assessment. e.g. assess_sql';
COMMENT ON COLUMN course.code IS 'Stable identifier of the course. e.g. course_tally';
COMMENT ON COLUMN course.duration_hours IS 'Expected study time. e.g. 12.0';
COMMENT ON COLUMN course.provider_name IS 'Who delivers the course. e.g. Sample Learning Partner';
COMMENT ON COLUMN course_enrolment.enrolled_at IS 'When the candidate enrolled. e.g. 2026-11-02 10:15:00+05:30';

COMMENT ON COLUMN candidate_education.start_date IS 'When the course began. e.g. 2022-07-01 {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN candidate_experience.start_date IS 'First day in the job. e.g. 2020-01-06 {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN candidate_experience.title IS 'Job title as the candidate held it. e.g. Shift supervisor {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN candidate_experience.is_current IS 'Whether this is the candidate''s present job; true exactly when end_date is empty. e.g. true';
COMMENT ON COLUMN candidate_institution.enrolment_year IS 'Year the student joined the institution. e.g. 2022 {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN candidate_profile.is_open_to_work IS 'Whether the candidate is actively looking; employers can filter on it. e.g. true {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN profile_project.start_date IS 'When the project began. e.g. 2025-03-01';
COMMENT ON COLUMN profile_project.title IS 'Project name shown on the gig profile. e.g. Wedding shoot, Madurai';

COMMENT ON COLUMN credential.password_changed_at IS 'When the password was last set; drives forced rotation and invalidates older sessions. e.g. 2026-10-01 09:00:00+05:30';
COMMENT ON COLUMN login_attempt.is_success IS 'Whether the attempt signed the user in. e.g. false';
COMMENT ON COLUMN user_role.granted_at IS 'When the platform role was granted. e.g. 2026-01-15 12:00:00+05:30';
COMMENT ON COLUMN user_device.last_seen_at IS 'Last time a session on this device was used. NULL: never used since registration. e.g. 2026-12-15 08:30:00+05:30';
COMMENT ON COLUMN user_session.started_at IS 'When the session was created (login). e.g. 2026-12-15 08:30:00+05:30';
COMMENT ON COLUMN user_session.last_activity_at IS 'Last request on this session; the scheduler ends idle sessions (WF-10). e.g. 2026-12-15 09:10:00+05:30';
COMMENT ON COLUMN erasure_request.requested_at IS 'When the user or the retention job asked for erasure. e.g. 2026-12-01 10:00:00+05:30';
COMMENT ON COLUMN system_error_log.context IS 'Structured details for diagnosis, never personal data. NULL: none captured. e.g. {"job": "an_refresh"}';

COMMENT ON COLUMN feature_flag.flag_key IS 'Stable name the application checks. e.g. dashboard_aggregates';
COMMENT ON COLUMN feature_flag.description IS 'What switching the flag changes. e.g. Show organisation dashboard tiles';
COMMENT ON COLUMN feature_flag.is_enabled IS 'Whether the feature is on. e.g. false';
COMMENT ON COLUMN platform_setting.description IS 'What the setting controls and its unit. e.g. Device limit for users without a licence seat.';

COMMENT ON COLUMN organisation_location.is_headquarters IS 'Whether this is the registered head office; at most one per organisation. e.g. true';

COMMENT ON COLUMN job_requirement.experience_min_months IS 'Minimum experience asked for, in months. e.g. 24';
COMMENT ON COLUMN job_requirement_skill.is_mandatory IS 'Whether the skill is required (true) or a nice-to-have (false). e.g. true';
COMMENT ON COLUMN questionnaire_question.is_mandatory IS 'Whether an answer is required to submit the application. e.g. true';
COMMENT ON COLUMN questionnaire_option.option_text IS 'Answer choice as shown. e.g. Yes, I hold a forklift licence';
COMMENT ON COLUMN interview.scheduled_at IS 'Start time of the interview. e.g. 2026-12-20 11:00:00+05:30';
COMMENT ON COLUMN interview.duration_minutes IS 'Planned length. e.g. 45';
COMMENT ON COLUMN interview.is_cancelled IS 'Whether the interview was called off; cancelled rows stay for the history. e.g. false';
COMMENT ON COLUMN referral.expires_at IS 'When the referral link stops counting. e.g. 2027-01-15 00:00:00+05:30';
COMMENT ON COLUMN job_alert.alert_name IS 'Name the candidate gave the alert. e.g. Supervisor jobs in Chennai {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN job_alert.is_active IS 'Whether the alert still sends. e.g. true';
COMMENT ON COLUMN resume_version.version_no IS 'Version number within the candidate''s resumes, from 1. e.g. 3';
COMMENT ON COLUMN resume_version.is_primary IS 'Whether this is the resume sent by default; at most one per candidate. e.g. true';

COMMENT ON COLUMN gig_request.title IS 'Short title shown to gig workers. e.g. Store launch photographer';
COMMENT ON COLUMN gig_request.description IS 'What the worker must do. e.g. Cover the Coimbatore store launch.';
COMMENT ON COLUMN gig_worker_profile.is_available IS 'Whether the worker is taking gigs at all; detailed windows are in gig_availability. e.g. true';
COMMENT ON COLUMN gig_rating.editable_until IS 'Last moment the rater may change the rating (BR-014). e.g. 2026-12-27 18:00:00+05:30';

COMMENT ON COLUMN licence_seat.assigned_at IS 'When the user was given the seat. e.g. 2026-11-15 10:00:00+05:30';
COMMENT ON COLUMN subscription.is_auto_renew IS 'Whether the scheduler renews the subscription at period end. e.g. true';
COMMENT ON COLUMN payment_order.expires_at IS 'When an unpaid order lapses and moves to expired. e.g. 2026-12-15 11:00:00+05:30';
COMMENT ON COLUMN invoice.issued_at IS 'Invoice date for GST. e.g. 2026-12-15 10:31:00+05:30';
COMMENT ON COLUMN invoice_line.line_no IS 'Line number within the invoice, from 1. e.g. 1';
COMMENT ON COLUMN invoice_line.quantity IS 'Units billed. e.g. 100';
COMMENT ON COLUMN invoice_line.unit_amount IS 'Price per unit before tax. e.g. 10.00 {class:confidential, mask:none, retain:8y}';
COMMENT ON COLUMN invoice_line.line_amount IS 'quantity × unit_amount; the lines add up to the invoice taxable amount (BR-023). e.g. 1000.00 {class:confidential, mask:none, retain:8y}';
COMMENT ON COLUMN refund.amount IS 'Amount returned; all refunds of a payment together never exceed it (BR-024). e.g. 500.00 {class:confidential, mask:none, retain:8y}';
COMMENT ON COLUMN integration_event.payload_sha256 IS 'Hash of the message body, for de-duplication and tamper checks; the body itself is not stored. e.g. 9f86d081884c7d65…';
COMMENT ON COLUMN external_reference.entity_table IS 'Table of the Talentra record the external id belongs to. e.g. organisation';

COMMENT ON COLUMN an_dim_date.calendar_date IS 'The day. e.g. 2026-12-15';
COMMENT ON COLUMN an_dim_date.calendar_year IS 'Calendar year. e.g. 2026';
COMMENT ON COLUMN an_dim_date.calendar_quarter IS 'Calendar quarter, 1 to 4. e.g. 4';
COMMENT ON COLUMN an_dim_date.calendar_month IS 'Month, 1 to 12. e.g. 12';
COMMENT ON COLUMN an_dim_date.iso_week IS 'ISO week number. e.g. 51';
COMMENT ON COLUMN an_dim_date.iso_day_of_week IS 'ISO day, 1 Monday to 7 Sunday. e.g. 2';
COMMENT ON COLUMN an_dim_date.is_weekend IS 'Saturday or Sunday. e.g. false';
COMMENT ON COLUMN an_dim_city.city_name IS 'English city name at the last refresh. e.g. Chennai';
COMMENT ON COLUMN an_dim_city.state_code IS 'State code. e.g. TN';
COMMENT ON COLUMN an_dim_city.country_iso2 IS 'Country code. e.g. IN';
COMMENT ON COLUMN an_dim_job_category.category_code IS 'Job category code. e.g. permanent';
COMMENT ON COLUMN an_dim_job_category.category_name IS 'English category name at the last refresh. e.g. Permanent';
COMMENT ON COLUMN an_dim_organisation.display_name IS 'Organisation name during this version. e.g. Northwind Logistics';
COMMENT ON COLUMN an_dim_organisation.organisation_type_code IS 'Organisation type during this version. e.g. employer';
COMMENT ON COLUMN an_dim_organisation.verification_status_code IS 'Verification status during this version. e.g. verified';
COMMENT ON COLUMN an_dim_organisation.is_current IS 'Whether this is the open version; true exactly when valid_during has no end. e.g. true';
COMMENT ON COLUMN an_fact_application.current_status_code IS 'Status of the application at the last refresh. e.g. shortlisted';
COMMENT ON COLUMN an_fact_application.reached_shortlist IS 'Whether the application was ever shortlisted. e.g. true';
COMMENT ON COLUMN an_fact_application.reached_interview IS 'Whether the application ever reached interview. e.g. false';
COMMENT ON COLUMN an_fact_application.reached_offer IS 'Whether an offer was ever made. e.g. false';
COMMENT ON COLUMN an_fact_application.is_joined IS 'Whether the candidate joined. e.g. false';
COMMENT ON COLUMN an_fact_application.is_via_consultant IS 'Whether a consultant submitted the application. e.g. false';
COMMENT ON COLUMN an_refresh_log.object_name IS 'Analytics object refreshed. e.g. an_fact_application';
COMMENT ON COLUMN an_refresh_log.started_at IS 'When the run began. e.g. 2026-12-15 01:00:00+00';

-- Classification for free-text and contextual columns that can carry personal data (step 12).
-- Appends the tag to the column's existing definition.
DO $$
DECLARE r record; v_old text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('candidate_education', 'institution_name', 'personal, mask:none, retain:3y_inactive'),
    ('candidate_education', 'grade_text', 'personal, mask:none, retain:3y_inactive'),
    ('candidate_experience', 'employer_name', 'personal, mask:none, retain:3y_inactive'),
    ('application_status_history', 'reason', 'personal, mask:redact, retain:7y'),
    ('consultant_request', 'message', 'personal, mask:redact, retain:3y'),
    ('audit_event', 'detail', 'personal, mask:redact, retain:7y'),
    ('candidate_activity', 'detail', 'personal, mask:redact, retain:1y'),
    ('notification', 'payload', 'personal, mask:redact, retain:1y'),
    ('user_device', 'device_label', 'personal, mask:redact, retain:until_revoked'),
    ('organisation_location', 'address_line', 'internal, mask:none, retain:account_life'),
    ('organisation', 'display_name', 'public, mask:none, retain:account_life'),
    ('organisation', 'website_url', 'public, mask:none, retain:account_life'),
    ('job_requirement', 'salary_min', 'public, mask:none, retain:7y'),
    ('job_requirement', 'salary_max', 'public, mask:none, retain:7y')
  ) AS v(t, c, tag)
  LOOP
    SELECT col_description(format('%I', r.t)::regclass, a.attnum) INTO v_old
    FROM pg_attribute a WHERE a.attrelid = format('%I', r.t)::regclass AND a.attname = r.c;
    IF v_old IS NULL THEN RAISE EXCEPTION 'column %.% has no definition to tag', r.t, r.c; END IF;
    EXECUTE format('COMMENT ON COLUMN %I.%I IS %L', r.t, r.c, regexp_replace(v_old, '\s*\{[^}]*\}\s*$', '') || ' {class:' || r.tag || '}');
  END LOOP;
END $$;

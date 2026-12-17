-- 03 Golden dataset (step 14 "go deeper"): a small, hand-made dataset whose query answers are known in
-- advance. Every person is fictional; emails use the reserved .test domain. The tests in db/tests rely
-- on these exact rows. All rules and triggers are active while it loads, so loading it is itself a test.
SELECT set_config('app.user_id', '1', true);

-- People (persona cards in docs/ddd/step-02).
INSERT INTO user_account (id, email, phone_e164, phone_country_id, display_name, account_status_id, registration_channel_id, preferred_language_id)
OVERRIDING SYSTEM VALUE
SELECT v.id, v.email, v.phone, CASE WHEN v.phone IS NOT NULL THEN (SELECT id FROM country WHERE iso2 = 'IN') END, v.name,
       lookup_id('account_status', 'active'), lookup_id('registration_channel', v.channel), (SELECT id FROM language WHERE code = v.lang)
FROM (VALUES
  (101, 'priya@golden.test', '+919800000101', 'பிரியா கண்ணன்', 'self', 'ta'),
  (102, 'arjun@golden.test', NULL, 'Arjun Mehta', 'admin_created', 'en'),
  (103, 'meera@golden.test', NULL, 'Meera Iyer', 'self', 'en'),
  (104, 'ravi@golden.test', NULL, 'Ravi Shankar', 'admin_created', 'en'),
  (105, 'lakshmi@golden.test', NULL, 'Lakshmi Narayanan', 'admin_created', 'ta'),
  (106, 'karthik@golden.test', '+919800000106', 'Karthik Raja', 'self', 'ta'),
  (107, 'ananya@golden.test', NULL, 'Ananya Sharma', 'self', 'hi'),
  (108, 'rahul@golden.test', NULL, 'राहुल वर्मा', 'self', 'hi'),
  (109, 'deepa@golden.test', NULL, 'Deepa Murugan', 'placement_officer_bulk', 'ta'),
  (110, 'sanjay@golden.test', NULL, 'Sanjay Rao', 'admin_created', 'en'),
  (111, 'admin@golden.test', NULL, 'Platform Admin', 'admin_created', 'en')
) AS v(id, email, phone, name, channel, lang);

INSERT INTO credential (user_account_id, login_identifier, password_hash)
SELECT id, email, '$argon2id$v=19$m=65536,t=3,p=4$c2FtcGxlc2FsdA$Z29sZGVuLWZpeHR1cmUtbm90LWEtcmVhbC1oYXNo' FROM user_account WHERE id BETWEEN 101 AND 111;

INSERT INTO user_role (user_account_id, platform_role_id)
SELECT v.uid, lookup_id('platform_role', v.role)
FROM (VALUES (101, 'candidate'), (102, 'recruiter'), (103, 'consultant'), (104, 'account_admin'), (105, 'placement_officer'),
             (106, 'candidate'), (106, 'gig_worker'), (107, 'candidate'), (108, 'candidate'), (109, 'candidate'),
             (110, 'recruiter'), (111, 'admin')) AS v(uid, role);

INSERT INTO consent_record (user_account_id, consent_purpose_id, is_granted, policy_version)
SELECT u.id, lookup_id('consent_purpose', p.code), p.granted, '2026.1'
FROM user_account u CROSS JOIN (VALUES ('account_service', true), ('profile_visible_to_employers', true), ('marketing', false)) AS p(code, granted)
WHERE u.id BETWEEN 101 AND 111;

-- Organisations: two verified employers, one unverified, one institution.
INSERT INTO organisation (legal_name, display_name, organisation_type_id, industry_id, company_size_band_id, website_url, verification_status_id, verified_at)
VALUES
  ('Northwind Logistics Private Limited', 'Northwind Logistics', lookup_id('organisation_type', 'employer'), (SELECT id FROM industry WHERE code = 'logistics'),
   lookup_id('company_size_band', 'size_201_1000'), 'https://northwind.example.in', lookup_id('verification_status', 'verified'), now() - interval '90 days'),
  ('Kaveri Retail Private Limited', 'Kaveri Retail', lookup_id('organisation_type', 'employer'), (SELECT id FROM industry WHERE code = 'retail'),
   lookup_id('company_size_band', 'size_1001_5000'), 'https://kaveri.example.in', lookup_id('verification_status', 'verified'), now() - interval '60 days'),
  ('Unverified Startup LLP', 'Unverified Startup', lookup_id('organisation_type', 'employer'), (SELECT id FROM industry WHERE code = 'information_technology'),
   lookup_id('company_size_band', 'size_1_10'), NULL, lookup_id('verification_status', 'pending'), NULL),
  ('Sample Institute of Technology', 'Sample Institute of Technology', lookup_id('organisation_type', 'educational_institution'), NULL,
   NULL, NULL, lookup_id('verification_status', 'verified'), now() - interval '200 days');

CREATE TEMP TABLE g_org ON COMMIT DROP AS SELECT id, display_name FROM organisation;

INSERT INTO organisation_location (organisation_id, city_id, address_line, postal_code, is_headquarters)
SELECT o.id, (SELECT id FROM city WHERE search_name = v.city), v.addr, v.pin, true
FROM (VALUES ('Northwind Logistics', 'chennai', '12 Sample Industrial Estate', '600032'),
             ('Kaveri Retail', 'coimbatore', '4 Sample Main Road', '641018'),
             ('Sample Institute of Technology', 'coimbatore', '1 Campus Road', '641004')) AS v(org, city, addr, pin)
JOIN g_org o ON o.display_name = v.org;

INSERT INTO organisation_identifier (organisation_id, identifier_type_id, value_token, value_last4)
SELECT o.id, lookup_id('identifier_type', 'gstin'), encode(digest('golden-gstin-' || o.id, 'sha256'), 'hex'), lpad(o.id::text, 4, '0')
FROM g_org o WHERE o.display_name IN ('Northwind Logistics', 'Kaveri Retail');

-- Memberships (effective-dated). Arjun's earlier stint at Kaveri ended, so he must not see Kaveri data now.
INSERT INTO organisation_member (organisation_id, user_account_id, org_member_role_id, valid_during)
SELECT o.id, v.uid, lookup_id('org_member_role', v.role), tstzrange(now() - v.since, v.until, '[)')
FROM (VALUES ('Northwind Logistics', 102, 'recruiter', interval '400 days', NULL::timestamptz),
             ('Kaveri Retail', 102, 'recruiter', interval '900 days', now() - interval '401 days'),
             ('Northwind Logistics', 104, 'account_admin', interval '400 days', NULL),
             ('Northwind Logistics', 104, 'employer', interval '400 days', NULL),
             ('Kaveri Retail', 110, 'recruiter', interval '300 days', NULL),
             ('Sample Institute of Technology', 105, 'placement_officer', interval '300 days', NULL)) AS v(org, uid, role, since, until)
JOIN g_org o ON o.display_name = v.org;

INSERT INTO customer_account (organisation_id, owner_user_account_id, account_status_id, billing_email)
SELECT o.id, NULL, lookup_id('account_status', 'active'), 'accounts@' || lower(split_part(o.display_name, ' ', 1)) || '.golden.test'
FROM g_org o WHERE o.display_name IN ('Northwind Logistics', 'Kaveri Retail')
UNION ALL SELECT NULL, 103, lookup_id('account_status', 'active'), 'meera@golden.test';

-- Candidate profiles.
INSERT INTO candidate_profile (user_account_id, full_name, headline, birth_year, current_city_id, total_experience_months,
                               expected_salary_amount, expected_salary_currency_id, notice_period_days, profile_visibility_id, completion_score)
SELECT v.uid, v.name, v.headline, v.yob, (SELECT id FROM city WHERE search_name = v.city), v.exp, v.sal,
       CASE WHEN v.sal IS NOT NULL THEN (SELECT id FROM currency WHERE code = 'INR') END, v.notice, lookup_id('profile_visibility', v.vis), v.score
FROM (VALUES
  (101, 'பிரியா கண்ணன்', 'Warehouse supervisor, 6 years', 1995, 'chennai', 72, 600000.00, 60, 'visible_to_all_employers', 90),
  (106, 'Karthik Raja', 'Photographer and video editor', 1998, 'coimbatore', 48, NULL, NULL, 'visible_to_all_employers', 70),
  (107, 'Ananya Sharma', 'Store operations', 1997, 'chennai', 40, 420000.00, 30, 'visible_on_application_only', 80),
  (108, 'राहुल वर्मा', 'Backend developer', 1996, 'new delhi', 60, 1500000.00, 90, 'hidden', 85),
  (109, 'Deepa Murugan', 'Final-year BE student', 2004, 'coimbatore', 0, NULL, NULL, 'visible_on_application_only', 60)
) AS v(uid, name, headline, yob, city, exp, sal, notice, vis, score);

CREATE TEMP TABLE g_cp ON COMMIT DROP AS SELECT id, user_account_id AS uid FROM candidate_profile;

INSERT INTO candidate_skill (candidate_profile_id, skill_id, proficiency_level_id, years_used)
SELECT c.id, (SELECT id FROM skill WHERE code = v.skill), lookup_id('proficiency_level', v.lvl), v.yrs
FROM (VALUES (101, 'inventory_management', 'expert', 6.0), (101, 'forklift_operation', 'advanced', 4.0), (101, 'tamil_communication', 'expert', NULL),
             (106, 'photography', 'expert', 5.0), (106, 'video_editing', 'advanced', 3.0), (107, 'customer_service', 'advanced', 3.0),
             (108, 'postgresql', 'expert', 5.0), (108, 'go', 'advanced', 3.0), (109, 'python', 'intermediate', 1.0)) AS v(uid, skill, lvl, yrs)
JOIN g_cp c ON c.uid = v.uid;

INSERT INTO candidate_education (candidate_profile_id, qualification_id, institution_name, institution_organisation_id, field_of_study, start_date, end_date)
SELECT c.id, (SELECT id FROM qualification WHERE code = 'be_btech'), 'Sample Institute of Technology',
       (SELECT id FROM g_org WHERE display_name = 'Sample Institute of Technology'), 'Computer Science', date '2022-07-01', NULL
FROM g_cp c WHERE c.uid = 109;
INSERT INTO candidate_institution (candidate_profile_id, institution_organisation_id, enrolment_year, graduation_year)
SELECT c.id, (SELECT id FROM g_org WHERE display_name = 'Sample Institute of Technology'), 2022, 2026 FROM g_cp c WHERE c.uid = 109;

INSERT INTO candidate_experience (candidate_profile_id, employer_name, employer_organisation_id, job_role_id, title, start_date, end_date, is_current)
SELECT c.id, 'Northwind Logistics', (SELECT id FROM g_org WHERE display_name = 'Northwind Logistics'), (SELECT id FROM job_role WHERE code = 'warehouse_supervisor'),
       'Shift supervisor', date '2020-01-06', NULL, true
FROM g_cp c WHERE c.uid = 101;

-- Priya works at Northwind and blocks it, so Northwind recruiters must not find her (REQ-033).
INSERT INTO user_block (blocker_user_account_id, blocked_organisation_id)
VALUES (101, (SELECT id FROM g_org WHERE display_name = 'Northwind Logistics'));

-- Requirements: Northwind open to consultants; Kaveri store manager; a Northwind draft.
INSERT INTO job_requirement (organisation_id, posted_by_user_account_id, job_category_id, job_role_id, title, description, language_id,
  employment_type_id, work_type_id, city_id, positions_total, salary_min, salary_max, salary_currency_id, experience_min_months,
  job_requirement_status_id, is_open_to_consultant)
SELECT (SELECT id FROM g_org WHERE display_name = v.org), v.poster, lookup_id('job_category', v.cat), (SELECT id FROM job_role WHERE code = v.role),
  v.title, v.descr, (SELECT id FROM language WHERE code = 'en'), lookup_id('employment_type', 'full_time'), lookup_id('work_type', 'onsite'),
  (SELECT id FROM city WHERE search_name = v.city), v.pos, v.smin, v.smax, (SELECT id FROM currency WHERE code = 'INR'), 24,
  lookup_id('job_requirement_status', v.status), v.consultant
FROM (VALUES
  ('Northwind Logistics', 102, 'permanent', 'warehouse_supervisor', 'Warehouse Supervisor', 'Lead a team of 12 pickers in our Chennai hub.', 'chennai', 2, 400000.00, 550000.00, 'published', true),
  ('Kaveri Retail', 110, 'permanent', 'store_manager', 'Store Manager', 'Run a 40-person store in Coimbatore.', 'coimbatore', 1, 500000.00, 700000.00, 'published', false),
  ('Northwind Logistics', 104, 'general_staffing', 'forklift_operator', 'Forklift Operator', 'Night shift forklift operators.', 'chennai', 5, 240000.00, 300000.00, 'draft', false)
) AS v(org, poster, cat, role, title, descr, city, pos, smin, smax, status, consultant);

CREATE TEMP TABLE g_req ON COMMIT DROP AS SELECT id, title FROM job_requirement;

-- Applications and pipeline moves (each UPDATE must be a legal transition and writes history).
INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id)
SELECT (SELECT id FROM g_req WHERE title = v.req), c.id, v.uid, lookup_id('application_status', 'applied')
FROM (VALUES (101, 'Store Manager'), (107, 'Warehouse Supervisor'), (106, 'Warehouse Supervisor')) AS v(uid, req)
JOIN g_cp c ON c.uid = v.uid;

UPDATE job_application SET application_status_id = lookup_id('application_status', 'shortlisted')
WHERE candidate_profile_id = (SELECT id FROM g_cp WHERE uid = 101);
UPDATE job_application SET application_status_id = lookup_id('application_status', 'withdrawn')
WHERE candidate_profile_id = (SELECT id FROM g_cp WHERE uid = 106);

-- Meera asks to source for the Northwind role; Ravi accepts.
INSERT INTO consultant_request (job_requirement_id, consultant_user_account_id, consultant_request_status_id, message, expires_at)
VALUES ((SELECT id FROM g_req WHERE title = 'Warehouse Supervisor'), 103, lookup_id('consultant_request_status', 'requested'),
        'Supervisors in my Chennai network', now() + interval '7 days');
UPDATE consultant_request SET consultant_request_status_id = lookup_id('consultant_request_status', 'accepted'),
       decided_at = now(), decided_by_user_account_id = 104;

-- Northwind: team plan, licence with 2 seats and 2 devices per user, wallet recharged with 100 credits.
INSERT INTO subscription (customer_account_id, plan_id, subscription_status_id)
SELECT a.id, (SELECT id FROM plan WHERE code = 'sample_team_annual'), lookup_id('subscription_status', 'active')
FROM customer_account a JOIN g_org o ON o.id = a.organisation_id WHERE o.display_name = 'Northwind Logistics';
INSERT INTO licence (customer_account_id, subscription_id, licence_status_id, max_users, max_devices_per_user)
SELECT s.customer_account_id, s.id, lookup_id('licence_status', 'active'), 2, 2 FROM subscription s;
INSERT INTO subscription_period (subscription_id, licence_id, active_during, amount_charged, currency_id)
SELECT s.id, l.id, tstzrange(date_trunc('day', now()) - interval '30 days', date_trunc('day', now()) + interval '335 days', '[)'), 120000.00,
       (SELECT id FROM currency WHERE code = 'INR')
FROM subscription s JOIN licence l ON l.subscription_id = s.id;
INSERT INTO licence_seat (licence_id, user_account_id) SELECT l.id, v.uid FROM licence l CROSS JOIN (VALUES (102), (104)) AS v(uid);

INSERT INTO wallet (customer_account_id) SELECT id FROM customer_account;
INSERT INTO payment_order (customer_account_id, payment_order_status_id, amount, currency_id, credits_to_add, gateway_name, gateway_order_ref, idempotency_key, expires_at)
SELECT a.id, lookup_id('payment_order_status', 'created'), 1180.00, (SELECT id FROM currency WHERE code = 'INR'), 100, 'sample_gateway', 'order_golden_1',
       'golden-recharge-1', now() + interval '30 minutes'
FROM customer_account a JOIN g_org o ON o.id = a.organisation_id WHERE o.display_name = 'Northwind Logistics';
UPDATE payment_order SET payment_order_status_id = lookup_id('payment_order_status', 'pending');
INSERT INTO payment_event (payment_order_id, gateway_event_id, event_type, payload_sha256)
SELECT id, 'evt_golden_1', 'payment.captured', encode(digest('golden', 'sha256'), 'hex') FROM payment_order;
UPDATE payment_order SET payment_order_status_id = lookup_id('payment_order_status', 'succeeded');
INSERT INTO wallet_ledger_entry (wallet_id, ledger_entry_type_id, credits, balance_after, payment_order_id)
SELECT w.id, lookup_id('ledger_entry_type', 'recharge'), 100, 0, p.id
FROM payment_order p JOIN wallet w ON w.customer_account_id = p.customer_account_id;
INSERT INTO invoice (customer_account_id, invoice_number, payment_order_id, currency_id, taxable_amount, tax_amount, total_amount)
SELECT p.customer_account_id, 'GOLDEN/2026-27/000001', p.id, p.currency_id, 1000.00, 180.00, 1180.00 FROM payment_order p;
INSERT INTO invoice_line (invoice_id, line_no, description, quantity, unit_amount, line_amount)
SELECT id, 1, '100 platform credits', 100, 10.00, 1000.00 FROM invoice;

-- Devices and a session for Arjun (licence seat holder).
INSERT INTO user_device (user_account_id, device_fingerprint_hash, device_platform_id, device_label)
SELECT 102, encode(digest('arjun-device-' || n, 'sha256'), 'hex'), lookup_id('device_platform', 'web'), 'Golden device ' || n
FROM generate_series(1, 3) AS n;
SELECT start_session(102, d.id, l.id, encode(digest('arjun-token-1', 'sha256'), 'hex'))
FROM user_device d, licence l WHERE d.device_label = 'Golden device 1';

-- Arjun (Northwind) downloads Ananya's profile twice: one charge, then a free re-download within the window (BR-025).
SELECT set_config('app.user_id', '102', true);
SELECT record_profile_download((SELECT id FROM g_cp WHERE uid = 107), 102, (SELECT id FROM g_org WHERE display_name = 'Northwind Logistics'));
SELECT record_profile_download((SELECT id FROM g_cp WHERE uid = 107), 102, (SELECT id FROM g_org WHERE display_name = 'Northwind Logistics'));
SELECT set_config('app.user_id', '1', true);

-- Gig: Kaveri needs a photographer; Karthik applies and is accepted.
INSERT INTO gig_worker_profile (user_account_id, headline, base_city_id, service_radius_km)
VALUES (106, 'Event photographer, weekends', (SELECT id FROM city WHERE search_name = 'coimbatore'), 30);
INSERT INTO gig_service (gig_worker_profile_id, skill_id, rate_amount, currency_id, rate_unit_id)
SELECT g.id, (SELECT id FROM skill WHERE code = 'photography'), 1500.00, (SELECT id FROM currency WHERE code = 'INR'), lookup_id('rate_unit', 'per_hour')
FROM gig_worker_profile g;
INSERT INTO gig_request (organisation_id, requested_by_user_account_id, skill_id, title, description, language_id, city_id, work_window,
                         requester_time_zone, price_type_id, price_amount, currency_id, gig_request_status_id)
VALUES ((SELECT id FROM g_org WHERE display_name = 'Kaveri Retail'), 110, (SELECT id FROM skill WHERE code = 'photography'),
        'Store launch photographer', 'Cover the Coimbatore store launch.', (SELECT id FROM language WHERE code = 'en'),
        (SELECT id FROM city WHERE search_name = 'coimbatore'),
        tstzrange(date_trunc('day', now()) + interval '5 days 4 hours 30 minutes', date_trunc('day', now()) + interval '5 days 10 hours 30 minutes', '[)'),
        'Asia/Kolkata', lookup_id('price_type', 'fixed'), 6000.00, (SELECT id FROM currency WHERE code = 'INR'), lookup_id('gig_request_status', 'draft'));
UPDATE gig_request SET gig_request_status_id = lookup_id('gig_request_status', 'published'), published_at = now();
INSERT INTO gig_application (gig_request_id, gig_worker_profile_id, gig_application_status_id)
SELECT r.id, g.id, lookup_id('gig_application_status', 'applied') FROM gig_request r, gig_worker_profile g;
UPDATE gig_application SET gig_application_status_id = lookup_id('gig_application_status', 'accepted'), decided_at = now();
INSERT INTO gig_assignment (gig_application_id, gig_request_id, gig_worker_profile_id, work_window, gig_assignment_status_id)
SELECT a.id, a.gig_request_id, a.gig_worker_profile_id, r.work_window, lookup_id('gig_assignment_status', 'assigned')
FROM gig_application a JOIN gig_request r ON r.id = a.gig_request_id;

SELECT setval(pg_get_serial_sequence('user_account', 'id'), 1000);

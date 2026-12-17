-- 10 Data generator (REQ-094, REQ-096). Run by `python db/build.py --scale <s>`; s = 1 is laptop scale:
--   1,000,000 candidate profiles, 100,000 job requirements, 5,000,000 applications, plus the rows that
--   hang off them (skills, histories, views, downloads, wallets, sessions, notifications, gigs).
-- psql variables: :scale (fraction of laptop scale), :rseed (random seed, -1 to 1). Same seed and scale
-- give the same data.
--
-- How it keeps the rules: user triggers are disabled during the bulk load, for speed, so the generator
-- obeys every rule by construction (published-only applications, legal status paths written to the
-- history tables, joined <= positions, ledger balances computed in order, at most 2 live devices per
-- user, ...). Constraints and foreign keys stay on. db/tests/validate_seed.sql then proves the rules
-- hold on the generated data.
--
-- Distributions (stated, D-023; the docket's own distributions are in the missing §8-12, Q-01):
--   timeline 2022-01-01 to now, volume growing linearly (registration time = sqrt of a uniform draw);
--   requirement popularity is skewed (index = n * u^2.3: the top 20 % of requirements get ~60 % of applications);
--   60 % of candidates ever apply; cities weighted to the metros; 7 name scripts;
--   application outcomes depend on whether the requirement is still open (see section 8).
-- Deliberate data-quality issues (B60): 1 % duplicate people (second account, e-mail variant, same name
--   and birth year), 0.5 % re-posted duplicate requirements, 3 % accounts inactive for over 3 years
--   (erasure candidates), names in Tamil, Devanagari, Telugu, Kannada, Malayalam and Bengali scripts,
--   initials and apostrophes, missing optional fields ("not given" NULLs).
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET synchronous_commit = off;
SET work_mem = '256MB';
SET maintenance_work_mem = '1GB';
SELECT set_config('app.user_id', '1', false);
SELECT setseed(:rseed);

CREATE TEMP TABLE g_log (step text, rows bigint, at timestamptz DEFAULT clock_timestamp());
INSERT INTO g_log VALUES ('start', 0);
CREATE FUNCTION pg_temp.mark(p_step text, p_rows bigint) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_prev timestamptz := (SELECT max(at) FROM g_log);
BEGIN
  INSERT INTO g_log (step, rows) VALUES (p_step, p_rows);
  RETURN format('%-30s %13s rows %7s s', p_step, to_char(p_rows, 'FM999,999,999'), round(extract(epoch FROM clock_timestamp() - v_prev)::numeric, 1));
END $$;

SELECT greatest(200, round(1000000 * :scale))::int AS n_cand,
       greatest(20, round(100000 * :scale))::int AS n_req,
       greatest(1000, round(5000000 * :scale))::int AS n_app,
       greatest(40, round(20000 * :scale))::int AS n_org,
       greatest(10, round(2000 * :scale))::int AS n_cons,
       greatest(1, :scale)::numeric AS vol \gset
-- Id layout: generated rows use explicit ids above the golden data, so related ids are arithmetic.
--   candidate k (1..n_cand): user 10000+k, profile 1000+k
--   organisation o (1..n_org): id 1000+o; member users 10000+n_cand+2o-1 and +2o; admin 10000+n_cand+2*n_org+o
--   independent consultant c: user 10000+n_cand+3*n_org+c; customer account / wallet 1000+n_org+c
SELECT 10000 + :n_cand AS u_org, 10000 + :n_cand + 2 * :n_org AS u_admin, 10000 + :n_cand + 3 * :n_org AS u_cons \gset

CREATE FUNCTION pg_temp.t_at(r double precision) RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT timestamptz '2022-01-01 00:00+00' + (now() - timestamptz '2022-01-01 00:00+00') * sqrt(greatest(r, 0)) $$;
CREATE FUNCTION pg_temp.hex64(p text) RETURNS char(64) LANGUAGE sql IMMUTABLE AS $$ SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

-- Lookup ids used in hot paths.
SELECT lookup_id('application_status', 'applied') AS st_applied, lookup_id('application_status', 'shortlisted') AS st_short,
       lookup_id('application_status', 'interviewed') AS st_int, lookup_id('application_status', 'offered') AS st_off,
       lookup_id('application_status', 'joined') AS st_joined, lookup_id('application_status', 'rejected') AS st_rej,
       lookup_id('application_status', 'withdrawn') AS st_wd,
       lookup_id('job_requirement_status', 'draft') AS rs_draft, lookup_id('job_requirement_status', 'published') AS rs_pub,
       lookup_id('job_requirement_status', 'paused') AS rs_paused, lookup_id('job_requirement_status', 'closed') AS rs_closed,
       lookup_id('job_requirement_status', 'filled') AS rs_filled, lookup_id('job_requirement_status', 'cancelled') AS rs_cancel,
       lookup_id('account_status', 'active') AS as_active, lookup_id('account_status', 'pending_verification') AS as_pending,
       lookup_id('account_status', 'suspended') AS as_susp, lookup_id('account_status', 'closed') AS as_closed,
       lookup_id('registration_channel', 'self') AS rc_self, lookup_id('registration_channel', 'placement_officer_bulk') AS rc_bulk,
       lookup_id('registration_channel', 'admin_created') AS rc_admin,
       lookup_id('verification_status', 'verified') AS vs_ok, lookup_id('verification_status', 'pending') AS vs_pending,
       lookup_id('verification_status', 'rejected') AS vs_rej, lookup_id('verification_status', 'suspended') AS vs_susp,
       (SELECT id FROM currency WHERE code = 'INR') AS inr, (SELECT id FROM country WHERE iso2 = 'IN') AS india,
       (SELECT id FROM language WHERE code = 'en') AS lang_en, (SELECT id FROM language WHERE code = 'hi') AS lang_hi,
       (SELECT id FROM language WHERE code = 'ta') AS lang_ta,
       lookup_id('platform_role', 'candidate') AS pr_cand, lookup_id('platform_role', 'gig_worker') AS pr_gig,
       lookup_id('profile_visibility', 'visible_to_all_employers') AS pv_all, lookup_id('profile_visibility', 'visible_on_application_only') AS pv_app,
       lookup_id('profile_visibility', 'hidden') AS pv_hidden,
       lookup_id('offer_status', 'accepted') AS of_acc, lookup_id('offer_status', 'extended') AS of_ext, lookup_id('offer_status', 'declined') AS of_dec,
       lookup_id('ledger_entry_type', 'recharge') AS le_recharge, lookup_id('ledger_entry_type', 'consumption') AS le_consume,
       lookup_id('entitlement_type', 'profile_download') AS ent_download,
       lookup_id('notification_type', 'application_status_changed') AS nt_status,
       lookup_id('notification_channel', 'in_app') AS ch_app, lookup_id('notification_channel', 'email') AS ch_email,
       lookup_id('delivery_status', 'delivered') AS ds_ok, lookup_id('delivery_status', 'bounced') AS ds_bounced, lookup_id('delivery_status', 'queued') AS ds_queued,
       lookup_id('audit_action', 'profile_downloaded') AS aa_download, lookup_id('audit_action', 'login_succeeded') AS aa_login,
       lookup_id('audit_action', 'organisation_verified') AS aa_verified, lookup_id('audit_action', 'role_granted') AS aa_role,
       lookup_id('audit_action', 'user_blocked') AS aa_block \gset

-- Rule triggers off for the bulk load (constraints and foreign keys stay on).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_account', 'credential', 'user_role', 'consent_record', 'organisation', 'organisation_location',
    'organisation_member', 'customer_account', 'wallet', 'candidate_profile', 'candidate_skill', 'candidate_education',
    'candidate_experience', 'candidate_language', 'candidate_institution', 'job_requirement', 'job_requirement_skill',
    'job_requirement_status_history', 'consultant_request', 'job_application', 'application_status_history', 'interview', 'offer',
    'profile_view', 'profile_download', 'user_block', 'payment_order', 'payment_event', 'invoice', 'invoice_line',
    'wallet_ledger_entry', 'subscription', 'licence', 'subscription_period', 'licence_seat', 'user_device', 'user_session',
    'login_attempt', 'audit_event', 'notification', 'notification_delivery', 'job_search', 'candidate_activity', 'job_alert',
    'gig_worker_profile', 'gig_service', 'gig_request', 'gig_application', 'gig_assignment', 'gig_rating']
  LOOP
    EXECUTE format('ALTER TABLE %I DISABLE TRIGGER USER', t);
  END LOOP;
END $$;

-- Older months for the partitioned tables (the seed starts in 2022).
SELECT sum(create_monthly_partitions(t, date '2021-11-01', date '2024-01-01')) AS partitions_added
FROM unnest(ARRAY['audit_event', 'application_status_history', 'notification_delivery']) AS t;

------------------------------------------------------------------------------------------------
-- 1 Pools
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE pool AS SELECT
  ARRAY['Aarav','Vivaan','Aditya','Arjun','Sai','Karthik','Rahul','Rohan','Vikram','Suresh','Ramesh','Ganesh','Prakash','Senthil',
        'Murugan','Anil','Sunil','Rajesh','Manoj','Deepak','Imran','Faizal','Joseph','Thomas','Arun','Vijay','Ajay','Harish','Naveen',
        'Praveen','Priya','Ananya','Diya','Kavya','Lakshmi','Meena','Divya','Swathi','Pooja','Neha','Sneha','Anjali','Fathima','Ayesha',
        'Mary','Jennifer','Revathi','Gayathri','Keerthana','Nandhini','Shalini','Bhavani','Sowmya','Harini','Ishita','Riya','Sanjana',
        'Tanvi','Nisha','Kaveri'] AS first_latin,
  ARRAY['Kumar','Sharma','Verma','Iyer','Iyengar','Nair','Menon','Pillai','Reddy','Rao','Naidu','Gupta','Singh','Patel','Shah','Mehta',
        'Joshi','Kulkarni','Deshpande','Mukherjee','Banerjee','Chatterjee','Das','Ghosh','Khan','Ahmed','Sheikh','Fernandes','D''Souza',
        'Thomas','George','Murugan','Subramanian','Krishnan','Raman','Shankar','Sundaram','Natarajan','Venkatesh','Balasubramanian'] AS last_latin,
  ARRAY['பிரியா','கார்த்திக்','முருகன்','லட்சுமி','செந்தில்','மீனா','அருண்','கவிதா','சரவணன்','தமிழ்செல்வி','விஜய்','ரேவதி'] AS first_ta,
  ARRAY['கண்ணன்','சுப்பிரமணியன்','ராஜா','முத்து','வேலு','கிருஷ்ணன்'] AS last_ta,
  ARRAY['राहुल','प्रिया','अमित','सुनीता','विकास','पूजा','अनिल','नेहा','राजेश','कविता'] AS first_hi,
  ARRAY['वर्मा','शर्मा','गुप्ता','सिंह','यादव','मिश्रा'] AS last_hi,
  ARRAY['శ్రీనివాస్ రెడ్డి','లక్ష్మి రావు','రవి కుమార్','ಮಂಜುನಾಥ ಗೌಡ','ಸುಮಾ ಹೆಗಡೆ','അനൂപ് നായർ','ദിവ്യ മേനോൻ',
        'অমিত দাস','সুমিতা ঘোষ'] AS full_other,
  ARRAY['Sri','Kaveri','Northstar','Bluepeak','Coromandel','Deccan','Sahyadri','Vindhya','Ganga','Indus','Malabar','Konkan','Nilgiri',
        'Thar','Everest','Lotus','Banyan','Peacock','Monsoon','Saffron'] AS org_a,
  ARRAY['Logistics','Retail','Technologies','Infotech','Foods','Textiles','Motors','Pharma','Builders','Hospitality','Finserv','Health',
        'Systems','Solutions','Industries','Staffing','Consulting','Electricals','Packaging','Analytics'] AS org_b,
  ARRAY['Government College of Engineering','PSG College','Anna University affiliated college','St. Joseph''s College','Loyola College',
        'National Institute of Technology','Polytechnic College','Arts and Science College','ITI','Women''s Christian College'] AS institutes,
  (SELECT array_agg(c.id ORDER BY c.id) FROM city c CROSS JOIN LATERAL generate_series(1,
      CASE c.search_name WHEN 'chennai' THEN 14 WHEN 'bengaluru' THEN 14 WHEN 'mumbai' THEN 12 WHEN 'hyderabad' THEN 10
        WHEN 'new delhi' THEN 10 WHEN 'pune' THEN 8 WHEN 'kolkata' THEN 6 WHEN 'coimbatore' THEN 6 WHEN 'ahmedabad' THEN 5
        WHEN 'gurugram' THEN 5 WHEN 'noida' THEN 4 WHEN 'kochi' THEN 3 WHEN 'madurai' THEN 3 ELSE 1 END)) AS cities,
  (SELECT array_agg(id ORDER BY id) FROM skill WHERE parent_skill_id IS NOT NULL) AS skills,
  (SELECT array_agg(id ORDER BY id) FROM job_role) AS roles,
  (SELECT array_agg(ui_text(label_key_id, 'en') ORDER BY id) FROM job_role) AS role_labels,
  (SELECT array_agg(id ORDER BY sort_order) FROM proficiency_level) AS levels,
  (SELECT array_agg(id ORDER BY sort_order) FROM candidate_activity_type) AS activity_types,
  (SELECT array_agg(q.id ORDER BY q.id) FROM qualification q CROSS JOIN LATERAL generate_series(1,
      CASE q.code WHEN 'be_btech' THEN 8 WHEN 'bcom' THEN 5 WHEN 'bsc' THEN 5 WHEN 'hsc' THEN 4 WHEN 'diploma' THEN 3 WHEN 'mba' THEN 3
        WHEN 'ba' THEN 3 WHEN 'iti' THEN 3 WHEN 'bca' THEN 2 WHEN 'mca' THEN 2 ELSE 1 END)) AS quals,
  (SELECT array_agg(c.id) FROM job_category c CROSS JOIN LATERAL generate_series(1,
      CASE c.code WHEN 'permanent' THEN 35 WHEN 'general_staffing' THEN 20 WHEN 'professional_staffing' THEN 12
        WHEN 'campus_and_fresher' THEN 10 WHEN 'consultant_marketplace' THEN 8 WHEN 'apprentice' THEN 5
        WHEN 'managed_remote_workforce' THEN 5 WHEN 'gig' THEN 0 ELSE 1 END)) AS categories,
  (SELECT array_agg(id ORDER BY sort_order) FROM employment_type WHERE code <> 'gig') AS emp_types,
  (SELECT array_agg(id ORDER BY sort_order) FROM work_type) AS work_types,
  (SELECT array_agg(id ORDER BY sort_order) FROM language) AS languages,
  (SELECT array_agg(id ORDER BY sort_order) FROM device_platform) AS platforms,
  (SELECT array_agg(id ORDER BY sort_order) FROM interview_mode) AS modes;
SELECT cardinality(cities) AS n_city_w, cardinality(skills) AS n_skill FROM pool \gset

------------------------------------------------------------------------------------------------
-- 2 Organisations, their people and accounts
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE g_org AS
SELECT o, 1000 + o AS id,
       CASE WHEN o % 25 = 0 THEN 'educational_institution' WHEN o % 25 = 1 THEN 'consultancy'
            WHEN o % 10 = 5 THEN 'staffing_agency' ELSE 'employer' END AS kind,
       CASE WHEN o % 20 = 3 THEN :vs_pending WHEN o % 50 = 13 THEN :vs_rej WHEN o % 97 = 11 THEN :vs_susp ELSE :vs_ok END AS vstatus,
       timestamptz '2022-01-01 00:00+00' - interval '1 day' * (1 + floor(random() * 60)) AS created_at,
       p.org_a[1 + (o % 20)] || ' ' || p.org_b[1 + ((o / 20) % 20)] AS base_name,
       p.cities[1 + floor(random() * :n_city_w)::int] AS city_id
FROM generate_series(1, :n_org) AS o, pool p;
ALTER TABLE g_org ADD PRIMARY KEY (o);

INSERT INTO organisation (id, legal_name, display_name, organisation_type_id, industry_id, company_size_band_id, website_url,
                          verification_status_id, verified_at, created_at, updated_at)
OVERRIDING SYSTEM VALUE
SELECT g.id,
       CASE WHEN g.kind = 'educational_institution' THEN g.base_name || ' College of Engineering ' || g.o
            ELSE g.base_name || ' ' || g.o || CASE WHEN g.o % 3 = 0 THEN ' LLP' ELSE ' Private Limited' END END,
       CASE WHEN g.kind = 'educational_institution' THEN g.base_name || ' College ' || g.o ELSE g.base_name || ' ' || g.o END,
       lookup_id('organisation_type', g.kind),
       CASE WHEN g.kind <> 'educational_institution' THEN (SELECT id FROM industry ORDER BY id OFFSET (g.o % 15) LIMIT 1) END,
       (SELECT id FROM company_size_band ORDER BY sort_order OFFSET (g.o % 6) LIMIT 1),
       CASE WHEN g.o % 4 <> 0 THEN 'https://org' || g.o || '.example.in' END,
       g.vstatus, CASE WHEN g.vstatus = :vs_ok THEN g.created_at + interval '2 days' END, g.created_at, g.created_at
FROM g_org g;
INSERT INTO organisation_location (organisation_id, city_id, address_line, postal_code, is_headquarters, created_at, updated_at)
SELECT id, city_id, (o % 200 + 1) || ', Sample Industrial Estate', lpad((600001 + o % 99999)::text, 6, '0'), true, created_at, created_at FROM g_org;
SELECT pg_temp.mark('organisations', count(*)) FROM g_org;

-- Organisation people: two members (recruiters, placement officers or consultants by organisation type) and one account admin.
INSERT INTO user_account (id, email, display_name, account_status_id, registration_channel_id, preferred_language_id, last_active_at, created_at, updated_at)
OVERRIDING SYSTEM VALUE
SELECT :u_org + 2 * g.o - 2 + m, format('%s.%s@org%s.example.in', CASE g.kind WHEN 'educational_institution' THEN 'placement'
         WHEN 'consultancy' THEN 'consultant' ELSE 'recruiter' END, m, g.o),
       p.first_latin[1 + (g.o * 7 + m) % 60] || ' ' || p.last_latin[1 + (g.o * 3 + m) % 40],
       :as_active, :rc_admin, :lang_en, now() - interval '1 hour' * floor(random() * 2000), g.created_at, g.created_at
FROM g_org g CROSS JOIN generate_series(1, 2) AS m CROSS JOIN pool p
UNION ALL
SELECT :u_admin + g.o, format('admin@org%s.example.in', g.o), p.first_latin[1 + (g.o * 11) % 60] || ' ' || p.last_latin[1 + (g.o * 13) % 40],
       :as_active, :rc_admin, :lang_en, now() - interval '1 hour' * floor(random() * 4000), g.created_at, g.created_at
FROM g_org g CROSS JOIN pool p
UNION ALL
SELECT :u_cons + c, format('consultant%s@independent.example.in', c), p.first_latin[1 + (c * 17) % 60] || ' ' || p.last_latin[1 + (c * 19) % 40],
       :as_active, :rc_self, :lang_en, now() - interval '1 hour' * floor(random() * 2000),
       timestamptz '2022-01-01 00:00+00' - interval '30 days', timestamptz '2022-01-01 00:00+00' - interval '30 days'
FROM generate_series(1, :n_cons) AS c CROSS JOIN pool p;
UPDATE user_account SET created_by = id, updated_by = id WHERE id > :u_cons;

INSERT INTO organisation_member (organisation_id, user_account_id, org_member_role_id, valid_during, created_at, updated_at)
SELECT g.id, :u_org + 2 * g.o - 2 + m,
       lookup_id('org_member_role', CASE g.kind WHEN 'educational_institution' THEN 'placement_officer' WHEN 'consultancy' THEN 'consultant' ELSE 'recruiter' END),
       tstzrange(g.created_at, NULL), g.created_at, g.created_at
FROM g_org g CROSS JOIN generate_series(1, 2) AS m
UNION ALL
SELECT g.id, :u_admin + g.o, lookup_id('org_member_role', 'account_admin'), tstzrange(g.created_at, NULL), g.created_at, g.created_at FROM g_org g;

-- Customer accounts and wallets: every organisation that buys (not institutions) and every independent consultant.
INSERT INTO customer_account (id, organisation_id, owner_user_account_id, account_status_id, billing_email, created_at, updated_at)
OVERRIDING SYSTEM VALUE
SELECT g.id, g.id, NULL, :as_active, format('accounts@org%s.example.in', g.o), g.created_at, g.created_at FROM g_org g WHERE g.kind <> 'educational_institution'
UNION ALL
SELECT 1000 + :n_org + c, NULL, :u_cons + c, :as_active, format('consultant%s@independent.example.in', c), u.created_at, u.created_at
FROM generate_series(1, :n_cons) AS c JOIN user_account u ON u.id = :u_cons + c;
INSERT INTO wallet (id, customer_account_id, created_at, updated_at) OVERRIDING SYSTEM VALUE
SELECT id, id, created_at, created_at FROM customer_account WHERE id > 1000;
SELECT pg_temp.mark('organisation people', count(*)) FROM user_account WHERE id > :u_org;

------------------------------------------------------------------------------------------------
-- 3 Candidates
-- Registration time grows with k (t_at(k/n)), so "who could have applied by time t" is k <= n*(share of span)^2.
-- Every 100th candidate is a duplicate account of candidate k-37 (same person, second sign-up with an e-mail variant).
-- 3 % of early candidates went inactive in 2023: older than 3 years now, so eligible for erasure (A-15).
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE g_cand AS
SELECT k,
       CASE WHEN sc < 0.72 THEN 'latin' WHEN sc < 0.86 THEN 'ta' WHEN sc < 0.95 THEN 'hi' ELSE 'other' END AS script,
       CASE WHEN sc < 0.72 THEN
              CASE WHEN k % 41 = 0 THEN substr(p.last_latin[1 + (k * 7) % 40], 1, 1) || '. ' || p.first_latin[1 + (k * 13) % 60]  -- initial-first style
                   ELSE p.first_latin[1 + (k * 13) % 60] || ' ' || p.last_latin[1 + (k * 7) % 40] END
            WHEN sc < 0.86 THEN p.first_ta[1 + (k * 5) % 12] || ' ' || p.last_ta[1 + (k * 3) % 6]
            WHEN sc < 0.95 THEN p.first_hi[1 + (k * 5) % 10] || ' ' || p.last_hi[1 + (k * 3) % 6]
            ELSE p.full_other[1 + k % 9] END AS full_name,
       p.first_latin[1 + (k * 13) % 60] AS latin_first, p.last_latin[1 + (k * 7) % 40] AS latin_last,
       CASE WHEN r1 < 0.9 THEN (1965 + floor(power(random(), 0.6) * 41))::smallint END AS birth_year,
       p.cities[1 + floor(random() * :n_city_w)::int] AS city_id,
       pg_temp.t_at(k::double precision / :n_cand) AS created_at,
       false AS is_dup, NULL::timestamptz AS last_active_at
FROM (SELECT k, random() AS r1, random() AS sc FROM generate_series(1, :n_cand) AS k) x, pool p;
ALTER TABLE g_cand ADD PRIMARY KEY (k);
-- Duplicate people: copy the identity of candidate k-37 (who registered earlier).
UPDATE g_cand d SET script = o.script, full_name = o.full_name, latin_first = o.latin_first, latin_last = o.latin_last,
                    birth_year = o.birth_year, city_id = o.city_id, is_dup = true
FROM g_cand o WHERE d.k % 100 = 0 AND d.k > 100 AND o.k = d.k - CASE WHEN (d.k - 37) % 7 = 3 THEN 38 ELSE 37 END;  -- source has an e-mail
ALTER TABLE g_cand ADD COLUMN dup_of int;
UPDATE g_cand SET dup_of = k - CASE WHEN (k - 37) % 7 = 3 THEN 38 ELSE 37 END WHERE is_dup;
-- Last activity: recent for most; 1 in 33 early candidates went quiet in 2023 (inactive over 3 years now).
UPDATE g_cand SET last_active_at = CASE
  WHEN k % 33 = 5 AND created_at < timestamptz '2023-06-01 00:00+00' THEN created_at + (timestamptz '2023-11-30 00:00+00' - created_at) * random()
  ELSE created_at + (now() - created_at) * (1 - power(random(), 3)) END;

INSERT INTO user_account (id, email, phone_e164, phone_country_id, display_name, account_status_id, registration_channel_id,
                          preferred_language_id, last_active_at, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT 10000 + c.k,
       CASE WHEN c.is_dup THEN 'pending.' || c.k || '@altmail.test'    -- replaced below from the original's address
            WHEN c.k % 7 = 3 THEN NULL                                            -- phone-only sign-up
            WHEN c.script = 'latin' THEN lower(regexp_replace(c.latin_first || '.' || c.latin_last, '[^A-Za-z.]', '', 'g')) || '.' || c.k || '@mail.test'
            ELSE 'user.' || c.k || '@mail.test' END,
       CASE WHEN NOT c.is_dup AND c.k % 7 IN (3, 4, 5) THEN '+9197' || lpad(c.k::text, 8, '0') END,
       CASE WHEN NOT c.is_dup AND c.k % 7 IN (3, 4, 5) THEN :india END,
       c.full_name,
       CASE WHEN c.k % 100 = 50 THEN :as_pending WHEN c.k % 200 = 77 THEN :as_susp WHEN c.k % 150 = 99 THEN :as_closed ELSE :as_active END,
       CASE WHEN c.k % 10 = 9 THEN :rc_bulk WHEN c.k % 20 = 6 THEN :rc_admin ELSE :rc_self END,
       CASE c.script WHEN 'ta' THEN :lang_ta WHEN 'hi' THEN :lang_hi ELSE CASE WHEN c.k % 5 = 0 THEN :lang_ta ELSE :lang_en END END,
       c.last_active_at, c.created_at, c.last_active_at,
       CASE WHEN c.k % 10 = 9 OR c.k % 20 = 6 THEN 1 ELSE 10000 + c.k END, 10000 + c.k
FROM g_cand c;
UPDATE user_account d SET email = replace(split_part(o.email, '@', 1), '.', '') || '+jobs@altmail.test'
FROM g_cand c JOIN user_account o ON o.id = 10000 + c.dup_of WHERE c.is_dup AND d.id = 10000 + c.k;
SELECT pg_temp.mark('candidate accounts', count(*)) FROM g_cand;

INSERT INTO credential (user_account_id, login_identifier, password_hash, created_at, updated_at, created_by, updated_by)
SELECT id, coalesce(email, phone_e164), '$argon2id$v=19$m=65536,t=3,p=4$c2VlZHNhbHQ$c2VlZGVkLWZpeHR1cmUtbm90LWEtcmVhbC1oYXNo',
       created_at, created_at, id, id
FROM user_account WHERE id > 10000;

INSERT INTO user_role (user_account_id, platform_role_id, created_at, updated_at)
SELECT 10000 + k, :pr_cand, created_at, created_at FROM g_cand
UNION ALL SELECT 10000 + k, :pr_gig, created_at, created_at FROM g_cand WHERE k % 20 = 7
UNION ALL SELECT :u_org + 2 * g.o - 2 + m,
                 lookup_id('platform_role', CASE g.kind WHEN 'educational_institution' THEN 'placement_officer' WHEN 'consultancy' THEN 'consultant' ELSE 'recruiter' END),
                 g.created_at, g.created_at
          FROM g_org g CROSS JOIN generate_series(1, 2) AS m
UNION ALL SELECT :u_admin + o, lookup_id('platform_role', 'account_admin'), created_at, created_at FROM g_org
UNION ALL SELECT :u_cons + c, lookup_id('platform_role', 'consultant'), now() - interval '700 days', now() - interval '700 days' FROM generate_series(1, :n_cons) c;

INSERT INTO consent_record (user_account_id, consent_purpose_id, is_granted, policy_version, created_at, updated_at, created_by, updated_by)
SELECT 10000 + c.k, cp.id,
       CASE p.code WHEN 'account_service' THEN true WHEN 'profile_visible_to_employers' THEN c.k % 20 <> 4 ELSE c.k % 5 IN (1, 2) END,
       '2022.1', c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN (VALUES ('account_service'), ('profile_visible_to_employers'), ('marketing')) AS p(code)
JOIN consent_purpose cp ON cp.code = p.code
WHERE p.code <> 'marketing' OR c.k % 3 = 0;
SELECT pg_temp.mark('credentials, roles, consent', count(*)) FROM consent_record;

INSERT INTO candidate_profile (id, user_account_id, full_name, headline, birth_year, current_city_id, total_experience_months,
  expected_salary_amount, expected_salary_currency_id, notice_period_days, is_open_to_work, profile_visibility_id, completion_score,
  created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT 1000 + c.k, 10000 + c.k, c.full_name,
       CASE WHEN c.k % 7 <> 2 THEN p.role_labels[1 + c.k % 30]
                                   || CASE WHEN x.exp_m >= 12 THEN ', ' || (x.exp_m / 12) || ' years' ELSE ', fresher' END END,
       c.birth_year, c.city_id, x.exp_m,
       CASE WHEN c.k % 5 IN (1, 2, 3) THEN round((180000 + power(random(), 2) * 3800000)::numeric, -3) END,
       CASE WHEN c.k % 5 IN (1, 2, 3) THEN :inr END,
       CASE WHEN c.k % 10 < 7 THEN (ARRAY[0, 15, 30, 60, 90])[1 + c.k % 5] END,
       c.k % 10 < 7,
       CASE WHEN c.k % 20 = 0 THEN :pv_hidden WHEN c.k % 5 = 1 THEN :pv_app ELSE :pv_all END,
       (20 + (c.k * 37) % 81)::smallint, c.created_at, c.last_active_at, 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p
CROSS JOIN LATERAL (SELECT LEAST(720, GREATEST(0, CASE WHEN c.birth_year IS NULL THEN (c.k % 96)
                                  ELSE (2026 - c.birth_year - 21) * 12 - (c.k % 30) END))::int AS exp_m) x;
SELECT pg_temp.mark('candidate profiles', count(*)) FROM g_cand;

-- Skills: 1-8 distinct per candidate (stride 11 over 34 skills never repeats).
INSERT INTO candidate_skill (candidate_profile_id, skill_id, proficiency_level_id, years_used, created_at, updated_at, created_by, updated_by)
SELECT 1000 + c.k, p.skills[1 + ((c.k * 7) + j * 11) % :n_skill], p.levels[1 + (c.k + j) % 4],
       CASE WHEN j % 3 <> 2 THEN round(((c.k + j) % 100) / 10.0, 1) END, c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p CROSS JOIN LATERAL generate_series(0, (c.k % 8)) AS j;

INSERT INTO candidate_education (candidate_profile_id, qualification_id, institution_name, institution_organisation_id, field_of_study,
                                 start_date, end_date, grade_text, created_at, updated_at, created_by, updated_by)
SELECT 1000 + c.k, p.quals[1 + (c.k * 3 + j) % cardinality(p.quals)], p.institutes[1 + (c.k + j) % 10],
       CASE WHEN c.k % 10 = 9 AND j = 0 THEN 1000 + 25 * (1 + c.k % (:n_org / 25)) END,
       (ARRAY['Computer Science', 'Mechanical', 'Commerce', 'Electronics', 'Nursing', NULL])[1 + (c.k + j) % 6],
       make_date(coalesce(c.birth_year, 1998) + 17 + 3 * j, 7, 1),
       CASE WHEN make_date(coalesce(c.birth_year, 1998) + 20 + 3 * j, 5, 31) < current_date THEN make_date(coalesce(c.birth_year, 1998) + 20 + 3 * j, 5, 31) END,
       CASE WHEN c.k % 4 = 0 THEN (60 + c.k % 35) || '%' END, c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p CROSS JOIN LATERAL generate_series(0, CASE WHEN c.k % 3 = 0 THEN 1 ELSE 0 END) AS j;

INSERT INTO candidate_institution (candidate_profile_id, institution_organisation_id, enrolment_year, graduation_year, created_at, updated_at)
SELECT 1000 + c.k, 1000 + 25 * (1 + c.k % (:n_org / 25)), coalesce(c.birth_year, 2004) + 17, coalesce(c.birth_year, 2004) + 21, c.created_at, c.created_at
FROM g_cand c WHERE c.k % 10 = 9;

-- Experience: employers are generated organisations for half the rows (used by blocks below).
INSERT INTO candidate_experience (candidate_profile_id, employer_name, employer_organisation_id, job_role_id, title, start_date, end_date,
                                  is_current, created_at, updated_at, created_by, updated_by)
SELECT 1000 + c.k, o.display_name, CASE WHEN j = 0 AND c.k % 2 = 0 THEN o.id END, p.roles[1 + (c.k + j) % 30],
       p.role_labels[1 + (c.k + j) % 30],
       make_date(coalesce(c.birth_year, 1995) + 22 + 3 * j, 1 + c.k % 12, 1),
       CASE WHEN j > 0 OR c.k % 5 = 0 THEN make_date(coalesce(c.birth_year, 1995) + 24 + 3 * j, 1 + c.k % 12, 1) END,
       NOT (j > 0 OR c.k % 5 = 0), c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p
CROSS JOIN LATERAL generate_series(0, CASE WHEN c.k % 4 = 0 THEN 1 ELSE 0 END) AS j
JOIN organisation o ON o.id = 1000 + 1 + (c.k * 3 + j) % :n_org
WHERE (c.birth_year IS NULL OR c.birth_year <= 2000)
  AND make_date(coalesce(c.birth_year, 1995) + 24 + 3 * j, 1 + c.k % 12, 1) <= current_date;
-- Fix the invariant for candidates whose only rows ended: at most one current job; earlier rows end.
UPDATE candidate_experience e SET end_date = e.start_date + 700, is_current = false
WHERE e.candidate_profile_id > 1000 AND e.is_current AND EXISTS (
  SELECT 1 FROM candidate_experience x WHERE x.candidate_profile_id = e.candidate_profile_id AND x.is_current AND x.id > e.id);

INSERT INTO candidate_language (candidate_profile_id, language_id, proficiency_level_id, created_at, updated_at, created_by, updated_by)
SELECT 1000 + c.k, l.lang, p.levels[3 + c.k % 2], c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p CROSS JOIN LATERAL (
  SELECT DISTINCT unnest(ARRAY[CASE WHEN c.k % 10 < 8 THEN :lang_en END,
         CASE c.script WHEN 'ta' THEN :lang_ta WHEN 'hi' THEN :lang_hi ELSE CASE WHEN c.k % 3 = 0 THEN :lang_ta WHEN c.k % 3 = 1 THEN :lang_hi END END]) AS lang) l
WHERE l.lang IS NOT NULL;
SELECT pg_temp.mark('profile details', (SELECT count(*) FROM candidate_skill) + (SELECT count(*) FROM candidate_education)
                                     + (SELECT count(*) FROM candidate_experience) + (SELECT count(*) FROM candidate_language));

-- Blocks: 1 in 200 candidates blocks their current employer (REQ-033). Views, downloads and outreach skip these pairs.
INSERT INTO user_block (blocker_user_account_id, blocked_organisation_id, valid_during, created_at, updated_at, created_by, updated_by)
SELECT 10000 + c.k, e.employer_organisation_id, tstzrange(c.created_at, NULL), c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c JOIN candidate_experience e ON e.candidate_profile_id = 1000 + c.k AND e.employer_organisation_id IS NOT NULL AND e.is_current
WHERE c.k % 200 = 2;
CREATE TEMP TABLE g_block AS SELECT b.blocker_user_account_id - 9000 AS profile_id, b.blocked_organisation_id AS org_id FROM user_block b
WHERE b.blocker_user_account_id > 10000;
CREATE INDEX ON g_block (profile_id, org_id);

------------------------------------------------------------------------------------------------
-- 4 Job requirements
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE g_poster AS
SELECT row_number() OVER (ORDER BY random()) AS i, o, id, vstatus = :vs_ok AS verified, created_at FROM g_org WHERE kind IN ('employer', 'staffing_agency');
SELECT count(*) FILTER (WHERE verified) AS n_post FROM g_poster \gset
CREATE TEMP TABLE g_poster_ok AS SELECT row_number() OVER (ORDER BY i) AS i, o, id FROM g_poster WHERE verified;
CREATE TEMP TABLE g_poster_unverified AS SELECT row_number() OVER (ORDER BY i) AS i, o, id FROM g_poster WHERE NOT verified;
SELECT count(*) AS n_unver FROM g_poster_unverified \gset

CREATE TEMP TABLE g_req AS
SELECT r, 1000 + r AS id, o, org_id, status, created_at,
       CASE WHEN status IN (:rs_pub, :rs_paused, :rs_closed, :rs_filled) THEN created_at + interval '1 hour' * floor(random() * 48) END AS published_at,
       role_i, category_id, city_id, positions, open_to_consultant, salary_band
FROM (
  SELECT r, s.o, s.org_id, s.status,
         CASE WHEN s.status IN (:rs_pub, :rs_paused) THEN now() - interval '1 day' * (3 + random() * 117)
              WHEN s.status = :rs_draft THEN now() - interval '1 day' * random() * 30
              ELSE pg_temp.t_at(random() * 0.85) END AS created_at,
         (r * 7) % 30 AS role_i, p.categories[1 + floor(random() * cardinality(p.categories))::int] AS category_id,
         CASE WHEN r % 10 = 4 THEN NULL ELSE p.cities[1 + floor(random() * :n_city_w)::int] END AS city_id,
         (ARRAY[1, 1, 1, 2, 2, 3, 5, 10, 20])[1 + r % 9] AS positions, r % 4 = 1 AS open_to_consultant, r % 5 AS salary_band
  FROM (
    SELECT r, u,
           CASE WHEN r % 100 = 0 AND :n_unver > 0 THEN un.o ELSE ok.o END AS o,
           CASE WHEN r % 100 = 0 AND :n_unver > 0 THEN un.id ELSE ok.id END AS org_id,
           CASE WHEN r % 100 = 0 AND :n_unver > 0 THEN CASE WHEN u < 0.7 THEN :rs_draft ELSE :rs_cancel END
                WHEN u < 0.55 THEN :rs_pub WHEN u < 0.58 THEN :rs_paused WHEN u < 0.83 THEN :rs_closed
                WHEN u < 0.91 THEN :rs_filled WHEN u < 0.96 THEN :rs_draft ELSE :rs_cancel END AS status
    FROM (SELECT r, random() AS u, 1 + floor(:n_post * power(random(), 1.8))::int AS pi, 1 + (r % greatest(:n_unver, 1)) AS ui
          FROM generate_series(1, :n_req) AS r) x
    JOIN g_poster_ok ok ON ok.i = x.pi
    LEFT JOIN g_poster_unverified un ON un.i = x.ui
  ) s, pool p
) z;
ALTER TABLE g_req ADD PRIMARY KEY (r);
-- 0.5 % re-posted duplicates: same organisation, role and city as the previous requirement, a few days later.
UPDATE g_req d SET o = p.o, org_id = p.org_id, role_i = p.role_i, city_id = p.city_id, category_id = p.category_id,
                   created_at = LEAST(p.created_at + interval '3 days', now() - interval '1 day'),
                   published_at = CASE WHEN d.published_at IS NOT NULL THEN LEAST(p.created_at + interval '3 days', now() - interval '1 day') + interval '2 hours' END
FROM g_req p WHERE d.r % 200 = 51 AND p.r = d.r - 1 AND p.org_id IN (SELECT id FROM g_poster_ok)
  AND ((p.status IN (:rs_pub, :rs_paused) AND d.status IN (:rs_pub, :rs_paused))
    OR (p.status IN (:rs_closed, :rs_filled) AND d.status IN (:rs_closed, :rs_filled)) OR d.status IN (:rs_draft, :rs_cancel));

INSERT INTO job_requirement (id, organisation_id, posted_by_user_account_id, job_category_id, job_role_id, title, description, language_id,
  employment_type_id, work_type_id, city_id, positions_total, salary_min, salary_max, salary_currency_id, experience_min_months,
  experience_max_months, job_requirement_status_id, is_open_to_consultant, published_at, closes_at, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT g.id, g.org_id, :u_org + 2 * g.o - 1, g.category_id, jr.id, p.role_labels[1 + g.role_i],
       format('%s needed%s. %s. Skills: %s.', p.role_labels[1 + g.role_i],
              CASE WHEN g.city_id IS NULL THEN ' (remote)' ELSE ' in ' || ui_text(ci.label_key_id, 'en') END,
              (ARRAY['Immediate joiners preferred', 'Shift work involved', 'Freshers may apply', 'Good communication required',
                     'Two-wheeler with licence required', 'Hybrid working after probation'])[1 + g.r % 6],
              (SELECT string_agg(ui_text(s.label_key_id, 'en'), ', ') FROM skill s
               WHERE s.id IN (p.skills[1 + (g.r * 5) % :n_skill], p.skills[1 + (g.r * 5 + 11) % :n_skill]))),
       :lang_en, p.emp_types[1 + g.r % cardinality(p.emp_types)],
       CASE WHEN g.city_id IS NULL THEN (SELECT id FROM work_type WHERE code = 'remote') ELSE p.work_types[1 + (g.r % 7) / 3] END,
       g.city_id, g.positions,
       CASE WHEN g.salary_band <> 0 THEN 150000 * g.salary_band END, CASE WHEN g.salary_band <> 0 THEN 150000 * g.salary_band + 120000 END,
       CASE WHEN g.salary_band <> 0 THEN :inr END,
       12 * (g.r % 6), CASE WHEN g.r % 3 = 0 THEN 12 * (g.r % 6) + 36 END,
       g.status, g.open_to_consultant, g.published_at,
       CASE WHEN g.status IN (:rs_closed, :rs_filled) THEN g.published_at + interval '1 day' * (20 + g.r % 70)
            WHEN g.status IN (:rs_pub, :rs_paused) AND g.r % 10 < 7 THEN now() + interval '1 day' * (5 + g.r % 55) END,
       g.created_at, g.created_at, :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1
FROM g_req g CROSS JOIN pool p
JOIN job_role jr ON jr.id = p.roles[1 + g.role_i]
LEFT JOIN city ci ON ci.id = g.city_id;
SELECT pg_temp.mark('job requirements', count(*)) FROM g_req;

INSERT INTO job_requirement_skill (job_requirement_id, skill_id, is_mandatory, created_at, updated_at)
SELECT g.id, p.skills[1 + ((g.r * 5) + j * 11) % :n_skill], j < 2, g.created_at, g.created_at
FROM g_req g CROSS JOIN pool p CROSS JOIN LATERAL generate_series(0, 1 + g.r % 4) AS j;

-- Requirement status history: draft, then published, then the final state (legal paths only).
INSERT INTO job_requirement_status_history (job_requirement_id, from_status_id, to_status_id, created_at, updated_at, created_by, updated_by)
SELECT g.id, NULL, :rs_draft, g.created_at, g.created_at, :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1 FROM g_req g
UNION ALL SELECT g.id, :rs_draft, :rs_pub, g.published_at, g.published_at, :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1 FROM g_req g WHERE g.published_at IS NOT NULL
UNION ALL SELECT g.id, :rs_pub, g.status, LEAST(now(), g.published_at + interval '1 day' * (20 + g.r % 70)), LEAST(now(), g.published_at + interval '1 day' * (20 + g.r % 70)),
                 :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1
          FROM g_req g WHERE g.status IN (:rs_closed, :rs_filled)
UNION ALL SELECT g.id, :rs_pub, :rs_paused, now() - interval '1 day', now() - interval '1 day', :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1 FROM g_req g WHERE g.status = :rs_paused
UNION ALL SELECT g.id, :rs_draft, :rs_cancel, g.created_at + interval '1 day', g.created_at + interval '1 day', :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1
          FROM g_req g WHERE g.status = :rs_cancel;

------------------------------------------------------------------------------------------------
-- 5 Consultant requests (only on requirements open to consultants, BR-041)
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE g_creq AS
SELECT 1000 + row_number() OVER (ORDER BY g.r) AS id, g.r, g.id AS req_id, g.o, 1 + (g.r * 13) % :n_cons AS c,
       g.published_at + interval '1 hour' * (g.r % 72) AS created_at,
       (ARRAY['accepted', 'accepted', 'accepted', 'declined', 'expired', 'withdrawn'])[1 + g.r % 6] AS status
FROM g_req g WHERE g.open_to_consultant AND g.published_at IS NOT NULL AND g.r % 5 IN (1, 2) AND g.published_at < now() - interval '8 days';
INSERT INTO consultant_request (id, job_requirement_id, consultant_user_account_id, consultant_request_status_id, message, expires_at,
                                decided_at, decided_by_user_account_id, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT q.id, q.req_id, :u_cons + q.c, lookup_id('consultant_request_status', q.status), 'I have suitable candidates in my network.',
       q.created_at + interval '7 days',
       CASE WHEN q.status IN ('accepted', 'declined') THEN q.created_at + interval '1 day' END,
       CASE WHEN q.status IN ('accepted', 'declined') THEN :u_org + 2 * q.o - 1 END,
       q.created_at, q.created_at + interval '1 day', :u_cons + q.c, :u_cons + q.c
FROM g_creq q;
SELECT pg_temp.mark('consultant requests', count(*)) FROM g_creq;

------------------------------------------------------------------------------------------------
-- 6 Applications
-- Requirement chosen with popularity skew among requirements that were ever published; time inside the
-- requirement's open window; candidate chosen among those registered by then. Outcome mix depends on
-- whether the requirement is still open. Paths through the state machine are written as history.
------------------------------------------------------------------------------------------------
-- Requirements still open draw 30 % of applications, closed/filled ones 70 % (spreads volume over the timeline).
CREATE TEMP TABLE g_open AS
SELECT row_number() OVER (PARTITION BY g.status IN (:rs_pub, :rs_paused) ORDER BY random()) AS i, g.id, g.o, g.r, g.positions, g.status IN (:rs_pub, :rs_paused) AS is_open,
       g.published_at, LEAST(coalesce(j.closes_at, now()), now()) AS end_at
FROM g_req g JOIN job_requirement j ON j.id = g.id WHERE g.published_at IS NOT NULL;
ALTER TABLE g_open ADD PRIMARY KEY (is_open, i);
SELECT count(*) FILTER (WHERE is_open) AS n_live, count(*) FILTER (WHERE NOT is_open) AS n_done FROM g_open \gset

CREATE TEMP TABLE g_app AS
SELECT a, req_id, o, is_open, positions, t AS created_at, cand_k, final, depth
FROM (
  SELECT a, x.req_id, x.o, x.is_open, x.positions, x.t,
         -- candidates registered before t: k <= n * share^2; 40 % of candidates never apply (k % 5 in 3,4 fold onto k % 5 = 1)
         (SELECT kk - (kk % 5) + CASE WHEN kk % 5 IN (3, 4) THEN 1 ELSE kk % 5 END
          FROM (SELECT GREATEST(1, floor(x.kmax * random()))::int AS kk) q) AS cand_k,
         CASE WHEN x.is_open THEN
                CASE WHEN x.u < 0.50 THEN :st_applied WHEN x.u < 0.64 THEN :st_short WHEN x.u < 0.72 THEN :st_int
                     WHEN x.u < 0.75 THEN :st_off WHEN x.u < 0.76 THEN :st_joined WHEN x.u < 0.92 THEN :st_rej ELSE :st_wd END
              ELSE CASE WHEN x.u < 0.05 THEN :st_joined WHEN x.u < 0.88 THEN :st_rej ELSE :st_wd END END AS final,
         -- depth = rows in the history path
         CASE WHEN x.is_open AND x.u < 0.76 THEN
                CASE WHEN x.u < 0.50 THEN 1 WHEN x.u < 0.64 THEN 2 WHEN x.u < 0.72 THEN 3 WHEN x.u < 0.75 THEN 4 ELSE 5 END
              WHEN NOT x.is_open AND x.u < 0.05 THEN 5
              WHEN (x.is_open AND x.u < 0.92) OR (NOT x.is_open AND x.u < 0.88) THEN   -- rejected after stage 1..4
                1 + CASE WHEN x.v < 0.60 THEN 1 WHEN x.v < 0.85 THEN 2 WHEN x.v < 0.97 THEN 3 ELSE 4 END
              ELSE 1 + CASE WHEN x.v < 0.70 THEN 1 WHEN x.v < 0.90 THEN 2 ELSE 3 END END AS depth
  FROM (
    SELECT a, op.id AS req_id, op.o, op.is_open, op.positions, t, random() AS u, random() AS v,
           floor(:n_cand * power(extract(epoch FROM t - timestamptz '2022-01-01 00:00+00')
                                 / extract(epoch FROM now() - timestamptz '2022-01-01 00:00+00'), 2) * 0.998) AS kmax
    FROM (SELECT a, live, 1 + floor(CASE WHEN live THEN :n_live ELSE :n_done END * power(random(), 2.3))::int AS i, random() AS tr
          FROM (SELECT a, random() < 0.30 AS live FROM generate_series(1, (:n_app * 1.12)::int) AS a) a0) s
    JOIN g_open op ON op.is_open = s.live AND op.i = s.i
    CROSS JOIN LATERAL (SELECT op.published_at + (op.end_at - op.published_at) * s.tr AS t) tt
  ) x
  WHERE x.kmax >= 1
) y;
-- Candidates who went quiet in 2023 do not apply afterwards: hand those rows to the neighbouring candidate.
UPDATE g_app g SET cand_k = g.cand_k - 1 FROM g_cand c
WHERE c.k = g.cand_k AND c.k % 33 = 5 AND c.created_at < timestamptz '2023-06-01 00:00+00' AND g.created_at > c.last_active_at;
-- One active application per (requirement, candidate); withdrawn ones may repeat (A-09). Then trim to n_app.
DELETE FROM g_app d USING (
  SELECT a, row_number() OVER (PARTITION BY req_id, cand_k ORDER BY created_at, a) AS rn FROM g_app WHERE final <> :st_wd) x
WHERE d.a = x.a AND x.rn > 1;
DELETE FROM g_app WHERE a IN (SELECT a FROM g_app ORDER BY a OFFSET :n_app);
-- Joined never exceeds positions: extra joiners become "offer declined" (rejected after offered).
UPDATE g_app SET final = :st_rej, depth = 5 WHERE a IN (
  SELECT a FROM (SELECT a, positions, row_number() OVER (PARTITION BY req_id ORDER BY created_at, a) AS rn FROM g_app WHERE final = :st_joined) j
  WHERE rn > positions);
ALTER TABLE g_app ADD COLUMN id bigint, ADD COLUMN gap interval, ADD COLUMN submitted_by bigint, ADD COLUMN creq_id bigint;
UPDATE g_app SET id = 1000 + a, submitted_by = 10000 + cand_k,
                 gap = LEAST(interval '14 days', (now() - created_at) / (depth + 1));
-- Consultant submissions: 40 % of applications made after an accepted request on that requirement.
UPDATE g_app g SET submitted_by = :u_cons + q.c, creq_id = q.id
FROM g_creq q WHERE q.req_id = g.req_id AND q.status = 'accepted' AND g.created_at > q.created_at + interval '1 day' AND g.a % 5 < 2;
ALTER TABLE g_app ADD PRIMARY KEY (a);
UPDATE g_cand c SET last_active_at = x.t FROM (SELECT cand_k, max(created_at + gap * (depth - 1)) AS t FROM g_app GROUP BY cand_k) x
WHERE c.k = x.cand_k AND x.t > c.last_active_at;
UPDATE user_account u SET last_active_at = c.last_active_at, updated_at = c.last_active_at FROM g_cand c
WHERE u.id = 10000 + c.k AND u.last_active_at <> c.last_active_at;
SELECT pg_temp.mark('applications planned', count(*)) FROM g_app;

INSERT INTO job_application (id, job_requirement_id, candidate_profile_id, submitted_by_user_account_id, consultant_request_id,
                             application_status_id, status_changed_at, withdrawn_at, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT id, req_id, 1000 + cand_k, submitted_by, creq_id, final, created_at + gap * (depth - 1),
       CASE WHEN final = :st_wd THEN created_at + gap * (depth - 1) END,
       created_at, created_at + gap * (depth - 1), submitted_by, submitted_by
FROM g_app;
SELECT pg_temp.mark('job applications', count(*)) FROM g_app;

-- History: path = first (depth - 1) stages of applied>shortlisted>interviewed>offered>joined, then the final status.
INSERT INTO application_status_history (job_application_id, from_status_id, to_status_id, created_at, updated_at, created_by, updated_by)
SELECT g.id,
       CASE WHEN s = 1 THEN NULL ELSE (ARRAY[:st_applied, :st_short, :st_int, :st_off, :st_joined])[s - 1] END,
       CASE WHEN s < g.depth THEN (ARRAY[:st_applied, :st_short, :st_int, :st_off, :st_joined])[s] ELSE g.final END,
       g.created_at + g.gap * (s - 1), g.created_at + g.gap * (s - 1),
       CASE WHEN s = 1 THEN g.submitted_by ELSE :u_org + 2 * g.o - 1 END, CASE WHEN s = 1 THEN g.submitted_by ELSE :u_org + 2 * g.o - 1 END
FROM g_app g CROSS JOIN LATERAL generate_series(1, g.depth) AS s;
SELECT pg_temp.mark('application history', count(*)) FROM application_status_history WHERE job_application_id > 1000;

UPDATE job_requirement j SET positions_filled = x.n
FROM (SELECT req_id, count(*) AS n FROM g_app WHERE final = :st_joined GROUP BY req_id) x WHERE j.id = x.req_id;

-- Interviews (paths that reached interviewed) and offers (paths that reached offered).
INSERT INTO interview (job_application_id, scheduled_at, duration_minutes, interview_mode_id, interviewer_user_account_id, is_cancelled,
                       created_at, updated_at, created_by, updated_by)
SELECT g.id, g.created_at + g.gap * 2 - interval '1 day' + interval '10 hours', (ARRAY[30, 45, 60])[1 + g.a % 3], p.modes[1 + g.a % 3],
       :u_org + 2 * g.o - 1, g.a % 40 = 0, g.created_at + g.gap, g.created_at + g.gap, :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1
FROM g_app g CROSS JOIN pool p WHERE g.depth >= 4 OR (g.depth = 3 AND g.final = :st_int);
INSERT INTO offer (job_application_id, offer_status_id, offered_salary_amount, currency_id, joining_date, responded_at,
                   created_at, updated_at, created_by, updated_by)
SELECT g.id, CASE WHEN g.final = :st_joined THEN :of_acc WHEN g.final = :st_off THEN :of_ext ELSE :of_dec END,
       coalesce(j.salary_max, 300000), :inr, (g.created_at + g.gap * 4)::date + 30,
       CASE WHEN g.final <> :st_off THEN g.created_at + g.gap * 4 END,
       g.created_at + g.gap * 3, g.created_at + g.gap * 3, :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1
FROM g_app g JOIN job_requirement j ON j.id = g.req_id
WHERE (g.depth = 4 AND g.final = :st_off) OR g.depth = 5;
SELECT pg_temp.mark('interviews and offers', (SELECT count(*) FROM interview) + (SELECT count(*) FROM offer));

------------------------------------------------------------------------------------------------
-- 7 Subscriptions, licences and seats (30 % of verified posting organisations)
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE g_sub AS
SELECT row_number() OVER (ORDER BY ok.o) AS s, ok.o, ok.id AS org_id, CASE WHEN ok.o % 2 = 0 THEN 'sample_team_annual' ELSE 'sample_starter_monthly' END AS plan_code
FROM g_poster_ok ok WHERE ok.o % 10 IN (2, 4, 6);
INSERT INTO subscription (id, customer_account_id, plan_id, subscription_status_id, created_at, updated_at) OVERRIDING SYSTEM VALUE
SELECT 1000 + s, org_id, (SELECT id FROM plan WHERE code = plan_code), lookup_id('subscription_status', 'active'),
       now() - interval '200 days', now() - interval '200 days' FROM g_sub;
INSERT INTO licence (id, customer_account_id, subscription_id, licence_status_id, max_users, max_devices_per_user, created_at, updated_at) OVERRIDING SYSTEM VALUE
SELECT 1000 + s, org_id, 1000 + s, lookup_id('licence_status', 'active'), pl.max_users, pl.max_devices_per_user, now() - interval '200 days', now() - interval '200 days'
FROM g_sub JOIN plan pl ON pl.code = plan_code;
INSERT INTO subscription_period (subscription_id, licence_id, active_during, amount_charged, currency_id, created_at, updated_at)
SELECT 1000 + s, 1000 + s, tstzrange(date_trunc('day', now()) - interval '200 days', date_trunc('day', now()) + interval '165 days', '[)'),
       pl.price_amount, :inr, now() - interval '200 days', now() - interval '200 days'
FROM g_sub JOIN plan pl ON pl.code = plan_code;
INSERT INTO licence_seat (licence_id, user_account_id, assigned_at, created_at, updated_at)
SELECT 1000 + s, :u_org + 2 * o - 2 + m, now() - interval '200 days', now() - interval '200 days', now() - interval '200 days'
FROM g_sub CROSS JOIN generate_series(1, 2) AS m;
SELECT pg_temp.mark('subscriptions and seats', count(*)) FROM g_sub;

------------------------------------------------------------------------------------------------
-- 8 Profile views, downloads, wallets (BR-022, BR-025)
------------------------------------------------------------------------------------------------
INSERT INTO profile_view (candidate_profile_id, viewer_user_account_id, viewer_organisation_id, created_at, updated_at, created_by, updated_by)
SELECT 1000 + g.cand_k, :u_org + 2 * g.o - 2 + 1 + g.a % 2, 1000 + g.o, v.t, v.t, :u_org + 2 * g.o - 2 + 1 + g.a % 2, :u_org + 2 * g.o - 2 + 1 + g.a % 2
FROM g_app g CROSS JOIN LATERAL (SELECT LEAST(now(), g.created_at + interval '1 hour' * (1 + g.a % 72)) AS t) v
WHERE g.a % 10 < 6 AND NOT EXISTS (SELECT 1 FROM g_block b WHERE b.profile_id = 1000 + g.cand_k AND b.org_id = 1000 + g.o);
SELECT pg_temp.mark('profile views', count(*)) FROM profile_view;

-- Downloads of shortlisted-or-further applicants; 1 in 10 is a repeat within 30 days (free).
CREATE TEMP TABLE g_dl AS
SELECT row_number() OVER (ORDER BY t, a, rep) AS d, a, cand_k, o, t, rep = 1 AS charged
FROM (
  SELECT g.a, g.cand_k, g.o, LEAST(now() - interval '1 hour', g.created_at + g.gap + interval '1 hour' * (2 + g.a % 48)) + interval '1 day' * (rep - 1) * 5 AS t, rep
  FROM g_app g CROSS JOIN LATERAL generate_series(1, CASE WHEN g.a % 10 = 3 THEN 2 ELSE 1 END) AS rep
  WHERE g.depth >= 2 AND g.a % 3 = 0
    AND NOT EXISTS (SELECT 1 FROM g_block b WHERE b.profile_id = 1000 + g.cand_k AND b.org_id = 1000 + g.o)
) z WHERE t <= now();
-- Keep only one charged download per organisation and candidate inside any 30 days (the generator's rule matches BR-025).
CREATE INDEX ON g_dl (o, cand_k, t);
UPDATE g_dl d SET charged = NOT EXISTS (SELECT 1 FROM g_dl p WHERE p.o = d.o AND p.cand_k = d.cand_k AND p.d < d.d AND p.t > d.t - interval '30 days');
SELECT count(*) AS n_dl FROM g_dl \gset

-- Wallet activity per organisation wallet: one recharge before the first download, sized to cover all
-- charges with headroom; then one consumption entry per charged download. Plus a recharge for 20 % of other wallets.
CREATE TEMP TABLE g_wallet AS
SELECT w.id AS wallet_id, w.id AS customer_id, coalesce(dl.cost, 0) AS cost, dl.first_t,
       CASE WHEN coalesce(dl.cost, 0) > 0 THEN (ceil(dl.cost * 1.25 / 100.0) * 100)::bigint WHEN w.id % 5 = 0 THEN 500 ELSE 0 END AS credits
FROM wallet w
LEFT JOIN (SELECT 1000 + d.o AS org_id, sum(CASE WHEN d.charged THEN CASE WHEN s.o IS NULL THEN 1 ELSE 2 END ELSE 0 END) AS cost, min(d.t) AS first_t
           FROM g_dl d LEFT JOIN g_sub s ON s.o = d.o GROUP BY d.o) dl ON dl.org_id = w.customer_account_id
WHERE w.id > 1000;
DELETE FROM g_wallet WHERE credits = 0;
ALTER TABLE g_wallet ADD COLUMN paid_at timestamptz;
UPDATE g_wallet g SET paid_at = LEAST(coalesce(g.first_t, now()) - interval '1 day', c.created_at + interval '3 days')
FROM customer_account c WHERE c.id = g.customer_id;

INSERT INTO payment_order (id, customer_account_id, payment_order_status_id, amount, currency_id, credits_to_add, gateway_name, gateway_order_ref,
                           idempotency_key, expires_at, created_at, updated_at) OVERRIDING SYSTEM VALUE
SELECT 1000 + wallet_id, customer_id, lookup_id('payment_order_status', 'succeeded'), round(credits * 10 * 1.18, 2), :inr, credits, 'sample_gateway',
       'gen_order_' || wallet_id, 'gen-recharge-' || wallet_id, paid_at + interval '30 minutes', paid_at, paid_at
FROM g_wallet;
INSERT INTO payment_event (payment_order_id, gateway_event_id, event_type, payload_sha256, created_at, updated_at)
SELECT 1000 + wallet_id, 'gen_evt_' || wallet_id, 'payment.captured', pg_temp.hex64('evt' || wallet_id), paid_at + interval '2 minutes', paid_at + interval '2 minutes' FROM g_wallet;
INSERT INTO invoice (id, customer_account_id, invoice_number, payment_order_id, currency_id, taxable_amount, tax_amount, total_amount, issued_at, created_at, updated_at)
OVERRIDING SYSTEM VALUE
SELECT 1000 + wallet_id, customer_id, 'GEN/' || to_char(paid_at, 'YYYY') || '/' || lpad(wallet_id::text, 7, '0'), 1000 + wallet_id, :inr,
       credits * 10, round(credits * 10 * 0.18, 2), round(credits * 10 * 1.18, 2), paid_at + interval '3 minutes', paid_at + interval '3 minutes', paid_at + interval '3 minutes'
FROM g_wallet;
INSERT INTO invoice_line (invoice_id, line_no, description, quantity, unit_amount, line_amount, created_at, updated_at)
SELECT 1000 + wallet_id, 1, credits || ' platform credits', credits, 10.00, credits * 10, paid_at + interval '3 minutes', paid_at + interval '3 minutes' FROM g_wallet;

CREATE TEMP TABLE g_ledger AS
SELECT wallet_id, 1 AS kind, credits AS credits, paid_at + interval '2 minutes' AS t, NULL::bigint AS d, 1000 + wallet_id AS po FROM g_wallet
UNION ALL
SELECT 1000 + d.o, 2, CASE WHEN s.o IS NULL THEN -1 ELSE -2 END, d.t, d.d, NULL FROM g_dl d LEFT JOIN g_sub s ON s.o = d.o WHERE d.charged;
ALTER TABLE g_ledger ADD COLUMN id bigint, ADD COLUMN balance_after bigint;
UPDATE g_ledger l SET id = 1000 + x.rn, balance_after = x.bal
FROM (SELECT ctid AS c, row_number() OVER (ORDER BY t, kind, d) AS rn,
             sum(credits) OVER (PARTITION BY wallet_id ORDER BY t, kind, d ROWS UNBOUNDED PRECEDING) AS bal FROM g_ledger) x
WHERE l.ctid = x.c;
INSERT INTO wallet_ledger_entry (id, wallet_id, ledger_entry_type_id, credits, balance_after, entitlement_type_id, payment_order_id, created_at, updated_at)
OVERRIDING SYSTEM VALUE
SELECT id, wallet_id, CASE kind WHEN 1 THEN :le_recharge ELSE :le_consume END, credits, balance_after,
       CASE WHEN kind = 2 THEN :ent_download END, po, t, t
FROM g_ledger;
UPDATE wallet w SET balance_credits = x.bal FROM (SELECT wallet_id, sum(credits) AS bal FROM g_ledger GROUP BY wallet_id) x WHERE w.id = x.wallet_id;

INSERT INTO profile_download (candidate_profile_id, downloader_user_account_id, organisation_id, wallet_ledger_entry_id, is_charged,
                              created_at, updated_at, created_by, updated_by)
SELECT 1000 + d.cand_k, :u_org + 2 * d.o - 1, 1000 + d.o, l.id, d.charged, d.t, d.t, :u_org + 2 * d.o - 1, :u_org + 2 * d.o - 1
FROM g_dl d LEFT JOIN g_ledger l ON l.kind = 2 AND l.d = d.d;
SELECT pg_temp.mark('downloads and ledger', :n_dl + (SELECT count(*) FROM g_ledger));

------------------------------------------------------------------------------------------------
-- 9 Devices, sessions, login attempts (device limit holds: at most 2 live devices per user)
------------------------------------------------------------------------------------------------
CREATE TEMP TABLE g_user AS
SELECT u.id, u.created_at, u.last_active_at, ls.licence_id
FROM user_account u LEFT JOIN licence_seat ls ON ls.user_account_id = u.id AND ls.released_at IS NULL AND ls.licence_id > 1000
WHERE u.id > 10000 AND (u.id > :u_org OR (u.id - 10000) % 5 IN (0, 1));
INSERT INTO user_device (id, user_account_id, device_fingerprint_hash, device_platform_id, device_label, last_seen_at, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT u.id * 4 + n, u.id, pg_temp.hex64('device-' || u.id || '-' || n), p.platforms[1 + (u.id + n) % 4],
       CASE WHEN n = 1 THEN 'Phone' WHEN n = 2 THEN 'Laptop' ELSE 'Tablet' END, u.last_active_at, u.created_at, u.created_at, u.id, u.id
FROM g_user u CROSS JOIN pool p CROSS JOIN LATERAL generate_series(1, 1 + u.id % 3) AS n;

INSERT INTO user_session (user_account_id, user_device_id, licence_id, token_hash, started_at, last_activity_at, expires_at, ended_at,
                          session_end_reason_id, created_at, updated_at, created_by, updated_by)
SELECT u.id, u.id * 4 + n, u.licence_id, pg_temp.hex64('session-' || u.id || '-' || n || '-' || h), st, st + interval '40 minutes', st + interval '7 days',
       CASE WHEN h > 0 THEN st + interval '45 minutes' END,
       CASE WHEN h > 0 THEN (SELECT id FROM session_end_reason WHERE code = CASE WHEN h % 3 = 0 THEN 'expired' ELSE 'logout' END) END,
       st, st, u.id, u.id
FROM g_user u
CROSS JOIN LATERAL generate_series(1, 1 + u.id % 3) AS n
CROSS JOIN LATERAL generate_series(0, 2) AS h
CROSS JOIN LATERAL (SELECT CASE WHEN h = 0 THEN u.last_active_at - interval '1 hour'
                                ELSE u.created_at + (u.last_active_at - u.created_at) * (h / 3.0) END AS st) s
WHERE (h > 0 OR (n <= 2 AND u.last_active_at > now() - interval '6 days'))
  AND st >= u.created_at;
SELECT pg_temp.mark('devices and sessions', (SELECT count(*) FROM user_device) + (SELECT count(*) FROM user_session));

INSERT INTO login_attempt (user_account_id, login_identifier_hash, is_success, login_failure_reason_id, device_fingerprint_hash, created_at, updated_at, created_by, updated_by)
SELECT s.user_account_id, pg_temp.hex64('login-' || s.user_account_id), true, NULL, d.device_fingerprint_hash, s.started_at, s.started_at, s.user_account_id, s.user_account_id
FROM user_session s JOIN user_device d ON d.id = s.user_device_id WHERE s.user_account_id > 10000
UNION ALL
SELECT s.user_account_id, pg_temp.hex64('login-' || s.user_account_id), false, (SELECT id FROM login_failure_reason WHERE code = 'bad_password'), NULL,
       s.started_at - interval '1 minute', s.started_at - interval '1 minute', 1, 1
FROM user_session s WHERE s.user_account_id > 10000 AND s.id % 20 = 0;

------------------------------------------------------------------------------------------------
-- 10 Audit, notifications, searches, activity, alerts
------------------------------------------------------------------------------------------------
INSERT INTO audit_event (actor_user_account_id, audit_action_id, organisation_id, entity_table, entity_id, detail, created_at, updated_at, created_by, updated_by)
SELECT :u_org + 2 * d.o - 1, lookup_id('audit_action', 'profile_downloaded'), 1000 + d.o, 'candidate_profile', 1000 + d.cand_k,
       jsonb_build_object('charged', d.charged), d.t, d.t, :u_org + 2 * d.o - 1, :u_org + 2 * d.o - 1 FROM g_dl d
UNION ALL
SELECT s.user_account_id, lookup_id('audit_action', 'login_succeeded'), NULL, 'user_session', s.id, '{}'::jsonb, s.started_at, s.started_at, s.user_account_id, s.user_account_id
FROM user_session s WHERE s.user_account_id > 10000 AND s.id % 3 = 0
UNION ALL
SELECT 1, lookup_id('audit_action', 'organisation_verified'), g.id, 'organisation', g.id, '{}'::jsonb, g.created_at + interval '2 days', g.created_at + interval '2 days', 1, 1
FROM g_org g WHERE g.vstatus = :vs_ok
UNION ALL
SELECT :u_admin + g.o, lookup_id('audit_action', 'role_granted'), g.id, 'organisation_member', NULL, jsonb_build_object('role', 'recruiter'), g.created_at, g.created_at, 1, 1
FROM g_org g
UNION ALL
SELECT 10000 + c.k, lookup_id('audit_action', 'user_blocked'), NULL, 'user_block', NULL, '{}'::jsonb, c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c WHERE c.k % 200 = 2;
SELECT pg_temp.mark('audit and logins', (SELECT count(*) FROM audit_event) + (SELECT count(*) FROM login_attempt));

-- Notifications: half of the application status changes after "applied"; deliveries in-app, plus e-mail for most.
CREATE TEMP TABLE g_note AS
SELECT 1000 + row_number() OVER (ORDER BY h.created_at, h.id) AS id, h.job_application_id, h.created_at, 10000 + g.cand_k AS uid
FROM application_status_history h JOIN g_app g ON g.id = h.job_application_id
WHERE h.from_status_id IS NOT NULL AND h.id % 2 = 0;
INSERT INTO notification (id, user_account_id, notification_type_id, title_key_id, payload, read_at, created_at, updated_at) OVERRIDING SYSTEM VALUE
SELECT n.id, n.uid, :nt_status,
       (SELECT id FROM ui_text_key WHERE text_key = 'notification.application_status_changed.title'),
       jsonb_build_object('job_application_id', n.job_application_id),
       CASE WHEN n.id % 4 <> 0 THEN n.created_at + interval '5 hours' END, n.created_at, n.created_at
FROM g_note n;
INSERT INTO notification_delivery (notification_id, notification_channel_id, delivery_status_id, provider_message_ref, attempt_count, sent_at,
                                   failure_reason, created_at, updated_at)
SELECT n.id, CASE ch.code WHEN 'email' THEN :ch_email ELSE :ch_app END,
       CASE WHEN ch.code = 'email' AND n.id % 50 = 0 THEN :ds_bounced WHEN n.created_at > now() - interval '2 minutes' THEN :ds_queued ELSE :ds_ok END,
       CASE WHEN ch.code = 'email' THEN 'msg-' || n.id END, 1,
       CASE WHEN n.created_at <= now() - interval '2 minutes' THEN n.created_at + interval '1 minute' END,
       CASE WHEN ch.code = 'email' AND n.id % 50 = 0 THEN 'mailbox unavailable' END, n.created_at, n.created_at
FROM g_note n CROSS JOIN (VALUES ('in_app'), ('email')) AS ch(code)
WHERE ch.code = 'in_app' OR n.id % 4 <> 1;
SELECT pg_temp.mark('notifications', (SELECT count(*) FROM notification) + (SELECT count(*) FROM notification_delivery));

INSERT INTO job_search (user_account_id, query_text, filters, result_count, created_at, updated_at, created_by, updated_by)
SELECT 10000 + c.k, (ARRAY['warehouse supervisor', 'java developer chennai', 'data analyst', 'store manager', 'nurse', 'accountant tally',
                         'delivery executive', 'fresher', 'remote customer support', 'electrician'])[1 + (c.k + s) % 10],
       jsonb_build_object('city_id', p.cities[1 + (c.k + s) % :n_city_w]), (c.k * 7 + s) % 400,
       c.created_at + (c.last_active_at - c.created_at) * (s / 3.0), c.created_at + (c.last_active_at - c.created_at) * (s / 3.0), 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p CROSS JOIN LATERAL generate_series(1, 3) AS s WHERE c.k % 3 <> 2;
INSERT INTO candidate_activity (candidate_profile_id, candidate_activity_type_id, detail, created_at, updated_at, created_by, updated_by)
SELECT 1000 + c.k, p.activity_types[1 + (c.k + s) % 6], '{}'::jsonb,
       c.created_at + (c.last_active_at - c.created_at) * (s / 2.0), c.created_at + (c.last_active_at - c.created_at) * (s / 2.0), 10000 + c.k, 10000 + c.k
FROM g_cand c CROSS JOIN pool p CROSS JOIN LATERAL generate_series(1, 2) AS s;
INSERT INTO job_alert (user_account_id, alert_name, criteria, alert_frequency_id, is_active, created_at, updated_at, created_by, updated_by)
SELECT 10000 + c.k, 'My job alert', jsonb_build_object('city_id', c.city_id, 'query', 'supervisor'),
       (SELECT id FROM alert_frequency ORDER BY sort_order OFFSET (c.k % 3) LIMIT 1), c.k % 7 <> 0, c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c WHERE c.k % 10 = 4;
SELECT pg_temp.mark('searches, activity, alerts', (SELECT count(*) FROM job_search) + (SELECT count(*) FROM candidate_activity) + (SELECT count(*) FROM job_alert));

------------------------------------------------------------------------------------------------
-- 11 Gig marketplace (D-009): worker profiles for 5 % of candidates; one assignment per worker at most,
-- so the no-overlap exclusion constraint holds by construction.
------------------------------------------------------------------------------------------------
INSERT INTO gig_worker_profile (id, user_account_id, headline, base_city_id, service_radius_km, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT 1000 + c.k, 10000 + c.k, (ARRAY['Event photographer', 'Delivery partner', 'Electrician on call', 'Data entry', 'Video editor'])[1 + c.k % 5],
       c.city_id, (ARRAY[10, 25, 50])[1 + c.k % 3], c.created_at, c.created_at, 10000 + c.k, 10000 + c.k
FROM g_cand c WHERE c.k % 20 = 7;
SELECT count(*) AS n_worker FROM gig_worker_profile WHERE id > 1000 \gset
INSERT INTO gig_service (gig_worker_profile_id, skill_id, rate_amount, currency_id, rate_unit_id, created_at, updated_at)
SELECT w.id, p.skills[1 + (w.id * 3) % :n_skill], 300 + (w.id % 10) * 150, :inr, (SELECT id FROM rate_unit ORDER BY sort_order OFFSET (w.id % 2) LIMIT 1), w.created_at, w.created_at
FROM gig_worker_profile w CROSS JOIN pool p WHERE w.id > 1000;

CREATE TEMP TABLE g_gig AS
SELECT q, 1000 + q AS id, ok.o, ok.id AS org_id, tstzrange(st, st + interval '1 hour' * (4 + q % 6), '[)') AS work_window, st
FROM (SELECT q, 1 + floor(:n_post * power(random(), 1.8))::int AS pi,
             date_trunc('hour', pg_temp.t_at(0.5 + random() * 0.5) + interval '30 days') AS st
      FROM generate_series(1, LEAST(greatest(20, round(20000 * :scale))::int, :n_worker)) AS q) x
JOIN g_poster_ok ok ON ok.i = x.pi;
INSERT INTO gig_request (id, organisation_id, requested_by_user_account_id, skill_id, title, description, language_id, city_id, work_window,
                         requester_time_zone, price_type_id, price_amount, currency_id, gig_request_status_id, published_at, created_at, updated_at, created_by, updated_by)
OVERRIDING SYSTEM VALUE
SELECT g.id, g.org_id, :u_org + 2 * g.o - 1, p.skills[1 + (g.q * 3) % :n_skill], 'Gig ' || g.q, 'Short assignment', :lang_en,
       p.cities[1 + g.q % :n_city_w], g.work_window, 'Asia/Kolkata', (SELECT id FROM price_type WHERE code = 'fixed'), 1500 + (g.q % 10) * 500, :inr,
       lookup_id('gig_request_status', CASE WHEN upper(g.work_window) < now() THEN 'completed' ELSE 'filled' END),
       g.st - interval '10 days', g.st - interval '12 days', g.st - interval '10 days', :u_org + 2 * g.o - 1, :u_org + 2 * g.o - 1
FROM g_gig g CROSS JOIN pool p;
-- Three applications per gig: worker q is accepted; two others are rejected.
INSERT INTO gig_application (id, gig_request_id, gig_worker_profile_id, gig_application_status_id, decided_at, created_at, updated_at)
OVERRIDING SYSTEM VALUE
SELECT g.id * 3 + j, g.id, w.id, lookup_id('gig_application_status', CASE WHEN j = 0 THEN 'accepted' ELSE 'rejected' END),
       g.st - interval '5 days', g.st - interval '8 days', g.st - interval '5 days'
FROM g_gig g CROSS JOIN generate_series(0, 2) AS j
JOIN gig_worker_profile w ON w.id = 1000 + 20 * (((g.q - 1 + j * 7) % :n_worker)) + 7
WHERE j = 0 OR ((g.q - 1 + j * 7) % :n_worker) <> (g.q - 1) % :n_worker;
INSERT INTO gig_assignment (gig_application_id, gig_request_id, gig_worker_profile_id, work_window, gig_assignment_status_id, created_at, updated_at)
SELECT a.id, a.gig_request_id, a.gig_worker_profile_id, g.work_window,
       lookup_id('gig_assignment_status', CASE WHEN upper(g.work_window) < now() THEN 'completed' ELSE 'assigned' END), a.decided_at, a.decided_at
FROM gig_application a JOIN g_gig g ON g.id = a.gig_request_id WHERE a.id % 3 = 0 AND a.id > 3000;
INSERT INTO gig_rating (gig_assignment_id, rated_by_user_account_id, rating, editable_until, created_at, updated_at)
SELECT s.id, r.requested_by_user_account_id, 3 + s.id % 3, upper(s.work_window) + interval '7 days', upper(s.work_window) + interval '1 day', upper(s.work_window) + interval '1 day'
FROM gig_assignment s JOIN gig_request r ON r.id = s.gig_request_id
WHERE s.gig_assignment_status_id = lookup_id('gig_assignment_status', 'completed') AND s.id % 5 <> 0;
SELECT pg_temp.mark('gig marketplace', (SELECT count(*) FROM gig_request) + (SELECT count(*) FROM gig_application) + (SELECT count(*) FROM gig_assignment));

------------------------------------------------------------------------------------------------
-- 12 Finish: sequences past the explicit ids, rule triggers back on, statistics.
------------------------------------------------------------------------------------------------
DO $$
DECLARE r record; v_max bigint;
BEGIN
  FOR r IN SELECT c.relname, a.attname FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND a.attidentity <> '' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
  LOOP
    EXECUTE format('SELECT max(%I) FROM %I', r.attname, r.relname) INTO v_max;
    IF v_max IS NOT NULL THEN
      PERFORM setval(pg_get_serial_sequence(r.relname, r.attname), v_max);
    END IF;
  END LOOP;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_trigger g ON g.tgrelid = c.oid
           WHERE n.nspname = 'public' AND NOT g.tgisinternal AND g.tgenabled = 'D' AND NOT c.relispartition GROUP BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE TRIGGER USER', t);
  END LOOP;
END $$;
-- Analytics marts (M11): first load of the facts and dimensions, then the materialised views.
CALL an_refresh();
SELECT pg_temp.mark('analytics refresh', (SELECT count(*) FROM an_fact_application));
SELECT pg_temp.mark('finished', 0);
SELECT step, rows, round(extract(epoch FROM at - lag(at) OVER (ORDER BY at))::numeric, 1) AS seconds FROM g_log ORDER BY at;
SELECT round(extract(epoch FROM max(at) - min(at))::numeric) AS total_seconds FROM g_log;

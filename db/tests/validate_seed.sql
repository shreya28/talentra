-- Seed validation report (REQ-094, REQ-096, REQ-104). Run after `build.py --scale <s>`.
-- Part A: the generated data obeys the rules that the generator enforced by construction (rule triggers
--         were off during the bulk load, so this is the proof). Every check must report 0 violations.
-- Part B: the deliberate data-quality issues are present AND the detection queries find them.
-- Part C: distribution profile (what the data looks like), for the volumetrics note.
\set ON_ERROR_STOP 1
\pset footer off
CREATE TEMP TABLE v (id text, area text, check_text text, violations bigint);

-- A Rules -------------------------------------------------------------------------------------
INSERT INTO v SELECT 'V01', 'BR-015', 'applications only on requirements that were published, dated inside the open window',
  count(*) FROM job_application a JOIN job_requirement r ON r.id = a.job_requirement_id
  WHERE r.published_at IS NULL OR a.created_at < r.published_at OR a.created_at > coalesce(r.closes_at, 'infinity');
INSERT INTO v SELECT 'V02', 'BR-003', 'application status = last history row',
  count(*) FROM job_application a
  LEFT JOIN (SELECT DISTINCT ON (job_application_id) job_application_id, to_status_id FROM application_status_history
             ORDER BY job_application_id, created_at DESC, id DESC) last ON last.job_application_id = a.id
  WHERE last.to_status_id IS DISTINCT FROM a.application_status_id;
INSERT INTO v SELECT 'V03', 'BR-003', 'every application history step is an allowed transition (first step NULL -> applied)',
  count(*) FROM application_status_history h
  WHERE (h.from_status_id IS NULL AND h.to_status_id <> lookup_id('application_status', 'applied'))
     OR (h.from_status_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM application_status_transition t
                                                      WHERE t.from_status_id = h.from_status_id AND t.to_status_id = h.to_status_id));
INSERT INTO v SELECT 'V04', 'BR-003', 'every requirement history step is allowed; status = last step',
  (SELECT count(*) FROM job_requirement_status_history h WHERE h.from_status_id IS NOT NULL AND NOT EXISTS
     (SELECT 1 FROM job_requirement_status_transition t WHERE t.from_status_id = h.from_status_id AND t.to_status_id = h.to_status_id))
  + (SELECT count(*) FROM job_requirement r JOIN LATERAL (SELECT h.to_status_id FROM job_requirement_status_history h
       WHERE h.job_requirement_id = r.id ORDER BY h.created_at DESC, h.id DESC LIMIT 1) l ON true WHERE l.to_status_id <> r.job_requirement_status_id);
INSERT INTO v SELECT 'V05', 'DQ', 'joined applications <= positions_total and = positions_filled',
  count(*) FROM job_requirement r LEFT JOIN (SELECT job_requirement_id, count(*) AS n FROM job_application
                                             WHERE application_status_id = lookup_id('application_status', 'joined') GROUP BY 1) j ON j.job_requirement_id = r.id
  WHERE coalesce(j.n, 0) > r.positions_total OR coalesce(j.n, 0) <> r.positions_filled;
INSERT INTO v SELECT 'V06', 'A-09', 'at most one live application per candidate and requirement',
  count(*) FROM (SELECT 1 FROM job_application WHERE withdrawn_at IS NULL GROUP BY job_requirement_id, candidate_profile_id HAVING count(*) > 1) d;
INSERT INTO v SELECT 'V07', 'BR-016', 'application by someone else than the candidate has an accepted request of that consultant on that requirement',
  count(*) FROM job_application a JOIN candidate_profile p ON p.id = a.candidate_profile_id
  LEFT JOIN consultant_request q ON q.id = a.consultant_request_id
  WHERE a.submitted_by_user_account_id <> p.user_account_id
    AND (q.id IS NULL OR q.job_requirement_id <> a.job_requirement_id OR q.consultant_user_account_id <> a.submitted_by_user_account_id
         OR q.consultant_request_status_id <> lookup_id('consultant_request_status', 'accepted'));
INSERT INTO v SELECT 'V08', 'BR-041', 'consultant requests only on requirements open to consultants',
  count(*) FROM consultant_request q JOIN job_requirement r ON r.id = q.job_requirement_id WHERE NOT r.is_open_to_consultant;
INSERT INTO v SELECT 'V09', 'BR-022', 'wallet balance = sum of its ledger; every running balance >= 0 and correct',
  (SELECT count(*) FROM wallet w LEFT JOIN (SELECT wallet_id, sum(credits) AS s FROM wallet_ledger_entry GROUP BY 1) l ON l.wallet_id = w.id
   WHERE w.balance_credits <> coalesce(l.s, 0))
  + (SELECT count(*) FROM (SELECT balance_after, sum(credits) OVER (PARTITION BY wallet_id ORDER BY created_at, id) AS run FROM wallet_ledger_entry) x
     WHERE x.balance_after <> x.run OR x.run < 0);
INSERT INTO v SELECT 'V10', 'BR-025', 'a charged download has a ledger entry; no second charge for the same profile and organisation within 30 days',
  (SELECT count(*) FROM profile_download WHERE is_charged <> (wallet_ledger_entry_id IS NOT NULL))
  + (SELECT count(*) FROM profile_download d WHERE d.is_charged AND EXISTS (SELECT 1 FROM profile_download p
       WHERE p.organisation_id = d.organisation_id AND p.candidate_profile_id = d.candidate_profile_id AND p.is_charged
         AND p.created_at < d.created_at AND p.created_at > d.created_at - interval '30 days'));
INSERT INTO v SELECT 'V11', 'REQ-033', 'no profile view or download by an organisation the candidate has blocked',
  count(*) FROM (SELECT candidate_profile_id, viewer_organisation_id AS org, created_at FROM profile_view
                 UNION ALL SELECT candidate_profile_id, organisation_id, created_at FROM profile_download) x
  JOIN candidate_profile p ON p.id = x.candidate_profile_id
  JOIN user_block b ON b.blocker_user_account_id = p.user_account_id AND b.blocked_organisation_id = x.org AND b.valid_during @> x.created_at;
INSERT INTO v SELECT 'V12', 'BR-021', 'live sessions per user <= device limit; live devices per user <= device limit',
  count(*) FROM (SELECT s.user_account_id, count(DISTINCT s.user_device_id) AS n FROM user_session s
                 WHERE s.ended_at IS NULL AND s.expires_at > now() GROUP BY 1) x
  LEFT JOIN LATERAL (SELECT l.max_devices_per_user FROM licence_seat ls JOIN licence l ON l.id = ls.licence_id
                     WHERE ls.user_account_id = x.user_account_id AND ls.released_at IS NULL LIMIT 1) lic ON true
  WHERE x.n > coalesce(lic.max_devices_per_user, (SELECT value_integer FROM platform_setting WHERE setting_key = 'default_max_devices_per_user'));
INSERT INTO v SELECT 'V13', 'BR-023', 'invoice: total = taxable + tax, taxable = sum of lines',
  count(*) FROM invoice i LEFT JOIN (SELECT invoice_id, sum(line_amount) AS s FROM invoice_line GROUP BY 1) l ON l.invoice_id = i.id
  WHERE i.total_amount <> i.taxable_amount + i.tax_amount OR i.taxable_amount <> coalesce(l.s, 0);
INSERT INTO v SELECT 'V14', 'DQ', 'applications made after the candidate registered',
  count(*) FROM job_application a JOIN candidate_profile p ON p.id = a.candidate_profile_id WHERE a.created_at < p.created_at;
INSERT INTO v SELECT 'V15', 'BR-010', 'unverified organisations have no published, paused, closed or filled requirement',
  count(*) FROM job_requirement r JOIN organisation o ON o.id = r.organisation_id
  WHERE o.verification_status_id <> lookup_id('verification_status', 'verified') AND r.published_at IS NOT NULL;
INSERT INTO v SELECT 'V16', 'REQ-071', 'gig worker never in two overlapping assignments',
  count(*) FROM gig_assignment a JOIN gig_assignment b ON a.gig_worker_profile_id = b.gig_worker_profile_id AND a.id < b.id AND a.work_window && b.work_window;
INSERT INTO v SELECT 'V17', 'BR-001', 'updated_at >= created_at everywhere it was generated',
  (SELECT count(*) FROM job_application WHERE updated_at < created_at) + (SELECT count(*) FROM user_account WHERE updated_at < created_at)
  + (SELECT count(*) FROM candidate_profile WHERE updated_at < created_at);

-- B Deliberate data-quality issues and their detection ----------------------------------------
-- Duplicate people: same normalised name and birth year, e-mail local parts equal after removing dots, digits and +tags.
CREATE TEMP TABLE dq_people AS
SELECT u.id, lower(u.display_name) AS name_key, coalesce(p.birth_year, 0) AS birth_year,
       regexp_replace(split_part(split_part(u.email, '@', 1), '+', 1), '[.0-9]', '', 'g') AS email_key,
       u.email LIKE '%+jobs@altmail.test' AS is_variant
FROM user_account u JOIN candidate_profile p ON p.user_account_id = u.id WHERE u.email IS NOT NULL;
CREATE TEMP TABLE dq_dup AS
SELECT a.id AS keep_id, b.id AS dup_id
FROM dq_people b JOIN dq_people a ON a.name_key = b.name_key AND a.email_key = b.email_key AND a.birth_year = b.birth_year AND a.id < b.id
WHERE b.is_variant;
INSERT INTO v SELECT 'D01', 'B60', 'planted duplicate people (every 100th candidate) that the detection query misses',
  count(*) FROM user_account u WHERE u.email LIKE '%+jobs@altmail.test' AND NOT EXISTS (SELECT 1 FROM dq_dup d WHERE d.dup_id = u.id);
INSERT INTO v SELECT 'D02', 'NFR-20', 'names that do not round-trip through UTF-8 unchanged',
  count(*) FROM candidate_profile WHERE convert_from(convert_to(full_name, 'UTF8'), 'UTF8') <> full_name OR full_name <> normalize(full_name, NFC);

-- C Report -------------------------------------------------------------------------------------
\echo '== A/B: rule and data-quality checks (0 violations expected) =='
SELECT id, area, check_text, violations, CASE WHEN violations = 0 THEN 'pass' ELSE 'FAIL' END AS result FROM v ORDER BY id;
SELECT count(*) FILTER (WHERE violations = 0) || ' of ' || count(*) || ' checks pass' AS summary FROM v;

\echo '== B: deliberate issues present =='
SELECT 'duplicate people planted / detected' AS issue,
       (SELECT count(*) FROM user_account WHERE email LIKE '%+jobs@altmail.test') || ' / ' || (SELECT count(DISTINCT dup_id) FROM dq_dup) AS value
UNION ALL SELECT 're-posted duplicate requirements found (same organisation, role, city, within 7 days)',
  (SELECT count(*) FROM job_requirement a JOIN job_requirement b ON b.organisation_id = a.organisation_id AND b.job_role_id = a.job_role_id
     AND b.city_id IS NOT DISTINCT FROM a.city_id AND b.id > a.id AND b.created_at BETWEEN a.created_at AND a.created_at + interval '7 days')::text
UNION ALL SELECT 'accounts inactive > 3 years (erasure candidates, A-15)',
  (SELECT count(*) FROM user_account WHERE last_active_at < now() - interval '1095 days' AND anonymised_at IS NULL AND NOT is_service_account)::text
UNION ALL SELECT 'phone-only accounts / e-mail-only accounts',
  (SELECT count(*) FILTER (WHERE email IS NULL) || ' / ' || count(*) FILTER (WHERE phone_e164 IS NULL) FROM user_account)
UNION ALL SELECT 'profiles without birth year / salary / notice period / headline (%)',
  (SELECT round(100.0 * count(*) FILTER (WHERE birth_year IS NULL) / count(*)) || ' / ' || round(100.0 * count(*) FILTER (WHERE expected_salary_amount IS NULL) / count(*))
       || ' / ' || round(100.0 * count(*) FILTER (WHERE notice_period_days IS NULL) / count(*)) || ' / ' || round(100.0 * count(*) FILTER (WHERE headline IS NULL) / count(*))
   FROM candidate_profile)
UNION ALL SELECT 'names with apostrophe or initial',
  (SELECT count(*) FROM candidate_profile WHERE full_name LIKE '%''%' OR full_name ~ '^[A-Z]\. ')::text;

\echo '== B: names by script (NFR-20) =='
SELECT CASE WHEN full_name ~ '[஀-௿]' THEN 'Tamil' WHEN full_name ~ '[ऀ-ॿ]' THEN 'Devanagari' WHEN full_name ~ '[ఀ-౿]' THEN 'Telugu'
            WHEN full_name ~ '[ಀ-೿]' THEN 'Kannada' WHEN full_name ~ '[ഀ-ൿ]' THEN 'Malayalam' WHEN full_name ~ '[ঀ-৿]' THEN 'Bengali'
            ELSE 'Latin' END AS script, count(*) AS profiles, round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct, min(full_name) AS example
FROM candidate_profile GROUP BY 1 ORDER BY 2 DESC;

\echo '== C: row counts =='
SELECT relname AS table_name, to_char(sum(n_live_tup), 'FM999,999,999') AS rows
FROM (SELECT coalesce(pi.inhparent::regclass::text, s.relname) AS relname, s.n_live_tup
      FROM pg_stat_user_tables s LEFT JOIN pg_inherits pi ON pi.inhrelid = s.relid WHERE s.schemaname = 'public') x
GROUP BY relname HAVING sum(n_live_tup) > 0 ORDER BY sum(n_live_tup) DESC LIMIT 30;

\echo '== C: distributions =='
SELECT 'requirement status' AS distribution, ui_text(s.label_key_id, 'en') AS value, count(*) AS n, round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct
FROM job_requirement r JOIN job_requirement_status s ON s.id = r.job_requirement_status_id GROUP BY 1, 2
UNION ALL
SELECT 'application status', ui_text(s.label_key_id, 'en'), count(*), round(100.0 * count(*) / sum(count(*)) OVER (), 1)
FROM job_application a JOIN application_status s ON s.id = a.application_status_id GROUP BY 1, 2
UNION ALL
SELECT 'applications by year', to_char(created_at, 'YYYY'), count(*), round(100.0 * count(*) / sum(count(*)) OVER (), 1) FROM job_application GROUP BY 1, 2
ORDER BY 1, 3 DESC;
SELECT 'share of applications going to the top 20 % of requirements' AS skew,
       round(100.0 * sum(n) FILTER (WHERE rk <= 0.2) / sum(n), 1) AS pct
FROM (SELECT n, percent_rank() OVER (ORDER BY n DESC) AS rk FROM (SELECT job_requirement_id, count(*) AS n FROM job_application GROUP BY 1) a) b;
SELECT 'candidates who applied at least once (%)' AS measure,
       round(100.0 * (SELECT count(DISTINCT candidate_profile_id) FROM job_application) / (SELECT count(*) FROM candidate_profile), 1) AS value
UNION ALL SELECT 'applications per applying candidate (avg)',
       round((SELECT count(*) FROM job_application)::numeric / (SELECT count(DISTINCT candidate_profile_id) FROM job_application), 1)
UNION ALL SELECT 'applications per requirement ever published (max)',
       (SELECT max(n) FROM (SELECT count(*) AS n FROM job_application GROUP BY job_requirement_id) x)
UNION ALL SELECT 'database size (MB)', round(pg_database_size(current_database()) / 1048576.0);

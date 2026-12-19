-- Rule test suite v1 (step 15): one positive and at least one negative test per data rule, plus
-- access (RLS) tests and data-quality checks. Runs against the golden dataset inside one transaction
-- that is rolled back, so the database is unchanged afterwards. Each test also runs in its own
-- subtransaction, so tests never affect each other.
--   positive test: the statement must succeed (ASSERTs inside DO blocks must hold)
--   negative test: the statement must fail with an error message containing the expected text
\set ON_ERROR_STOP 1
\pset footer off
BEGIN;
SELECT set_config('app.user_id', '1', true);

CREATE SCHEMA test;
CREATE TABLE test.result (seq serial, test_id text, rule text, kind text, description text, passed boolean, detail text);

CREATE FUNCTION test.ok(p_id text, p_rule text, p_desc text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'TEST_ROLLBACK';
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO test.result (test_id, rule, kind, description, passed, detail)
    VALUES (p_id, p_rule, 'positive', p_desc, SQLERRM = 'TEST_ROLLBACK', CASE WHEN SQLERRM <> 'TEST_ROLLBACK' THEN SQLERRM END);
  END;
END $$;

CREATE FUNCTION test.fails(p_id text, p_rule text, p_desc text, p_sql text, p_expect text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'TEST_NO_ERROR';
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO test.result (test_id, rule, kind, description, passed, detail)
    VALUES (p_id, p_rule, 'negative', p_desc, SQLERRM <> 'TEST_NO_ERROR' AND SQLERRM ILIKE '%' || p_expect || '%',
            CASE WHEN SQLERRM = 'TEST_NO_ERROR' THEN 'statement succeeded but should have failed'
                 WHEN SQLERRM NOT ILIKE '%' || p_expect || '%' THEN 'wrong error: ' || SQLERRM END);
  END;
END $$;

-- Short names for golden rows.
CREATE FUNCTION test.u(p_email text) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT id FROM user_account WHERE email = p_email $$;
CREATE FUNCTION test.o(p_name text) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT min(id) FROM organisation WHERE display_name = p_name $$;
CREATE FUNCTION test.cp(p_email text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT c.id FROM candidate_profile c JOIN user_account u ON u.id = c.user_account_id WHERE u.email = p_email $$;
CREATE FUNCTION test.req(p_title text) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT min(id) FROM job_requirement WHERE title = p_title AND id < 1000 $$;
CREATE FUNCTION test.app(p_email text, p_title text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT a.id FROM job_application a WHERE a.candidate_profile_id = test.cp(p_email) AND a.job_requirement_id = test.req(p_title) $$;
GRANT USAGE ON SCHEMA test TO talentra_app;

------------------------------------------------------------------------------------------------
-- BR-001 Audit columns
------------------------------------------------------------------------------------------------
SELECT test.ok('T-001', 'BR-001', 'An update records who changed the row and when', $t$
  DO $$ BEGIN
    PERFORM set_config('app.user_id', test.u('ravi@golden.test')::text, true);
    UPDATE organisation SET website_url = 'https://northwind2.example.in' WHERE id = test.o('Northwind Logistics');
    ASSERT (SELECT updated_by FROM organisation WHERE id = test.o('Northwind Logistics')) = test.u('ravi@golden.test');
  END $$ $t$);
SELECT test.fails('T-002', 'BR-001', 'A row cannot claim a creator who does not exist', $t$
  INSERT INTO skill (code, label_key_id, created_by, updated_by) VALUES ('test_skill', 1, -1, -1) $t$, 'foreign key');
SELECT test.fails('T-003', 'BR-001', 'A write without an acting user is refused', $t$
  DO $$ BEGIN PERFORM set_config('app.user_id', '', true); INSERT INTO skill (code, label_key_id) VALUES ('test_skill', 1); END $$ $t$,
  'null value in column "created_by"');

------------------------------------------------------------------------------------------------
-- BR-002 Append-only records
------------------------------------------------------------------------------------------------
SELECT test.ok('T-004', 'BR-002', 'Changing consent adds a new row', $t$
  INSERT INTO consent_record (user_account_id, consent_purpose_id, is_granted, policy_version)
  VALUES (test.u('priya@golden.test'), lookup_id('consent_purpose', 'marketing'), true, '2026.1') $t$);
SELECT test.fails('T-005', 'BR-002', 'A consent record cannot be edited', $t$
  UPDATE consent_record SET is_granted = NOT is_granted WHERE user_account_id = test.u('priya@golden.test') $t$, 'append-only');
SELECT test.fails('T-006', 'BR-002', 'Audit events cannot be deleted', $t$ DELETE FROM audit_event $t$, 'append-only');
SELECT test.fails('T-007', 'BR-002', 'Ledger entries cannot be edited', $t$ UPDATE wallet_ledger_entry SET credits = 1000 $t$, 'append-only');
SELECT test.fails('T-008', 'BR-002', 'Status history cannot be rewritten', $t$ UPDATE application_status_history SET to_status_id = from_status_id $t$, 'append-only');
SELECT test.ok('T-009', 'BR-002', 'Search history may be deleted by its owner (allow_delete)', $t$
  DO $$ BEGIN
    INSERT INTO job_search (user_account_id, query_text, result_count) VALUES (test.u('priya@golden.test'), 'supervisor', 3);
    DELETE FROM job_search WHERE user_account_id = test.u('priya@golden.test');
  END $$ $t$);

------------------------------------------------------------------------------------------------
-- BR-003 State machines
------------------------------------------------------------------------------------------------
SELECT test.ok('T-010', 'BR-003', 'shortlisted -> interviewed is allowed and writes history', $t$
  DO $$ DECLARE n int; BEGIN
    UPDATE job_application SET application_status_id = lookup_id('application_status', 'interviewed') WHERE id = test.app('priya@golden.test', 'Store Manager');
    SELECT count(*) INTO n FROM application_status_history WHERE job_application_id = test.app('priya@golden.test', 'Store Manager');
    ASSERT n = 3, 'expected 3 history rows, got ' || n;
  END $$ $t$);
SELECT test.fails('T-011', 'BR-003', 'applied -> joined skips the pipeline', $t$
  UPDATE job_application SET application_status_id = lookup_id('application_status', 'joined') WHERE id = test.app('ananya@golden.test', 'Warehouse Supervisor') $t$,
  'illegal application_status transition applied -> joined');
SELECT test.fails('T-012', 'BR-003', 'A withdrawn application is final', $t$
  UPDATE job_application SET application_status_id = lookup_id('application_status', 'applied') WHERE id = test.app('karthik@golden.test', 'Warehouse Supervisor') $t$,
  'withdrawn -> applied');
SELECT test.fails('T-013', 'BR-003', 'A refund cannot be created already succeeded', $t$
  INSERT INTO refund (payment_order_id, refund_status_id, amount, reason)
  SELECT id, lookup_id('refund_status', 'succeeded'), 10, 'test' FROM payment_order WHERE id < 1000 $t$, 'BR-003');

------------------------------------------------------------------------------------------------
-- BR-010 Only verified organisations publish
------------------------------------------------------------------------------------------------
SELECT test.ok('T-014', 'BR-010', 'A verified organisation publishes its draft', $t$
  UPDATE job_requirement SET job_requirement_status_id = lookup_id('job_requirement_status', 'published') WHERE id = test.req('Forklift Operator') $t$);
SELECT test.fails('T-015', 'BR-010', 'An unverified organisation cannot publish', $t$
  INSERT INTO job_requirement (organisation_id, posted_by_user_account_id, job_category_id, title, description, language_id,
    employment_type_id, work_type_id, positions_total, job_requirement_status_id, is_open_to_consultant)
  VALUES (test.o('Unverified Startup'), 1, lookup_id('job_category', 'permanent'), 'Developer', 'Test', 1,
    lookup_id('employment_type', 'full_time'), lookup_id('work_type', 'remote'), 1, lookup_id('job_requirement_status', 'published'), false) $t$,
  'BR-010');

------------------------------------------------------------------------------------------------
-- BR-015 / BR-016 / uniqueness of active applications
------------------------------------------------------------------------------------------------
SELECT test.ok('T-016', 'BR-015', 'A candidate applies to a published requirement', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id)
  VALUES (test.req('Warehouse Supervisor'), test.cp('rahul@golden.test'), test.u('rahul@golden.test'), lookup_id('application_status', 'applied')) $t$);
SELECT test.fails('T-017', 'BR-015', 'No applications to a draft requirement', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id)
  VALUES (test.req('Forklift Operator'), test.cp('rahul@golden.test'), test.u('rahul@golden.test'), lookup_id('application_status', 'applied')) $t$,
  'BR-015');
SELECT test.fails('T-018', 'REQ-041', 'No second active application to the same requirement', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id)
  VALUES (test.req('Warehouse Supervisor'), test.cp('ananya@golden.test'), test.u('ananya@golden.test'), lookup_id('application_status', 'applied')) $t$,
  'uq_job_application');
SELECT test.ok('T-019', 'REQ-041', 'After withdrawing, the candidate may apply again', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id)
  VALUES (test.req('Warehouse Supervisor'), test.cp('karthik@golden.test'), test.u('karthik@golden.test'), lookup_id('application_status', 'applied')) $t$);
SELECT test.ok('T-020', 'BR-016', 'A consultant submits through an accepted request', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id, consultant_request_id)
  SELECT test.req('Warehouse Supervisor'), test.cp('deepa@golden.test'), test.u('meera@golden.test'), lookup_id('application_status', 'applied'), id
  FROM consultant_request WHERE id < 1000 $t$);
SELECT test.fails('T-021', 'BR-016', 'A consultant cannot submit without a request', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id)
  VALUES (test.req('Store Manager'), test.cp('deepa@golden.test'), test.u('meera@golden.test'), lookup_id('application_status', 'applied')) $t$,
  'BR-016');
SELECT test.fails('T-022', 'BR-016', 'A request for one requirement does not cover another', $t$
  INSERT INTO job_application (job_requirement_id, candidate_profile_id, submitted_by_user_account_id, application_status_id, consultant_request_id)
  SELECT test.req('Store Manager'), test.cp('deepa@golden.test'), test.u('meera@golden.test'), lookup_id('application_status', 'applied'), id
  FROM consultant_request WHERE id < 1000 $t$, 'BR-016');
SELECT test.fails('T-023', 'BR-041', 'No consultant requests on a requirement closed to consultants', $t$
  INSERT INTO consultant_request (job_requirement_id, consultant_user_account_id, consultant_request_status_id, expires_at)
  VALUES (test.req('Store Manager'), test.u('meera@golden.test'), lookup_id('consultant_request_status', 'requested'), now() + interval '7 days') $t$,
  'BR-041');

------------------------------------------------------------------------------------------------
-- Gig rules BR-011 to BR-014 and the no-double-booking exclusion constraint
------------------------------------------------------------------------------------------------
SELECT test.fails('T-024', 'BR-011', 'A fixed price cannot carry a rate unit', $t$
  UPDATE gig_request SET rate_unit_id = lookup_id('rate_unit', 'per_hour') WHERE id < 1000 $t$, 'BR-011');
SELECT test.ok('T-074', 'BR-011', 'A rate-based price with a rate unit is accepted', $t$
  UPDATE gig_request SET price_type_id = lookup_id('price_type', 'rate_based'), rate_unit_id = lookup_id('rate_unit', 'per_hour') WHERE id < 1000 $t$);
SELECT test.ok('T-073', 'BR-041', 'A consultant may request a requirement that is open to consultants', $t$
  DO $$ BEGIN
    UPDATE job_requirement SET is_open_to_consultant = true WHERE id = test.req('Forklift Operator');
    INSERT INTO consultant_request (job_requirement_id, consultant_user_account_id, consultant_request_status_id, expires_at)
    VALUES (test.req('Forklift Operator'), test.u('meera@golden.test'), lookup_id('consultant_request_status', 'requested'), now() + interval '7 days');
  END $$ $t$);
-- A second, published gig request used by T-025 and T-026.
CREATE FUNCTION test.second_gig() RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_req bigint;
BEGIN
  INSERT INTO gig_request (organisation_id, requested_by_user_account_id, skill_id, title, description, language_id, city_id, work_window,
                           requester_time_zone, price_type_id, price_amount, currency_id, gig_request_status_id)
  SELECT organisation_id, requested_by_user_account_id, skill_id, 'Second shoot', 'Another event', language_id, city_id,
         tstzrange(lower(work_window) + interval '2 hours', upper(work_window) + interval '2 hours', '[)'),
         requester_time_zone, price_type_id, 3000, currency_id, lookup_id('gig_request_status', 'draft')
  FROM gig_request ORDER BY id LIMIT 1 RETURNING id INTO v_req;
  UPDATE gig_request SET gig_request_status_id = lookup_id('gig_request_status', 'published'), published_at = now() WHERE id = v_req;
  RETURN v_req;
END $$;
SELECT test.fails('T-025', 'BR-012', 'A blacklisted worker cannot apply', $t$
  DO $$ DECLARE v_req bigint := test.second_gig(); BEGIN
    INSERT INTO gig_worker_list_entry (organisation_id, gig_worker_profile_id, gig_worker_list_type_id)
    SELECT test.o('Kaveri Retail'), id, lookup_id('gig_worker_list_type', 'blacklist') FROM gig_worker_profile WHERE id < 1000;
    INSERT INTO gig_application (gig_request_id, gig_worker_profile_id, gig_application_status_id)
    SELECT v_req, id, lookup_id('gig_application_status', 'applied') FROM gig_worker_profile WHERE id < 1000;
  END $$ $t$, 'blacklisted');
SELECT test.ok('T-075', 'BR-012', 'A worker who is not blacklisted applies to an open gig', $t$
  DO $$ DECLARE v_req bigint := test.second_gig(); BEGIN
    INSERT INTO gig_application (gig_request_id, gig_worker_profile_id, gig_application_status_id)
    SELECT v_req, id, lookup_id('gig_application_status', 'applied') FROM gig_worker_profile WHERE id < 1000;
  END $$ $t$);
SELECT test.fails('T-026', 'BR-013', 'Only an accepted application becomes an assignment', $t$
  DO $$ DECLARE v_req bigint := test.second_gig(); v_app bigint; BEGIN
    INSERT INTO gig_application (gig_request_id, gig_worker_profile_id, gig_application_status_id)
    SELECT v_req, id, lookup_id('gig_application_status', 'applied') FROM gig_worker_profile WHERE id < 1000 RETURNING id INTO v_app;
    INSERT INTO gig_assignment (gig_application_id, gig_request_id, gig_worker_profile_id, work_window, gig_assignment_status_id)
    SELECT a.id, a.gig_request_id, a.gig_worker_profile_id, r.work_window, lookup_id('gig_assignment_status', 'assigned')
    FROM gig_application a JOIN gig_request r ON r.id = a.gig_request_id WHERE a.id = v_app;
  END $$ $t$, 'BR-013');
SELECT test.ok('T-076', 'BR-013', 'An accepted application becomes an assignment that copies the gig window', $t$
  DO $$ BEGIN
    ASSERT EXISTS (SELECT 1 FROM gig_assignment a JOIN gig_request r ON r.id = a.gig_request_id WHERE a.work_window = r.work_window);
  END $$ $t$);
SELECT test.fails('T-027', 'REQ-071', 'A worker cannot be booked for two overlapping gigs', $t$
  DO $$ DECLARE v_req bigint := test.second_gig(); v_app bigint; BEGIN
    INSERT INTO gig_application (gig_request_id, gig_worker_profile_id, gig_application_status_id)
    SELECT v_req, id, lookup_id('gig_application_status', 'applied') FROM gig_worker_profile WHERE id < 1000 RETURNING id INTO v_app;
    UPDATE gig_application SET gig_application_status_id = lookup_id('gig_application_status', 'accepted'), decided_at = now() WHERE id = v_app;
    INSERT INTO gig_assignment (gig_application_id, gig_request_id, gig_worker_profile_id, work_window, gig_assignment_status_id)
    SELECT a.id, a.gig_request_id, a.gig_worker_profile_id, r.work_window, lookup_id('gig_assignment_status', 'assigned')
    FROM gig_application a JOIN gig_request r ON r.id = a.gig_request_id WHERE a.id = v_app;
  END $$ $t$, 'ex_gig_assignment');
SELECT test.ok('T-028', 'BR-014', 'A completed assignment can be rated', $t$
  DO $$ BEGIN
    UPDATE gig_assignment SET gig_assignment_status_id = lookup_id('gig_assignment_status', 'handed_off') WHERE gig_request_id < 1000;
    UPDATE gig_assignment SET gig_assignment_status_id = lookup_id('gig_assignment_status', 'in_progress') WHERE gig_request_id < 1000;
    UPDATE gig_assignment SET gig_assignment_status_id = lookup_id('gig_assignment_status', 'completed') WHERE gig_request_id < 1000;
    INSERT INTO gig_rating (gig_assignment_id, rated_by_user_account_id, rating, editable_until)
    SELECT id, test.u('sanjay@golden.test'), 5, now() + interval '7 days' FROM gig_assignment WHERE gig_request_id < 1000;
  END $$ $t$);
SELECT test.fails('T-029', 'BR-014', 'An assignment that is not completed cannot be rated', $t$
  INSERT INTO gig_rating (gig_assignment_id, rated_by_user_account_id, rating, editable_until)
  SELECT id, test.u('sanjay@golden.test'), 5, now() + interval '7 days' FROM gig_assignment WHERE gig_request_id < 1000 $t$, 'BR-014');

------------------------------------------------------------------------------------------------
-- BR-020 Seats, BR-021 Device limit
------------------------------------------------------------------------------------------------
SELECT test.fails('T-030', 'BR-020', 'A third user cannot take a seat on a 2-seat licence', $t$
  INSERT INTO licence_seat (licence_id, user_account_id) SELECT id, test.u('sanjay@golden.test') FROM licence WHERE id < 1000 $t$, 'BR-020');
SELECT test.ok('T-031', 'BR-020', 'A released seat can be given to someone else', $t$
  DO $$ BEGIN
    UPDATE licence_seat SET released_at = now() WHERE user_account_id = test.u('ravi@golden.test');
    INSERT INTO licence_seat (licence_id, user_account_id) SELECT id, test.u('sanjay@golden.test') FROM licence WHERE id < 1000;
  END $$ $t$);
SELECT test.ok('T-032', 'BR-021', 'Second device within the limit of 2 gets a session', $t$
  DO $$ BEGIN
    ASSERT start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 2'),
                         (SELECT id FROM licence WHERE id < 1000), repeat('b', 64)) IS NOT NULL;
  END $$ $t$);
SELECT test.ok('T-033', 'BR-021', 'Third device is refused and the refusal is audited', $t$
  DO $$ DECLARE v_audit int; BEGIN
    PERFORM start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 2'), (SELECT id FROM licence WHERE id < 1000), repeat('b', 64));
    v_audit := (SELECT count(*) FROM audit_event WHERE audit_action_id = lookup_id('audit_action', 'login_refused_device_limit'));
    ASSERT start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 3'),
                         (SELECT id FROM licence WHERE id < 1000), repeat('c', 64)) IS NULL, 'third device should be refused';
    ASSERT (SELECT count(*) FROM audit_event WHERE audit_action_id = lookup_id('audit_action', 'login_refused_device_limit')) = v_audit + 1;
  END $$ $t$);
SELECT test.ok('T-034', 'BR-021', 'Logging in again on a device already in use is allowed at the limit', $t$
  DO $$ BEGIN
    PERFORM start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 2'), (SELECT id FROM licence WHERE id < 1000), repeat('b', 64));
    ASSERT start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 1'),
                         (SELECT id FROM licence WHERE id < 1000), repeat('d', 64)) IS NOT NULL;
  END $$ $t$);
SELECT test.fails('T-035', 'BR-021', 'Inserting a session directly cannot bypass the limit', $t$
  DO $$ BEGIN
    PERFORM start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 2'), (SELECT id FROM licence WHERE id < 1000), repeat('b', 64));
    INSERT INTO user_session (user_account_id, user_device_id, licence_id, token_hash, expires_at)
    VALUES (test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 3'), (SELECT id FROM licence WHERE id < 1000), repeat('e', 64), now() + interval '1 day');
  END $$ $t$, 'device limit');
SELECT test.ok('T-036', 'BR-021', 'Revoking a session frees a device slot', $t$
  DO $$ BEGIN
    PERFORM start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 2'), (SELECT id FROM licence WHERE id < 1000), repeat('b', 64));
    PERFORM revoke_session(id, 'revoked_by_user') FROM user_session WHERE user_device_id = (SELECT id FROM user_device WHERE device_label = 'Golden device 1');
    ASSERT start_session(test.u('arjun@golden.test'), (SELECT id FROM user_device WHERE device_label = 'Golden device 3'),
                         (SELECT id FROM licence WHERE id < 1000), repeat('c', 64)) IS NOT NULL;
  END $$ $t$);
SELECT test.fails('T-037', 'BR-021', 'A user without a seat cannot start a licensed session', $t$
  SELECT start_session(test.u('sanjay@golden.test'), NULL, (SELECT id FROM licence WHERE id < 1000), repeat('f', 64)) $t$, 'no active seat');

------------------------------------------------------------------------------------------------
-- BR-022 Wallet, BR-023 Invoice, BR-024 Refund, BR-025 Download, BR-030 Assessment
------------------------------------------------------------------------------------------------
SELECT test.fails('T-038', 'BR-022', 'A wallet cannot go negative', $t$
  INSERT INTO wallet_ledger_entry (wallet_id, ledger_entry_type_id, credits, balance_after)
  SELECT id, lookup_id('ledger_entry_type', 'consumption'), -99, 0 FROM wallet WHERE balance_credits = 98 AND id < 1000 $t$, 'insufficient credits');
SELECT test.ok('T-039', 'BR-022', 'An exact reversal restores the balance', $t$
  DO $$ BEGIN
    INSERT INTO wallet_ledger_entry (wallet_id, ledger_entry_type_id, credits, balance_after, reverses_entry_id)
    SELECT wallet_id, lookup_id('ledger_entry_type', 'reversal'), 2, 0, id FROM wallet_ledger_entry WHERE credits = -2;
    ASSERT (SELECT bool_and(is_consistent) FROM v_wallet_reconciliation);
    ASSERT (SELECT balance_credits FROM wallet w JOIN customer_account a ON a.id = w.customer_account_id WHERE a.organisation_id = test.o('Northwind Logistics')) = 100;
  END $$ $t$);
SELECT test.fails('T-040', 'BR-022', 'A reversal must mirror the original entry', $t$
  INSERT INTO wallet_ledger_entry (wallet_id, ledger_entry_type_id, credits, balance_after, reverses_entry_id)
  SELECT wallet_id, lookup_id('ledger_entry_type', 'reversal'), 50, 0, id FROM wallet_ledger_entry WHERE credits = -2 $t$, 'reversal must cancel');
SELECT test.fails('T-041', 'BR-022', 'The balance cannot be edited directly by the application', $t$
  DO $$ BEGIN SET LOCAL ROLE talentra_app; UPDATE wallet SET balance_credits = 1000000; END $$ $t$, 'permission denied');
SELECT test.fails('T-042', 'BR-023', 'Invoice lines must add up to the taxable amount', $t$
  DO $$ BEGIN
    INSERT INTO invoice_line (invoice_id, line_no, description, quantity, unit_amount, line_amount)
    SELECT id, 2, 'Extra', 1, 50, 50 FROM invoice WHERE id < 1000;
    SET CONSTRAINTS ALL IMMEDIATE;
  END $$ $t$, 'BR-023');
SELECT test.ok('T-077', 'BR-023', 'An invoice whose lines add up is accepted at commit', $t$
  DO $$ DECLARE v_inv bigint; v_po bigint; BEGIN
    INSERT INTO payment_order (customer_account_id, payment_order_status_id, amount, currency_id, credits_to_add, gateway_name, gateway_order_ref, idempotency_key, expires_at)
    SELECT customer_account_id, lookup_id('payment_order_status', 'created'), 354.00, currency_id, 30, gateway_name, 'order_test_2', 'test-recharge-2', now() + interval '30 minutes'
    FROM payment_order ORDER BY id LIMIT 1 RETURNING id INTO v_po;
    INSERT INTO invoice (customer_account_id, invoice_number, payment_order_id, currency_id, taxable_amount, tax_amount, total_amount)
    SELECT customer_account_id, 'GOLDEN/2026-27/000002', id, currency_id, 300.00, 54.00, 354.00 FROM payment_order WHERE id = v_po RETURNING id INTO v_inv;
    INSERT INTO invoice_line (invoice_id, line_no, description, quantity, unit_amount, line_amount)
    VALUES (v_inv, 1, '20 credits', 20, 10.00, 200.00), (v_inv, 2, '10 credits', 10, 10.00, 100.00);
    SET CONSTRAINTS ALL IMMEDIATE;
  END $$ $t$);
SELECT test.ok('T-078', 'BR-042', 'Erasure anonymises the person and keeps their history pseudonymous', $t$
  DO $$ DECLARE v_u bigint := test.u('priya@golden.test'); v_p bigint := test.cp('priya@golden.test'); v_apps bigint; BEGIN
    v_apps := (SELECT count(*) FROM job_application WHERE candidate_profile_id = v_p);
    PERFORM erase_user(v_u);
    ASSERT (SELECT email IS NULL AND phone_e164 IS NULL AND display_name = 'Deleted user' AND anonymised_at IS NOT NULL FROM user_account WHERE id = v_u);
    ASSERT NOT EXISTS (SELECT 1 FROM credential WHERE user_account_id = v_u), 'credential kept';
    ASSERT (SELECT full_name = 'Deleted user' AND birth_year IS NULL AND deleted_at IS NOT NULL FROM candidate_profile WHERE id = v_p);
    ASSERT NOT EXISTS (SELECT 1 FROM candidate_skill WHERE candidate_profile_id = v_p), 'skills kept';
    ASSERT NOT EXISTS (SELECT 1 FROM user_session WHERE user_account_id = v_u AND ended_at IS NULL), 'live session kept';
    ASSERT (SELECT count(*) FROM job_application WHERE candidate_profile_id = v_p) = v_apps, 'application history lost';
    ASSERT EXISTS (SELECT 1 FROM audit_event WHERE entity_table = 'user_account' AND entity_id = v_u
                   AND audit_action_id = lookup_id('audit_action', 'erasure_completed')), 'no audit row';
  END $$ $t$);
SELECT test.fails('T-079', 'BR-042', 'Erasing a user that does not exist is refused', $t$
  SELECT erase_user(-1) $t$, 'BR-042');
SELECT test.ok('T-080', 'BR-043', 'Three years of inactivity gives a 30-day notice, then erasure', $t$
  DO $$ DECLARE v_u bigint := test.u('rahul@golden.test'); BEGIN
    UPDATE user_account SET last_active_at = now() - interval '1100 days' WHERE id = v_u;
    ASSERT erasure_open_inactive(now(), v_u) = 1, 'no notice opened';
    ASSERT EXISTS (SELECT 1 FROM notification WHERE user_account_id = v_u AND notification_type_id = lookup_id('notification_type', 'erasure_notice'));
    ASSERT (SELECT erased FROM erasure_execute_due(now() + interval '10 days', 10, v_u)) = 0, 'erased before the notice ran out';
    ASSERT (SELECT erased FROM erasure_execute_due(now() + interval '31 days', 10, v_u)) = 1, 'not erased when due';
    ASSERT (SELECT anonymised_at IS NOT NULL FROM user_account WHERE id = v_u);
    ASSERT (SELECT s.code FROM erasure_request e JOIN erasure_status s ON s.id = e.erasure_status_id WHERE e.user_account_id = v_u) = 'completed';
  END $$ $t$);
SELECT test.ok('T-081', 'BR-043', 'Signing in during the notice period cancels an inactivity erasure', $t$
  DO $$ DECLARE v_u bigint := test.u('rahul@golden.test'); BEGIN
    UPDATE user_account SET last_active_at = now() - interval '1100 days' WHERE id = v_u;
    PERFORM erasure_open_inactive(now(), v_u);
    UPDATE user_account SET last_active_at = now() + interval '1 minute' WHERE id = v_u;
    ASSERT (SELECT cancelled FROM erasure_execute_due(now() + interval '31 days', 10, v_u)) = 1;
    ASSERT (SELECT anonymised_at IS NULL FROM user_account WHERE id = v_u), 'erased although active';
  END $$ $t$);
SELECT test.fails('T-082', 'BR-043', 'An erasure deadline beyond 30 days is refused', $t$
  INSERT INTO erasure_request (user_account_id, erasure_trigger_id, erasure_status_id, requested_at, due_at)
  VALUES (test.u('rahul@golden.test'), lookup_id('erasure_trigger', 'user_request'), lookup_id('erasure_status', 'requested'), now(), now() + interval '45 days') $t$,
  'ck_erasure_request_due_at');
SELECT test.fails('T-083', 'REQ-081', 'Masking refuses to run on a database that is not a _masked copy', $t$
  SELECT * FROM mask_personal_data() $t$, 'runs only on a copy');
SELECT test.ok('T-043', 'BR-024', 'A partial refund is accepted', $t$
  INSERT INTO refund (payment_order_id, refund_status_id, amount, reason)
  SELECT id, lookup_id('refund_status', 'requested'), 500, 'Partial goodwill refund' FROM payment_order WHERE id < 1000 $t$);
SELECT test.fails('T-044', 'BR-024', 'Refunds cannot exceed the payment', $t$
  DO $$ BEGIN
    INSERT INTO refund (payment_order_id, refund_status_id, amount, reason) SELECT id, lookup_id('refund_status', 'requested'), 1000, 'First' FROM payment_order WHERE id < 1000;
    INSERT INTO refund (payment_order_id, refund_status_id, amount, reason) SELECT id, lookup_id('refund_status', 'requested'), 500, 'Second' FROM payment_order WHERE id < 1000;
  END $$ $t$, 'BR-024');
SELECT test.ok('T-045', 'BR-025', 'A repeat download within 30 days is free (golden data)', $t$
  DO $$ BEGIN
    ASSERT (SELECT count(*) FROM profile_download WHERE is_charged AND organisation_id = test.o('Northwind Logistics')) = 1;
    ASSERT (SELECT count(*) FROM profile_download WHERE NOT is_charged AND wallet_ledger_entry_id IS NULL AND organisation_id = test.o('Northwind Logistics')) = 1;
  END $$ $t$);
SELECT test.fails('T-046', 'BR-025', 'A download with no credits is refused', $t$
  SELECT record_profile_download(test.cp('priya@golden.test'), test.u('sanjay@golden.test'), test.o('Kaveri Retail')) $t$, 'insufficient credits');
SELECT test.fails('T-047', 'BR-030', 'A score above the assessment maximum is refused', $t$
  INSERT INTO assessment_attempt (candidate_profile_id, assessment_id, score) SELECT test.cp('rahul@golden.test'), id, 101 FROM assessment LIMIT 1 $t$, 'BR-030');
SELECT test.ok('T-048', 'BR-030', 'A valid score is accepted', $t$
  INSERT INTO assessment_attempt (candidate_profile_id, assessment_id, score) SELECT test.cp('rahul@golden.test'), id, 88 FROM assessment LIMIT 1 $t$);

------------------------------------------------------------------------------------------------
-- Effective dating (exclusion constraints)
------------------------------------------------------------------------------------------------
SELECT test.fails('T-049', 'REQ-036', 'Subscription periods cannot overlap', $t$
  INSERT INTO subscription_period (subscription_id, licence_id, active_during, amount_charged, currency_id)
  SELECT subscription_id, licence_id, tstzrange(now(), now() + interval '30 days'), 1, currency_id FROM subscription_period $t$, 'ex_subscription_period');
SELECT test.ok('T-050', 'REQ-036', 'A renewal period starting when the last one ends is accepted', $t$
  INSERT INTO subscription_period (subscription_id, licence_id, active_during, amount_charged, currency_id)
  SELECT subscription_id, licence_id, tstzrange(upper(active_during), upper(active_during) + interval '365 days'), 120000, currency_id FROM subscription_period $t$);
SELECT test.fails('T-051', 'REQ-034', 'The same person cannot hold the same role twice at once', $t$
  INSERT INTO organisation_member (organisation_id, user_account_id, org_member_role_id, valid_during)
  VALUES (test.o('Northwind Logistics'), test.u('arjun@golden.test'), lookup_id('org_member_role', 'recruiter'), tstzrange(now(), NULL)) $t$, 'ex_organisation_member');
SELECT test.ok('T-052', 'REQ-034', 'A person who left can rejoin later', $t$
  INSERT INTO organisation_member (organisation_id, user_account_id, org_member_role_id, valid_during)
  VALUES (test.o('Kaveri Retail'), test.u('arjun@golden.test'), lookup_id('org_member_role', 'recruiter'), tstzrange(now(), NULL)) $t$);
SELECT test.fails('T-053', 'REQ-033', 'A block cannot be recorded twice for the same period', $t$
  INSERT INTO user_block (blocker_user_account_id, blocked_organisation_id) VALUES (test.u('priya@golden.test'), test.o('Northwind Logistics')) $t$, 'ex_user_block');

------------------------------------------------------------------------------------------------
-- Access tests (row-level security as the application role, D-011)
------------------------------------------------------------------------------------------------
CREATE FUNCTION test.as_user(p_email text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.user_id', test.u(p_email)::text, true);
  EXECUTE 'SET LOCAL ROLE talentra_app';
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO talentra_app;
SELECT test.ok('T-054', 'REQ-033', 'A blocked employer cannot see the candidate who blocked it', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('priya@golden.test')), 'Northwind can see Priya';
  END $$ $t$);
SELECT test.ok('T-055', 'REQ-033', 'Another employer can still see her', $t$
  DO $$ BEGIN PERFORM test.as_user('sanjay@golden.test');
    ASSERT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('priya@golden.test')), 'Kaveri cannot see Priya';
  END $$ $t$);
SELECT test.ok('T-056', 'REQ-031', 'A hidden profile is invisible to employers', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('rahul@golden.test'));
  END $$ $t$);
-- The read-only explorer role (D-030): policies decide its rows, grants forbid every write.
CREATE FUNCTION test.as_reader(p_email text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.user_id', coalesce(test.u(p_email)::text, ''), true);
  EXECUTE 'SET LOCAL ROLE talentra_reader';
END $$;
GRANT USAGE ON SCHEMA test TO talentra_reader;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO talentra_reader;
SELECT test.fails('T-090', 'D-030', 'The explorer reader cannot write, even where the application can', $t$
  DO $$ BEGIN PERFORM test.as_reader('priya@golden.test');
    INSERT INTO user_block (blocker_user_account_id, blocked_organisation_id) VALUES (test.u('priya@golden.test'), test.o('Kaveri Retail'));
  END $$ $t$, 'permission denied');
SELECT test.fails('T-091', 'D-030', 'The explorer reader cannot read credentials', $t$
  DO $$ BEGIN PERFORM test.as_reader(NULL); PERFORM count(*) FROM credential; END $$ $t$, 'permission denied');
SELECT test.ok('T-092', 'D-030', 'The explorer reader sees rows only through the row-level security policies', $t$
  DO $$ BEGIN PERFORM test.as_reader('arjun@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('rahul@golden.test')), 'reader sees a hidden profile';
  END $$ $t$);
SELECT test.ok('T-093', 'D-030', 'The explorer reader sees what the acting user may see', $t$
  DO $$ BEGIN PERFORM test.as_reader('sanjay@golden.test');
    ASSERT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('priya@golden.test')), 'reader cannot see a visible profile';
  END $$ $t$);
SELECT test.ok('T-086', 'REQ-035', 'A block is audited by the database whoever writes it', $t$
  DO $$ DECLARE v bigint; BEGIN
    INSERT INTO user_block (blocker_user_account_id, blocked_organisation_id)
    VALUES (test.u('rahul@golden.test'), test.o('Kaveri Retail')) RETURNING id INTO v;
    ASSERT EXISTS (SELECT 1 FROM audit_event e JOIN audit_action a ON a.id = e.audit_action_id
                   WHERE a.code = 'user_blocked' AND e.entity_table = 'user_block' AND e.entity_id = v), 'block not audited';
  END $$ $t$);
SELECT test.ok('T-087', 'REQ-035', 'A verification decision and a role grant are audited', $t$
  DO $$ DECLARE o bigint := (SELECT min(id) FROM organisation WHERE verification_status_id = lookup_id('verification_status', 'pending'));
  BEGIN
    UPDATE organisation SET verification_status_id = lookup_id('verification_status', 'verified'), verified_at = now() WHERE id = o;
    INSERT INTO user_role (user_account_id, platform_role_id) VALUES (test.u('rahul@golden.test'), lookup_id('platform_role', 'admin'));
    ASSERT EXISTS (SELECT 1 FROM audit_event e JOIN audit_action a ON a.id = e.audit_action_id
                   WHERE a.code = 'organisation_verified' AND e.organisation_id = o), 'verification not audited';
    ASSERT EXISTS (SELECT 1 FROM audit_event e JOIN audit_action a ON a.id = e.audit_action_id
                   WHERE a.code = 'role_granted' AND e.entity_table = 'user_role'), 'role grant not audited';
  END $$ $t$);
SELECT test.ok('T-088', 'REQ-110', 'Notifications and consent are private: another user sees none of them', $t$
  DO $$ BEGIN
    INSERT INTO notification (user_account_id, notification_type_id, title_key_id)
    VALUES (test.u('priya@golden.test'), lookup_id('notification_type', 'erasure_notice'), (SELECT min(id) FROM ui_text_key));
    PERFORM test.as_user('rahul@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM consent_record WHERE user_account_id <> test.u('rahul@golden.test')), 'sees others'' consent';
    ASSERT NOT EXISTS (SELECT 1 FROM notification WHERE user_account_id <> test.u('rahul@golden.test')), 'sees others'' notifications';
    RESET ROLE;
    ASSERT EXISTS (SELECT 1 FROM notification WHERE user_account_id <> test.u('rahul@golden.test')), 'test has no other notification';
    PERFORM test.as_user('rahul@golden.test');
    ASSERT EXISTS (SELECT 1 FROM consent_record WHERE user_account_id = test.u('rahul@golden.test')), 'cannot see own consent';
  END $$ $t$);
SELECT test.ok('T-089', 'REQ-031', 'Interviews follow the application: another employer sees none of Northwind''s', $t$
  DO $$ BEGIN
    INSERT INTO interview (job_application_id, scheduled_at, interview_mode_id)
    SELECT a.id, now() + interval '2 days', lookup_id('interview_mode', 'video') FROM job_application a
    JOIN job_requirement r ON r.id = a.job_requirement_id WHERE r.organisation_id = test.o('Northwind Logistics') LIMIT 1;
    ASSERT FOUND, 'no Northwind application to interview';
    PERFORM test.as_user('arjun@golden.test');
    ASSERT EXISTS (SELECT 1 FROM interview i JOIN job_application a ON a.id = i.job_application_id
                   JOIN job_requirement r ON r.id = a.job_requirement_id WHERE r.organisation_id = test.o('Northwind Logistics')),
           'Northwind recruiter cannot see own interview';
    RESET ROLE;
    PERFORM test.as_user('sanjay@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM interview i JOIN job_application a ON a.id = i.job_application_id
                       JOIN job_requirement r ON r.id = a.job_requirement_id WHERE r.organisation_id = test.o('Northwind Logistics')),
           'other employer sees interviews';
  END $$ $t$);
SELECT test.ok('T-084', 'REQ-031', 'Profile details follow profile visibility: the employer applied to sees the skills, another does not', $t$
  DO $$ BEGIN
    PERFORM test.as_user('arjun@golden.test');
    ASSERT EXISTS (SELECT 1 FROM candidate_skill WHERE candidate_profile_id = test.cp('ananya@golden.test')), 'applied-to employer cannot see skills';
    PERFORM test.as_user('sanjay@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM candidate_skill WHERE candidate_profile_id = test.cp('ananya@golden.test')), 'other employer sees skills';
  END $$ $t$);
SELECT test.fails('T-085', 'REQ-031', 'An employer cannot add a skill to a candidate''s profile', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    INSERT INTO candidate_skill (candidate_profile_id, skill_id, proficiency_level_id)
    VALUES (test.cp('ananya@golden.test'), (SELECT id FROM skill WHERE code = 'excel'), lookup_id('proficiency_level', 'expert'));
  END $$ $t$, 'row-level security');
SELECT test.ok('T-057', 'REQ-031', 'An application-only profile is visible to the employer applied to', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    ASSERT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('ananya@golden.test'));
  END $$ $t$);
SELECT test.ok('T-058', 'REQ-031', 'An application-only profile is invisible to other employers', $t$
  DO $$ BEGIN PERFORM test.as_user('sanjay@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('ananya@golden.test'));
  END $$ $t$);
SELECT test.ok('T-059', 'REQ-031', 'A candidate sees their own profile, and only that', $t$
  DO $$ BEGIN PERFORM test.as_user('rahul@golden.test');
    ASSERT (SELECT count(*) FROM candidate_profile) = 1;
  END $$ $t$);
SELECT test.ok('T-060', 'REQ-032', 'A placement officer sees students of their institution', $t$
  DO $$ BEGIN PERFORM test.as_user('lakshmi@golden.test');
    ASSERT EXISTS (SELECT 1 FROM candidate_profile WHERE id = test.cp('deepa@golden.test'));
  END $$ $t$);
SELECT test.ok('T-061', 'REQ-034', 'A recruiter sees only their current organisation''s applications', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    ASSERT NOT EXISTS (SELECT 1 FROM job_application WHERE job_requirement_id = test.req('Store Manager')), 'sees Kaveri applications after leaving';
    ASSERT EXISTS (SELECT 1 FROM job_application WHERE job_requirement_id = test.req('Warehouse Supervisor'));
  END $$ $t$);
SELECT test.fails('T-062', 'REQ-034', 'A former member cannot post for their old organisation', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    INSERT INTO job_requirement (organisation_id, posted_by_user_account_id, job_category_id, title, description, language_id,
      employment_type_id, work_type_id, positions_total, job_requirement_status_id, is_open_to_consultant)
    VALUES (test.o('Kaveri Retail'), test.u('arjun@golden.test'), lookup_id('job_category', 'permanent'), 'Cashier', 'Test', 1,
      lookup_id('employment_type', 'full_time'), lookup_id('work_type', 'onsite'), 1, lookup_id('job_requirement_status', 'draft'), false);
  END $$ $t$, 'row-level security');
SELECT test.fails('T-063', 'REQ-034', 'A recruiter cannot create a candidate account', $t$
  DO $$ BEGIN PERFORM test.as_user('arjun@golden.test');
    INSERT INTO user_account (email, display_name, account_status_id, registration_channel_id, preferred_language_id)
    VALUES ('fake@golden.test', 'Fake Candidate', lookup_id('account_status', 'active'), lookup_id('registration_channel', 'admin_created'), 1);
  END $$ $t$, 'row-level security');
SELECT test.ok('T-064', 'REQ-034', 'Anyone can self-register', $t$
  DO $$ BEGIN PERFORM set_config('app.user_id', '1', true); SET LOCAL ROLE talentra_app;
    INSERT INTO user_account (email, display_name, account_status_id, registration_channel_id, preferred_language_id)
    VALUES ('new.candidate@golden.test', 'New Candidate', lookup_id('account_status', 'active'), lookup_id('registration_channel', 'self'), 1);
  END $$ $t$);
SELECT test.ok('T-065', 'REQ-054', 'A candidate sees who downloaded their profile', $t$
  DO $$ BEGIN PERFORM test.as_user('ananya@golden.test');
    ASSERT (SELECT count(*) FROM profile_download) = 2;
  END $$ $t$);
SELECT test.fails('T-066', 'D-013', 'The analyst role cannot read personal data', $t$
  DO $$ BEGIN SET LOCAL ROLE talentra_analyst; PERFORM count(*) FROM candidate_profile; END $$ $t$, 'permission denied');

------------------------------------------------------------------------------------------------
-- Data-quality checks (validation suite, step 14/15)
------------------------------------------------------------------------------------------------
SELECT test.ok('T-067', 'DQ', 'Every wallet balance equals its ledger', $t$
  DO $$ BEGIN ASSERT (SELECT bool_and(is_consistent) FROM v_wallet_reconciliation); END $$ $t$);
SELECT test.ok('T-068', 'DQ', 'Every application''s current status equals its latest history row', $t$
  DO $$ BEGIN ASSERT NOT EXISTS (
    SELECT 1 FROM job_application a
    WHERE a.application_status_id IS DISTINCT FROM (SELECT h.to_status_id FROM application_status_history h WHERE h.job_application_id = a.id ORDER BY h.created_at DESC, h.id DESC LIMIT 1));
  END $$ $t$);
SELECT test.ok('T-069', 'DQ', 'withdrawn_at is set exactly for withdrawn applications', $t$
  DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM job_application a JOIN application_status s ON s.id = a.application_status_id
                                 WHERE (s.code = 'withdrawn') <> (a.withdrawn_at IS NOT NULL)); END $$ $t$);
SELECT test.ok('T-070', 'DQ', 'Every published requirement has a publish time', $t$
  DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM job_requirement r JOIN job_requirement_status s ON s.id = r.job_requirement_status_id
                                 WHERE s.code = 'published' AND r.published_at IS NULL); END $$ $t$);
SELECT test.ok('T-071', 'DQ', 'Every lookup value has an English label', $t$
  DO $$ DECLARE r record; n int; BEGIN
    FOR r IN SELECT c.relname FROM pg_class c WHERE c.relkind = 'r' AND obj_description(c.oid, 'pg_class') LIKE '%Lookup (rule group 3)%' LOOP
      EXECUTE format('SELECT count(*) FROM %I x WHERE NOT EXISTS (SELECT 1 FROM ui_text_translation t JOIN language l ON l.id = t.language_id
                      WHERE t.ui_text_key_id = x.label_key_id AND l.code = ''en'')', r.relname) INTO n;
      ASSERT n = 0, r.relname || ' has ' || n || ' values without an English label';
    END LOOP;
  END $$ $t$);
SELECT test.ok('T-072', 'DQ', 'Tamil falls back to English when a translation is missing', $t$
  DO $$ BEGIN ASSERT ui_text((SELECT label_key_id FROM work_type WHERE code = 'onsite'), 'ta') IS NOT NULL;
             ASSERT ui_text((SELECT label_key_id FROM skill WHERE code = 'java'), 'ta') = 'Java'; END $$ $t$);

------------------------------------------------------------------------------------------------
-- Report
------------------------------------------------------------------------------------------------
SELECT test_id, rule, kind, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result, description, detail FROM test.result ORDER BY seq;
SELECT count(*) AS tests, count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed,
       count(DISTINCT rule) FILTER (WHERE rule LIKE 'BR-%') AS rules_covered FROM test.result;
ROLLBACK;

-- 90 Rules enforced in the database (step 11). Each block names its rule ID from
-- docs/ddd/step-11/data-rules.md. Functions that must write tables the application roles cannot
-- write directly are SECURITY DEFINER with a fixed search_path.

------------------------------------------------------------------------------------------------
-- BR-001 Audit columns on every table (rule group 4): FKs to user_account and an update trigger
-- that stamps updated_at/updated_by and keeps created_at/created_by immutable.
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_set_updated() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- BR-001: every change records when and by whom.
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.updated_at := now();
  NEW.updated_by := coalesce(app_user_id(), NEW.updated_by);
  RETURN NEW;
END $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'created_by' AND NOT a.attisdropped)
    ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (created_by) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE',
                   r.relname, left('fk_' || r.relname || '_created_by', 63));
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (updated_by) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE',
                   r.relname, left('fk_' || r.relname || '_updated_by', 63));
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trg_set_updated()',
                   left('trg_' || r.relname || '_set_updated', 63), r.relname);
  END LOOP;
END $$;

------------------------------------------------------------------------------------------------
-- BR-002 Append-only tables (rule groups 4 and 10): no UPDATE; DELETE only where retention
-- purges rows (argument 'allow_delete'). Corrections are new rows.
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- BR-002: history, consent, audit and money records are never rewritten.
  IF TG_OP = 'UPDATE' OR (TG_OP = 'DELETE' AND coalesce(TG_ARGV[0], '') <> 'allow_delete') THEN
    RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN OLD;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['consent_record', 'login_attempt', 'audit_event', 'job_requirement_status_history',
    'application_status_history', 'profile_view', 'payment_event', 'wallet_ledger_entry', 'gig_earning_snapshot',
    'profile_download', 'support_ticket_message']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION trg_append_only()',
                   left('trg_' || t || '_append_only', 63), t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['candidate_activity', 'job_search']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION trg_append_only(''allow_delete'')',
                   left('trg_' || t || '_append_only', 63), t);
  END LOOP;
END $$;

------------------------------------------------------------------------------------------------
-- BR-003 State machines (step 8): a status change must be listed in <status>_transition, and a
-- row may not be created in a final state.
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_check_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_col text := TG_ARGV[0];
  v_lookup text := TG_ARGV[1];
  v_old bigint;
  v_new bigint;
  v_ok boolean;
  v_old_code text;
  v_new_code text;
BEGIN
  EXECUTE format('SELECT ($1).%I', v_col) INTO v_new USING NEW;
  IF TG_OP = 'INSERT' THEN
    EXECUTE format('SELECT NOT is_final FROM %I WHERE id = $1', v_lookup) INTO v_ok USING v_new;
    IF NOT coalesce(v_ok, false) THEN
      EXECUTE format('SELECT code FROM %I WHERE id = $1', v_lookup) INTO v_new_code USING v_new;
      RAISE EXCEPTION 'BR-003: %: a new row cannot start in final status %', TG_TABLE_NAME, v_new_code USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  EXECUTE format('SELECT ($1).%I', v_col) INTO v_old USING OLD;
  IF v_old IS DISTINCT FROM v_new THEN
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE from_status_id = $1 AND to_status_id = $2)', v_lookup || '_transition')
      INTO v_ok USING v_old, v_new;
    IF NOT v_ok THEN
      EXECUTE format('SELECT (SELECT code FROM %1$I WHERE id = $1), (SELECT code FROM %1$I WHERE id = $2)', v_lookup)
        INTO v_old_code, v_new_code USING v_old, v_new;
      RAISE EXCEPTION 'BR-003: %: illegal % transition % -> %', TG_TABLE_NAME, v_lookup, v_old_code, v_new_code
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('user_account', 'account_status_id', 'account_status'),
      ('customer_account', 'account_status_id', 'account_status'),
      ('organisation', 'verification_status_id', 'verification_status'),
      ('job_requirement', 'job_requirement_status_id', 'job_requirement_status'),
      ('job_application', 'application_status_id', 'application_status'),
      ('offer', 'offer_status_id', 'offer_status'),
      ('consultant_request', 'consultant_request_status_id', 'consultant_request_status'),
      ('outreach_recipient', 'outreach_recipient_status_id', 'outreach_recipient_status'),
      ('gig_request', 'gig_request_status_id', 'gig_request_status'),
      ('gig_application', 'gig_application_status_id', 'gig_application_status'),
      ('gig_assignment', 'gig_assignment_status_id', 'gig_assignment_status'),
      ('licence', 'licence_status_id', 'licence_status'),
      ('subscription', 'subscription_status_id', 'subscription_status'),
      ('payment_order', 'payment_order_status_id', 'payment_order_status'),
      ('refund', 'refund_status_id', 'refund_status'),
      ('support_ticket', 'ticket_status_id', 'ticket_status'),
      ('erasure_request', 'erasure_status_id', 'erasure_status'),
      ('referral', 'referral_status_id', 'referral_status')
    ) AS v(tbl, col, lookup)
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I FOR EACH ROW EXECUTE FUNCTION trg_check_transition(%L, %L)',
                   left('trg_' || r.tbl || '_transition', 63), r.col, r.tbl, r.col, r.lookup);
  END LOOP;
END $$;

-- Status history for the two pipeline entities (history design D-020).
CREATE FUNCTION trg_job_requirement_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.job_requirement_status_id IS DISTINCT FROM OLD.job_requirement_status_id THEN
    INSERT INTO job_requirement_status_history (job_requirement_id, from_status_id, to_status_id)
    VALUES (NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.job_requirement_status_id END, NEW.job_requirement_status_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_job_requirement_history AFTER INSERT OR UPDATE OF job_requirement_status_id ON job_requirement
  FOR EACH ROW EXECUTE FUNCTION trg_job_requirement_history();

CREATE FUNCTION trg_job_application_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.application_status_id IS DISTINCT FROM OLD.application_status_id THEN
    NEW.status_changed_at := now();
    IF NEW.application_status_id = (SELECT id FROM application_status WHERE code = 'withdrawn') THEN
      NEW.withdrawn_at := coalesce(NEW.withdrawn_at, now());
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_job_application_status BEFORE UPDATE OF application_status_id ON job_application
  FOR EACH ROW EXECUTE FUNCTION trg_job_application_status();

CREATE FUNCTION trg_job_application_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.application_status_id IS DISTINCT FROM OLD.application_status_id THEN
    INSERT INTO application_status_history (job_application_id, from_status_id, to_status_id)
    VALUES (NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.application_status_id END, NEW.application_status_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_job_application_history AFTER INSERT OR UPDATE OF application_status_id ON job_application
  FOR EACH ROW EXECUTE FUNCTION trg_job_application_history();

------------------------------------------------------------------------------------------------
-- BR-010 Publishing needs a verified organisation (WF-04).
-- BR-015 Applications only to published requirements (WF-05).
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_job_requirement_publish() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.job_requirement_status_id = (SELECT id FROM job_requirement_status WHERE code = 'published')
     AND (TG_OP = 'INSERT' OR OLD.job_requirement_status_id IS DISTINCT FROM NEW.job_requirement_status_id) THEN
    IF NOT EXISTS (SELECT 1 FROM organisation o JOIN verification_status v ON v.id = o.verification_status_id
                   WHERE o.id = NEW.organisation_id AND v.code = 'verified') THEN
      RAISE EXCEPTION 'BR-010: organisation % is not verified, so it cannot publish', NEW.organisation_id USING ERRCODE = 'check_violation';
    END IF;
    NEW.published_at := coalesce(NEW.published_at, now());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_job_requirement_publish BEFORE INSERT OR UPDATE OF job_requirement_status_id ON job_requirement
  FOR EACH ROW EXECUTE FUNCTION trg_job_requirement_publish();

CREATE FUNCTION trg_job_application_open_requirement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM job_requirement r JOIN job_requirement_status s ON s.id = r.job_requirement_status_id
                 WHERE r.id = NEW.job_requirement_id AND s.code = 'published' AND r.deleted_at IS NULL
                   AND (r.closes_at IS NULL OR r.closes_at > now())) THEN
    RAISE EXCEPTION 'BR-015: requirement % is not open for applications', NEW.job_requirement_id USING ERRCODE = 'check_violation';
  END IF;
  -- Someone other than the candidate may submit only through an accepted consultant request.
  IF NEW.consultant_request_id IS NULL AND NOT EXISTS (
       SELECT 1 FROM candidate_profile WHERE id = NEW.candidate_profile_id AND user_account_id = NEW.submitted_by_user_account_id) THEN
    RAISE EXCEPTION 'BR-016: consultant submission needs an accepted request for this requirement' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.consultant_request_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM consultant_request c JOIN consultant_request_status s ON s.id = c.consultant_request_status_id
       WHERE c.id = NEW.consultant_request_id AND s.code = 'accepted' AND c.job_requirement_id = NEW.job_requirement_id
         AND c.consultant_user_account_id = NEW.submitted_by_user_account_id) THEN
    RAISE EXCEPTION 'BR-016: consultant submission needs an accepted request for this requirement' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_job_application_open_requirement BEFORE INSERT ON job_application
  FOR EACH ROW EXECUTE FUNCTION trg_job_application_open_requirement();

------------------------------------------------------------------------------------------------
-- BR-041 Consultant requests only for requirements open to consultants (REQ-032).
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_consultant_request_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM job_requirement WHERE id = NEW.job_requirement_id AND is_open_to_consultant AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BR-041: requirement % is not open to consultants', NEW.job_requirement_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_consultant_request_open BEFORE INSERT ON consultant_request
  FOR EACH ROW EXECUTE FUNCTION trg_consultant_request_open();

------------------------------------------------------------------------------------------------
-- Gig rules BR-011 to BR-014.
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_gig_request_price() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_code text;
BEGIN
  SELECT code INTO v_code FROM price_type WHERE id = NEW.price_type_id;
  IF (v_code = 'rate_based') <> (NEW.rate_unit_id IS NOT NULL) THEN
    RAISE EXCEPTION 'BR-011: a rate-based price needs a rate unit and a fixed price must not have one' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_gig_request_price BEFORE INSERT OR UPDATE OF price_type_id, rate_unit_id ON gig_request
  FOR EACH ROW EXECUTE FUNCTION trg_gig_request_price();

CREATE FUNCTION trg_gig_application_allowed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM gig_worker_list_entry e JOIN gig_worker_list_type t ON t.id = e.gig_worker_list_type_id
             JOIN gig_request r ON r.organisation_id = e.organisation_id
             WHERE r.id = NEW.gig_request_id AND e.gig_worker_profile_id = NEW.gig_worker_profile_id
               AND e.removed_at IS NULL AND t.code = 'blacklist') THEN
    RAISE EXCEPTION 'BR-012: worker % is blacklisted by this requester', NEW.gig_worker_profile_id USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM gig_request r JOIN gig_request_status s ON s.id = r.gig_request_status_id
                 WHERE r.id = NEW.gig_request_id AND s.code = 'published') THEN
    RAISE EXCEPTION 'BR-012: gig request % is not open', NEW.gig_request_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_gig_application_allowed BEFORE INSERT ON gig_application
  FOR EACH ROW EXECUTE FUNCTION trg_gig_application_allowed();

CREATE FUNCTION trg_gig_assignment_consistent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_req bigint; v_worker bigint; v_window tstzrange; v_status text;
BEGIN
  SELECT a.gig_request_id, a.gig_worker_profile_id, r.work_window, s.code
    INTO v_req, v_worker, v_window, v_status
  FROM gig_application a JOIN gig_request r ON r.id = a.gig_request_id
  JOIN gig_application_status s ON s.id = a.gig_application_status_id
  WHERE a.id = NEW.gig_application_id;
  IF v_status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'BR-013: only an accepted application becomes an assignment' USING ERRCODE = 'check_violation';
  END IF;
  NEW.gig_request_id := v_req;
  NEW.gig_worker_profile_id := v_worker;
  NEW.work_window := v_window;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_gig_assignment_consistent BEFORE INSERT ON gig_assignment
  FOR EACH ROW EXECUTE FUNCTION trg_gig_assignment_consistent();

CREATE FUNCTION trg_gig_rating_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM gig_assignment a JOIN gig_assignment_status s ON s.id = a.gig_assignment_status_id
                 WHERE a.id = NEW.gig_assignment_id AND s.code = 'completed') THEN
    RAISE EXCEPTION 'BR-014: only a completed assignment can be rated' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND now() > OLD.editable_until THEN
    RAISE EXCEPTION 'BR-014: rating can no longer be edited' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_gig_rating_completed BEFORE INSERT OR UPDATE ON gig_rating
  FOR EACH ROW EXECUTE FUNCTION trg_gig_rating_completed();

------------------------------------------------------------------------------------------------
-- BR-020 Seats never exceed licence.max_users (rule group 2: transactional locking).
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_licence_seat_limit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_max integer; v_used integer;
BEGIN
  SELECT max_users INTO v_max FROM licence WHERE id = NEW.licence_id FOR UPDATE;
  SELECT count(*) INTO v_used FROM licence_seat WHERE licence_id = NEW.licence_id AND released_at IS NULL;
  IF v_used >= v_max THEN
    RAISE EXCEPTION 'BR-020: licence % has all % seats in use', NEW.licence_id, v_max USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_licence_seat_limit BEFORE INSERT ON licence_seat
  FOR EACH ROW EXECUTE FUNCTION trg_licence_seat_limit();

------------------------------------------------------------------------------------------------
-- BR-021 Device limit at login (rule group 9, REQ-085, NFR-07).
-- start_session() is the login path: it locks the user row so concurrent logins of one user are
-- serialised, counts distinct devices with live sessions, and either creates the session or
-- records the refusal (audit + login_attempt) and returns NULL. The trigger is a safety net for
-- any other insert path and raises instead.
------------------------------------------------------------------------------------------------
CREATE FUNCTION device_limit_for(p_user_account_id bigint, p_licence_id bigint) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_limit integer;
BEGIN
  IF p_licence_id IS NULL THEN
    SELECT value_integer INTO v_limit FROM platform_setting WHERE setting_key = 'default_max_devices_per_user';
  ELSE
    SELECT l.max_devices_per_user INTO v_limit
    FROM licence l JOIN licence_seat s ON s.licence_id = l.id
    JOIN licence_status ls ON ls.id = l.licence_status_id
    WHERE l.id = p_licence_id AND s.user_account_id = p_user_account_id AND s.released_at IS NULL AND ls.code = 'active';
    IF v_limit IS NULL THEN
      RAISE EXCEPTION 'BR-021: user % holds no active seat on licence %', p_user_account_id, p_licence_id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN coalesce(v_limit, 1);
END $$;

CREATE FUNCTION active_device_count(p_user_account_id bigint, p_except_device_id bigint) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(DISTINCT user_device_id)::integer FROM user_session
  WHERE user_account_id = p_user_account_id AND ended_at IS NULL AND expires_at > now()
    AND user_device_id <> p_except_device_id
$$;

CREATE FUNCTION trg_user_session_device_limit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_limit integer;
BEGIN
  PERFORM 1 FROM user_account WHERE id = NEW.user_account_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM user_device WHERE id = NEW.user_device_id AND user_account_id = NEW.user_account_id AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'BR-021: device % is not an active device of user %', NEW.user_device_id, NEW.user_account_id USING ERRCODE = 'check_violation';
  END IF;
  v_limit := device_limit_for(NEW.user_account_id, NEW.licence_id);
  IF active_device_count(NEW.user_account_id, NEW.user_device_id) >= v_limit THEN
    RAISE EXCEPTION 'BR-021: device limit % reached for user %', v_limit, NEW.user_account_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_user_session_device_limit BEFORE INSERT ON user_session
  FOR EACH ROW EXECUTE FUNCTION trg_user_session_device_limit();

CREATE FUNCTION start_session(p_user_account_id bigint, p_user_device_id bigint, p_licence_id bigint,
                              p_token_hash char(64), p_ttl interval DEFAULT interval '7 days')
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_limit integer; v_active integer; v_session_id bigint;
BEGIN
  PERFORM 1 FROM user_account WHERE id = p_user_account_id FOR UPDATE;
  v_limit := device_limit_for(p_user_account_id, p_licence_id);
  v_active := active_device_count(p_user_account_id, p_user_device_id);
  IF v_active >= v_limit THEN
    INSERT INTO audit_event (actor_user_account_id, audit_action_id, entity_table, entity_id, detail, created_by, updated_by)
    VALUES (p_user_account_id, (SELECT id FROM audit_action WHERE code = 'login_refused_device_limit'), 'user_account',
            p_user_account_id, jsonb_build_object('limit', v_limit, 'active_devices', v_active, 'user_device_id', p_user_device_id),
            p_user_account_id, p_user_account_id);
    INSERT INTO login_attempt (user_account_id, login_identifier_hash, is_success, login_failure_reason_id, created_by, updated_by)
    VALUES (p_user_account_id, encode(digest(p_user_account_id::text, 'sha256'), 'hex'), false,
            (SELECT id FROM login_failure_reason WHERE code = 'device_limit_reached'), p_user_account_id, p_user_account_id);
    RETURN NULL;
  END IF;
  INSERT INTO user_session (user_account_id, user_device_id, licence_id, token_hash, expires_at, created_by, updated_by)
  VALUES (p_user_account_id, p_user_device_id, p_licence_id, p_token_hash, now() + p_ttl, p_user_account_id, p_user_account_id)
  RETURNING id INTO v_session_id;
  UPDATE user_device SET last_seen_at = now(), updated_by = p_user_account_id WHERE id = p_user_device_id;
  UPDATE user_account SET last_active_at = now(), updated_by = p_user_account_id WHERE id = p_user_account_id;
  RETURN v_session_id;
END $$;
COMMENT ON FUNCTION start_session(bigint, bigint, bigint, char, interval) IS 'Login path (BR-021): returns the new session id, or NULL when the device limit is reached, after auditing the refusal.';

CREATE FUNCTION revoke_session(p_session_id bigint, p_reason_code varchar) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user bigint;
BEGIN
  UPDATE user_session SET ended_at = now(), session_end_reason_id = (SELECT id FROM session_end_reason WHERE code = p_reason_code)
  WHERE id = p_session_id AND ended_at IS NULL RETURNING user_account_id INTO v_user;
  IF v_user IS NOT NULL AND p_reason_code IN ('revoked_by_user', 'revoked_by_admin') THEN
    INSERT INTO audit_event (actor_user_account_id, audit_action_id, entity_table, entity_id, detail)
    VALUES (coalesce(app_user_id(), v_user), (SELECT id FROM audit_action WHERE code = 'session_revoked'), 'user_session',
            p_session_id, jsonb_build_object('reason', p_reason_code));
  END IF;
END $$;
COMMENT ON FUNCTION revoke_session(bigint, varchar) IS 'Ends a session; revocations are audited (rule group 9).';

------------------------------------------------------------------------------------------------
-- BR-022 Wallet ledger (rule group 10, NFR-08): lock the wallet, compute the balance, refuse a
-- negative balance, store balance_after and the new wallet balance. Reversals must mirror the
-- original entry on the same wallet.
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_wallet_ledger_apply() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_balance bigint; v_orig record;
BEGIN
  IF NEW.reverses_entry_id IS NOT NULL THEN
    SELECT wallet_id, credits INTO v_orig FROM wallet_ledger_entry WHERE id = NEW.reverses_entry_id;
    IF v_orig.wallet_id <> NEW.wallet_id OR v_orig.credits <> -NEW.credits THEN
      RAISE EXCEPTION 'BR-022: a reversal must cancel the original entry exactly, on the same wallet' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT balance_credits INTO v_balance FROM wallet WHERE id = NEW.wallet_id FOR UPDATE;
  IF v_balance + NEW.credits < 0 THEN
    RAISE EXCEPTION 'BR-022: insufficient credits (balance %, change %)', v_balance, NEW.credits USING ERRCODE = 'check_violation';
  END IF;
  NEW.balance_after := v_balance + NEW.credits;
  UPDATE wallet SET balance_credits = NEW.balance_after WHERE id = NEW.wallet_id;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_wallet_ledger_apply BEFORE INSERT ON wallet_ledger_entry
  FOR EACH ROW EXECUTE FUNCTION trg_wallet_ledger_apply();

------------------------------------------------------------------------------------------------
-- BR-023 Invoice taxable amount = sum of its lines (cross-table, checked at commit).
------------------------------------------------------------------------------------------------
CREATE FUNCTION check_invoice_total(p_invoice_id bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_taxable numeric; v_lines numeric;
BEGIN
  SELECT taxable_amount INTO v_taxable FROM invoice WHERE id = p_invoice_id;
  SELECT coalesce(sum(line_amount), 0) INTO v_lines FROM invoice_line WHERE invoice_id = p_invoice_id;
  IF v_taxable IS NOT NULL AND v_taxable <> v_lines THEN
    RAISE EXCEPTION 'BR-023: invoice % taxable % differs from its lines %', p_invoice_id, v_taxable, v_lines USING ERRCODE = 'check_violation';
  END IF;
END $$;
CREATE FUNCTION trg_invoice_total() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Branch per table: PL/pgSQL resolves NEW.<column> against the firing table's row type.
  IF TG_TABLE_NAME = 'invoice' THEN
    PERFORM check_invoice_total(NEW.id);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM check_invoice_total(OLD.invoice_id);
  ELSE
    PERFORM check_invoice_total(NEW.invoice_id);
    IF TG_OP = 'UPDATE' AND OLD.invoice_id <> NEW.invoice_id THEN PERFORM check_invoice_total(OLD.invoice_id); END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_invoice_total AFTER INSERT OR UPDATE ON invoice
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_invoice_total();
CREATE CONSTRAINT TRIGGER trg_invoice_line_total AFTER INSERT OR UPDATE OR DELETE ON invoice_line
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_invoice_total();

------------------------------------------------------------------------------------------------
-- BR-024 Refunds never exceed the payment.  BR-030 Assessment score within the maximum.
------------------------------------------------------------------------------------------------
CREATE FUNCTION trg_refund_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_amount numeric; v_refunded numeric;
BEGIN
  SELECT amount INTO v_amount FROM payment_order WHERE id = NEW.payment_order_id FOR UPDATE;
  SELECT coalesce(sum(r.amount), 0) INTO v_refunded FROM refund r JOIN refund_status s ON s.id = r.refund_status_id
  WHERE r.payment_order_id = NEW.payment_order_id AND s.code <> 'failed' AND r.id IS DISTINCT FROM NEW.id;
  IF v_refunded + NEW.amount > v_amount THEN
    RAISE EXCEPTION 'BR-024: refunds % would exceed payment %', v_refunded + NEW.amount, v_amount USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_refund_limit BEFORE INSERT OR UPDATE OF amount ON refund
  FOR EACH ROW EXECUTE FUNCTION trg_refund_limit();

CREATE FUNCTION trg_assessment_score() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.score > (SELECT max_score FROM assessment WHERE id = NEW.assessment_id) THEN
    RAISE EXCEPTION 'BR-030: score % exceeds the assessment maximum', NEW.score USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_assessment_score BEFORE INSERT OR UPDATE OF score, assessment_id ON assessment_attempt
  FOR EACH ROW EXECUTE FUNCTION trg_assessment_score();

------------------------------------------------------------------------------------------------
-- BR-025 Profile download with a 30-day free re-download per organisation (WF-08, REQ-054).
------------------------------------------------------------------------------------------------
CREATE FUNCTION record_profile_download(p_candidate_profile_id bigint, p_downloader_user_account_id bigint,
                                        p_organisation_id bigint) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_wallet bigint; v_ledger bigint; v_charge boolean; v_cost integer; v_id bigint;
BEGIN
  -- Serialise downloads per organisation so two simultaneous downloads cannot both be charged or both be free.
  PERFORM 1 FROM organisation WHERE id = p_organisation_id FOR UPDATE;
  v_charge := NOT EXISTS (SELECT 1 FROM profile_download WHERE organisation_id = p_organisation_id
                            AND candidate_profile_id = p_candidate_profile_id AND created_at > now() - interval '30 days');
  IF v_charge THEN
    SELECT w.id INTO v_wallet FROM wallet w JOIN customer_account a ON a.id = w.customer_account_id WHERE a.organisation_id = p_organisation_id;
    SELECT coalesce(min(pe.extra_credit_cost), 1) INTO v_cost
    FROM subscription s JOIN plan_entitlement pe ON pe.plan_id = s.plan_id
    JOIN entitlement_type et ON et.id = pe.entitlement_type_id AND et.code = 'profile_download'
    JOIN customer_account a ON a.id = s.customer_account_id WHERE a.organisation_id = p_organisation_id;
    INSERT INTO wallet_ledger_entry (wallet_id, ledger_entry_type_id, credits, balance_after, entitlement_type_id)
    VALUES (v_wallet, (SELECT id FROM ledger_entry_type WHERE code = 'consumption'), -v_cost, 0,
            (SELECT id FROM entitlement_type WHERE code = 'profile_download'))
    RETURNING id INTO v_ledger;
  END IF;
  INSERT INTO profile_download (candidate_profile_id, downloader_user_account_id, organisation_id, wallet_ledger_entry_id, is_charged)
  VALUES (p_candidate_profile_id, p_downloader_user_account_id, p_organisation_id, v_ledger, v_charge)
  RETURNING id INTO v_id;
  INSERT INTO audit_event (actor_user_account_id, audit_action_id, organisation_id, entity_table, entity_id, detail)
  VALUES (p_downloader_user_account_id, (SELECT id FROM audit_action WHERE code = 'profile_downloaded'), p_organisation_id,
          'candidate_profile', p_candidate_profile_id, jsonb_build_object('charged', v_charge));
  RETURN v_id;
END $$;
COMMENT ON FUNCTION record_profile_download(bigint, bigint, bigint) IS 'Records a profile download, charging credits unless the same organisation downloaded it in the last 30 days (BR-025).';

------------------------------------------------------------------------------------------------
-- Monthly partitions for the partitioned tables (D-017, D-019).
------------------------------------------------------------------------------------------------
CREATE FUNCTION create_monthly_partitions(p_parent text, p_from date, p_to date) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE d date := date_trunc('month', p_from)::date; n integer := 0; v_name text;
BEGIN
  WHILE d < p_to LOOP
    v_name := format('%s_p%s', p_parent, to_char(d, 'YYYYMM'));
    IF to_regclass(v_name) IS NULL THEN
      EXECUTE format('CREATE TABLE %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)', v_name, p_parent, d, (d + interval '1 month')::date);
      n := n + 1;
    END IF;
    d := (d + interval '1 month')::date;
  END LOOP;
  IF to_regclass(p_parent || '_pdefault') IS NULL THEN
    EXECUTE format('CREATE TABLE %I PARTITION OF %I DEFAULT', p_parent || '_pdefault', p_parent);
  END IF;
  RETURN n;
END $$;
COMMENT ON FUNCTION create_monthly_partitions(text, date, date) IS 'Creates <table>_pYYYYMM partitions (rule group 8 naming) and a default partition.';

SELECT create_monthly_partitions(t, date '2024-01-01', date '2028-01-01')
FROM unnest(ARRAY['audit_event', 'application_status_history', 'notification_delivery']) AS t;

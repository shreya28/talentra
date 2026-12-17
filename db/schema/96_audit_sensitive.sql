-- 96 Database-side audit of sensitive actions (REQ-035, REQ-110, A-14; threat T-08 in the security note).
-- start_session, revoke_session, record_profile_download and erase_user already write their own audit rows.
-- This trigger covers the remaining A-14 actions wherever the write comes from, so the trail cannot be
-- skipped by a caller that forgets to log: role changes, organisation membership, blocks, verification
-- decisions, licence and seat changes, payments, refunds, wallet adjustments, consent, password changes
-- and soft deletions. Logins and failed logins are recorded in the append-only login_attempt table.
-- Data exports happen outside the database; the application writes 'data_exported' itself.
-- Rows hold ids and codes only (classification: audit_event.detail is personal, kept 7 years).

CREATE FUNCTION trg_audit_sensitive() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_action text; v_org bigint; v_detail jsonb := '{}'; v_actor bigint;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'user_role' THEN
      IF TG_OP = 'INSERT' THEN v_action := 'role_granted';
      ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN v_action := 'role_revoked'; END IF;
      v_detail := jsonb_build_object('user_account_id', NEW.user_account_id, 'platform_role_id', NEW.platform_role_id);
    WHEN 'organisation_member' THEN
      IF TG_OP = 'INSERT' THEN v_action := 'role_granted';
      ELSIF upper(NEW.valid_during) IS DISTINCT FROM upper(OLD.valid_during) THEN v_action := 'role_revoked';
      ELSIF NEW.org_member_role_id <> OLD.org_member_role_id THEN v_action := 'role_granted'; END IF;
      v_org := NEW.organisation_id;
      v_detail := jsonb_build_object('user_account_id', NEW.user_account_id, 'org_member_role_id', NEW.org_member_role_id);
    WHEN 'user_block' THEN
      IF TG_OP = 'INSERT' THEN v_action := 'user_blocked';
      ELSIF upper(NEW.valid_during) IS DISTINCT FROM upper(OLD.valid_during) THEN v_action := 'user_unblocked'; END IF;
      v_org := NEW.blocked_organisation_id;
      v_detail := jsonb_build_object('blocker', NEW.blocker_user_account_id, 'blocked_user', NEW.blocked_user_account_id);
    WHEN 'organisation' THEN
      IF TG_OP = 'INSERT' THEN NULL;   -- creation is not a decision; the verification later is
      ELSIF NEW.verification_status_id IS DISTINCT FROM OLD.verification_status_id THEN
        v_action := CASE (SELECT code FROM verification_status WHERE id = NEW.verification_status_id)
                      WHEN 'verified' THEN 'organisation_verified' WHEN 'rejected' THEN 'organisation_rejected'
                      WHEN 'suspended' THEN 'organisation_rejected' END;
      ELSIF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN v_action := 'record_deleted'; END IF;
      v_org := NEW.id;
      v_detail := jsonb_build_object('verification_status_id', NEW.verification_status_id);
    WHEN 'licence' THEN
      IF TG_OP = 'INSERT' OR (NEW.max_users, NEW.max_devices_per_user, NEW.licence_status_id)
                              IS DISTINCT FROM (OLD.max_users, OLD.max_devices_per_user, OLD.licence_status_id) THEN
        v_action := 'licence_changed'; END IF;
      v_detail := jsonb_build_object('max_users', NEW.max_users, 'max_devices_per_user', NEW.max_devices_per_user,
                                     'licence_status_id', NEW.licence_status_id);
    WHEN 'licence_seat' THEN
      IF TG_OP = 'INSERT' THEN v_action := 'seat_assigned';
      ELSIF NEW.released_at IS NOT NULL AND OLD.released_at IS NULL THEN v_action := 'seat_released'; END IF;
      v_detail := jsonb_build_object('licence_id', NEW.licence_id, 'user_account_id', NEW.user_account_id);
    WHEN 'payment_event' THEN
      v_action := 'payment_recorded';
      v_detail := jsonb_build_object('payment_order_id', NEW.payment_order_id, 'event_type', NEW.event_type);
    WHEN 'refund' THEN
      IF TG_OP = 'INSERT' OR NEW.refund_status_id <> OLD.refund_status_id THEN v_action := 'refund_recorded'; END IF;
      v_detail := jsonb_build_object('payment_order_id', NEW.payment_order_id, 'refund_status_id', NEW.refund_status_id);
    WHEN 'wallet_ledger_entry' THEN
      IF (SELECT code FROM ledger_entry_type WHERE id = NEW.ledger_entry_type_id) IN ('adjustment', 'reversal') THEN
        v_action := 'wallet_adjusted'; END IF;
      v_detail := jsonb_build_object('wallet_id', NEW.wallet_id, 'credits', NEW.credits);
    WHEN 'consent_record' THEN
      v_action := 'consent_changed';
      v_detail := jsonb_build_object('consent_purpose_id', NEW.consent_purpose_id, 'is_granted', NEW.is_granted);
    WHEN 'credential' THEN
      IF TG_OP = 'UPDATE' AND NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN v_action := 'password_changed'; END IF;
      v_detail := jsonb_build_object('credential_id', NEW.id);
    ELSE   -- soft-delete tables
      IF TG_OP = 'UPDATE' AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN v_action := 'record_deleted'; END IF;
  END CASE;
  IF v_action IS NULL THEN RETURN NULL; END IF;
  v_actor := coalesce(app_user_id(), NEW.updated_by, NEW.created_by);
  INSERT INTO audit_event (actor_user_account_id, audit_action_id, organisation_id, entity_table, entity_id, detail,
                           created_by, updated_by)
  VALUES (v_actor, (SELECT id FROM audit_action WHERE code = v_action), v_org, TG_TABLE_NAME, NEW.id, v_detail, v_actor, v_actor);
  RETURN NULL;
END $$;
COMMENT ON FUNCTION trg_audit_sensitive() IS 'Writes an audit_event row for every A-14 sensitive action on the table it is attached to (REQ-035).';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_role', 'organisation_member', 'user_block', 'organisation', 'licence', 'licence_seat',
                           'refund', 'credential', 'user_account', 'candidate_profile', 'job_requirement',
                           'gig_worker_profile', 'community_post']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_%s_audit AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trg_audit_sensitive()', t, t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['payment_event', 'wallet_ledger_entry', 'consent_record']   -- append-only: inserts only
  LOOP
    EXECUTE format('CREATE TRIGGER trg_%s_audit AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION trg_audit_sensitive()', t, t);
  END LOOP;
END $$;

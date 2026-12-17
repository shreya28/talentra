-- 92 Retention and erasure (REQ-079, WF-14, NFR-15, NFR-16, A-15).
-- Three jobs, run daily by the scheduler (service user 2) as the database owner:
--   1 erasure_open_inactive(): candidate accounts inactive for 3 years minus the 30-day notice get an
--     erasure request (trigger 'inactivity') and an in-app notice. Signing in again before the due
--     date cancels it (status 'rejected', reason recorded).
--   2 erasure_execute_due(): due requests that are not on hold are carried out by erase_user().
--   3 retention_purge(): time-based deletion of high-volume logs whose retention tag says so
--     (job_search 1 year, candidate_activity 2 years, read notifications 1 year).
-- What erase_user() does to each table follows the {delete:..., retain:...} tags in the table comments:
--   personal columns are replaced or nulled, delete:hard child rows are deleted, sessions are revoked,
--   and history that others rely on (applications, offers, downloads, ledgers, audit, consent) keeps
--   only pseudonymous ids. Consent and the erasure request itself are kept as proof (DPDP Act 2023).
-- The settings come from platform_setting: inactivity_retention_days (1095) and erasure_notice_days (30).

CREATE FUNCTION erase_user(p_user bigint) RETURNS void LANGUAGE plpgsql AS $$
-- BR-042: erasure anonymises personal data and keeps history pseudonymous.
DECLARE
  v_profile bigint := (SELECT id FROM candidate_profile WHERE user_account_id = p_user);
  v_worker bigint := (SELECT id FROM gig_worker_profile WHERE user_account_id = p_user);
BEGIN
  PERFORM 1 FROM user_account WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BR-042: user % does not exist', p_user USING ERRCODE = 'no_data_found';
  END IF;

  -- Sign-in and sessions: no way back in.
  DELETE FROM credential WHERE user_account_id = p_user;
  UPDATE user_session SET ended_at = now(), session_end_reason_id = lookup_id('session_end_reason', 'revoked_by_admin')
  WHERE user_account_id = p_user AND ended_at IS NULL;
  UPDATE user_device SET revoked_at = now(), device_label = NULL WHERE user_account_id = p_user AND revoked_at IS NULL;
  DELETE FROM job_alert WHERE user_account_id = p_user;

  IF v_profile IS NOT NULL THEN
    -- Detail rows (delete:hard).
    DELETE FROM candidate_skill WHERE candidate_profile_id = v_profile;
    DELETE FROM candidate_education WHERE candidate_profile_id = v_profile;
    DELETE FROM candidate_experience WHERE candidate_profile_id = v_profile;
    DELETE FROM candidate_language WHERE candidate_profile_id = v_profile;
    DELETE FROM candidate_institution WHERE candidate_profile_id = v_profile;
    DELETE FROM application_answer WHERE job_application_id IN (SELECT id FROM job_application WHERE candidate_profile_id = v_profile);
    UPDATE job_application SET cover_note = NULL, resume_version_id = NULL
    WHERE candidate_profile_id = v_profile AND (cover_note IS NOT NULL OR resume_version_id IS NOT NULL);
    DELETE FROM resume_version WHERE candidate_profile_id = v_profile;
    UPDATE interview SET outcome_note = NULL
    WHERE outcome_note IS NOT NULL AND job_application_id IN (SELECT id FROM job_application WHERE candidate_profile_id = v_profile);
    -- The profile row stays (applications, views and downloads point at it) but says nothing about the person.
    UPDATE candidate_profile SET full_name = 'Deleted user', headline = NULL, birth_year = NULL, current_city_id = NULL,
           total_experience_months = 0, expected_salary_amount = NULL, expected_salary_currency_id = NULL,
           notice_period_days = NULL, is_open_to_work = false, completion_score = 0,
           profile_visibility_id = lookup_id('profile_visibility', 'hidden'), deleted_at = coalesce(deleted_at, now())
    WHERE id = v_profile;
  END IF;

  IF v_worker IS NOT NULL THEN
    UPDATE gig_worker_profile SET headline = 'Deleted user', is_available = false, deleted_at = coalesce(deleted_at, now())
    WHERE id = v_worker;
  END IF;
  UPDATE community_post SET body = '[removed on erasure]', deleted_at = coalesce(deleted_at, now()) WHERE author_user_account_id = p_user;

  UPDATE user_account SET email = NULL, phone_e164 = NULL, phone_country_id = NULL, display_name = 'Deleted user',
         anonymised_at = now(), deleted_at = coalesce(deleted_at, now()),
         account_status_id = CASE WHEN account_status_id = lookup_id('account_status', 'closed') THEN account_status_id
                                  ELSE lookup_id('account_status', 'closed') END
  WHERE id = p_user;

  INSERT INTO audit_event (actor_user_account_id, audit_action_id, entity_table, entity_id, detail)
  VALUES (coalesce(app_user_id(), 2), lookup_id('audit_action', 'erasure_completed'), 'user_account', p_user,
          jsonb_build_object('candidate_profile_id', v_profile, 'gig_worker_profile_id', v_worker));
END $$;
COMMENT ON FUNCTION erase_user(bigint) IS 'BR-042: anonymise one person (WF-14). Personal columns replaced or nulled, detail rows deleted, sessions revoked; history keeps pseudonymous ids. Run only by the erasure job.';

CREATE FUNCTION erasure_open_inactive(p_as_of timestamptz DEFAULT now(), p_only_user bigint DEFAULT NULL) RETURNS integer LANGUAGE plpgsql AS $$
-- BR-043: candidates inactive for the retention period get a 30-day erasure notice.
DECLARE
  v_days int := (SELECT value_integer FROM platform_setting WHERE setting_key = 'inactivity_retention_days');
  v_notice int := (SELECT value_integer FROM platform_setting WHERE setting_key = 'erasure_notice_days');
  v_n integer;
BEGIN
  WITH due AS (
    SELECT u.id FROM user_account u
    WHERE u.last_active_at < p_as_of - make_interval(days => v_days - v_notice)
      AND u.deleted_at IS NULL AND u.anonymised_at IS NULL AND NOT u.is_service_account
      AND (p_only_user IS NULL OR u.id = p_only_user)
      AND EXISTS (SELECT 1 FROM candidate_profile p WHERE p.user_account_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM erasure_request e JOIN erasure_status s ON s.id = e.erasure_status_id
                      WHERE e.user_account_id = u.id AND NOT s.is_final)
  ), opened AS (
    INSERT INTO erasure_request (user_account_id, erasure_trigger_id, erasure_status_id, requested_at, due_at)
    SELECT id, lookup_id('erasure_trigger', 'inactivity'), lookup_id('erasure_status', 'requested'), p_as_of,
           p_as_of + make_interval(days => v_notice)
    FROM due RETURNING user_account_id, due_at
  ), noticed AS (
    INSERT INTO notification (user_account_id, notification_type_id, title_key_id, payload)
    SELECT o.user_account_id, lookup_id('notification_type', 'erasure_notice'),
           (SELECT id FROM ui_text_key WHERE text_key = 'notification.erasure_notice.title'),
           jsonb_build_object('due_at', o.due_at, 'reason', 'inactivity')
    FROM opened o RETURNING 1
  )
  SELECT count(*) INTO v_n FROM noticed;
  RETURN v_n;
END $$;
COMMENT ON FUNCTION erasure_open_inactive(timestamptz, bigint) IS 'BR-043: open an inactivity erasure request with a 30-day notice for candidates inactive for 3 years less the notice (A-15). Returns the number of notices.';

CREATE FUNCTION erasure_execute_due(p_as_of timestamptz DEFAULT now(), p_batch integer DEFAULT 5000, p_only_user bigint DEFAULT NULL) RETURNS TABLE (erased integer, cancelled integer)
LANGUAGE plpgsql AS $$
-- BR-043: an inactivity request is cancelled if the person came back; otherwise due requests are carried out.
DECLARE r record; v_erased int := 0; v_cancelled int := 0;
BEGIN
  FOR r IN
    SELECT e.id, e.user_account_id, e.requested_at, t.code AS trigger_code, u.last_active_at
    FROM erasure_request e JOIN erasure_trigger t ON t.id = e.erasure_trigger_id JOIN user_account u ON u.id = e.user_account_id
    WHERE e.erasure_status_id = lookup_id('erasure_status', 'requested') AND e.due_at <= p_as_of AND e.hold_reason IS NULL
      AND (p_only_user IS NULL OR e.user_account_id = p_only_user)
    ORDER BY e.due_at LIMIT p_batch
    FOR UPDATE OF e SKIP LOCKED
  LOOP
    IF r.trigger_code = 'inactivity' AND r.last_active_at > r.requested_at THEN
      -- The person signed in after the notice: the inactivity reason no longer holds.
      UPDATE erasure_request SET erasure_status_id = lookup_id('erasure_status', 'rejected') WHERE id = r.id;
      v_cancelled := v_cancelled + 1;
    ELSE
      UPDATE erasure_request SET erasure_status_id = lookup_id('erasure_status', 'in_progress') WHERE id = r.id;
      PERFORM erase_user(r.user_account_id);
      UPDATE erasure_request SET erasure_status_id = lookup_id('erasure_status', 'completed'), completed_at = greatest(now(), r.requested_at)
      WHERE id = r.id;
      v_erased := v_erased + 1;
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_erased, v_cancelled;
END $$;
COMMENT ON FUNCTION erasure_execute_due(timestamptz, integer, bigint) IS 'BR-043: carry out due erasure requests (not on hold), or cancel an inactivity request when the person signed in again. Batch-limited; SKIP LOCKED so two runs never collide.';

CREATE FUNCTION retention_purge(p_as_of timestamptz DEFAULT now()) RETURNS TABLE (table_name text, rows_deleted bigint)
LANGUAGE plpgsql AS $$
-- Time-based retention for high-volume logs, per their retain: tags (REQ-079).
DECLARE n bigint;
BEGIN
  DELETE FROM job_search WHERE created_at < p_as_of - interval '1 year';
  GET DIAGNOSTICS n = ROW_COUNT; table_name := 'job_search'; rows_deleted := n; RETURN NEXT;
  DELETE FROM candidate_activity WHERE created_at < p_as_of - interval '2 years';
  GET DIAGNOSTICS n = ROW_COUNT; table_name := 'candidate_activity'; rows_deleted := n; RETURN NEXT;
  DELETE FROM notification_delivery d USING notification x
  WHERE d.notification_id = x.id AND x.read_at IS NOT NULL AND x.created_at < p_as_of - interval '1 year';
  DELETE FROM notification WHERE read_at IS NOT NULL AND created_at < p_as_of - interval '1 year';
  GET DIAGNOSTICS n = ROW_COUNT; table_name := 'notification'; rows_deleted := n; RETURN NEXT;
END $$;
COMMENT ON FUNCTION retention_purge(timestamptz) IS 'Delete job searches older than 1 year, candidate activity older than 2 years and read notifications older than 1 year (retain tags). At full scale this becomes DROP of whole monthly partitions.';

REVOKE ALL ON FUNCTION erase_user(bigint), erasure_open_inactive(timestamptz, bigint), erasure_execute_due(timestamptz, integer, bigint),
  retention_purge(timestamptz) FROM PUBLIC;

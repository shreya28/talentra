-- 94 Row-level security on the profile detail tables (REQ-031, REQ-033, REQ-110; threat T-03 in the security note).
-- 91 protects candidate_profile itself. Its detail rows (skills, education, experience, languages, institution
-- links, resumes, assessment scores) carry the same personal data, so a reader may see a detail row only if
-- they may see its profile: the policy asks candidate_profile, and candidate_profile's own policy (visibility,
-- blocks, own organisation, staff) decides. Only the candidate or staff may write. Activity logs are private
-- to the candidate and staff.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['candidate_skill', 'candidate_education', 'candidate_experience', 'candidate_language',
                           'candidate_institution', 'resume_version', 'assessment_attempt']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR SELECT TO talentra_app
      USING (EXISTS (SELECT 1 FROM candidate_profile p WHERE p.id = %I.candidate_profile_id))$p$,
      'pol_' || t || '_select', t, t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR INSERT TO talentra_app
      WITH CHECK (app_owns_candidate_profile(candidate_profile_id) OR (SELECT app_is_staff()))$p$, 'pol_' || t || '_insert', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR UPDATE TO talentra_app
      USING (app_owns_candidate_profile(candidate_profile_id) OR (SELECT app_is_staff()))
      WITH CHECK (app_owns_candidate_profile(candidate_profile_id) OR (SELECT app_is_staff()))$p$, 'pol_' || t || '_update', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR DELETE TO talentra_app
      USING (app_owns_candidate_profile(candidate_profile_id) OR (SELECT app_is_staff()))$p$, 'pol_' || t || '_delete', t);
  END LOOP;
END $$;

ALTER TABLE candidate_activity ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_candidate_activity_select ON candidate_activity FOR SELECT TO talentra_app
  USING (app_owns_candidate_profile(candidate_profile_id) OR (SELECT app_is_staff()));
CREATE POLICY pol_candidate_activity_insert ON candidate_activity FOR INSERT TO talentra_app
  WITH CHECK (app_owns_candidate_profile(candidate_profile_id) OR (SELECT app_is_staff()));

-- Application children follow the application: a reader sees an answer, a history row, an interview or an
-- offer only if job_application's own policy lets them see the application (the candidate, the posting
-- organisation, staff); writes need the same visibility.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['application_answer', 'application_status_history', 'interview', 'offer']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR ALL TO talentra_app
      USING (EXISTS (SELECT 1 FROM job_application a WHERE a.id = %I.job_application_id))
      WITH CHECK (EXISTS (SELECT 1 FROM job_application a WHERE a.id = %I.job_application_id))$p$,
      'pol_' || t || '_via_application', t, t, t);
  END LOOP;
END $$;

-- Private to one person: only that person and staff read or change them. Anyone may create a
-- notification for someone else (a status change notifies the candidate), but only its owner reads it.
-- Not here, by design: credential, user_session and login_attempt are read by the login path before the
-- user is known, so they hold hashes only (threat T-05); organisation_member and user_role are read
-- through the security-definer helpers.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['consent_record', 'job_alert', 'job_search', 'notification', 'notification_preference',
                           'user_device', 'erasure_request']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR SELECT TO talentra_app
      USING (user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff()))$p$, 'pol_' || t || '_select', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR UPDATE TO talentra_app
      USING (user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff()))
      WITH CHECK (user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff()))$p$, 'pol_' || t || '_update', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR DELETE TO talentra_app
      USING (user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff()))$p$, 'pol_' || t || '_delete', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR INSERT TO talentra_app WITH CHECK (%s)$p$, 'pol_' || t || '_insert', t,
      CASE WHEN t = 'notification' THEN 'true'
           ELSE 'user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff())' END);
  END LOOP;
END $$;

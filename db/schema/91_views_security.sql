-- 91 Views, marts, roles, privileges and row-level security (D-011, D-015, REQ-030, REQ-110).

------------------------------------------------------------------------------------------------
-- Default views exclude soft-deleted rows (rule group 4, D-015): v_<table> for every table that
-- has deleted_at. Application roles read candidate data through RLS-protected tables; the views
-- are what reports and ad-hoc queries use.
------------------------------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'deleted_at' AND NOT a.attisdropped)
  LOOP
    EXECUTE format('CREATE VIEW %I WITH (security_invoker = true) AS SELECT * FROM %I WHERE deleted_at IS NULL', 'v_' || r.relname, r.relname);
    EXECUTE format('COMMENT ON VIEW %I IS %L', 'v_' || r.relname, r.relname || ' without soft-deleted rows (D-015).');
  END LOOP;
END $$;

CREATE VIEW v_current_consent WITH (security_invoker = true) AS
SELECT DISTINCT ON (user_account_id, consent_purpose_id) user_account_id, consent_purpose_id, is_granted, policy_version, created_at AS recorded_at
FROM consent_record ORDER BY user_account_id, consent_purpose_id, created_at DESC, id DESC;
COMMENT ON VIEW v_current_consent IS 'Latest consent decision per user and purpose.';

CREATE VIEW v_wallet_reconciliation AS
SELECT w.id AS wallet_id, w.balance_credits, coalesce(sum(l.credits), 0) AS ledger_sum,
       w.balance_credits = coalesce(sum(l.credits), 0) AS is_consistent
FROM wallet w LEFT JOIN wallet_ledger_entry l ON l.wallet_id = w.id
GROUP BY w.id, w.balance_credits;
COMMENT ON VIEW v_wallet_reconciliation IS 'BR-022 check: every wallet balance equals the sum of its ledger.';

-- Marts (rule group 8: mv_ prefix; an_ marks analytics).
CREATE MATERIALIZED VIEW mv_an_daily_funnel AS
SELECT d.calendar_date, c.category_code, count(*) AS applications,
       count(*) FILTER (WHERE f.reached_shortlist) AS shortlisted,
       count(*) FILTER (WHERE f.reached_interview) AS interviewed,
       count(*) FILTER (WHERE f.reached_offer) AS offered,
       count(*) FILTER (WHERE f.is_joined) AS joined,
       round(avg(f.days_to_join), 1) AS avg_days_to_join
FROM an_fact_application f JOIN an_dim_date d ON d.id = f.applied_date_id JOIN an_dim_job_category c ON c.id = f.an_dim_job_category_id
GROUP BY d.calendar_date, c.category_code
WITH NO DATA;
CREATE UNIQUE INDEX uq_mv_an_daily_funnel_calendar_date_category_code ON mv_an_daily_funnel (calendar_date, category_code);
COMMENT ON MATERIALIZED VIEW mv_an_daily_funnel IS 'Hiring funnel by application date and job category. Refreshed by an_refresh().';

CREATE MATERIALIZED VIEW mv_an_organisation_dashboard AS
SELECT o.organisation_id, o.display_name, count(*) AS applications, count(*) FILTER (WHERE f.is_joined) AS hires,
       round(100.0 * count(*) FILTER (WHERE f.is_joined) / nullif(count(*), 0), 2) AS hire_rate_percent,
       round(avg(f.days_to_join), 1) AS avg_days_to_join
FROM an_fact_application f JOIN an_dim_organisation o ON o.id = f.an_dim_organisation_id
GROUP BY o.organisation_id, o.display_name
WITH NO DATA;
CREATE INDEX idx_mv_an_organisation_dashboard_organisation_id ON mv_an_organisation_dashboard (organisation_id);
COMMENT ON MATERIALIZED VIEW mv_an_organisation_dashboard IS 'Optional Tier 3 dashboard aggregate per organisation (D-013).';

------------------------------------------------------------------------------------------------
-- Roles. talentra_app is what the application connects as (through a login role that is a
-- member of it); talentra_analyst reads only analytics and views. The owner (migration role)
-- bypasses RLS and is never used by the application.
------------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talentra_app') THEN CREATE ROLE talentra_app NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talentra_analyst') THEN CREATE ROLE talentra_analyst NOLOGIN; END IF;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO talentra_app, talentra_analyst;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO talentra_app;

DO $$
DECLARE r record;
BEGIN
  -- DELETE only where the table is classified delete:hard in its comment.
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
             AND obj_description(c.oid, 'pg_class') LIKE '%delete:hard%'
  LOOP
    EXECUTE format('GRANT DELETE ON %I TO talentra_app', r.relname);
  END LOOP;
  -- No UPDATE on append-only tables (the trigger also refuses it).
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
             AND obj_description(c.oid, 'pg_class') LIKE '%append_only:true%'
  LOOP
    EXECUTE format('REVOKE UPDATE ON %I FROM talentra_app', r.relname);
  END LOOP;
END $$;

-- Lookups, master data, analytics and settings are maintained by the owner only.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
             AND (obj_description(c.oid, 'pg_class') LIKE '%{module:M01%' OR c.relname LIKE 'an\_%' OR c.relname = 'platform_setting')
  LOOP
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON %I FROM talentra_app', r.relname);
  END LOOP;
END $$;

-- Wallet balance changes only through the ledger trigger (BR-022).
REVOKE UPDATE ON wallet FROM talentra_app;
GRANT UPDATE (low_balance_threshold, updated_at, updated_by) ON wallet TO talentra_app;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO talentra_analyst;
REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM talentra_analyst;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND (c.relname LIKE 'an\_%' OR c.relname LIKE 'mv\_an\_%') AND c.relkind IN ('r', 'p', 'm')
  LOOP
    EXECUTE format('GRANT SELECT ON %I TO talentra_analyst', r.relname);
  END LOOP;
END $$;

------------------------------------------------------------------------------------------------
-- Helper functions for policies. They read membership tables as the owner, so the policies do
-- not depend on the caller being able to read those tables.
------------------------------------------------------------------------------------------------
CREATE FUNCTION app_org_ids() RETURNS bigint[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(DISTINCT m.organisation_id), '{}')
  FROM organisation_member m WHERE m.user_account_id = app_user_id() AND m.valid_during @> now()
$$;
COMMENT ON FUNCTION app_org_ids() IS 'Organisations the acting user is an active member of (effective-dated, B34).';

CREATE FUNCTION app_is_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM user_role ur JOIN platform_role pr ON pr.id = ur.platform_role_id
                 WHERE ur.user_account_id = app_user_id() AND ur.revoked_at IS NULL
                   AND pr.code IN ('super_admin', 'admin', 'data_protection_officer'))
$$;
COMMENT ON FUNCTION app_is_staff() IS 'True for platform staff whose reads of personal data are audited by the application.';

CREATE FUNCTION app_owns_candidate_profile(p_candidate_profile_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM candidate_profile WHERE id = p_candidate_profile_id AND user_account_id = app_user_id())
$$;

CREATE FUNCTION app_candidate_blocked_me(p_candidate_profile_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM candidate_profile cp JOIN user_block b ON b.blocker_user_account_id = cp.user_account_id
                 WHERE cp.id = p_candidate_profile_id AND b.valid_during @> now()
                   AND (b.blocked_user_account_id = app_user_id() OR b.blocked_organisation_id = ANY (app_org_ids())))
$$;
COMMENT ON FUNCTION app_candidate_blocked_me(bigint) IS 'True when the candidate has blocked the acting user or one of their organisations (REQ-033).';

CREATE FUNCTION app_candidate_linked_to_my_org(p_candidate_profile_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM job_application a JOIN job_requirement r ON r.id = a.job_requirement_id
                 WHERE a.candidate_profile_id = p_candidate_profile_id AND r.organisation_id = ANY (app_org_ids()))
      OR EXISTS (SELECT 1 FROM candidate_institution ci
                 WHERE ci.candidate_profile_id = p_candidate_profile_id AND ci.institution_organisation_id = ANY (app_org_ids()))
$$;
COMMENT ON FUNCTION app_candidate_linked_to_my_org(bigint) IS 'True when the candidate applied to one of the acting user''s organisations or studies at one of them.';

CREATE FUNCTION app_visible_to_all_id() RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT id FROM profile_visibility WHERE code = 'visible_to_all_employers'
$$;

------------------------------------------------------------------------------------------------
-- Row-level security (REQ-031, REQ-032, REQ-033). Cross-table checks go through the owner-run
-- helpers above, so policies never recurse into each other. (SELECT f()) wrappers make
-- PostgreSQL evaluate a row-independent helper once per query instead of once per row.
------------------------------------------------------------------------------------------------
ALTER TABLE candidate_profile ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_candidate_profile_select ON candidate_profile FOR SELECT TO talentra_app USING (
  user_account_id = (SELECT app_user_id())
  OR (SELECT app_is_staff())
  OR (
    deleted_at IS NULL
    AND cardinality((SELECT app_org_ids())) > 0
    AND NOT EXISTS (SELECT 1 FROM user_block b
                    WHERE b.blocker_user_account_id = candidate_profile.user_account_id AND b.valid_during @> now()
                      AND (b.blocked_user_account_id = (SELECT app_user_id()) OR b.blocked_organisation_id = ANY ((SELECT app_org_ids())::bigint[])))
    AND (profile_visibility_id = (SELECT app_visible_to_all_id()) OR app_candidate_linked_to_my_org(id))
  )
);
CREATE POLICY pol_candidate_profile_insert ON candidate_profile FOR INSERT TO talentra_app
  WITH CHECK (user_account_id = (SELECT app_user_id()));
CREATE POLICY pol_candidate_profile_update ON candidate_profile FOR UPDATE TO talentra_app
  USING (user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff()))
  WITH CHECK (user_account_id = (SELECT app_user_id()) OR (SELECT app_is_staff()));

ALTER TABLE job_requirement ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_job_requirement_select ON job_requirement FOR SELECT TO talentra_app USING (
  (published_at IS NOT NULL AND deleted_at IS NULL)
  OR organisation_id = ANY ((SELECT app_org_ids())::bigint[])
  OR (SELECT app_is_staff())
);
CREATE POLICY pol_job_requirement_insert ON job_requirement FOR INSERT TO talentra_app
  WITH CHECK (organisation_id = ANY ((SELECT app_org_ids())::bigint[]));
CREATE POLICY pol_job_requirement_update ON job_requirement FOR UPDATE TO talentra_app
  USING (organisation_id = ANY ((SELECT app_org_ids())::bigint[]) OR (SELECT app_is_staff()))
  WITH CHECK (organisation_id = ANY ((SELECT app_org_ids())::bigint[]) OR (SELECT app_is_staff()));

ALTER TABLE job_application ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_job_application_select ON job_application FOR SELECT TO talentra_app USING (
  submitted_by_user_account_id = (SELECT app_user_id())
  OR app_owns_candidate_profile(candidate_profile_id)
  OR (SELECT app_is_staff())
  OR (EXISTS (SELECT 1 FROM job_requirement r WHERE r.id = job_application.job_requirement_id AND r.organisation_id = ANY ((SELECT app_org_ids())::bigint[]))
      AND NOT app_candidate_blocked_me(candidate_profile_id))
);
CREATE POLICY pol_job_application_insert ON job_application FOR INSERT TO talentra_app WITH CHECK (
  submitted_by_user_account_id = (SELECT app_user_id())
);
CREATE POLICY pol_job_application_update ON job_application FOR UPDATE TO talentra_app USING (
  app_owns_candidate_profile(candidate_profile_id)
  OR EXISTS (SELECT 1 FROM job_requirement r WHERE r.id = job_application.job_requirement_id AND r.organisation_id = ANY ((SELECT app_org_ids())::bigint[]))
  OR (SELECT app_is_staff())
);

ALTER TABLE profile_download ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_profile_download_select ON profile_download FOR SELECT TO talentra_app USING (
  organisation_id = ANY ((SELECT app_org_ids())::bigint[])
  OR app_owns_candidate_profile(candidate_profile_id)
  OR (SELECT app_is_staff())
);
CREATE POLICY pol_profile_download_insert ON profile_download FOR INSERT TO talentra_app
  WITH CHECK (downloader_user_account_id = (SELECT app_user_id()) AND organisation_id = ANY ((SELECT app_org_ids())::bigint[]));

ALTER TABLE profile_view ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_profile_view_select ON profile_view FOR SELECT TO talentra_app USING (
  viewer_user_account_id = (SELECT app_user_id())
  OR app_owns_candidate_profile(candidate_profile_id)
  OR (SELECT app_is_staff())
);
CREATE POLICY pol_profile_view_insert ON profile_view FOR INSERT TO talentra_app
  WITH CHECK (viewer_user_account_id = (SELECT app_user_id()));

-- Only the registration path creates candidate accounts (REQ-034): talentra_app may insert into
-- user_account only rows that are self-registrations or created by a placement officer's bulk path,
-- never by a recruiter; recruiters have no organisation path to candidate rows.
ALTER TABLE user_account ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_user_account_select ON user_account FOR SELECT TO talentra_app USING (true);
CREATE POLICY pol_user_account_insert ON user_account FOR INSERT TO talentra_app WITH CHECK (
  registration_channel_id = (SELECT id FROM registration_channel WHERE code = 'self')
  OR (SELECT app_is_staff())
  OR (registration_channel_id = (SELECT id FROM registration_channel WHERE code = 'placement_officer_bulk')
      AND EXISTS (SELECT 1 FROM organisation_member m JOIN org_member_role r ON r.id = m.org_member_role_id
                  WHERE m.user_account_id = (SELECT app_user_id()) AND r.code = 'placement_officer' AND m.valid_during @> now()))
);
CREATE POLICY pol_user_account_update ON user_account FOR UPDATE TO talentra_app
  USING (id = (SELECT app_user_id()) OR (SELECT app_is_staff()));

ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_audit_event_select ON audit_event FOR SELECT TO talentra_app USING (
  (SELECT app_is_staff()) OR organisation_id = ANY ((SELECT app_org_ids())::bigint[]) OR actor_user_account_id = (SELECT app_user_id())
);
CREATE POLICY pol_audit_event_insert ON audit_event FOR INSERT TO talentra_app WITH CHECK (true);

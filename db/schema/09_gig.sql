-- 09 Gig marketplace (module M06, Tier 1). A separate subsystem that shares identity, organisations and
-- master data with staffing, not the job/application tables (D-009).

CREATE TABLE gig_worker_profile (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  headline varchar(200) NOT NULL,
  base_city_id bigint NOT NULL,
  service_radius_km smallint NOT NULL DEFAULT 10,
  is_available boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_worker_profile PRIMARY KEY (id),
  CONSTRAINT uq_gig_worker_profile_user_account_id UNIQUE (user_account_id),
  CONSTRAINT fk_gig_worker_profile_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_worker_profile_base_city_id FOREIGN KEY (base_city_id) REFERENCES city (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_gig_worker_profile_service_radius_km CHECK (service_radius_km BETWEEN 0 AND 500)
);
CREATE INDEX idx_gig_worker_profile_base_city_id ON gig_worker_profile (base_city_id) WHERE is_available AND deleted_at IS NULL;
COMMENT ON TABLE gig_worker_profile IS 'A gig worker''s profile, separate from the candidate profile but on the same login (REQ-004, D-010). Soft-deleted. {module:M06, delete:soft}';
COMMENT ON COLUMN gig_worker_profile.headline IS 'Services in one line. e.g. Event photographer, weekends {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN gig_worker_profile.base_city_id IS 'City the worker works from. e.g. Coimbatore {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN gig_worker_profile.service_radius_km IS 'Distance the worker will travel. e.g. 25';
COMMENT ON COLUMN gig_worker_profile.deleted_at IS 'Soft-delete time. NULL: live. e.g. 2026-12-01 00:00:00+00';

CREATE TABLE gig_service (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_worker_profile_id bigint NOT NULL,
  skill_id bigint NOT NULL,
  rate_amount numeric(12,2) NOT NULL,
  currency_id bigint NOT NULL,
  rate_unit_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_service PRIMARY KEY (id),
  CONSTRAINT uq_gig_service_gig_worker_profile_id_skill_id_rate_unit_id UNIQUE (gig_worker_profile_id, skill_id, rate_unit_id),
  CONSTRAINT fk_gig_service_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_gig_service_skill_id FOREIGN KEY (skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_service_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_service_rate_unit_id FOREIGN KEY (rate_unit_id) REFERENCES rate_unit (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_gig_service_rate_amount CHECK (rate_amount > 0)
);
CREATE INDEX idx_gig_service_skill_id ON gig_service (skill_id);
COMMENT ON TABLE gig_service IS 'A service a gig worker offers and its charge rate (REQ-004). {module:M06, delete:hard}';
COMMENT ON COLUMN gig_service.rate_amount IS 'Charge per rate unit. e.g. 1500.00';

CREATE TABLE gig_availability (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_worker_profile_id bigint NOT NULL,
  available_during tstzrange NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_availability PRIMARY KEY (id),
  CONSTRAINT fk_gig_availability_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT ck_gig_availability_bounded CHECK (NOT isempty(available_during) AND NOT lower_inf(available_during) AND NOT upper_inf(available_during)),
  CONSTRAINT ex_gig_availability_no_overlap EXCLUDE USING gist (gig_worker_profile_id WITH =, available_during WITH &&)
);
COMMENT ON TABLE gig_availability IS 'Time windows a gig worker is available; windows of one worker do not overlap. {module:M06, delete:hard}';
COMMENT ON COLUMN gig_availability.available_during IS 'Half-open UTC window. e.g. [2026-12-20 03:30+00, 2026-12-20 12:30+00)';

CREATE TABLE profile_project (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint,
  gig_worker_profile_id bigint,
  title varchar(150) NOT NULL,
  role_played varchar(150) NOT NULL,
  start_date date NOT NULL,
  end_date date,
  outcome varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_profile_project PRIMARY KEY (id),
  CONSTRAINT fk_profile_project_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_profile_project_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT ck_profile_project_one_owner CHECK ((candidate_profile_id IS NULL) <> (gig_worker_profile_id IS NULL)),
  CONSTRAINT ck_profile_project_dates CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_profile_project_candidate_profile_id ON profile_project (candidate_profile_id) WHERE candidate_profile_id IS NOT NULL;
CREATE INDEX idx_profile_project_gig_worker_profile_id ON profile_project (gig_worker_profile_id) WHERE gig_worker_profile_id IS NOT NULL;
COMMENT ON TABLE profile_project IS 'A project on a candidate profile or a gig worker profile, never both (REQ-053). {module:M02, delete:hard}';
COMMENT ON COLUMN profile_project.candidate_profile_id IS 'Owning candidate profile. NULL when the project belongs to a gig worker profile. e.g. 50321';
COMMENT ON COLUMN profile_project.gig_worker_profile_id IS 'Owning gig worker profile. NULL when the project belongs to a candidate profile. e.g. 811';
COMMENT ON COLUMN profile_project.role_played IS 'The person''s role. e.g. Lead photographer';
COMMENT ON COLUMN profile_project.end_date IS 'Finish date. NULL: ongoing. e.g. 2025-02-14';
COMMENT ON COLUMN profile_project.outcome IS 'Result achieved. NULL: not described. e.g. 1,200 edited photos delivered in 48 hours';

CREATE TABLE gig_request (
  id bigint GENERATED ALWAYS AS IDENTITY,
  public_ref uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id bigint NOT NULL,
  requested_by_user_account_id bigint NOT NULL,
  skill_id bigint NOT NULL,
  title varchar(200) NOT NULL,
  description varchar(5000) NOT NULL,
  language_id bigint NOT NULL,
  city_id bigint NOT NULL,
  work_window tstzrange NOT NULL,
  requester_time_zone varchar(64) NOT NULL,
  price_type_id bigint NOT NULL,
  price_amount numeric(12,2) NOT NULL,
  rate_unit_id bigint,
  currency_id bigint NOT NULL,
  workers_needed smallint NOT NULL DEFAULT 1,
  gig_request_status_id bigint NOT NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_request PRIMARY KEY (id),
  CONSTRAINT uq_gig_request_public_ref UNIQUE (public_ref),
  CONSTRAINT fk_gig_request_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_requested_by_user_account_id FOREIGN KEY (requested_by_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_skill_id FOREIGN KEY (skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_city_id FOREIGN KEY (city_id) REFERENCES city (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_price_type_id FOREIGN KEY (price_type_id) REFERENCES price_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_rate_unit_id FOREIGN KEY (rate_unit_id) REFERENCES rate_unit (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_request_gig_request_status_id FOREIGN KEY (gig_request_status_id) REFERENCES gig_request_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_gig_request_work_window CHECK (NOT isempty(work_window) AND NOT lower_inf(work_window) AND NOT upper_inf(work_window)),
  CONSTRAINT ck_gig_request_price_amount CHECK (price_amount > 0),
  CONSTRAINT ck_gig_request_workers_needed CHECK (workers_needed BETWEEN 1 AND 500)
);
CREATE INDEX idx_gig_request_open ON gig_request (skill_id, city_id, lower(work_window)) WHERE published_at IS NOT NULL;
CREATE INDEX idx_gig_request_organisation_id ON gig_request (organisation_id, gig_request_status_id);
COMMENT ON TABLE gig_request IS 'A short piece of work with a time window and a fixed or rate-based price (REQ-001, REQ-002). Rate-based prices need a rate unit (trigger BR-011, because price_type is a lookup). {module:M06, delete:never}';
COMMENT ON COLUMN gig_request.work_window IS 'Half-open UTC window the work happens in; start before end is guaranteed by the range type (REQ-001). e.g. [2026-12-20 04:30+00, 2026-12-20 10:30+00)';
COMMENT ON COLUMN gig_request.requester_time_zone IS 'IANA time zone the requester entered the window in (A-04). e.g. Asia/Kolkata';
COMMENT ON COLUMN gig_request.price_amount IS 'Fixed price, or the rate per rate_unit. e.g. 6000.00';
COMMENT ON COLUMN gig_request.rate_unit_id IS 'Unit of a rate-based price. NULL for a fixed price. e.g. per_hour';
COMMENT ON COLUMN gig_request.workers_needed IS 'How many workers the requester will accept. e.g. 2';
COMMENT ON COLUMN gig_request.published_at IS 'When published. NULL: draft. e.g. 2026-12-15 09:00:00+00';

CREATE TABLE gig_application (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_request_id bigint NOT NULL,
  gig_worker_profile_id bigint NOT NULL,
  gig_application_status_id bigint NOT NULL,
  decided_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_application PRIMARY KEY (id),
  CONSTRAINT fk_gig_application_gig_request_id FOREIGN KEY (gig_request_id) REFERENCES gig_request (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_application_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_application_gig_application_status_id FOREIGN KEY (gig_application_status_id) REFERENCES gig_application_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_gig_application_one_end CHECK (decided_at IS NULL OR withdrawn_at IS NULL)
);
CREATE UNIQUE INDEX uq_gig_application_gig_request_id_gig_worker_profile_id ON gig_application (gig_request_id, gig_worker_profile_id) WHERE withdrawn_at IS NULL;
CREATE INDEX idx_gig_application_gig_worker_profile_id ON gig_application (gig_worker_profile_id, created_at DESC);
COMMENT ON TABLE gig_application IS 'A gig worker applying to a gig request; only workers apply and only the requester decides (REQ-003). Blacklisted workers cannot apply (trigger BR-012). {module:M06, delete:never}';
COMMENT ON COLUMN gig_application.decided_at IS 'When the requester accepted or rejected. NULL: undecided. e.g. 2026-12-16 08:00:00+00';
COMMENT ON COLUMN gig_application.withdrawn_at IS 'When the worker withdrew. NULL: not withdrawn. e.g. 2026-12-16 07:00:00+00';

CREATE TABLE gig_assignment (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_application_id bigint NOT NULL,
  gig_request_id bigint NOT NULL,
  gig_worker_profile_id bigint NOT NULL,
  work_window tstzrange NOT NULL,
  gig_assignment_status_id bigint NOT NULL,
  cancelled_at timestamptz,
  status_reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_assignment PRIMARY KEY (id),
  CONSTRAINT uq_gig_assignment_gig_application_id UNIQUE (gig_application_id),
  CONSTRAINT fk_gig_assignment_gig_application_id FOREIGN KEY (gig_application_id) REFERENCES gig_application (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_assignment_gig_request_id FOREIGN KEY (gig_request_id) REFERENCES gig_request (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_assignment_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_assignment_gig_assignment_status_id FOREIGN KEY (gig_assignment_status_id) REFERENCES gig_assignment_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ex_gig_assignment_worker_no_overlap EXCLUDE USING gist (gig_worker_profile_id WITH =, work_window WITH &&) WHERE (cancelled_at IS NULL)
);
CREATE INDEX idx_gig_assignment_gig_request_id ON gig_assignment (gig_request_id);
COMMENT ON TABLE gig_assignment IS 'An accepted gig application. A worker''s non-cancelled assignments never overlap in time (REQ-009, exclusion constraint). work_window and the two ids are copied from the request and application so the database can enforce that; a trigger keeps them consistent (BR-013). {module:M06, delete:never}';
COMMENT ON COLUMN gig_assignment.work_window IS 'Copy of the request''s window, denormalised for the exclusion constraint. e.g. [2026-12-20 04:30+00, 2026-12-20 10:30+00)';
COMMENT ON COLUMN gig_assignment.cancelled_at IS 'When cancelled by either side or by fulfilment; a cancelled assignment frees the window. NULL: not cancelled. e.g. 2026-12-18 09:00:00+00';
COMMENT ON COLUMN gig_assignment.status_reconciled_at IS 'Last reconciliation with the fulfilment system (daily, A-07). NULL: not reconciled yet. e.g. 2026-12-21 01:00:00+00';

CREATE TABLE gig_handoff (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_assignment_id bigint NOT NULL,
  fulfilment_reference varchar(120) NOT NULL,
  idempotency_key varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_handoff PRIMARY KEY (id),
  CONSTRAINT uq_gig_handoff_gig_assignment_id UNIQUE (gig_assignment_id),
  CONSTRAINT uq_gig_handoff_fulfilment_reference UNIQUE (fulfilment_reference),
  CONSTRAINT uq_gig_handoff_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT fk_gig_handoff_gig_assignment_id FOREIGN KEY (gig_assignment_id) REFERENCES gig_assignment (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE gig_handoff IS 'Reference to the external fulfilment system after acceptance; the platform does not run fulfilment (REQ-006). {module:M06, delete:never}';
COMMENT ON COLUMN gig_handoff.fulfilment_reference IS 'Fulfilment system''s job id. e.g. FUL-2026-000913';
COMMENT ON COLUMN gig_handoff.idempotency_key IS 'Key sent with the handoff so a retry creates one job only. e.g. gig-asg-4471';

CREATE TABLE gig_earning_snapshot (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_worker_profile_id bigint NOT NULL,
  gig_assignment_id bigint,
  earning_kind_id bigint NOT NULL,
  amount numeric(14,2) NOT NULL,
  currency_id bigint NOT NULL,
  source_system varchar(60) NOT NULL,
  refreshed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_earning_snapshot PRIMARY KEY (id),
  CONSTRAINT fk_gig_earning_snapshot_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_earning_snapshot_gig_assignment_id FOREIGN KEY (gig_assignment_id) REFERENCES gig_assignment (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_earning_snapshot_earning_kind_id FOREIGN KEY (earning_kind_id) REFERENCES earning_kind (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_earning_snapshot_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_gig_earning_snapshot_amount CHECK (amount >= 0)
);
CREATE INDEX idx_gig_earning_snapshot_gig_worker_profile_id ON gig_earning_snapshot (gig_worker_profile_id, earning_kind_id, refreshed_at DESC);
COMMENT ON TABLE gig_earning_snapshot IS 'Append-only earnings figures reconciled from the fulfilment system, with source and refresh time (REQ-007). The latest row per worker and kind is current; a late feed leaves the previous value in place (WF-11). {module:M06, delete:never, append_only:true}';
COMMENT ON COLUMN gig_earning_snapshot.gig_assignment_id IS 'Assignment the figure is for. NULL: a worker-level total or projection. e.g. 4471';
COMMENT ON COLUMN gig_earning_snapshot.amount IS 'Earnings figure. e.g. 18500.00 {class:confidential, mask:range, retain:8y}';
COMMENT ON COLUMN gig_earning_snapshot.source_system IS 'System the figure came from. e.g. fulfilment_system';
COMMENT ON COLUMN gig_earning_snapshot.refreshed_at IS 'When the source computed the figure. e.g. 2026-12-21 01:00:00+00';

CREATE TABLE gig_rating (
  id bigint GENERATED ALWAYS AS IDENTITY,
  gig_assignment_id bigint NOT NULL,
  rated_by_user_account_id bigint NOT NULL,
  rating smallint NOT NULL,
  comment varchar(1000),
  editable_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_rating PRIMARY KEY (id),
  CONSTRAINT uq_gig_rating_gig_assignment_id UNIQUE (gig_assignment_id),
  CONSTRAINT fk_gig_rating_gig_assignment_id FOREIGN KEY (gig_assignment_id) REFERENCES gig_assignment (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_rating_rated_by_user_account_id FOREIGN KEY (rated_by_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_gig_rating_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT ck_gig_rating_editable_until CHECK (editable_until <= created_at + interval '7 days')
);
COMMENT ON TABLE gig_rating IS 'The requester''s rating of a completed assignment: one per assignment, 1-5, editable for 7 days (REQ-008, A-08). Only completed assignments can be rated (trigger BR-014). {module:M06, delete:never}';
COMMENT ON COLUMN gig_rating.rating IS 'Stars, 1 to 5. e.g. 4';
COMMENT ON COLUMN gig_rating.comment IS 'Free-text feedback. NULL: none. e.g. On time, good quality {class:personal, mask:none, retain:3y_inactive}';

CREATE TABLE gig_worker_list_entry (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  gig_worker_profile_id bigint NOT NULL,
  gig_worker_list_type_id bigint NOT NULL,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_gig_worker_list_entry PRIMARY KEY (id),
  CONSTRAINT fk_gig_worker_list_entry_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_worker_list_entry_gig_worker_profile_id FOREIGN KEY (gig_worker_profile_id) REFERENCES gig_worker_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_gig_worker_list_entry_gig_worker_list_type_id FOREIGN KEY (gig_worker_list_type_id) REFERENCES gig_worker_list_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_gig_worker_list_entry_active ON gig_worker_list_entry (organisation_id, gig_worker_profile_id) WHERE removed_at IS NULL;
COMMENT ON TABLE gig_worker_list_entry IS 'A requester''s favourite or blacklisted worker (REQ-005). One active entry per requester and worker, so a worker cannot be both at once (A-06). History kept through removed_at. {module:M06, delete:never}';
COMMENT ON COLUMN gig_worker_list_entry.removed_at IS 'When taken off the list. NULL: on the list. e.g. 2026-12-01 00:00:00+00';

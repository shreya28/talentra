-- 13 Analytics layer (module M11): a small star schema fed from the operational tables.
-- Prefixes (rule group 8, D-016): an_dim_, an_fact_ for tables, mv_an_ for materialised views.
-- History in dimensions (step 9 "go deeper", REQ-101): an_dim_organisation is a type-2 slowly
-- changing dimension; the other dimensions are type 1 (overwritten) because their history has
-- no reporting value.

CREATE TABLE an_dim_date (
  id bigint GENERATED ALWAYS AS IDENTITY,
  calendar_date date NOT NULL,
  calendar_year smallint NOT NULL,
  calendar_quarter smallint NOT NULL,
  calendar_month smallint NOT NULL,
  iso_week smallint NOT NULL,
  iso_day_of_week smallint NOT NULL,
  is_weekend boolean NOT NULL,
  fiscal_year_label char(7) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_an_dim_date PRIMARY KEY (id),
  CONSTRAINT uq_an_dim_date_calendar_date UNIQUE (calendar_date)
);
COMMENT ON TABLE an_dim_date IS 'Date dimension, one row per day, with the Indian fiscal year (April to March). {module:M11, class:public, delete:hard}';
COMMENT ON COLUMN an_dim_date.fiscal_year_label IS 'Indian fiscal year. e.g. 2026-27';

CREATE TABLE an_dim_organisation (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  display_name varchar(150) NOT NULL,
  organisation_type_code varchar(40) NOT NULL,
  industry_code varchar(60),
  company_size_band_code varchar(40),
  verification_status_code varchar(40) NOT NULL,
  valid_during tstzrange NOT NULL,
  is_current boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_an_dim_organisation PRIMARY KEY (id),
  CONSTRAINT ck_an_dim_organisation_current CHECK (is_current = upper_inf(valid_during)),
  CONSTRAINT ex_an_dim_organisation_no_overlap EXCLUDE USING gist (organisation_id WITH =, valid_during WITH &&)
);
CREATE UNIQUE INDEX uq_an_dim_organisation_current ON an_dim_organisation (organisation_id) WHERE is_current;
COMMENT ON TABLE an_dim_organisation IS 'Organisation dimension, type-2 SCD: a change of name, industry, size band or verification closes the current version and opens a new one, so past facts keep the attributes true at the time. {module:M11, delete:hard}';
COMMENT ON COLUMN an_dim_organisation.organisation_id IS 'Business key: the operational organisation id. e.g. 77';
COMMENT ON COLUMN an_dim_organisation.industry_code IS 'Industry at that time. NULL: not stated. e.g. logistics';
COMMENT ON COLUMN an_dim_organisation.company_size_band_code IS 'Size band at that time. NULL: not stated. e.g. size_201_1000';
COMMENT ON COLUMN an_dim_organisation.valid_during IS 'When this version was true. e.g. [2026-01-01,)';

CREATE TABLE an_dim_job_category (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_category_id bigint NOT NULL,
  category_code varchar(40) NOT NULL,
  category_name varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_an_dim_job_category PRIMARY KEY (id),
  CONSTRAINT uq_an_dim_job_category_job_category_id UNIQUE (job_category_id)
);
COMMENT ON TABLE an_dim_job_category IS 'Job category dimension (type 1). Shared by staffing and gig facts, which is how gig and staffing are reported together (D-009). {module:M11, class:public, delete:hard}';

CREATE TABLE an_dim_city (
  id bigint GENERATED ALWAYS AS IDENTITY,
  city_id bigint NOT NULL,
  city_name varchar(100) NOT NULL,
  state_code varchar(10) NOT NULL,
  country_iso2 char(2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_an_dim_city PRIMARY KEY (id),
  CONSTRAINT uq_an_dim_city_city_id UNIQUE (city_id)
);
COMMENT ON TABLE an_dim_city IS 'Location dimension (type 1). A row with city_id 0 stands for remote work. {module:M11, class:public, delete:hard}';

CREATE TABLE an_fact_application (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_application_id bigint NOT NULL,
  applied_date_id bigint NOT NULL,
  an_dim_organisation_id bigint NOT NULL,
  an_dim_job_category_id bigint NOT NULL,
  an_dim_city_id bigint NOT NULL,
  current_status_code varchar(40) NOT NULL,
  reached_shortlist boolean NOT NULL,
  reached_interview boolean NOT NULL,
  reached_offer boolean NOT NULL,
  is_joined boolean NOT NULL,
  days_to_join integer,
  is_via_consultant boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_an_fact_application PRIMARY KEY (id),
  CONSTRAINT uq_an_fact_application_job_application_id UNIQUE (job_application_id),
  CONSTRAINT fk_an_fact_application_applied_date_id FOREIGN KEY (applied_date_id) REFERENCES an_dim_date (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_an_fact_application_an_dim_organisation_id FOREIGN KEY (an_dim_organisation_id) REFERENCES an_dim_organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_an_fact_application_an_dim_job_category_id FOREIGN KEY (an_dim_job_category_id) REFERENCES an_dim_job_category (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_an_fact_application_an_dim_city_id FOREIGN KEY (an_dim_city_id) REFERENCES an_dim_city (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_an_fact_application_funnel CHECK ((NOT reached_interview OR reached_shortlist) AND (NOT reached_offer OR reached_interview) AND (NOT is_joined OR reached_offer)),
  CONSTRAINT ck_an_fact_application_days_to_join CHECK ((days_to_join IS NULL) = (NOT is_joined) AND (days_to_join IS NULL OR days_to_join >= 0))
);
CREATE INDEX idx_an_fact_application_applied_date_id ON an_fact_application (applied_date_id);
CREATE INDEX idx_an_fact_application_an_dim_organisation_id ON an_fact_application (an_dim_organisation_id);
COMMENT ON TABLE an_fact_application IS 'Accumulating-snapshot fact: one row per application, updated as it moves through the funnel. No personal data: candidates are not a dimension. {module:M11, delete:hard}';
COMMENT ON COLUMN an_fact_application.an_dim_organisation_id IS 'Organisation version current on the applied date (SCD2 lookup). e.g. 412';
COMMENT ON COLUMN an_fact_application.days_to_join IS 'Days from application to joining. NULL exactly when not joined. e.g. 41';

CREATE TABLE an_refresh_log (
  id bigint GENERATED ALWAYS AS IDENTITY,
  object_name varchar(63) NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  rows_affected bigint,
  watermark timestamptz,
  is_success boolean,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_an_refresh_log PRIMARY KEY (id),
  CONSTRAINT ck_an_refresh_log_finished CHECK ((finished_at IS NULL) = (is_success IS NULL))
);
CREATE INDEX idx_an_refresh_log_object_name ON an_refresh_log (object_name, started_at DESC);
COMMENT ON TABLE an_refresh_log IS 'One row per analytics refresh run; proves mart freshness (NFR-22). {module:M11, delete:hard, retain:1y}';
COMMENT ON COLUMN an_refresh_log.finished_at IS 'End time. NULL: still running or crashed. e.g. 2026-12-15 01:04:10+00';
COMMENT ON COLUMN an_refresh_log.rows_affected IS 'Rows inserted or updated. NULL: run not finished. e.g. 18234';
COMMENT ON COLUMN an_refresh_log.watermark IS 'Source change time processed up to; the next run starts here. NULL: full rebuild. e.g. 2026-12-15 01:00:00+00';
COMMENT ON COLUMN an_refresh_log.is_success IS 'Outcome. NULL: still running. e.g. true';

-- Refresh: type-1 dimensions overwritten, type-2 organisation versions closed and opened,
-- facts upserted for applications changed since the last watermark, then the marts refreshed.
CREATE PROCEDURE an_refresh() LANGUAGE plpgsql AS $$
DECLARE v_log bigint; v_since timestamptz; v_now timestamptz := now(); v_rows bigint := 0; n bigint;
BEGIN
  INSERT INTO an_refresh_log (object_name) VALUES ('an_fact_application') RETURNING id INTO v_log;
  SELECT max(watermark) INTO v_since FROM an_refresh_log WHERE object_name = 'an_fact_application' AND is_success;

  INSERT INTO an_dim_date (calendar_date, calendar_year, calendar_quarter, calendar_month, iso_week, iso_day_of_week, is_weekend, fiscal_year_label)
  SELECT d, extract(year FROM d), extract(quarter FROM d), extract(month FROM d), extract(week FROM d), extract(isodow FROM d),
         extract(isodow FROM d) IN (6, 7),
         CASE WHEN extract(month FROM d) >= 4 THEN to_char(d, 'YYYY') || '-' || to_char(d + interval '1 year', 'YY')
              ELSE to_char(d - interval '1 year', 'YYYY') || '-' || to_char(d, 'YY') END
  FROM generate_series(date '2023-01-01', (v_now + interval '1 year')::date, interval '1 day') AS g(d)
  ON CONFLICT (calendar_date) DO NOTHING;

  INSERT INTO an_dim_job_category (job_category_id, category_code, category_name)
  SELECT c.id, c.code, ui_text(c.label_key_id, 'en') FROM job_category c
  ON CONFLICT (job_category_id) DO UPDATE SET category_code = EXCLUDED.category_code, category_name = EXCLUDED.category_name;

  INSERT INTO an_dim_city (city_id, city_name, state_code, country_iso2)
  SELECT ci.id, ui_text(ci.label_key_id, 'en'), s.code, co.iso2 FROM city ci JOIN state_region s ON s.id = ci.state_region_id JOIN country co ON co.id = s.country_id
  UNION ALL SELECT 0, 'Remote', '-', '--'
  ON CONFLICT (city_id) DO UPDATE SET city_name = EXCLUDED.city_name, state_code = EXCLUDED.state_code;

  -- SCD2: close versions whose tracked attributes changed, then open new current versions.
  CREATE TEMP TABLE tmp_org ON COMMIT DROP AS
  SELECT o.id AS organisation_id, o.display_name, ot.code AS organisation_type_code, i.code AS industry_code,
         sb.code AS company_size_band_code, vs.code AS verification_status_code
  FROM organisation o JOIN organisation_type ot ON ot.id = o.organisation_type_id
  JOIN verification_status vs ON vs.id = o.verification_status_id
  LEFT JOIN industry i ON i.id = o.industry_id LEFT JOIN company_size_band sb ON sb.id = o.company_size_band_id;

  UPDATE an_dim_organisation d SET valid_during = tstzrange(lower(d.valid_during), v_now, '[)'), is_current = false
  FROM tmp_org t
  WHERE d.organisation_id = t.organisation_id AND d.is_current
    AND (d.display_name, d.organisation_type_code, d.industry_code, d.company_size_band_code, d.verification_status_code)
        IS DISTINCT FROM (t.display_name, t.organisation_type_code, t.industry_code, t.company_size_band_code, t.verification_status_code);

  INSERT INTO an_dim_organisation (organisation_id, display_name, organisation_type_code, industry_code, company_size_band_code,
                                   verification_status_code, valid_during, is_current)
  SELECT t.organisation_id, t.display_name, t.organisation_type_code, t.industry_code, t.company_size_band_code, t.verification_status_code,
         tstzrange(CASE WHEN EXISTS (SELECT 1 FROM an_dim_organisation x WHERE x.organisation_id = t.organisation_id) THEN v_now
                        ELSE '-infinity'::timestamptz END, NULL, '[)'), true
  FROM tmp_org t
  WHERE NOT EXISTS (SELECT 1 FROM an_dim_organisation d WHERE d.organisation_id = t.organisation_id AND d.is_current);

  -- Facts: applications created or changed since the watermark.
  INSERT INTO an_fact_application (job_application_id, applied_date_id, an_dim_organisation_id, an_dim_job_category_id, an_dim_city_id,
    current_status_code, reached_shortlist, reached_interview, reached_offer, is_joined, days_to_join, is_via_consultant)
  SELECT a.id, dd.id, dorg.id, dcat.id, dcity.id, st.code,
         h.reached_shortlist, h.reached_interview, h.reached_offer, st.code = 'joined',
         CASE WHEN st.code = 'joined' THEN (a.status_changed_at::date - a.created_at::date) END,
         a.consultant_request_id IS NOT NULL
  FROM job_application a
  JOIN job_requirement r ON r.id = a.job_requirement_id
  JOIN application_status st ON st.id = a.application_status_id
  JOIN an_dim_date dd ON dd.calendar_date = a.created_at::date
  JOIN an_dim_organisation dorg ON dorg.organisation_id = r.organisation_id AND dorg.valid_during @> a.created_at
  JOIN an_dim_job_category dcat ON dcat.job_category_id = r.job_category_id
  JOIN an_dim_city dcity ON dcity.city_id = coalesce(r.city_id, 0)
  CROSS JOIN LATERAL (
    SELECT bool_or(s.code IN ('shortlisted', 'interviewed', 'offered', 'joined')) AS reached_shortlist,
           bool_or(s.code IN ('interviewed', 'offered', 'joined')) AS reached_interview,
           bool_or(s.code IN ('offered', 'joined')) AS reached_offer
    FROM application_status_history ash JOIN application_status s ON s.id = ash.to_status_id
    WHERE ash.job_application_id = a.id) h
  WHERE v_since IS NULL OR a.updated_at >= v_since
  ON CONFLICT (job_application_id) DO UPDATE SET
    current_status_code = EXCLUDED.current_status_code, reached_shortlist = EXCLUDED.reached_shortlist,
    reached_interview = EXCLUDED.reached_interview, reached_offer = EXCLUDED.reached_offer,
    is_joined = EXCLUDED.is_joined, days_to_join = EXCLUDED.days_to_join;
  GET DIAGNOSTICS n = ROW_COUNT; v_rows := v_rows + n;

  REFRESH MATERIALIZED VIEW mv_an_daily_funnel;
  REFRESH MATERIALIZED VIEW mv_an_organisation_dashboard;

  UPDATE an_refresh_log SET finished_at = clock_timestamp(), rows_affected = v_rows, watermark = v_now, is_success = true WHERE id = v_log;
END $$;
COMMENT ON PROCEDURE an_refresh() IS 'Nightly analytics refresh (REQ-101): dimensions, SCD2 organisation versions, incremental facts, marts, refresh log.';

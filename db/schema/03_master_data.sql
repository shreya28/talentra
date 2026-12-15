-- 03 Master data (module M01, Tier 1): places, currencies, skills, qualifications, industries, job roles.
-- Display names are UI text keys, so every master value is multilingual (rule groups 3 and 7).

CREATE TABLE currency (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code char(3) NOT NULL,
  label_key_id bigint NOT NULL,
  minor_unit smallint NOT NULL,
  symbol varchar(5) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_currency PRIMARY KEY (id),
  CONSTRAINT uq_currency_code UNIQUE (code),
  CONSTRAINT fk_currency_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_currency_code CHECK (code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_currency_minor_unit CHECK (minor_unit BETWEEN 0 AND 4)
);
COMMENT ON TABLE currency IS 'ISO 4217 currencies. Every money column is paired with a currency (rule group 3). {module:M01, class:public}';
COMMENT ON COLUMN currency.code IS 'ISO 4217 code. e.g. INR';
COMMENT ON COLUMN currency.minor_unit IS 'Decimal places of the minor unit. e.g. 2 (paise)';
COMMENT ON COLUMN currency.symbol IS 'Display symbol. e.g. ₹';

CREATE TABLE country (
  id bigint GENERATED ALWAYS AS IDENTITY,
  iso2 char(2) NOT NULL,
  iso3 char(3) NOT NULL,
  label_key_id bigint NOT NULL,
  phone_code varchar(4) NOT NULL,
  currency_id bigint NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_country PRIMARY KEY (id),
  CONSTRAINT uq_country_iso2 UNIQUE (iso2),
  CONSTRAINT uq_country_iso3 UNIQUE (iso3),
  CONSTRAINT fk_country_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_country_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_country_iso2 CHECK (iso2 ~ '^[A-Z]{2}$'),
  CONSTRAINT ck_country_iso3 CHECK (iso3 ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_country_phone_code CHECK (phone_code ~ '^[0-9]{1,4}$')
);
COMMENT ON TABLE country IS 'ISO 3166-1 countries. {module:M01, class:public}';
COMMENT ON COLUMN country.iso2 IS 'ISO 3166-1 alpha-2 code. e.g. IN';
COMMENT ON COLUMN country.iso3 IS 'ISO 3166-1 alpha-3 code. e.g. IND';
COMMENT ON COLUMN country.phone_code IS 'International dialling code without +. e.g. 91';
COMMENT ON COLUMN country.currency_id IS 'Default currency of the country. e.g. INR';

CREATE TABLE state_region (
  id bigint GENERATED ALWAYS AS IDENTITY,
  country_id bigint NOT NULL,
  code varchar(10) NOT NULL,
  label_key_id bigint NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_state_region PRIMARY KEY (id),
  CONSTRAINT uq_state_region_country_id_code UNIQUE (country_id, code),
  CONSTRAINT fk_state_region_country_id FOREIGN KEY (country_id) REFERENCES country (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_state_region_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE state_region IS 'States and union territories (ISO 3166-2 subdivisions). {module:M01, class:public}';
COMMENT ON COLUMN state_region.code IS 'ISO 3166-2 subdivision code without the country prefix. e.g. TN';

CREATE TABLE city (
  id bigint GENERATED ALWAYS AS IDENTITY,
  state_region_id bigint NOT NULL,
  label_key_id bigint NOT NULL,
  search_name varchar(100) NOT NULL,
  latitude numeric(8,6),
  longitude numeric(9,6),
  coordinate_source_id bigint,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_city PRIMARY KEY (id),
  CONSTRAINT uq_city_state_region_id_search_name UNIQUE (state_region_id, search_name),
  CONSTRAINT fk_city_state_region_id FOREIGN KEY (state_region_id) REFERENCES state_region (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_city_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_city_coordinate_source_id FOREIGN KEY (coordinate_source_id) REFERENCES coordinate_source (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_city_latitude CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT ck_city_longitude CHECK (longitude BETWEEN -180 AND 180),
  CONSTRAINT ck_city_coordinates_complete CHECK ((latitude IS NULL) = (longitude IS NULL) AND (latitude IS NULL) = (coordinate_source_id IS NULL))
);
CREATE INDEX idx_city_search_name ON city USING gin (search_name gin_trgm_ops);
COMMENT ON TABLE city IS 'Cities and towns used for job, profile and organisation locations. {module:M01, class:public}';
COMMENT ON COLUMN city.search_name IS 'Lower-case English name used for search and de-duplication. e.g. coimbatore';
COMMENT ON COLUMN city.latitude IS 'WGS 84 latitude, 6 decimals (about 0.1 m). NULL: coordinates not yet sourced. e.g. 11.016844';
COMMENT ON COLUMN city.longitude IS 'WGS 84 longitude, 6 decimals. NULL: coordinates not yet sourced. e.g. 76.955833';
COMMENT ON COLUMN city.coordinate_source_id IS 'Where the coordinates came from (rule group 3). NULL exactly when coordinates are NULL. e.g. census_dataset';

CREATE TABLE skill (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(80) NOT NULL,
  label_key_id bigint NOT NULL,
  parent_skill_id bigint,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_skill PRIMARY KEY (id),
  CONSTRAINT uq_skill_code UNIQUE (code),
  CONSTRAINT fk_skill_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_skill_parent_skill_id FOREIGN KEY (parent_skill_id) REFERENCES skill (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_skill_code CHECK (code ~ '^[a-z0-9][a-z0-9_+#.]*$'),
  CONSTRAINT ck_skill_not_own_parent CHECK (parent_skill_id <> id)
);
COMMENT ON TABLE skill IS 'Controlled skill vocabulary, optionally grouped under a parent skill. {module:M01, class:public}';
COMMENT ON COLUMN skill.code IS 'Stable skill code. e.g. postgresql';
COMMENT ON COLUMN skill.parent_skill_id IS 'Broader skill this one belongs to. NULL: top-level skill. e.g. databases';

CREATE TABLE qualification (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  level_rank smallint NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_qualification PRIMARY KEY (id),
  CONSTRAINT uq_qualification_code UNIQUE (code),
  CONSTRAINT fk_qualification_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_qualification_level_rank CHECK (level_rank BETWEEN 1 AND 10)
);
COMMENT ON TABLE qualification IS 'Educational qualifications. {module:M01, class:public}';
COMMENT ON COLUMN qualification.code IS 'Stable qualification code. e.g. btech';
COMMENT ON COLUMN qualification.level_rank IS 'Ordinal level for filtering, 1 = secondary school, 8 = doctorate. e.g. 5';

CREATE TABLE industry (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_industry PRIMARY KEY (id),
  CONSTRAINT uq_industry_code UNIQUE (code),
  CONSTRAINT fk_industry_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE industry IS 'Industry classification of organisations and experience. {module:M01, class:public}';
COMMENT ON COLUMN industry.code IS 'Stable industry code. e.g. information_technology';

CREATE TABLE job_role (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(80) NOT NULL,
  label_key_id bigint NOT NULL,
  industry_id bigint,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_job_role PRIMARY KEY (id),
  CONSTRAINT uq_job_role_code UNIQUE (code),
  CONSTRAINT fk_job_role_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_job_role_industry_id FOREIGN KEY (industry_id) REFERENCES industry (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE job_role IS 'Standard job roles used on requirements and experience. {module:M01, class:public}';
COMMENT ON COLUMN job_role.code IS 'Stable role code. e.g. backend_developer';
COMMENT ON COLUMN job_role.industry_id IS 'Industry the role mainly belongs to. NULL: cross-industry role such as accountant. e.g. information_technology';

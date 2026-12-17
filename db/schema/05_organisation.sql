-- 05 Organisations, accounts and blocking (module M05, Tier 1; user_block is M04).

CREATE TABLE organisation (
  id bigint GENERATED ALWAYS AS IDENTITY,
  public_ref uuid NOT NULL DEFAULT gen_random_uuid(),
  legal_name varchar(200) NOT NULL,
  display_name varchar(150) NOT NULL,
  organisation_type_id bigint NOT NULL,
  parent_organisation_id bigint,
  industry_id bigint,
  company_size_band_id bigint,
  website_url varchar(300),
  verification_status_id bigint NOT NULL,
  verified_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_organisation PRIMARY KEY (id),
  CONSTRAINT uq_organisation_public_ref UNIQUE (public_ref),
  CONSTRAINT fk_organisation_organisation_type_id FOREIGN KEY (organisation_type_id) REFERENCES organisation_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_organisation_parent_organisation_id FOREIGN KEY (parent_organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_organisation_industry_id FOREIGN KEY (industry_id) REFERENCES industry (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_organisation_company_size_band_id FOREIGN KEY (company_size_band_id) REFERENCES company_size_band (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_organisation_verification_status_id FOREIGN KEY (verification_status_id) REFERENCES verification_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_organisation_not_own_parent CHECK (parent_organisation_id <> id),
  CONSTRAINT ck_organisation_website_url CHECK (website_url ~ '^https?://'),
  CONSTRAINT ck_organisation_names CHECK (length(btrim(legal_name)) > 0 AND length(btrim(display_name)) > 0)
);
CREATE INDEX idx_organisation_display_name ON organisation USING gin (display_name gin_trgm_ops);
CREATE INDEX idx_organisation_parent_organisation_id ON organisation (parent_organisation_id) WHERE parent_organisation_id IS NOT NULL;
COMMENT ON TABLE organisation IS 'Employer, staffing agency, consultancy, educational institution or the platform operator. Organisations nest through parent_organisation_id (hierarchy, REQ-051). Soft-deleted. {module:M05, delete:soft}';
COMMENT ON COLUMN organisation.legal_name IS 'Registered legal name. e.g. Northwind Logistics Private Limited';
COMMENT ON COLUMN organisation.display_name IS 'Name shown to candidates. e.g. Northwind Logistics';
COMMENT ON COLUMN organisation.parent_organisation_id IS 'Parent in a group of companies. NULL: top of its hierarchy. e.g. 12';
COMMENT ON COLUMN organisation.industry_id IS 'Main industry. NULL: not stated (institutions, platform operator). e.g. logistics';
COMMENT ON COLUMN organisation.company_size_band_id IS 'Head-count band. NULL: not stated. e.g. size_201_1000';
COMMENT ON COLUMN organisation.website_url IS 'Public website. NULL: none given. e.g. https://northwind.example.in';
COMMENT ON COLUMN organisation.verified_at IS 'When verification last succeeded. NULL: never verified. e.g. 2026-11-02 10:00:00+00';
COMMENT ON COLUMN organisation.deleted_at IS 'Soft-delete time. NULL: live. e.g. 2026-12-01 00:00:00+00';

-- audit_event was created before organisation existed
ALTER TABLE audit_event ADD CONSTRAINT fk_audit_event_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE TABLE organisation_location (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  city_id bigint NOT NULL,
  address_line varchar(300) NOT NULL,
  postal_code varchar(10) NOT NULL,
  is_headquarters boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_organisation_location PRIMARY KEY (id),
  CONSTRAINT fk_organisation_location_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_organisation_location_city_id FOREIGN KEY (city_id) REFERENCES city (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_organisation_location_postal_code CHECK (postal_code ~ '^[0-9A-Z -]{3,10}$')
);
CREATE UNIQUE INDEX uq_organisation_location_headquarters ON organisation_location (organisation_id) WHERE is_headquarters;
COMMENT ON TABLE organisation_location IS 'Offices of an organisation; at most one headquarters. {module:M05, delete:hard}';
COMMENT ON COLUMN organisation_location.address_line IS 'Street address of a business office (not a person). e.g. 4th Floor, 12 Avinashi Road';
COMMENT ON COLUMN organisation_location.postal_code IS 'Postal code (PIN in India). e.g. 641018';

CREATE TABLE organisation_identifier (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  identifier_type_id bigint NOT NULL,
  value_token char(64) NOT NULL,
  value_last4 char(4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_organisation_identifier PRIMARY KEY (id),
  CONSTRAINT uq_organisation_identifier_identifier_type_id_value_token UNIQUE (identifier_type_id, value_token),
  CONSTRAINT uq_organisation_identifier_organisation_id_identifier_type_id UNIQUE (organisation_id, identifier_type_id),
  CONSTRAINT fk_organisation_identifier_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_organisation_identifier_identifier_type_id FOREIGN KEY (identifier_type_id) REFERENCES identifier_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_organisation_identifier_value_token CHECK (value_token ~ '^[0-9a-f]{64}$')
);
COMMENT ON TABLE organisation_identifier IS 'Tax and registration identifiers (GSTIN, PAN, CIN). The raw value is never stored (REQ-092): a keyed hash token detects re-use, and the last four characters are kept for display. {module:M05, delete:hard}';
COMMENT ON COLUMN organisation_identifier.value_token IS 'HMAC-SHA-256 hex of the normalised identifier, key held outside the database. e.g. 5e884898... {class:sensitive, mask:none_hashed, retain:organisation_life}';
COMMENT ON COLUMN organisation_identifier.value_last4 IS 'Last four characters, for display. e.g. 1Z5K {class:confidential, mask:partial, retain:organisation_life}';

CREATE TABLE verification_check (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  organisation_identifier_id bigint NOT NULL,
  idempotency_key varchar(80) NOT NULL,
  provider_reference varchar(120),
  is_match boolean,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_verification_check PRIMARY KEY (id),
  CONSTRAINT uq_verification_check_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT fk_verification_check_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_verification_check_organisation_identifier_id FOREIGN KEY (organisation_identifier_id) REFERENCES organisation_identifier (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT ck_verification_check_result CHECK ((checked_at IS NULL) = (is_match IS NULL))
);
COMMENT ON TABLE verification_check IS 'One call to the identity or tax verification service (boundary, WF-03). Retries reuse the idempotency key. {module:M05, delete:hard}';
COMMENT ON COLUMN verification_check.idempotency_key IS 'Key sent to the provider so a retry is not processed twice. e.g. ver-77-gstin-1';
COMMENT ON COLUMN verification_check.provider_reference IS 'Provider''s reference for the check. NULL: no answer yet. e.g. VRF-889201';
COMMENT ON COLUMN verification_check.is_match IS 'Whether the provider confirmed the identifier. NULL: no answer yet. e.g. true';
COMMENT ON COLUMN verification_check.checked_at IS 'When the provider answered. NULL exactly when is_match is NULL. e.g. 2026-11-02 09:58:00+00';

CREATE TABLE organisation_member (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  user_account_id bigint NOT NULL,
  org_member_role_id bigint NOT NULL,
  valid_during tstzrange NOT NULL DEFAULT tstzrange(now(), NULL, '[)'),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_organisation_member PRIMARY KEY (id),
  CONSTRAINT fk_organisation_member_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_organisation_member_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_organisation_member_org_member_role_id FOREIGN KEY (org_member_role_id) REFERENCES org_member_role (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_organisation_member_valid_during CHECK (NOT isempty(valid_during) AND lower(valid_during) IS NOT NULL),
  CONSTRAINT ex_organisation_member_no_overlap EXCLUDE USING gist (organisation_id WITH =, user_account_id WITH =, org_member_role_id WITH =, valid_during WITH &&)
);
CREATE INDEX idx_organisation_member_user_account_id ON organisation_member USING gist (user_account_id, valid_during);
COMMENT ON TABLE organisation_member IS 'Effective-dated membership of a person in an organisation with a role (B34). Recruiter mapping is a membership with role recruiter; the same person cannot hold the same role twice in overlapping periods. Ended by closing valid_during, never deleted. {module:M05, delete:never}';
COMMENT ON COLUMN organisation_member.valid_during IS 'Half-open period the membership is effective; an open upper bound means current. e.g. [2026-01-01,)';

CREATE TABLE customer_account (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint,
  owner_user_account_id bigint,
  account_status_id bigint NOT NULL,
  billing_email varchar(254) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_customer_account PRIMARY KEY (id),
  CONSTRAINT uq_customer_account_organisation_id UNIQUE (organisation_id),
  CONSTRAINT uq_customer_account_owner_user_account_id UNIQUE (owner_user_account_id),
  CONSTRAINT fk_customer_account_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_customer_account_owner_user_account_id FOREIGN KEY (owner_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_customer_account_account_status_id FOREIGN KEY (account_status_id) REFERENCES account_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_customer_account_one_owner CHECK ((organisation_id IS NULL) <> (owner_user_account_id IS NULL)),
  CONSTRAINT ck_customer_account_billing_email CHECK (billing_email = lower(billing_email) AND billing_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
COMMENT ON TABLE customer_account IS 'The paying account: an organisation, or an individual such as a freelance consultant. Wallet, subscriptions and licences belong to it. Account administrators are organisation members with role account_admin. {module:M05, delete:never}';
COMMENT ON COLUMN customer_account.organisation_id IS 'Organisation that pays. NULL when an individual pays. e.g. 77';
COMMENT ON COLUMN customer_account.owner_user_account_id IS 'Individual who pays. NULL when an organisation pays. e.g. 2051';
COMMENT ON COLUMN customer_account.billing_email IS 'Where invoices are sent. e.g. accounts@northwind.example.in {class:personal, mask:email, retain:8y}';

CREATE TABLE user_block (
  id bigint GENERATED ALWAYS AS IDENTITY,
  blocker_user_account_id bigint NOT NULL,
  blocked_user_account_id bigint,
  blocked_organisation_id bigint,
  valid_during tstzrange NOT NULL DEFAULT tstzrange(now(), NULL, '[)'),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_user_block PRIMARY KEY (id),
  CONSTRAINT fk_user_block_blocker_user_account_id FOREIGN KEY (blocker_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_user_block_blocked_user_account_id FOREIGN KEY (blocked_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_user_block_blocked_organisation_id FOREIGN KEY (blocked_organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_user_block_one_target CHECK ((blocked_user_account_id IS NULL) <> (blocked_organisation_id IS NULL)),
  CONSTRAINT ck_user_block_not_self CHECK (blocked_user_account_id <> blocker_user_account_id),
  CONSTRAINT ex_user_block_user_no_overlap EXCLUDE USING gist (blocker_user_account_id WITH =, blocked_user_account_id WITH =, valid_during WITH &&) WHERE (blocked_user_account_id IS NOT NULL),
  CONSTRAINT ex_user_block_organisation_no_overlap EXCLUDE USING gist (blocker_user_account_id WITH =, blocked_organisation_id WITH =, valid_during WITH &&) WHERE (blocked_organisation_id IS NOT NULL)
);
CREATE INDEX idx_user_block_blocked_user_account_id ON user_block (blocked_user_account_id, blocker_user_account_id) WHERE blocked_user_account_id IS NOT NULL AND upper_inf(valid_during);
CREATE INDEX idx_user_block_blocked_organisation_id ON user_block (blocked_organisation_id, blocker_user_account_id) WHERE blocked_organisation_id IS NOT NULL AND upper_inf(valid_during);
COMMENT ON TABLE user_block IS 'A user blocking a person or a whole organisation (REQ-033, WF-12). Enforced by row-level security on candidate data. Unblocking closes valid_during; history is kept. {module:M04, delete:never}';
COMMENT ON COLUMN user_block.blocked_user_account_id IS 'Person blocked. NULL when an organisation is blocked. e.g. 3310';
COMMENT ON COLUMN user_block.blocked_organisation_id IS 'Organisation blocked (all its members). NULL when a person is blocked. e.g. 77';
COMMENT ON COLUMN user_block.valid_during IS 'Half-open period the block applies; open upper bound means active. e.g. [2026-12-01,)';

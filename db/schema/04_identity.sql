-- 04 Identity, access and audit (module M04, Tier 1): accounts, credentials, roles, consent,
-- login history, audit trail, error log, erasure, platform settings.

CREATE TABLE user_account (
  id bigint GENERATED ALWAYS AS IDENTITY,
  public_ref uuid NOT NULL DEFAULT gen_random_uuid(),
  email varchar(254),
  phone_e164 varchar(16),
  phone_country_id bigint,
  display_name varchar(150) NOT NULL,
  account_status_id bigint NOT NULL,
  registration_channel_id bigint NOT NULL,
  preferred_language_id bigint NOT NULL,
  is_service_account boolean NOT NULL DEFAULT false,
  last_active_at timestamptz NOT NULL DEFAULT now(),
  anonymised_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_user_account PRIMARY KEY (id),
  CONSTRAINT uq_user_account_public_ref UNIQUE (public_ref),
  CONSTRAINT uq_user_account_email UNIQUE (email),
  CONSTRAINT uq_user_account_phone_e164 UNIQUE (phone_e164),
  CONSTRAINT fk_user_account_phone_country_id FOREIGN KEY (phone_country_id) REFERENCES country (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_user_account_account_status_id FOREIGN KEY (account_status_id) REFERENCES account_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_user_account_registration_channel_id FOREIGN KEY (registration_channel_id) REFERENCES registration_channel (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_user_account_preferred_language_id FOREIGN KEY (preferred_language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_user_account_email CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT ck_user_account_phone_e164 CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT ck_user_account_phone_country CHECK ((phone_e164 IS NULL) = (phone_country_id IS NULL)),
  CONSTRAINT ck_user_account_contact CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL OR anonymised_at IS NOT NULL OR is_service_account),
  CONSTRAINT ck_user_account_display_name CHECK (length(btrim(display_name)) > 0)
);
CREATE INDEX idx_user_account_last_active_at ON user_account (last_active_at) WHERE deleted_at IS NULL AND NOT is_service_account;
COMMENT ON TABLE user_account IS 'One login identity. A person may hold a candidate profile, a gig worker profile, organisation memberships or several of these (D-010). Soft-deleted; personal columns are anonymised on erasure. {module:M04, delete:soft}';
COMMENT ON COLUMN user_account.public_ref IS 'Opaque reference safe to show in URLs; the bigint id is never exposed (D-014). e.g. 3f2b8c1e-...';
COMMENT ON COLUMN user_account.email IS 'Login and contact email, lower case, RFC 5321 length. NULL: phone-only account or anonymised. e.g. priya.k@example.in {class:personal, mask:email, retain:account_life}';
COMMENT ON COLUMN user_account.phone_e164 IS 'Mobile number in E.164. NULL: email-only account or anonymised. e.g. +919876543210 {class:personal, mask:phone, retain:account_life}';
COMMENT ON COLUMN user_account.phone_country_id IS 'Country of the phone number (rule group 3 pairs phone with country). NULL exactly when phone_e164 is NULL. e.g. IN';
COMMENT ON COLUMN user_account.display_name IS 'Name shown in the product. Replaced by "Deleted user" on erasure. e.g. Priya K {class:personal, mask:name, retain:account_life}';
COMMENT ON COLUMN user_account.is_service_account IS 'True for non-human actors such as the scheduler and integrations (ACT-12, ACT-13). e.g. false';
COMMENT ON COLUMN user_account.last_active_at IS 'Last sign-in or meaningful action; drives the 3-year inactivity retention rule (A-15). e.g. 2026-11-30 09:12:00+00';
COMMENT ON COLUMN user_account.anonymised_at IS 'When personal columns were erased. NULL: not erased. e.g. 2026-12-01 00:00:00+00';
COMMENT ON COLUMN user_account.deleted_at IS 'Soft-delete time (rule group 4). NULL: live. e.g. 2026-12-01 00:00:00+00';

CREATE TABLE credential (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  login_identifier varchar(254) NOT NULL,
  password_hash varchar(255) NOT NULL,
  failed_attempt_count smallint NOT NULL DEFAULT 0,
  locked_until timestamptz,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_credential PRIMARY KEY (id),
  CONSTRAINT uq_credential_login_identifier UNIQUE (login_identifier),
  CONSTRAINT uq_credential_user_account_id_login_identifier UNIQUE (user_account_id, login_identifier),
  CONSTRAINT fk_credential_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT ck_credential_password_hash CHECK (password_hash LIKE '$argon2id$%'),
  CONSTRAINT ck_credential_login_identifier CHECK (login_identifier = lower(login_identifier)),
  CONSTRAINT ck_credential_failed_attempt_count CHECK (failed_attempt_count BETWEEN 0 AND 100)
);
COMMENT ON TABLE credential IS 'Password login for a login identifier (email or phone). Unique per user and identifier (B59). Hard-deleted with the account. {module:M04, delete:hard}';
COMMENT ON COLUMN credential.login_identifier IS 'Normalised email or E.164 phone used to sign in. e.g. priya.k@example.in {class:personal, mask:email, retain:account_life}';
COMMENT ON COLUMN credential.password_hash IS 'Argon2id hash in PHC string format; never the password (NFR-14). e.g. $argon2id$v=19$m=65536,t=3,p=4$... {class:sensitive, mask:full, retain:account_life}';
COMMENT ON COLUMN credential.failed_attempt_count IS 'Consecutive failed attempts; 5 locks the credential for 15 minutes (WF-01). e.g. 0';
COMMENT ON COLUMN credential.locked_until IS 'Lock end time. NULL: not locked. e.g. 2026-12-15 10:15:00+00';

CREATE TABLE user_role (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  platform_role_id bigint NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_user_role PRIMARY KEY (id),
  CONSTRAINT fk_user_role_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_user_role_platform_role_id FOREIGN KEY (platform_role_id) REFERENCES platform_role (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_user_role_revoked_at CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);
CREATE UNIQUE INDEX uq_user_role_user_account_id_platform_role_id ON user_role (user_account_id, platform_role_id) WHERE revoked_at IS NULL;
COMMENT ON TABLE user_role IS 'Platform roles a user holds; history kept through revoked_at. One active grant per role. {module:M04, delete:hard}';
COMMENT ON COLUMN user_role.revoked_at IS 'When the role was taken away. NULL: active. e.g. 2026-10-01 00:00:00+00';

CREATE TABLE consent_record (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  consent_purpose_id bigint NOT NULL,
  is_granted boolean NOT NULL,
  policy_version varchar(20) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_consent_record PRIMARY KEY (id),
  CONSTRAINT fk_consent_record_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_consent_record_consent_purpose_id FOREIGN KEY (consent_purpose_id) REFERENCES consent_purpose (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_consent_record_user_account_id ON consent_record (user_account_id, consent_purpose_id, created_at DESC);
COMMENT ON TABLE consent_record IS 'Append-only log of consent given or withdrawn per purpose (DPDP Act 2023). The latest row per purpose is current (view v_current_consent). Kept after erasure as proof. {module:M04, delete:never, append_only:true}';
COMMENT ON COLUMN consent_record.is_granted IS 'True when consent is given, false when withdrawn. e.g. true';
COMMENT ON COLUMN consent_record.policy_version IS 'Version of the privacy notice shown. e.g. 2026.2';

CREATE TABLE login_attempt (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint,
  login_identifier_hash char(64) NOT NULL,
  is_success boolean NOT NULL,
  login_failure_reason_id bigint,
  device_fingerprint_hash char(64),
  ip_hash char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_login_attempt PRIMARY KEY (id),
  CONSTRAINT fk_login_attempt_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_login_attempt_login_failure_reason_id FOREIGN KEY (login_failure_reason_id) REFERENCES login_failure_reason (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_login_attempt_reason CHECK (is_success = (login_failure_reason_id IS NULL)),
  CONSTRAINT ck_login_attempt_hashes CHECK (login_identifier_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_login_attempt_user_account_id ON login_attempt (user_account_id, created_at DESC);
COMMENT ON TABLE login_attempt IS 'Append-only login history (REQ-048). Identifiers and IP addresses are stored only as SHA-256 hashes. {module:M04, delete:never, append_only:true, retain:2y}';
COMMENT ON COLUMN login_attempt.user_account_id IS 'Account the identifier belongs to. NULL: the identifier matched no account. e.g. 1042';
COMMENT ON COLUMN login_attempt.login_identifier_hash IS 'SHA-256 hex of the normalised identifier tried. e.g. 9f86d081... {class:personal, mask:none_hashed, retain:2y}';
COMMENT ON COLUMN login_attempt.login_failure_reason_id IS 'Why it failed. NULL exactly when the attempt succeeded. e.g. bad_password';
COMMENT ON COLUMN login_attempt.device_fingerprint_hash IS 'SHA-256 hex of the device fingerprint. NULL: client sent none. e.g. 2c26b46b... {class:personal, mask:none_hashed, retain:2y}';
COMMENT ON COLUMN login_attempt.ip_hash IS 'Salted SHA-256 hex of the source IP. NULL: not available (internal call). e.g. fcde2b2e... {class:personal, mask:none_hashed, retain:2y}';

CREATE TABLE audit_event (
  id bigint GENERATED ALWAYS AS IDENTITY,
  actor_user_account_id bigint NOT NULL,
  audit_action_id bigint NOT NULL,
  organisation_id bigint,
  entity_table varchar(63) NOT NULL,
  entity_id bigint,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_audit_event PRIMARY KEY (id, created_at),
  CONSTRAINT fk_audit_event_actor_user_account_id FOREIGN KEY (actor_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_audit_event_audit_action_id FOREIGN KEY (audit_action_id) REFERENCES audit_action (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_audit_event_entity_table CHECK (entity_table ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT ck_audit_event_detail CHECK (jsonb_typeof(detail) = 'object')
) PARTITION BY RANGE (created_at);
CREATE INDEX idx_audit_event_actor_user_account_id ON audit_event (actor_user_account_id, created_at DESC);
CREATE INDEX idx_audit_event_entity_table_entity_id ON audit_event (entity_table, entity_id);
CREATE INDEX idx_audit_event_organisation_id ON audit_event (organisation_id, created_at DESC) WHERE organisation_id IS NOT NULL;
COMMENT ON TABLE audit_event IS 'Append-only trail of sensitive actions (REQ-035, rule group 4). Monthly range partitions; the primary key includes created_at because PostgreSQL requires the partition key in it (rule-group-2 deviation, see compliance table). No application role may update or delete. {module:M04, delete:never, append_only:true, retain:7y}';
COMMENT ON COLUMN audit_event.actor_user_account_id IS 'Who acted; scheduled jobs and integrations act as service accounts, so never NULL. e.g. 1042';
COMMENT ON COLUMN audit_event.organisation_id IS 'Organisation the action belongs to, so account admins can read their own events. NULL: platform-level action. e.g. 77';
COMMENT ON COLUMN audit_event.entity_table IS 'Table of the affected record. e.g. candidate_profile';
COMMENT ON COLUMN audit_event.entity_id IS 'Id of the affected record. NULL: action not about one record (for example a failed login for an unknown identifier). e.g. 50321';
COMMENT ON COLUMN audit_event.detail IS 'Structured context without personal data (ids and codes only). e.g. {"from":"applied","to":"shortlisted"}';
COMMENT ON COLUMN audit_event.ip_hash IS 'Salted SHA-256 of the source IP. NULL: internal action. e.g. fcde2b2e... {class:personal, mask:none_hashed, retain:7y}';

CREATE TABLE system_error_log (
  id bigint GENERATED ALWAYS AS IDENTITY,
  source_component varchar(60) NOT NULL,
  error_code varchar(60) NOT NULL,
  message varchar(2000) NOT NULL,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_system_error_log PRIMARY KEY (id),
  CONSTRAINT ck_system_error_log_context CHECK (jsonb_typeof(context) = 'object')
);
CREATE INDEX idx_system_error_log_created_at ON system_error_log (created_at DESC);
COMMENT ON TABLE system_error_log IS 'System errors for operations (REQ-043). Messages must not contain personal data. Hard-deleted after 90 days. {module:M04, delete:hard, retain:90d}';
COMMENT ON COLUMN system_error_log.source_component IS 'Component that raised the error. e.g. payment_callback';
COMMENT ON COLUMN system_error_log.error_code IS 'Stable error code. e.g. gateway_timeout';
COMMENT ON COLUMN system_error_log.message IS 'Error text with personal data removed. e.g. Gateway did not answer within 30 s';

CREATE TABLE erasure_request (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  erasure_trigger_id bigint NOT NULL,
  erasure_status_id bigint NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  hold_reason varchar(500),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_erasure_request PRIMARY KEY (id),
  CONSTRAINT fk_erasure_request_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_erasure_request_erasure_trigger_id FOREIGN KEY (erasure_trigger_id) REFERENCES erasure_trigger (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_erasure_request_erasure_status_id FOREIGN KEY (erasure_status_id) REFERENCES erasure_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_erasure_request_due_at CHECK (due_at <= requested_at + interval '30 days' AND due_at >= requested_at),
  CONSTRAINT ck_erasure_request_completed_at CHECK (completed_at IS NULL OR completed_at >= requested_at)
);
CREATE INDEX idx_erasure_request_erasure_status_id ON erasure_request (erasure_status_id, due_at);
COMMENT ON TABLE erasure_request IS 'Request to erase a person''s data, by the person, by inactivity or by legal order (WF-14, NFR-15). Kept as proof of erasure. {module:M04, delete:never}';
COMMENT ON COLUMN erasure_request.due_at IS 'Deadline, at most 30 days after the request (NFR-15). e.g. 2027-01-14 00:00:00+00';
COMMENT ON COLUMN erasure_request.hold_reason IS 'Why erasure is paused (open dispute, legal hold). NULL: not on hold. e.g. Open payment dispute';
COMMENT ON COLUMN erasure_request.completed_at IS 'When erasure finished. NULL: not finished. e.g. 2026-12-20 02:00:00+00';

CREATE TABLE platform_setting (
  id bigint GENERATED ALWAYS AS IDENTITY,
  setting_key varchar(80) NOT NULL,
  value_integer bigint,
  value_text varchar(500),
  description varchar(500) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_platform_setting PRIMARY KEY (id),
  CONSTRAINT uq_platform_setting_setting_key UNIQUE (setting_key),
  CONSTRAINT ck_platform_setting_one_value CHECK ((value_integer IS NULL) <> (value_text IS NULL))
);
COMMENT ON TABLE platform_setting IS 'Platform-wide parameters read by database rules, such as the default device limit for users without a licence. {module:M04, delete:hard}';
COMMENT ON COLUMN platform_setting.setting_key IS 'Setting name. e.g. default_max_devices_per_user';
COMMENT ON COLUMN platform_setting.value_integer IS 'Numeric value. NULL when the setting is text. e.g. 3';
COMMENT ON COLUMN platform_setting.value_text IS 'Text value. NULL when the setting is numeric. e.g. en';

CREATE TABLE feature_flag (
  id bigint GENERATED ALWAYS AS IDENTITY,
  flag_key varchar(80) NOT NULL,
  is_enabled boolean NOT NULL DEFAULT false,
  rollout_percent smallint NOT NULL DEFAULT 0,
  description varchar(500) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_feature_flag PRIMARY KEY (id),
  CONSTRAINT uq_feature_flag_flag_key UNIQUE (flag_key),
  CONSTRAINT ck_feature_flag_rollout_percent CHECK (rollout_percent BETWEEN 0 AND 100)
);
COMMENT ON TABLE feature_flag IS 'Optional Tier 3 module: feature switches with a percentage rollout (D-013). {module:M11, tier:3, delete:hard}';
COMMENT ON COLUMN feature_flag.rollout_percent IS 'Share of users who see the feature when enabled. e.g. 25';

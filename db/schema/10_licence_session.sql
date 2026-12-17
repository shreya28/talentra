-- 10 Plans, subscriptions, licences, seats, devices and sessions (modules M07 and M09, rule group 9).

CREATE TABLE plan (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  billing_period_id bigint NOT NULL,
  price_amount numeric(12,2) NOT NULL,
  currency_id bigint NOT NULL,
  max_users integer NOT NULL,
  max_devices_per_user integer NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_plan PRIMARY KEY (id),
  CONSTRAINT uq_plan_code UNIQUE (code),
  CONSTRAINT fk_plan_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_plan_billing_period_id FOREIGN KEY (billing_period_id) REFERENCES billing_period (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_plan_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_plan_price_amount CHECK (price_amount >= 0),
  CONSTRAINT ck_plan_limits CHECK (max_users > 0 AND max_devices_per_user > 0)
);
COMMENT ON TABLE plan IS 'A subscription plan: price per period and the default licence limits. Prices are configuration, not code. {module:M09, class:internal, delete:never}';
COMMENT ON COLUMN plan.code IS 'Plan code. e.g. recruiter_team_annual';
COMMENT ON COLUMN plan.price_amount IS 'Price per billing period, before tax. e.g. 120000.00';
COMMENT ON COLUMN plan.max_users IS 'Default seats on a licence of this plan. e.g. 10';
COMMENT ON COLUMN plan.max_devices_per_user IS 'Default device limit per user on a licence of this plan. e.g. 2';

CREATE TABLE plan_entitlement (
  id bigint GENERATED ALWAYS AS IDENTITY,
  plan_id bigint NOT NULL,
  entitlement_type_id bigint NOT NULL,
  quantity_per_period integer NOT NULL,
  extra_credit_cost integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_plan_entitlement PRIMARY KEY (id),
  CONSTRAINT uq_plan_entitlement_plan_id_entitlement_type_id UNIQUE (plan_id, entitlement_type_id),
  CONSTRAINT fk_plan_entitlement_plan_id FOREIGN KEY (plan_id) REFERENCES plan (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_plan_entitlement_entitlement_type_id FOREIGN KEY (entitlement_type_id) REFERENCES entitlement_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_plan_entitlement_quantities CHECK (quantity_per_period >= 0 AND extra_credit_cost >= 0)
);
COMMENT ON TABLE plan_entitlement IS 'What a plan includes each period, and the credit price of each extra use beyond it (A-10). {module:M09, delete:hard}';
COMMENT ON COLUMN plan_entitlement.quantity_per_period IS 'Uses included per period. e.g. 200 profile downloads';
COMMENT ON COLUMN plan_entitlement.extra_credit_cost IS 'Credits charged per use beyond the included quantity. e.g. 2';

CREATE TABLE subscription (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_account_id bigint NOT NULL,
  plan_id bigint NOT NULL,
  subscription_status_id bigint NOT NULL,
  is_auto_renew boolean NOT NULL DEFAULT true,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_subscription PRIMARY KEY (id),
  CONSTRAINT fk_subscription_customer_account_id FOREIGN KEY (customer_account_id) REFERENCES customer_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_subscription_plan_id FOREIGN KEY (plan_id) REFERENCES plan (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_subscription_subscription_status_id FOREIGN KEY (subscription_status_id) REFERENCES subscription_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_subscription_customer_account_id ON subscription (customer_account_id);
COMMENT ON TABLE subscription IS 'An account''s subscription to a plan (REQ-049). Its billed periods are rows in subscription_period. {module:M09, delete:never}';
COMMENT ON COLUMN subscription.cancelled_at IS 'When cancellation was requested; access continues to the period end. NULL: not cancelled. e.g. 2026-11-30 10:00:00+00';

CREATE TABLE licence (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_account_id bigint NOT NULL,
  subscription_id bigint NOT NULL,
  licence_status_id bigint NOT NULL,
  max_users integer NOT NULL,
  max_devices_per_user integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_licence PRIMARY KEY (id),
  CONSTRAINT uq_licence_subscription_id UNIQUE (subscription_id),
  CONSTRAINT fk_licence_customer_account_id FOREIGN KEY (customer_account_id) REFERENCES customer_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_licence_subscription_id FOREIGN KEY (subscription_id) REFERENCES subscription (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_licence_licence_status_id FOREIGN KEY (licence_status_id) REFERENCES licence_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_licence_max_users CHECK (max_users > 0),
  CONSTRAINT ck_licence_max_devices_per_user CHECK (max_devices_per_user > 0)
);
COMMENT ON TABLE licence IS 'The usage rights a subscription grants: seats (max_users) and devices per user (rule group 9, REQ-084). Copied from the plan at purchase and adjustable by a super admin. {module:M07, delete:never}';
COMMENT ON COLUMN licence.max_users IS 'Seats: people who may use the licence at once; positive (rule group 9). e.g. 10';
COMMENT ON COLUMN licence.max_devices_per_user IS 'Active devices allowed per seated user; enforced at login (REQ-085). e.g. 2';

CREATE TABLE subscription_period (
  id bigint GENERATED ALWAYS AS IDENTITY,
  subscription_id bigint NOT NULL,
  licence_id bigint NOT NULL,
  active_during tstzrange NOT NULL,
  amount_charged numeric(12,2) NOT NULL,
  currency_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_subscription_period PRIMARY KEY (id),
  CONSTRAINT fk_subscription_period_subscription_id FOREIGN KEY (subscription_id) REFERENCES subscription (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_subscription_period_licence_id FOREIGN KEY (licence_id) REFERENCES licence (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_subscription_period_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_subscription_period_active_during CHECK (NOT isempty(active_during) AND NOT lower_inf(active_during) AND NOT upper_inf(active_during)),
  CONSTRAINT ck_subscription_period_amount_charged CHECK (amount_charged >= 0),
  CONSTRAINT ex_subscription_period_no_overlap EXCLUDE USING gist (licence_id WITH =, active_during WITH &&)
);
CREATE INDEX idx_subscription_period_subscription_id ON subscription_period (subscription_id);
COMMENT ON TABLE subscription_period IS 'One paid period of a subscription. Periods of the same licence never overlap: exclusion constraint (REQ-088, rule group 10). Renewal adds a row; nothing is updated in place. {module:M09, delete:never}';
COMMENT ON COLUMN subscription_period.active_during IS 'Half-open UTC period. e.g. [2026-01-01, 2027-01-01)';
COMMENT ON COLUMN subscription_period.amount_charged IS 'Price charged for this period, before tax. e.g. 120000.00';

CREATE TABLE licence_seat (
  id bigint GENERATED ALWAYS AS IDENTITY,
  licence_id bigint NOT NULL,
  user_account_id bigint NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_licence_seat PRIMARY KEY (id),
  CONSTRAINT fk_licence_seat_licence_id FOREIGN KEY (licence_id) REFERENCES licence (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_licence_seat_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_licence_seat_released_at CHECK (released_at IS NULL OR released_at >= assigned_at)
);
CREATE UNIQUE INDEX uq_licence_seat_licence_id_user_account_id ON licence_seat (licence_id, user_account_id) WHERE released_at IS NULL;
CREATE UNIQUE INDEX uq_licence_seat_user_account_id ON licence_seat (user_account_id) WHERE released_at IS NULL;
COMMENT ON TABLE licence_seat IS 'A person holding a seat on a licence. Active seats never exceed max_users: checked under a row lock on the licence (trigger BR-020, rule group 2). A person holds one active seat at a time. {module:M07, delete:never}';
COMMENT ON COLUMN licence_seat.released_at IS 'When the seat was freed. NULL: seat in use. e.g. 2026-11-01 00:00:00+00';

CREATE TABLE user_device (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  device_fingerprint_hash char(64) NOT NULL,
  device_platform_id bigint NOT NULL,
  device_label varchar(100),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_user_device PRIMARY KEY (id),
  CONSTRAINT uq_user_device_user_account_id_device_fingerprint_hash UNIQUE (user_account_id, device_fingerprint_hash),
  CONSTRAINT fk_user_device_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_user_device_device_platform_id FOREIGN KEY (device_platform_id) REFERENCES device_platform (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_user_device_device_fingerprint_hash CHECK (device_fingerprint_hash ~ '^[0-9a-f]{64}$')
);
COMMENT ON TABLE user_device IS 'A device a user has signed in from (REQ-048). A revoked device cannot start sessions until re-registered. {module:M07, delete:hard}';
COMMENT ON COLUMN user_device.device_fingerprint_hash IS 'SHA-256 hex of the client device fingerprint. e.g. 2c26b46b... {class:personal, mask:none_hashed, retain:account_life}';
COMMENT ON COLUMN user_device.device_label IS 'Name the user sees. NULL: client sent none. e.g. Chrome on Windows';
COMMENT ON COLUMN user_device.revoked_at IS 'When the user or an admin revoked the device. NULL: active. e.g. 2026-12-10 08:00:00+00';

CREATE TABLE user_session (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  user_device_id bigint NOT NULL,
  licence_id bigint,
  token_hash char(64) NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  session_end_reason_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_user_session PRIMARY KEY (id),
  CONSTRAINT uq_user_session_token_hash UNIQUE (token_hash),
  CONSTRAINT fk_user_session_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_user_session_user_device_id FOREIGN KEY (user_device_id) REFERENCES user_device (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_user_session_licence_id FOREIGN KEY (licence_id) REFERENCES licence (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_user_session_session_end_reason_id FOREIGN KEY (session_end_reason_id) REFERENCES session_end_reason (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_user_session_times CHECK (expires_at > started_at AND last_activity_at >= started_at),
  CONSTRAINT ck_user_session_end CHECK ((ended_at IS NULL) = (session_end_reason_id IS NULL) AND (ended_at IS NULL OR ended_at >= started_at)),
  CONSTRAINT ck_user_session_token_hash CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_user_session_active ON user_session (user_account_id, user_device_id, expires_at) WHERE ended_at IS NULL;
CREATE INDEX idx_user_session_user_device_id ON user_session (user_device_id);   -- revoking a device finds its sessions (D-028)
COMMENT ON TABLE user_session IS 'A signed-in session on one device (rule group 9). A session counts towards the device limit while ended_at is NULL and expires_at is in the future; expired or revoked sessions do not count. Starting a session over the limit is refused and audited (trigger BR-021). {module:M07, delete:hard, retain:1y}';
COMMENT ON COLUMN user_session.licence_id IS 'Licence whose device limit applies. NULL: user has no seat, so the platform default limit applies (platform_setting default_max_devices_per_user). e.g. 31';
COMMENT ON COLUMN user_session.token_hash IS 'SHA-256 hex of the session token; the token itself is never stored. e.g. 6b86b273... {class:sensitive, mask:full, retain:1y}';
COMMENT ON COLUMN user_session.expires_at IS 'Hard expiry; an idle session is also ended after 30 days by the scheduler. e.g. 2026-12-22 09:00:00+00';
COMMENT ON COLUMN user_session.ended_at IS 'When the session ended. NULL: not ended (may still have expired). e.g. 2026-12-15 18:00:00+00';
COMMENT ON COLUMN user_session.session_end_reason_id IS 'Why it ended. NULL exactly when ended_at is NULL. e.g. revoked_by_admin';

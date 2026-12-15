-- 11 Wallet, payments, invoices, refunds and profile downloads (module M09, rule group 10).
-- No card or bank data is stored: the payment gateway holds it (REQ-092).

CREATE TABLE wallet (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_account_id bigint NOT NULL,
  balance_credits bigint NOT NULL DEFAULT 0,
  low_balance_threshold bigint NOT NULL DEFAULT 50,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_wallet PRIMARY KEY (id),
  CONSTRAINT uq_wallet_customer_account_id UNIQUE (customer_account_id),
  CONSTRAINT fk_wallet_customer_account_id FOREIGN KEY (customer_account_id) REFERENCES customer_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_wallet_balance_credits CHECK (balance_credits >= 0),
  CONSTRAINT ck_wallet_low_balance_threshold CHECK (low_balance_threshold >= 0)
);
COMMENT ON TABLE wallet IS 'An account''s credit wallet. balance_credits is derived: it always equals the sum of the wallet''s ledger entries, maintained only by the ledger trigger under a row lock (BR-022, NFR-08). {module:M09, delete:never}';
COMMENT ON COLUMN wallet.balance_credits IS 'Current credits; never negative; equals SUM(wallet_ledger_entry.credits). e.g. 340';
COMMENT ON COLUMN wallet.low_balance_threshold IS 'Balance below which a low-balance notification is sent. e.g. 50';

CREATE TABLE payment_order (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_account_id bigint NOT NULL,
  payment_order_status_id bigint NOT NULL,
  amount numeric(12,2) NOT NULL,
  currency_id bigint NOT NULL,
  credits_to_add bigint NOT NULL,
  gateway_name varchar(40) NOT NULL,
  gateway_order_ref varchar(120),
  idempotency_key varchar(80) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_payment_order PRIMARY KEY (id),
  CONSTRAINT uq_payment_order_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT uq_payment_order_gateway_name_gateway_order_ref UNIQUE (gateway_name, gateway_order_ref),
  CONSTRAINT fk_payment_order_customer_account_id FOREIGN KEY (customer_account_id) REFERENCES customer_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_payment_order_payment_order_status_id FOREIGN KEY (payment_order_status_id) REFERENCES payment_order_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_payment_order_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_payment_order_amount CHECK (amount > 0),
  CONSTRAINT ck_payment_order_credits_to_add CHECK (credits_to_add >= 0),
  CONSTRAINT ck_payment_order_expires_at CHECK (expires_at > created_at)
);
CREATE INDEX idx_payment_order_customer_account_id ON payment_order (customer_account_id, created_at DESC);
COMMENT ON TABLE payment_order IS 'A wallet recharge or subscription payment sent to the gateway (WF-09). Pending orders expire after 30 minutes. {module:M09, delete:never, retain:8y}';
COMMENT ON COLUMN payment_order.amount IS 'Amount to collect, including tax. e.g. 11800.00';
COMMENT ON COLUMN payment_order.credits_to_add IS 'Credits added to the wallet on success; 0 for a subscription payment. e.g. 1000';
COMMENT ON COLUMN payment_order.gateway_name IS 'Payment gateway used. e.g. sample_gateway';
COMMENT ON COLUMN payment_order.gateway_order_ref IS 'Gateway''s order id. NULL: order not yet registered with the gateway. e.g. order_Nf8a71';
COMMENT ON COLUMN payment_order.idempotency_key IS 'Client key so a double click creates one order. e.g. rch-77-20261215-1';

CREATE TABLE payment_event (
  id bigint GENERATED ALWAYS AS IDENTITY,
  payment_order_id bigint NOT NULL,
  gateway_event_id varchar(120) NOT NULL,
  event_type varchar(60) NOT NULL,
  payload_sha256 char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_payment_event PRIMARY KEY (id),
  CONSTRAINT uq_payment_event_gateway_event_id UNIQUE (gateway_event_id),
  CONSTRAINT fk_payment_event_payment_order_id FOREIGN KEY (payment_order_id) REFERENCES payment_order (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_payment_event_payload_sha256 CHECK (payload_sha256 ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_payment_event_payment_order_id ON payment_event (payment_order_id);
COMMENT ON TABLE payment_event IS 'Append-only gateway callbacks. A repeated callback fails the unique gateway_event_id and is ignored (idempotency, WF-09). Only a hash of the payload is kept. {module:M09, delete:never, append_only:true, retain:8y}';
COMMENT ON COLUMN payment_event.gateway_event_id IS 'Gateway''s unique event id. e.g. evt_Nf8b02';
COMMENT ON COLUMN payment_event.event_type IS 'Gateway event name. e.g. payment.captured';
COMMENT ON COLUMN payment_event.payload_sha256 IS 'Hash of the raw callback body, for dispute evidence without storing card data. e.g. 9f86d081...';

CREATE TABLE wallet_ledger_entry (
  id bigint GENERATED ALWAYS AS IDENTITY,
  wallet_id bigint NOT NULL,
  ledger_entry_type_id bigint NOT NULL,
  credits bigint NOT NULL,
  balance_after bigint NOT NULL,
  entitlement_type_id bigint,
  payment_order_id bigint,
  reverses_entry_id bigint,
  note varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_wallet_ledger_entry PRIMARY KEY (id),
  CONSTRAINT uq_wallet_ledger_entry_reverses_entry_id UNIQUE (reverses_entry_id),
  CONSTRAINT fk_wallet_ledger_entry_wallet_id FOREIGN KEY (wallet_id) REFERENCES wallet (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_wallet_ledger_entry_ledger_entry_type_id FOREIGN KEY (ledger_entry_type_id) REFERENCES ledger_entry_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_wallet_ledger_entry_entitlement_type_id FOREIGN KEY (entitlement_type_id) REFERENCES entitlement_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_wallet_ledger_entry_payment_order_id FOREIGN KEY (payment_order_id) REFERENCES payment_order (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_wallet_ledger_entry_reverses_entry_id FOREIGN KEY (reverses_entry_id) REFERENCES wallet_ledger_entry (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_wallet_ledger_entry_credits CHECK (credits <> 0),
  CONSTRAINT ck_wallet_ledger_entry_balance_after CHECK (balance_after >= 0)
);
CREATE INDEX idx_wallet_ledger_entry_wallet_id ON wallet_ledger_entry (wallet_id, created_at DESC);
CREATE UNIQUE INDEX uq_wallet_ledger_entry_recharge_payment_order_id ON wallet_ledger_entry (payment_order_id) WHERE payment_order_id IS NOT NULL AND credits > 0 AND reverses_entry_id IS NULL;
COMMENT ON TABLE wallet_ledger_entry IS 'Append-only credit ledger (rule group 10). Recharges are positive, consumption negative; a correction is a new entry referencing the one it reverses, never an update. Inserting an entry locks the wallet, computes balance_after and refuses a negative balance (BR-022). {module:M09, delete:never, append_only:true, retain:8y}';
COMMENT ON COLUMN wallet_ledger_entry.credits IS 'Signed change in credits; never zero. e.g. -2';
COMMENT ON COLUMN wallet_ledger_entry.balance_after IS 'Wallet balance after this entry, set by the trigger. e.g. 338';
COMMENT ON COLUMN wallet_ledger_entry.entitlement_type_id IS 'What the credits were consumed for. NULL: not a consumption (recharge, refund, adjustment). e.g. profile_download';
COMMENT ON COLUMN wallet_ledger_entry.payment_order_id IS 'Payment that funded a recharge or was refunded. NULL: not payment-related. e.g. 6120';
COMMENT ON COLUMN wallet_ledger_entry.reverses_entry_id IS 'Entry this one corrects; each entry can be reversed once. NULL: not a reversal. e.g. 77120';
COMMENT ON COLUMN wallet_ledger_entry.note IS 'Reason for an adjustment. NULL: standard entry. e.g. Goodwill credit for outage on 3 Dec';

ALTER TABLE outreach_recipient ADD CONSTRAINT fk_outreach_recipient_wallet_ledger_entry_id
  FOREIGN KEY (wallet_ledger_entry_id) REFERENCES wallet_ledger_entry (id) ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE TABLE invoice (
  id bigint GENERATED ALWAYS AS IDENTITY,
  customer_account_id bigint NOT NULL,
  invoice_number varchar(30) NOT NULL,
  payment_order_id bigint,
  subscription_period_id bigint,
  currency_id bigint NOT NULL,
  taxable_amount numeric(12,2) NOT NULL,
  tax_amount numeric(12,2) NOT NULL,
  total_amount numeric(12,2) NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_invoice PRIMARY KEY (id),
  CONSTRAINT uq_invoice_invoice_number UNIQUE (invoice_number),
  CONSTRAINT uq_invoice_payment_order_id UNIQUE (payment_order_id),
  CONSTRAINT fk_invoice_customer_account_id FOREIGN KEY (customer_account_id) REFERENCES customer_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_invoice_payment_order_id FOREIGN KEY (payment_order_id) REFERENCES payment_order (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_invoice_subscription_period_id FOREIGN KEY (subscription_period_id) REFERENCES subscription_period (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_invoice_currency_id FOREIGN KEY (currency_id) REFERENCES currency (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_invoice_amounts CHECK (taxable_amount >= 0 AND tax_amount >= 0 AND total_amount = taxable_amount + tax_amount),
  CONSTRAINT ck_invoice_source CHECK (payment_order_id IS NOT NULL OR subscription_period_id IS NOT NULL)
);
CREATE INDEX idx_invoice_customer_account_id ON invoice (customer_account_id, issued_at DESC);
COMMENT ON TABLE invoice IS 'A tax invoice. total = taxable + tax (check); taxable = sum of its lines (cross-table rule BR-023, deferred constraint trigger). Never deleted; kept 8 years for tax law. {module:M09, delete:never, retain:8y}';
COMMENT ON COLUMN invoice.invoice_number IS 'Sequential number as required on GST invoices. e.g. TAL/2026-27/000913';
COMMENT ON COLUMN invoice.payment_order_id IS 'Payment the invoice is for. NULL: invoice for a subscription period paid another way. e.g. 6120';
COMMENT ON COLUMN invoice.subscription_period_id IS 'Subscription period invoiced. NULL: a wallet recharge invoice. e.g. 420';
COMMENT ON COLUMN invoice.taxable_amount IS 'Sum of line amounts before tax. e.g. 10000.00';
COMMENT ON COLUMN invoice.tax_amount IS 'GST charged. e.g. 1800.00';
COMMENT ON COLUMN invoice.total_amount IS 'taxable_amount + tax_amount. e.g. 11800.00';

CREATE TABLE invoice_line (
  id bigint GENERATED ALWAYS AS IDENTITY,
  invoice_id bigint NOT NULL,
  line_no smallint NOT NULL,
  description varchar(200) NOT NULL,
  quantity integer NOT NULL,
  unit_amount numeric(12,2) NOT NULL,
  line_amount numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_invoice_line PRIMARY KEY (id),
  CONSTRAINT uq_invoice_line_invoice_id_line_no UNIQUE (invoice_id, line_no),
  CONSTRAINT fk_invoice_line_invoice_id FOREIGN KEY (invoice_id) REFERENCES invoice (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_invoice_line_amounts CHECK (quantity > 0 AND unit_amount >= 0 AND line_amount = quantity * unit_amount)
);
COMMENT ON TABLE invoice_line IS 'A line on an invoice; line_amount = quantity x unit_amount. {module:M09, delete:never, retain:8y}';
COMMENT ON COLUMN invoice_line.description IS 'What was sold. e.g. 1,000 platform credits';

CREATE TABLE refund (
  id bigint GENERATED ALWAYS AS IDENTITY,
  payment_order_id bigint NOT NULL,
  refund_status_id bigint NOT NULL,
  amount numeric(12,2) NOT NULL,
  reason varchar(300) NOT NULL,
  gateway_refund_ref varchar(120),
  wallet_ledger_entry_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_refund PRIMARY KEY (id),
  CONSTRAINT uq_refund_gateway_refund_ref UNIQUE (gateway_refund_ref),
  CONSTRAINT uq_refund_wallet_ledger_entry_id UNIQUE (wallet_ledger_entry_id),
  CONSTRAINT fk_refund_payment_order_id FOREIGN KEY (payment_order_id) REFERENCES payment_order (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_refund_refund_status_id FOREIGN KEY (refund_status_id) REFERENCES refund_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_refund_wallet_ledger_entry_id FOREIGN KEY (wallet_ledger_entry_id) REFERENCES wallet_ledger_entry (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_refund_amount CHECK (amount > 0)
);
CREATE INDEX idx_refund_payment_order_id ON refund (payment_order_id);
COMMENT ON TABLE refund IS 'Money returned against a payment order. Refunds never exceed the order amount in total (trigger BR-024); the matching wallet deduction is a new ledger entry. {module:M09, delete:never, retain:8y}';
COMMENT ON COLUMN refund.reason IS 'Why the refund was given. e.g. Duplicate payment';
COMMENT ON COLUMN refund.gateway_refund_ref IS 'Gateway''s refund id. NULL: not yet sent to the gateway. e.g. rfnd_Kx81';
COMMENT ON COLUMN refund.wallet_ledger_entry_id IS 'Ledger entry removing the refunded credits. NULL: refund of a subscription payment, no credits involved. e.g. 77311';

CREATE TABLE profile_download (
  id bigint GENERATED ALWAYS AS IDENTITY,
  candidate_profile_id bigint NOT NULL,
  downloader_user_account_id bigint NOT NULL,
  organisation_id bigint NOT NULL,
  wallet_ledger_entry_id bigint,
  is_charged boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_profile_download PRIMARY KEY (id),
  CONSTRAINT uq_profile_download_wallet_ledger_entry_id UNIQUE (wallet_ledger_entry_id),
  CONSTRAINT fk_profile_download_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_profile_download_downloader_user_account_id FOREIGN KEY (downloader_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_profile_download_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_profile_download_wallet_ledger_entry_id FOREIGN KEY (wallet_ledger_entry_id) REFERENCES wallet_ledger_entry (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_profile_download_charge CHECK (is_charged = (wallet_ledger_entry_id IS NOT NULL))
);
CREATE INDEX idx_profile_download_candidate_profile_id ON profile_download (candidate_profile_id, created_at DESC);
CREATE INDEX idx_profile_download_organisation_id ON profile_download (organisation_id, candidate_profile_id, created_at DESC);
COMMENT ON TABLE profile_download IS 'Append-only: who downloaded which profile, when, and the credit deduction if any (REQ-054, rule group 10). A repeat download by the same organisation within 30 days is not charged (WF-08). The candidate can read their own rows. {module:M09, delete:never, append_only:true}';
COMMENT ON COLUMN profile_download.wallet_ledger_entry_id IS 'Credit consumed. NULL exactly when the download was free. e.g. 77120';
COMMENT ON COLUMN profile_download.is_charged IS 'True when credits were taken. e.g. true';

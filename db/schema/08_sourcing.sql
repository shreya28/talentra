-- 08 Sourcing and consultant requests (module M08, Tier 1): consultant requests, bulk outreach.

CREATE TABLE consultant_request (
  id bigint GENERATED ALWAYS AS IDENTITY,
  job_requirement_id bigint NOT NULL,
  consultant_user_account_id bigint NOT NULL,
  consultant_request_status_id bigint NOT NULL,
  message varchar(1000),
  expires_at timestamptz NOT NULL,
  decided_at timestamptz,
  decided_by_user_account_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_consultant_request PRIMARY KEY (id),
  CONSTRAINT fk_consultant_request_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_consultant_request_consultant_user_account_id FOREIGN KEY (consultant_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_consultant_request_consultant_request_status_id FOREIGN KEY (consultant_request_status_id) REFERENCES consultant_request_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_consultant_request_decided_by_user_account_id FOREIGN KEY (decided_by_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_consultant_request_decision CHECK ((decided_at IS NULL) = (decided_by_user_account_id IS NULL)),
  CONSTRAINT ck_consultant_request_expires_at CHECK (expires_at > created_at AND expires_at <= created_at + interval '7 days')
);
CREATE UNIQUE INDEX uq_consultant_request_requirement_consultant_open ON consultant_request (job_requirement_id, consultant_user_account_id) WHERE decided_at IS NULL;
CREATE INDEX idx_consultant_request_consultant_user_account_id ON consultant_request (consultant_user_account_id, consultant_request_status_id);
COMMENT ON TABLE consultant_request IS 'A consultant asking to source candidates for a requirement open to consultants; the employer accepts or declines (REQ-022, WF-07). Only requirements with is_open_to_consultant may receive one (trigger, BR-041). Decisions are also audited. {module:M08, delete:never}';
COMMENT ON COLUMN consultant_request.message IS 'Consultant''s pitch to the employer. NULL: none. e.g. 40 supervisors in my Chennai network';
COMMENT ON COLUMN consultant_request.expires_at IS 'Auto-expiry if undecided, at most 7 days after the request (WF-07). e.g. 2026-12-22 09:00:00+00';
COMMENT ON COLUMN consultant_request.decided_at IS 'When the employer decided. NULL: undecided. e.g. 2026-12-16 10:00:00+00';
COMMENT ON COLUMN consultant_request.decided_by_user_account_id IS 'Employer user who decided. NULL exactly when undecided. e.g. 2051';

ALTER TABLE job_application ADD CONSTRAINT fk_job_application_consultant_request_id
  FOREIGN KEY (consultant_request_id) REFERENCES consultant_request (id) ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE TABLE outreach_batch (
  id bigint GENERATED ALWAYS AS IDENTITY,
  organisation_id bigint NOT NULL,
  sender_user_account_id bigint NOT NULL,
  job_requirement_id bigint,
  notification_channel_id bigint NOT NULL,
  message_body varchar(2000),
  body_purged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_outreach_batch PRIMARY KEY (id),
  CONSTRAINT fk_outreach_batch_organisation_id FOREIGN KEY (organisation_id) REFERENCES organisation (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_outreach_batch_sender_user_account_id FOREIGN KEY (sender_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_outreach_batch_job_requirement_id FOREIGN KEY (job_requirement_id) REFERENCES job_requirement (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_outreach_batch_notification_channel_id FOREIGN KEY (notification_channel_id) REFERENCES notification_channel (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_outreach_batch_body CHECK ((message_body IS NULL) = (body_purged_at IS NOT NULL))
);
CREATE INDEX idx_outreach_batch_organisation_id ON outreach_batch (organisation_id, created_at DESC);
COMMENT ON TABLE outreach_batch IS 'One bulk outreach send by a recruiter (REQ-021, WF-06). The message body is purged after 90 days; only the fact of sending is kept (REQ-092). {module:M08, delete:never}';
COMMENT ON COLUMN outreach_batch.job_requirement_id IS 'Requirement the outreach is about. NULL: general outreach. e.g. 9001';
COMMENT ON COLUMN outreach_batch.message_body IS 'Message text. NULL once purged (90 days). e.g. We have a supervisor role in Chennai... {class:confidential, mask:none, retain:90d}';
COMMENT ON COLUMN outreach_batch.body_purged_at IS 'When the body was removed. NULL: body still held. e.g. 2027-03-15 00:00:00+00';

CREATE TABLE outreach_recipient (
  id bigint GENERATED ALWAYS AS IDENTITY,
  outreach_batch_id bigint NOT NULL,
  candidate_profile_id bigint NOT NULL,
  outreach_recipient_status_id bigint NOT NULL,
  wallet_ledger_entry_id bigint,
  provider_message_ref varchar(120),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_outreach_recipient PRIMARY KEY (id),
  CONSTRAINT uq_outreach_recipient_outreach_batch_id_candidate_profile_id UNIQUE (outreach_batch_id, candidate_profile_id),
  CONSTRAINT fk_outreach_recipient_outreach_batch_id FOREIGN KEY (outreach_batch_id) REFERENCES outreach_batch (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_outreach_recipient_candidate_profile_id FOREIGN KEY (candidate_profile_id) REFERENCES candidate_profile (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_outreach_recipient_outreach_recipient_status_id FOREIGN KEY (outreach_recipient_status_id) REFERENCES outreach_recipient_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_outreach_recipient_candidate_profile_id ON outreach_recipient (candidate_profile_id);
COMMENT ON TABLE outreach_recipient IS 'One candidate in an outreach batch; each sent message consumes an outreach credit (wallet_ledger_entry_id). {module:M08, delete:never}';
COMMENT ON COLUMN outreach_recipient.wallet_ledger_entry_id IS 'Credit consumed for this message. NULL: skipped or not yet sent, so not charged. e.g. 77120';
COMMENT ON COLUMN outreach_recipient.provider_message_ref IS 'Messaging provider''s id. NULL: not handed to a provider. e.g. SM-88a1';

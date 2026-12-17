-- 12 Notifications, preferences, community and support (module M10); integration records (X).

CREATE TABLE notification (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  notification_type_id bigint NOT NULL,
  title_key_id bigint NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_notification PRIMARY KEY (id),
  CONSTRAINT fk_notification_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_notification_notification_type_id FOREIGN KEY (notification_type_id) REFERENCES notification_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_notification_title_key_id FOREIGN KEY (title_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_notification_payload CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX idx_notification_user_account_id ON notification (user_account_id, created_at DESC);
CREATE INDEX idx_notification_unread ON notification (user_account_id) WHERE read_at IS NULL;
COMMENT ON TABLE notification IS 'Something to tell a user; delivered on one or more channels (REQ-026, WF-13). Text is a UI key rendered in the user''s language. Hard-deleted after 1 year. {module:M10, delete:hard, retain:1y}';
COMMENT ON COLUMN notification.title_key_id IS 'UI text key of the title, rendered per language. e.g. notification.application_status_changed.title';
COMMENT ON COLUMN notification.payload IS 'Values for the message template, ids only. e.g. {"job_application_id": 912, "to": "shortlisted"}';
COMMENT ON COLUMN notification.read_at IS 'When the user opened it. NULL: unread. e.g. 2026-12-15 09:01:00+00';

CREATE TABLE notification_delivery (
  id bigint GENERATED ALWAYS AS IDENTITY,
  notification_id bigint NOT NULL,
  notification_channel_id bigint NOT NULL,
  delivery_status_id bigint NOT NULL,
  provider_message_ref varchar(120),
  attempt_count smallint NOT NULL DEFAULT 0,
  sent_at timestamptz,
  failure_reason varchar(200),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_notification_delivery PRIMARY KEY (id, created_at),
  CONSTRAINT fk_notification_delivery_notification_id FOREIGN KEY (notification_id) REFERENCES notification (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_notification_delivery_notification_channel_id FOREIGN KEY (notification_channel_id) REFERENCES notification_channel (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_notification_delivery_delivery_status_id FOREIGN KEY (delivery_status_id) REFERENCES delivery_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_notification_delivery_attempt_count CHECK (attempt_count BETWEEN 0 AND 10)
) PARTITION BY RANGE (created_at);
CREATE INDEX idx_notification_delivery_notification_id ON notification_delivery (notification_id);
CREATE INDEX idx_notification_delivery_retry ON notification_delivery (delivery_status_id, created_at) WHERE sent_at IS NULL;
COMMENT ON TABLE notification_delivery IS 'One delivery attempt chain of a notification on one channel: the high-volume write path (B57, NFR-06). Monthly range partitions; old months are dropped for retention. Primary key includes created_at (partition key requirement, compliance deviation). {module:M10, delete:hard, retain:1y}';
COMMENT ON COLUMN notification_delivery.provider_message_ref IS 'Provider''s message id. NULL: not handed to a provider yet. e.g. SM-88a1';
COMMENT ON COLUMN notification_delivery.attempt_count IS 'Send attempts so far; at most 3 retries for soft failures (WF-06). e.g. 1';
COMMENT ON COLUMN notification_delivery.sent_at IS 'When handed to the provider. NULL: still queued, skipped or failed before sending. e.g. 2026-12-15 09:00:02+00';
COMMENT ON COLUMN notification_delivery.failure_reason IS 'Provider error. NULL: no failure. e.g. hard_bounce';

CREATE TABLE notification_preference (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_account_id bigint NOT NULL,
  notification_type_id bigint NOT NULL,
  notification_channel_id bigint NOT NULL,
  is_enabled boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_notification_preference PRIMARY KEY (id),
  CONSTRAINT uq_notification_preference_user_type_channel UNIQUE (user_account_id, notification_type_id, notification_channel_id),
  CONSTRAINT fk_notification_preference_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_notification_preference_notification_type_id FOREIGN KEY (notification_type_id) REFERENCES notification_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_notification_preference_notification_channel_id FOREIGN KEY (notification_channel_id) REFERENCES notification_channel (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE notification_preference IS 'A user''s opt-in or opt-out per notification type and channel (REQ-052). No row means the platform default (enabled for in-app and email). Language and privacy preferences live on user_account and candidate_profile. {module:M10, delete:hard}';
COMMENT ON COLUMN notification_preference.is_enabled IS 'False when the user opted out. e.g. false';

CREATE TABLE community_post (
  id bigint GENERATED ALWAYS AS IDENTITY,
  author_user_account_id bigint NOT NULL,
  body varchar(5000) NOT NULL,
  language_id bigint NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_community_post PRIMARY KEY (id),
  CONSTRAINT fk_community_post_author_user_account_id FOREIGN KEY (author_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_community_post_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_community_post_body CHECK (length(btrim(body)) > 0)
);
CREATE INDEX idx_community_post_created_at ON community_post (created_at DESC) WHERE deleted_at IS NULL;
COMMENT ON TABLE community_post IS 'A community post (Tier 2, REQ-056). Stored once in the author''s language (rule group 7). Soft-deleted for moderation. {module:M10, tier:2, delete:soft}';
COMMENT ON COLUMN community_post.body IS 'Post text. e.g. Tips for warehouse interviews... {class:personal, mask:none, retain:3y_inactive}';
COMMENT ON COLUMN community_post.deleted_at IS 'Removal time by author or moderator. NULL: visible. e.g. 2026-12-02 00:00:00+00';

CREATE TABLE community_reaction (
  id bigint GENERATED ALWAYS AS IDENTITY,
  community_post_id bigint NOT NULL,
  user_account_id bigint NOT NULL,
  reaction_type_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_community_reaction PRIMARY KEY (id),
  CONSTRAINT uq_community_reaction_community_post_id_user_account_id UNIQUE (community_post_id, user_account_id),
  CONSTRAINT fk_community_reaction_community_post_id FOREIGN KEY (community_post_id) REFERENCES community_post (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_community_reaction_user_account_id FOREIGN KEY (user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_community_reaction_reaction_type_id FOREIGN KEY (reaction_type_id) REFERENCES reaction_type (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMENT ON TABLE community_reaction IS 'One user''s reaction to a post (Tier 2). {module:M10, tier:2, delete:hard}';

CREATE TABLE support_ticket (
  id bigint GENERATED ALWAYS AS IDENTITY,
  raised_by_user_account_id bigint NOT NULL,
  subject varchar(200) NOT NULL,
  ticket_status_id bigint NOT NULL,
  ticket_priority_id bigint NOT NULL,
  assigned_to_user_account_id bigint,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_support_ticket PRIMARY KEY (id),
  CONSTRAINT fk_support_ticket_raised_by_user_account_id FOREIGN KEY (raised_by_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_support_ticket_ticket_status_id FOREIGN KEY (ticket_status_id) REFERENCES ticket_status (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_support_ticket_ticket_priority_id FOREIGN KEY (ticket_priority_id) REFERENCES ticket_priority (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_support_ticket_assigned_to_user_account_id FOREIGN KEY (assigned_to_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_support_ticket_closed_at CHECK (closed_at IS NULL OR closed_at >= created_at)
);
CREATE INDEX idx_support_ticket_queue ON support_ticket (ticket_status_id, ticket_priority_id, created_at);
COMMENT ON TABLE support_ticket IS 'A support request (Tier 2, REQ-058). Support agents see only the minimum profile data linked to a ticket. {module:M10, tier:2, delete:never, retain:3y}';
COMMENT ON COLUMN support_ticket.subject IS 'Short summary. e.g. Charged twice for recharge {class:personal, mask:none, retain:3y}';
COMMENT ON COLUMN support_ticket.assigned_to_user_account_id IS 'Support agent handling it. NULL: in the unassigned queue. e.g. 12';
COMMENT ON COLUMN support_ticket.closed_at IS 'When closed. NULL: still open. e.g. 2026-12-16 15:00:00+00';

CREATE TABLE support_ticket_message (
  id bigint GENERATED ALWAYS AS IDENTITY,
  support_ticket_id bigint NOT NULL,
  author_user_account_id bigint NOT NULL,
  body varchar(5000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_support_ticket_message PRIMARY KEY (id),
  CONSTRAINT fk_support_ticket_message_support_ticket_id FOREIGN KEY (support_ticket_id) REFERENCES support_ticket (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_support_ticket_message_author_user_account_id FOREIGN KEY (author_user_account_id) REFERENCES user_account (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_support_ticket_message_support_ticket_id ON support_ticket_message (support_ticket_id, created_at);
COMMENT ON TABLE support_ticket_message IS 'Append-only conversation on a ticket (Tier 2). {module:M10, tier:2, delete:never, append_only:true, retain:3y}';
COMMENT ON COLUMN support_ticket_message.body IS 'Message text. e.g. I see two debits on 14 Dec {class:personal, mask:none, retain:3y}';

CREATE TABLE faq (
  id bigint GENERATED ALWAYS AS IDENTITY,
  question_key_id bigint NOT NULL,
  answer_key_id bigint NOT NULL,
  category_code varchar(40) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_faq PRIMARY KEY (id),
  CONSTRAINT uq_faq_question_key_id UNIQUE (question_key_id),
  CONSTRAINT fk_faq_question_key_id FOREIGN KEY (question_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_faq_answer_key_id FOREIGN KEY (answer_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_faq_category_code CHECK (category_code ~ '^[a-z][a-z0-9_]*$')
);
COMMENT ON TABLE faq IS 'Frequently asked question; question and answer are UI text keys so they are translated (Tier 2). {module:M10, tier:2, class:public, delete:hard}';
COMMENT ON COLUMN faq.category_code IS 'Grouping on the help page. e.g. payments';

CREATE TABLE integration_event (
  id bigint GENERATED ALWAYS AS IDENTITY,
  integration_boundary_id bigint NOT NULL,
  is_inbound boolean NOT NULL,
  idempotency_key varchar(120) NOT NULL,
  entity_table varchar(63),
  entity_id bigint,
  payload_sha256 char(64) NOT NULL,
  processed_at timestamptz,
  error_code varchar(60),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_integration_event PRIMARY KEY (id),
  CONSTRAINT uq_integration_event_boundary_inbound_key UNIQUE (integration_boundary_id, is_inbound, idempotency_key),
  CONSTRAINT fk_integration_event_integration_boundary_id FOREIGN KEY (integration_boundary_id) REFERENCES integration_boundary (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_integration_event_entity CHECK ((entity_table IS NULL) = (entity_id IS NULL)),
  CONSTRAINT ck_integration_event_payload_sha256 CHECK (payload_sha256 ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_integration_event_unprocessed ON integration_event (integration_boundary_id, created_at) WHERE processed_at IS NULL;
COMMENT ON TABLE integration_event IS 'Every message exchanged with an external system (REQ-091): the idempotency key makes replays harmless; only a payload hash is kept. {module:X, delete:hard, retain:1y}';
COMMENT ON COLUMN integration_event.is_inbound IS 'True when received from the external system, false when sent to it. e.g. true';
COMMENT ON COLUMN integration_event.idempotency_key IS 'Key that identifies a message uniquely per boundary and direction. e.g. evt_Nf8b02';
COMMENT ON COLUMN integration_event.entity_table IS 'Table of the record the message is about. NULL: not about one record (batch export). e.g. payment_order';
COMMENT ON COLUMN integration_event.entity_id IS 'Id of that record. NULL exactly when entity_table is NULL. e.g. 6120';
COMMENT ON COLUMN integration_event.processed_at IS 'When handled successfully. NULL: pending or failed. e.g. 2026-12-15 09:00:03+00';
COMMENT ON COLUMN integration_event.error_code IS 'Last failure code. NULL: no failure. e.g. signature_invalid';

CREATE TABLE external_reference (
  id bigint GENERATED ALWAYS AS IDENTITY,
  integration_boundary_id bigint NOT NULL,
  entity_table varchar(63) NOT NULL,
  entity_id bigint NOT NULL,
  external_id varchar(120) NOT NULL,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_external_reference PRIMARY KEY (id),
  CONSTRAINT uq_external_reference_boundary_table_external_id UNIQUE (integration_boundary_id, entity_table, external_id),
  CONSTRAINT uq_external_reference_boundary_table_entity_id UNIQUE (integration_boundary_id, entity_table, entity_id),
  CONSTRAINT fk_external_reference_integration_boundary_id FOREIGN KEY (integration_boundary_id) REFERENCES integration_boundary (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_external_reference_entity_table CHECK (entity_table ~ '^[a-z][a-z0-9_]*$')
);
COMMENT ON TABLE external_reference IS 'Maps a platform record to its id in an external or legacy system, one to one per boundary (REQ-093). Sync direction and conflict rules per field are in docs/ddd/deliverables/integration-boundaries.md. {module:X, delete:hard}';
COMMENT ON COLUMN external_reference.external_id IS 'Id in the other system. e.g. HR-EMP-004417';
COMMENT ON COLUMN external_reference.last_synced_at IS 'Last successful sync. NULL: mapped but never synced. e.g. 2026-12-15 01:00:00+00';

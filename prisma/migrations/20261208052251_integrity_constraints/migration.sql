-- Integrity rules Prisma cannot express: CHECKs, exactly-one-owner rules, partial unique indexes,
-- trigram search indexes and append-only triggers. Source of truth: prisma/sql/constraints.sql

-- Talentra integrity rules Prisma cannot express. Applied as part of the migration chain.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Exactly-one-target / exactly-one-owner rules
ALTER TABLE candidate_block ADD CONSTRAINT candidate_block_one_target_chk
  CHECK (num_nonnulls(blocked_user_id, blocked_organisation_id) = 1);
ALTER TABLE account_restriction ADD CONSTRAINT account_restriction_one_target_chk
  CHECK (num_nonnulls(target_user_id, target_organisation_id) = 1);
ALTER TABLE wallet ADD CONSTRAINT wallet_one_owner_chk
  CHECK (num_nonnulls(organisation_id, user_id) = 1);
ALTER TABLE subscription ADD CONSTRAINT subscription_one_owner_chk
  CHECK (num_nonnulls(organisation_id, user_id) = 1);

-- Money & currency
ALTER TABLE wallet ADD CONSTRAINT wallet_balance_non_negative_chk CHECK (balance >= 0);
ALTER TABLE wallet_ledger_entry ADD CONSTRAINT wallet_ledger_amount_non_zero_chk CHECK (amount <> 0);
ALTER TABLE wallet_ledger_entry ADD CONSTRAINT wallet_ledger_balance_non_negative_chk CHECK (balance_after >= 0);
ALTER TABLE payment_order ADD CONSTRAINT payment_order_amount_positive_chk CHECK (amount > 0);
ALTER TABLE refund ADD CONSTRAINT refund_amount_positive_chk CHECK (amount > 0);
ALTER TABLE invoice ADD CONSTRAINT invoice_total_chk CHECK (total = subtotal + tax_amount AND total >= 0);
ALTER TABLE subscription_plan ADD CONSTRAINT subscription_plan_price_chk CHECK (price >= 0);
ALTER TABLE job_offer ADD CONSTRAINT job_offer_salary_positive_chk CHECK (salary > 0);
ALTER TABLE gig_request ADD CONSTRAINT gig_request_budget_positive_chk CHECK (budget_amount > 0);
ALTER TABLE gig_worker_profile ADD CONSTRAINT gig_worker_rate_positive_chk CHECK (charge_rate > 0);

ALTER TABLE job_requirement ADD CONSTRAINT job_requirement_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$');
ALTER TABLE wallet ADD CONSTRAINT wallet_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$');
ALTER TABLE payment_order ADD CONSTRAINT payment_order_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$');

-- Job requirement sanity
ALTER TABLE job_requirement ADD CONSTRAINT job_requirement_salary_range_chk
  CHECK (salary_min IS NULL OR salary_max IS NULL OR (salary_min >= 0 AND salary_min <= salary_max));
ALTER TABLE job_requirement ADD CONSTRAINT job_requirement_experience_range_chk
  CHECK (experience_min_months >= 0 AND (experience_max_months IS NULL OR experience_max_months >= experience_min_months));
ALTER TABLE job_requirement ADD CONSTRAINT job_requirement_positions_chk CHECK (positions BETWEEN 1 AND 10000);
ALTER TABLE job_requirement ADD CONSTRAINT job_requirement_published_at_chk
  CHECK (status = 'draft' OR published_at IS NOT NULL);

-- Ranges & scores
ALTER TABLE candidate_profile ADD CONSTRAINT candidate_profile_completion_chk CHECK (completion_score BETWEEN 0 AND 100);
ALTER TABLE candidate_profile ADD CONSTRAINT candidate_profile_experience_chk CHECK (total_experience_months >= 0);
ALTER TABLE candidate_skill ADD CONSTRAINT candidate_skill_proficiency_chk CHECK (proficiency BETWEEN 1 AND 5);
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_rating_chk CHECK (rating BETWEEN 1 AND 5);
ALTER TABLE gig_rating ADD CONSTRAINT gig_rating_score_chk CHECK (score BETWEEN 1 AND 5);
ALTER TABLE course_enrolment ADD CONSTRAINT course_enrolment_progress_chk CHECK (progress_percent BETWEEN 0 AND 100);
ALTER TABLE interview ADD CONSTRAINT interview_duration_chk CHECK (duration_minutes BETWEEN 5 AND 600);
ALTER TABLE resume ADD CONSTRAINT resume_size_chk CHECK (size_bytes > 0 AND size_bytes <= 5242880);

-- Time windows
ALTER TABLE gig_request ADD CONSTRAINT gig_request_window_chk CHECK (end_window > start_window);
ALTER TABLE gig_availability ADD CONSTRAINT gig_availability_window_chk CHECK (available_to > available_from);
ALTER TABLE licence ADD CONSTRAINT licence_validity_chk CHECK (valid_to > valid_from);
ALTER TABLE licence ADD CONSTRAINT licence_limits_chk CHECK (seat_limit > 0 AND devices_per_user > 0 AND sessions_per_user > 0);
ALTER TABLE subscription ADD CONSTRAINT subscription_period_chk CHECK (current_period_end > current_period_start);
ALTER TABLE candidate_experience ADD CONSTRAINT candidate_experience_dates_chk CHECK (end_date IS NULL OR end_date >= start_date);
ALTER TABLE candidate_education ADD CONSTRAINT candidate_education_dates_chk CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date);

-- Partial uniques
CREATE UNIQUE INDEX resume_one_primary_per_candidate_uq
  ON resume (candidate_profile_id) WHERE is_primary AND deleted_at IS NULL;
CREATE UNIQUE INDEX licence_seat_one_active_uq
  ON licence_seat (licence_id, user_id) WHERE released_at IS NULL;

-- Search (trigram) indexes for ILIKE '%term%' queries
CREATE INDEX job_requirement_title_trgm_idx ON job_requirement USING gin (title gin_trgm_ops);
CREATE INDEX user_account_full_name_trgm_idx ON user_account USING gin (full_name gin_trgm_ops);
CREATE INDEX organisation_name_trgm_idx ON organisation USING gin (name gin_trgm_ops);
CREATE INDEX skill_name_trgm_idx ON skill USING gin (name gin_trgm_ops);

-- Hot-path partial index: the public job board only ever reads published, non-deleted jobs.
CREATE INDEX job_requirement_board_idx ON job_requirement (published_at DESC)
  WHERE status = 'published' AND deleted_at IS NULL;

-- Audit trail is append-only. The single permitted UPDATE is the FK's ON DELETE SET NULL
-- (unlinking an erased user), which leaves every other column untouched.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL
     AND (NEW.id, NEW.actor_role, NEW.action, NEW.entity_type, NEW.entity_id, NEW.outcome, NEW.metadata::text, NEW.ip_address, NEW.created_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.actor_role, OLD.action, OLD.entity_type, OLD.entity_id, OLD.outcome, OLD.metadata::text, OLD.ip_address, OLD.created_at)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

-- Wallet ledger is append-only (corrections are new adjustment entries). Same single exception
-- for payment_order_id being nulled by its FK.
CREATE OR REPLACE FUNCTION wallet_ledger_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.payment_order_id IS NOT NULL AND NEW.payment_order_id IS NULL
     AND (NEW.id, NEW.wallet_id, NEW.type, NEW.reason, NEW.amount, NEW.balance_after, NEW.currency_code, NEW.reference_type, NEW.reference_id, NEW.idempotency_key, NEW.created_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.wallet_id, OLD.type, OLD.reason, OLD.amount, OLD.balance_after, OLD.currency_code, OLD.reference_type, OLD.reference_id, OLD.idempotency_key, OLD.created_at)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'wallet_ledger_entry is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER wallet_ledger_no_update_delete
  BEFORE UPDATE OR DELETE ON wallet_ledger_entry
  FOR EACH ROW EXECUTE FUNCTION wallet_ledger_immutable();

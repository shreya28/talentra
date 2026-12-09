-- CreateEnum
CREATE TYPE "data_pipeline_status" AS ENUM ('running', 'succeeded', 'succeeded_with_issues', 'failed');

-- CreateEnum
CREATE TYPE "data_quality_severity" AS ENUM ('error', 'warning');

-- CreateEnum
CREATE TYPE "data_quality_status" AS ENUM ('open', 'resolved', 'ignored');








-- CreateTable
CREATE TABLE "data_pipeline" (
    "id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "target_table" VARCHAR(80) NOT NULL,
    "schedule_seconds" INTEGER NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "data_pipeline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_pipeline_execution" (
    "id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "status" "data_pipeline_status" NOT NULL DEFAULT 'running',
    "trigger" VARCHAR(20) NOT NULL,
    "full_refresh" BOOLEAN NOT NULL DEFAULT false,
    "triggered_by_id" UUID,
    "watermark_from" TIMESTAMPTZ(6),
    "watermark_to" TIMESTAMPTZ(6),
    "rows_extracted" INTEGER NOT NULL DEFAULT 0,
    "rows_loaded" INTEGER NOT NULL DEFAULT 0,
    "rows_rejected" INTEGER NOT NULL DEFAULT 0,
    "rows_flagged" INTEGER NOT NULL DEFAULT 0,
    "rows_removed" INTEGER NOT NULL DEFAULT 0,
    "stage_ms" JSONB,
    "error_message" VARCHAR(500),
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "data_pipeline_execution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_quality_issue" (
    "id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "rule" VARCHAR(80) NOT NULL,
    "severity" "data_quality_severity" NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" UUID NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "details" JSONB,
    "status" "data_quality_status" NOT NULL DEFAULT 'open',
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolution" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_quality_issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_ingestion_watermark" (
    "pipeline_id" UUID NOT NULL,
    "source" VARCHAR(80) NOT NULL,
    "value" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "data_ingestion_watermark_pkey" PRIMARY KEY ("pipeline_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "data_pipeline_code_key" ON "data_pipeline"("code");

-- CreateIndex
CREATE INDEX "data_pipeline_execution_pipeline_id_started_at_idx" ON "data_pipeline_execution"("pipeline_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "data_pipeline_execution_status_started_at_idx" ON "data_pipeline_execution"("status", "started_at");

-- CreateIndex
CREATE INDEX "data_quality_issue_pipeline_id_status_severity_idx" ON "data_quality_issue"("pipeline_id", "status", "severity");

-- CreateIndex
CREATE INDEX "data_quality_issue_entity_type_entity_id_idx" ON "data_quality_issue"("entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "data_pipeline_execution" ADD CONSTRAINT "data_pipeline_execution_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "data_pipeline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_pipeline_execution" ADD CONSTRAINT "data_pipeline_execution_triggered_by_id_fkey" FOREIGN KEY ("triggered_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_quality_issue" ADD CONSTRAINT "data_quality_issue_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "data_pipeline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_quality_issue" ADD CONSTRAINT "data_quality_issue_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "data_pipeline_execution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_quality_issue" ADD CONSTRAINT "data_quality_issue_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_ingestion_watermark" ADD CONSTRAINT "data_ingestion_watermark_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "data_pipeline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules Prisma cannot express.
ALTER TABLE "data_pipeline" ADD CONSTRAINT "data_pipeline_schedule_positive" CHECK ("schedule_seconds" >= 60);
ALTER TABLE "data_pipeline_execution" ADD CONSTRAINT "data_pipeline_execution_counts_non_negative"
  CHECK ("rows_extracted" >= 0 AND "rows_loaded" >= 0 AND "rows_rejected" >= 0 AND "rows_flagged" >= 0 AND "rows_removed" >= 0);
ALTER TABLE "data_pipeline_execution" ADD CONSTRAINT "data_pipeline_execution_finished"
  CHECK ("status" = 'running' OR "finished_at" IS NOT NULL);
ALTER TABLE "data_quality_issue" ADD CONSTRAINT "data_quality_issue_resolution_recorded"
  CHECK ("status" = 'open' OR "resolved_at" IS NOT NULL);
-- One open issue per rule and record: re-checking a record does not pile up duplicates.
CREATE UNIQUE INDEX "data_quality_issue_open_unique" ON "data_quality_issue"("pipeline_id", "rule", "entity_id") WHERE "status" = 'open';

-- ───────────────────────────── analytics warehouse ─────────────────────────────
-- Loaded only by the pipelines in backend/app/data_engineering. No personal identifiers:
-- candidates appear by profile id with banded, non-sensitive attributes only.
CREATE SCHEMA IF NOT EXISTS analytics;

CREATE TABLE analytics.dim_date (
  date_key     INTEGER PRIMARY KEY,           -- yyyymmdd
  date         DATE NOT NULL UNIQUE,
  year         SMALLINT NOT NULL,
  quarter      SMALLINT NOT NULL,
  month        SMALLINT NOT NULL,
  iso_week     SMALLINT NOT NULL,
  day_of_week  SMALLINT NOT NULL,             -- 1 = Monday
  is_weekend   BOOLEAN NOT NULL
);

CREATE TABLE analytics.dim_location (
  city_id    UUID PRIMARY KEY,
  city_name  VARCHAR(120) NOT NULL,
  state_id   UUID NOT NULL,
  state_name VARCHAR(120) NOT NULL,
  is_active  BOOLEAN NOT NULL,
  loaded_at  TIMESTAMPTZ(6) NOT NULL
);

CREATE TABLE analytics.dim_skill (
  skill_id  UUID PRIMARY KEY,
  name      VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL,
  loaded_at TIMESTAMPTZ(6) NOT NULL
);

CREATE TABLE analytics.dim_employer (
  organisation_id     UUID PRIMARY KEY,
  name                VARCHAR(200) NOT NULL,
  type                VARCHAR(40) NOT NULL,
  status              VARCHAR(20) NOT NULL,
  verification_status VARCHAR(20) NOT NULL,
  created_date_key    INTEGER NOT NULL,
  is_deleted          BOOLEAN NOT NULL,
  loaded_at           TIMESTAMPTZ(6) NOT NULL
);

CREATE TABLE analytics.dim_job (
  job_id                 UUID PRIMARY KEY,
  organisation_id        UUID NOT NULL,
  title                  VARCHAR(200) NOT NULL,
  status                 VARCHAR(20) NOT NULL,
  city_id                UUID,
  work_type              VARCHAR(40),
  employment_type        VARCHAR(60),
  positions              INTEGER NOT NULL,
  experience_min_months  INTEGER NOT NULL,
  experience_max_months  INTEGER,
  is_open_to_consultants BOOLEAN NOT NULL,
  skill_ids              UUID[] NOT NULL,
  published_date_key     INTEGER,
  closed_date_key        INTEGER,
  is_deleted             BOOLEAN NOT NULL,
  loaded_at              TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX dim_job_organisation_idx ON analytics.dim_job (organisation_id, status);

CREATE TABLE analytics.dim_candidate (
  candidate_profile_id UUID PRIMARY KEY,
  city_id              UUID,
  experience_band      VARCHAR(20) NOT NULL,   -- e.g. 0-1y, 1-3y, 3-5y, 5-10y, 10y+
  qualification_level  SMALLINT,
  open_to_work         BOOLEAN NOT NULL,
  visibility           VARCHAR(20) NOT NULL,
  completion_score     SMALLINT NOT NULL,
  skill_ids            UUID[] NOT NULL,
  created_month        DATE NOT NULL,
  loaded_at            TIMESTAMPTZ(6) NOT NULL
);

CREATE TABLE analytics.fact_applications (
  application_id       UUID PRIMARY KEY,
  job_id               UUID NOT NULL,
  organisation_id      UUID NOT NULL,
  candidate_profile_id UUID NOT NULL,
  current_status       VARCHAR(20) NOT NULL,
  sourced              BOOLEAN NOT NULL,
  applied_at           TIMESTAMPTZ(6) NOT NULL,
  applied_date_key     INTEGER NOT NULL,
  shortlisted_at       TIMESTAMPTZ(6),
  interviewed_at       TIMESTAMPTZ(6),
  offered_at           TIMESTAMPTZ(6),
  joined_at            TIMESTAMPTZ(6),
  rejected_at          TIMESTAMPTZ(6),
  withdrawn_at         TIMESTAMPTZ(6),
  status_changed_at    TIMESTAMPTZ(6) NOT NULL,
  loaded_at            TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX fact_applications_org_date_idx ON analytics.fact_applications (organisation_id, applied_date_key);
CREATE INDEX fact_applications_job_idx ON analytics.fact_applications (job_id);

CREATE TABLE analytics.fact_hiring (
  application_id       UUID PRIMARY KEY,
  job_id               UUID NOT NULL,
  organisation_id      UUID NOT NULL,
  candidate_profile_id UUID NOT NULL,
  applied_at           TIMESTAMPTZ(6) NOT NULL,
  offered_at           TIMESTAMPTZ(6),
  joined_at            TIMESTAMPTZ(6) NOT NULL,
  joined_date_key      INTEGER NOT NULL,
  days_to_hire         NUMERIC(8, 2) NOT NULL CHECK (days_to_hire >= 0),
  loaded_at            TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX fact_hiring_org_date_idx ON analytics.fact_hiring (organisation_id, joined_date_key);

CREATE TABLE analytics.fact_interviews (
  interview_id       UUID PRIMARY KEY,
  application_id     UUID NOT NULL,
  job_id             UUID NOT NULL,
  organisation_id    UUID NOT NULL,
  round              SMALLINT NOT NULL,
  status             VARCHAR(20) NOT NULL,
  scheduled_at       TIMESTAMPTZ(6) NOT NULL,
  scheduled_date_key INTEGER NOT NULL,
  duration_minutes   SMALLINT NOT NULL,
  feedback_count     SMALLINT NOT NULL,
  average_rating     NUMERIC(3, 2),
  loaded_at          TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX fact_interviews_org_date_idx ON analytics.fact_interviews (organisation_id, scheduled_date_key);

CREATE TABLE analytics.fact_recruiter_activity (
  activity_date DATE NOT NULL,
  date_key      INTEGER NOT NULL,
  actor_id      UUID NOT NULL,
  actor_role    VARCHAR(30) NOT NULL,
  action        VARCHAR(80) NOT NULL,
  outcome       VARCHAR(20) NOT NULL,
  event_count   INTEGER NOT NULL CHECK (event_count > 0),
  loaded_at     TIMESTAMPTZ(6) NOT NULL,
  PRIMARY KEY (activity_date, actor_id, action, outcome)
);

CREATE TABLE analytics.fact_subscriptions (
  subscription_id UUID NOT NULL,
  month           DATE NOT NULL,             -- first day of the month
  organisation_id UUID,
  plan_code       VARCHAR(40) NOT NULL,
  audience        VARCHAR(20) NOT NULL,
  status          VARCHAR(20) NOT NULL,
  price           NUMERIC(18, 2) NOT NULL,
  currency_code   CHAR(3) NOT NULL,
  billing_interval VARCHAR(20) NOT NULL,
  loaded_at       TIMESTAMPTZ(6) NOT NULL,
  PRIMARY KEY (subscription_id, month)
);

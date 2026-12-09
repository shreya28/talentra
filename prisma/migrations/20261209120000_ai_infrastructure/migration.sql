-- Talentra 2.0 — AI infrastructure (milestone AI-03).
-- Generated with `prisma migrate diff` and reviewed by hand: the trigram-index DROPs that the diff
-- always proposes (they live in the integrity_constraints migration) were removed.

-- pgvector: embeddings for retrieval. Needs the pgvector/pgvector:pg16 image (docker-compose.yml).
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "ai_call_status" AS ENUM ('success', 'error', 'blocked');

-- CreateTable
CREATE TABLE "ai_usage_record" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "operation" VARCHAR(20) NOT NULL,
    "provider" VARCHAR(30) NOT NULL,
    "model" VARCHAR(120) NOT NULL,
    "purpose" VARCHAR(60) NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "status" "ai_call_status" NOT NULL,
    "error_code" VARCHAR(60),
    "cost_usd" DECIMAL(12,6),
    "contains_personal_data" BOOLEAN NOT NULL DEFAULT false,
    "request_id" VARCHAR(64),
    "execution_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_record_created_at_idx" ON "ai_usage_record"("created_at");

-- CreateIndex
CREATE INDEX "ai_usage_record_user_id_created_at_idx" ON "ai_usage_record"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_record_provider_model_created_at_idx" ON "ai_usage_record"("provider", "model", "created_at");

-- AddForeignKey
ALTER TABLE "ai_usage_record" ADD CONSTRAINT "ai_usage_record_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Usage figures are never negative.
ALTER TABLE "ai_usage_record" ADD CONSTRAINT "ai_usage_record_counts_chk"
  CHECK ("input_tokens" >= 0 AND "output_tokens" >= 0 AND "latency_ms" >= 0 AND ("cost_usd" IS NULL OR "cost_usd" >= 0));
ALTER TABLE "ai_usage_record" ADD CONSTRAINT "ai_usage_record_operation_chk"
  CHECK ("operation" IN ('chat', 'embedding'));

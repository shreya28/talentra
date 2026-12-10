

-- AlterTable
ALTER TABLE "ai_usage_record" ADD COLUMN     "fallback_from" VARCHAR(30);

-- CreateTable
CREATE TABLE "ai_provider_config" (
    "provider" VARCHAR(30) NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    "model" VARCHAR(120),
    "priority" SMALLINT NOT NULL,
    "supports_structured_output" BOOLEAN NOT NULL DEFAULT true,
    "input_price_per_mtok_usd" DECIMAL(12,4),
    "output_price_per_mtok_usd" DECIMAL(12,4),
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_provider_config_pkey" PRIMARY KEY ("provider")
);

-- CreateTable
CREATE TABLE "ai_provider_health_check" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(30) NOT NULL,
    "model" VARCHAR(120),
    "ok" BOOLEAN NOT NULL,
    "latency_ms" INTEGER,
    "error_code" VARCHAR(60),
    "trigger" VARCHAR(20) NOT NULL,
    "checked_by_id" UUID,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_provider_health_check_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_provider_config_priority_key" ON "ai_provider_config"("priority");

-- CreateIndex
CREATE INDEX "ai_provider_health_check_provider_checked_at_idx" ON "ai_provider_health_check"("provider", "checked_at");

-- AddForeignKey
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_provider_health_check" ADD CONSTRAINT "ai_provider_health_check_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity rules Prisma cannot express.
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_known_provider" CHECK ("provider" IN ('gemini', 'xai', 'openai'));
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_priority_positive" CHECK ("priority" >= 1);
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_prices_non_negative"
  CHECK (coalesce("input_price_per_mtok_usd", 0) >= 0 AND coalesce("output_price_per_mtok_usd", 0) >= 0);
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_enabled_has_model"
  CHECK (NOT "is_enabled" OR coalesce(trim("model"), '') <> '');
ALTER TABLE "ai_provider_health_check" ADD CONSTRAINT "ai_provider_health_check_trigger" CHECK ("trigger" IN ('manual', 'schedule'));
ALTER TABLE "ai_provider_health_check" ADD CONSTRAINT "ai_provider_health_check_failure_coded" CHECK ("ok" OR "error_code" IS NOT NULL);

-- One row per approved provider, all disabled: routing changes only when an administrator enables one.
INSERT INTO "ai_provider_config" ("provider", "is_enabled", "priority") VALUES
  ('gemini', false, 1), ('xai', false, 2), ('openai', false, 3)
ON CONFLICT ("provider") DO NOTHING;

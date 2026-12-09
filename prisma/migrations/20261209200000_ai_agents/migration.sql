-- AI-07: agent executions, steps, tool calls and human approvals; interview preparation kits.
CREATE TYPE "ai_execution_status" AS ENUM ('queued', 'running', 'awaiting_approval', 'succeeded', 'failed', 'refused', 'cancelled');

CREATE TYPE "ai_step_status" AS ENUM ('succeeded', 'failed', 'skipped');

CREATE TYPE "ai_approval_status" AS ENUM ('pending', 'approved', 'rejected', 'executed', 'expired');

ALTER TABLE "interview" ADD COLUMN     "preparation" JSONB;

CREATE TABLE "ai_agent_execution" (
    "id" UUID NOT NULL,
    "agent" VARCHAR(40) NOT NULL,
    "user_id" UUID NOT NULL,
    "organisation_id" UUID,
    "status" "ai_execution_status" NOT NULL DEFAULT 'queued',
    "request" VARCHAR(1000),
    "input" JSONB NOT NULL,
    "state" JSONB,
    "output" JSONB,
    "routed_by" VARCHAR(20),
    "error_code" VARCHAR(60),
    "error_message" VARCHAR(500),
    "step_count" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_agent_execution_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_agent_execution_step" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "node" VARCHAR(60) NOT NULL,
    "status" "ai_step_status" NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "detail" JSONB,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_agent_execution_step_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_agent_execution_step_seq_positive" CHECK ("seq" > 0)
);

CREATE TABLE "ai_tool_execution" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "step_id" UUID,
    "tool" VARCHAR(60) NOT NULL,
    "arguments" JSONB NOT NULL,
    "status" "ai_step_status" NOT NULL,
    "result_summary" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "error_code" VARCHAR(60),
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_tool_execution_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_approval" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "status" "ai_approval_status" NOT NULL DEFAULT 'pending',
    "required_permission" VARCHAR(60) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "payload" JSONB NOT NULL,
    "result" JSONB,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_approval_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_approval_decision_recorded" CHECK ("status" IN ('pending', 'expired') OR ("decided_by_id" IS NOT NULL AND "decided_at" IS NOT NULL))
);

CREATE INDEX "ai_agent_execution_user_id_created_at_idx" ON "ai_agent_execution"("user_id", "created_at" DESC);

CREATE INDEX "ai_agent_execution_status_updated_at_idx" ON "ai_agent_execution"("status", "updated_at");

CREATE UNIQUE INDEX "ai_agent_execution_step_execution_id_seq_key" ON "ai_agent_execution_step"("execution_id", "seq");

CREATE INDEX "ai_tool_execution_execution_id_idx" ON "ai_tool_execution"("execution_id");

CREATE INDEX "ai_approval_execution_id_idx" ON "ai_approval"("execution_id");

CREATE INDEX "ai_approval_status_expires_at_idx" ON "ai_approval"("status", "expires_at");

ALTER TABLE "ai_agent_execution" ADD CONSTRAINT "ai_agent_execution_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_agent_execution_step" ADD CONSTRAINT "ai_agent_execution_step_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "ai_agent_execution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_tool_execution" ADD CONSTRAINT "ai_tool_execution_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "ai_agent_execution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_tool_execution" ADD CONSTRAINT "ai_tool_execution_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "ai_agent_execution_step"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ai_approval" ADD CONSTRAINT "ai_approval_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "ai_agent_execution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_approval" ADD CONSTRAINT "ai_approval_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;


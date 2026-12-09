-- AI-06: explainable job-to-candidate matches. Advisory only; never computed from protected attributes.
CREATE TABLE "candidate_match" (
    "id" UUID NOT NULL,
    "job_requirement_id" UUID NOT NULL,
    "candidate_profile_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "components" JSONB NOT NULL,
    "scorer_version" VARCHAR(20) NOT NULL,
    "inputs_hash" CHAR(64) NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_match_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "candidate_match_score_range" CHECK ("score" BETWEEN 0 AND 100)
);

CREATE INDEX "candidate_match_job_requirement_id_score_idx" ON "candidate_match"("job_requirement_id", "score" DESC);
CREATE UNIQUE INDEX "candidate_match_job_requirement_id_candidate_profile_id_key" ON "candidate_match"("job_requirement_id", "candidate_profile_id");

ALTER TABLE "candidate_match" ADD CONSTRAINT "candidate_match_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "candidate_match" ADD CONSTRAINT "candidate_match_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

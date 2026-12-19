-- Assessments carry their own questions (BM-08 assessments). Hand-trimmed: the generated drift
-- (dropping the hand-made trigram, HNSW and full-text indexes, and the generated search_vector
-- default) was removed, as in earlier migrations.
ALTER TABLE "assessment" ADD COLUMN IF NOT EXISTS "description" VARCHAR(500),
ADD COLUMN IF NOT EXISTS "questions" JSONB;

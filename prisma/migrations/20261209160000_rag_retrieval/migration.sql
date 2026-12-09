-- Talentra 2.0 — RAG retrieval and evaluation (milestone AI-05).
-- Hand-written from `prisma migrate diff`; known noise (trigram, HNSW and GIN index drops and the
-- generated search_vector default) removed.

-- Job passages are permission-filtered on the chunk itself, like candidate passages.
-- No foreign key: chunks are removed through their document, which cascades from the job.
ALTER TABLE "rag_chunk" ADD COLUMN "job_requirement_id" UUID;
CREATE INDEX "rag_chunk_job_requirement_id_idx" ON "rag_chunk"("job_requirement_id");

-- At most one derived document per candidate profile and per job.
CREATE UNIQUE INDEX "rag_document_one_profile_doc_uq" ON "rag_document" ("candidate_profile_id")
  WHERE "collection_id" = '01a25500-0000-7000-8000-000000000003';
CREATE UNIQUE INDEX "rag_document_one_job_doc_uq" ON "rag_document" ("job_requirement_id")
  WHERE "collection_id" = '01a25500-0000-7000-8000-000000000002';

CREATE TABLE "rag_evaluation" (
    "id" UUID NOT NULL,
    "run_by_id" UUID,
    "dataset_version" VARCHAR(40) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "k" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "metrics" JSONB,
    "per_query" JSONB,
    "error_message" VARCHAR(500),
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    CONSTRAINT "rag_evaluation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rag_evaluation_status_chk" CHECK ("status" IN ('running', 'succeeded', 'failed')),
    CONSTRAINT "rag_evaluation_k_chk" CHECK ("k" BETWEEN 1 AND 50)
);
CREATE INDEX "rag_evaluation_created_at_idx" ON "rag_evaluation"("created_at");
ALTER TABLE "rag_evaluation" ADD CONSTRAINT "rag_evaluation_run_by_id_fkey" FOREIGN KEY ("run_by_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

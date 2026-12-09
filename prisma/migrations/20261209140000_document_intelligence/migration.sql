-- Talentra 2.0 — document intelligence (milestone AI-04).
-- Generated with `prisma migrate diff`, reviewed by hand: trigram-index DROPs removed (they belong
-- to the integrity_constraints migration); search_vector made a generated column; vector and
-- full-text indexes, checks and the standard collections added.

-- CreateEnum
CREATE TYPE "rag_document_status" AS ENUM ('pending', 'processing', 'ready', 'failed');

-- CreateEnum
CREATE TYPE "rag_job_status" AS ENUM ('queued', 'running', 'succeeded', 'failed', 'skipped');

-- CreateTable
CREATE TABLE "rag_collection" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rag_collection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rag_document" (
    "id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "resume_id" UUID,
    "candidate_profile_id" UUID,
    "job_requirement_id" UUID,
    "organisation_id" UUID,
    "title" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "rag_document_status" NOT NULL DEFAULT 'pending',
    "error_code" VARCHAR(60),
    "error_message" VARCHAR(500),
    "page_count" INTEGER,
    "chunk_count" INTEGER NOT NULL DEFAULT 0,
    "embedding_model" VARCHAR(120),
    "metadata" JSONB,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rag_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rag_chunk" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "section" VARCHAR(60) NOT NULL,
    "page_from" INTEGER,
    "page_to" INTEGER,
    "content" TEXT NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "token_count" INTEGER NOT NULL,
    "candidate_profile_id" UUID,
    "embedding" vector(384),
    "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce("section", '') || ' ' || "content")) STORED,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rag_chunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rag_ingestion_job" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "status" "rag_job_status" NOT NULL DEFAULT 'queued',
    "stage" VARCHAR(40),
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "error_code" VARCHAR(60),
    "error_message" VARCHAR(500),
    "metrics" JSONB,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rag_ingestion_job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rag_collection_code_key" ON "rag_collection"("code");

-- CreateIndex
CREATE UNIQUE INDEX "rag_document_resume_id_key" ON "rag_document"("resume_id");

-- CreateIndex
CREATE INDEX "rag_document_collection_id_status_idx" ON "rag_document"("collection_id", "status");

-- CreateIndex
CREATE INDEX "rag_document_candidate_profile_id_idx" ON "rag_document"("candidate_profile_id");

-- CreateIndex
CREATE INDEX "rag_document_job_requirement_id_idx" ON "rag_document"("job_requirement_id");

-- CreateIndex
CREATE INDEX "rag_chunk_candidate_profile_id_idx" ON "rag_chunk"("candidate_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "rag_chunk_document_id_ordinal_key" ON "rag_chunk"("document_id", "ordinal");

-- CreateIndex
CREATE INDEX "rag_ingestion_job_document_id_created_at_idx" ON "rag_ingestion_job"("document_id", "created_at");

-- CreateIndex
CREATE INDEX "rag_ingestion_job_status_created_at_idx" ON "rag_ingestion_job"("status", "created_at");

-- AddForeignKey
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "rag_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_resume_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "resume"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_candidate_profile_id_fkey" FOREIGN KEY ("candidate_profile_id") REFERENCES "candidate_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_job_requirement_id_fkey" FOREIGN KEY ("job_requirement_id") REFERENCES "job_requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rag_chunk" ADD CONSTRAINT "rag_chunk_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "rag_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rag_ingestion_job" ADD CONSTRAINT "rag_ingestion_job_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "rag_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Approximate nearest-neighbour search on cosine distance (embeddings are L2-normalised).
CREATE INDEX "rag_chunk_embedding_hnsw_idx" ON "rag_chunk" USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
-- Full-text search for hybrid retrieval.
CREATE INDEX "rag_chunk_search_vector_idx" ON "rag_chunk" USING gin ("search_vector");

-- A document belongs to exactly one kind of owner, matching its collection's purpose.
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_one_owner_chk" CHECK (
  num_nonnulls("candidate_profile_id", "job_requirement_id", "organisation_id") <= 1
);
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_resume_owner_chk" CHECK (
  "resume_id" IS NULL OR "candidate_profile_id" IS NOT NULL
);
ALTER TABLE "rag_document" ADD CONSTRAINT "rag_document_counts_chk" CHECK (
  "chunk_count" >= 0 AND ("page_count" IS NULL OR "page_count" >= 0)
);
ALTER TABLE "rag_chunk" ADD CONSTRAINT "rag_chunk_counts_chk" CHECK (
  "ordinal" >= 0 AND "token_count" >= 0 AND ("page_from" IS NULL OR "page_from" >= 1) AND ("page_to" IS NULL OR "page_to" >= "page_from")
);
ALTER TABLE "rag_ingestion_job" ADD CONSTRAINT "rag_ingestion_job_attempt_chk" CHECK ("attempt" >= 1);

-- Standard collections (reference data; ids are fixed so every environment agrees).
INSERT INTO "rag_collection" ("id", "code", "name", "description") VALUES
  ('01a25500-0000-7000-8000-000000000001', 'resumes', 'Resumes', 'Uploaded candidate resumes, one document per resume version.'),
  ('01a25500-0000-7000-8000-000000000002', 'jobs', 'Job descriptions', 'Job requirements and their descriptions.'),
  ('01a25500-0000-7000-8000-000000000003', 'candidate_profiles', 'Candidate profiles', 'Structured profile data: experience, education, projects, certifications.'),
  ('01a25500-0000-7000-8000-000000000004', 'knowledge', 'Recruitment knowledge', 'Approved policy documents and FAQs.'),
  ('01a25500-0000-7000-8000-000000000005', 'workforce', 'Workforce intelligence', 'Generated analytics reports.')
ON CONFLICT ("code") DO NOTHING;

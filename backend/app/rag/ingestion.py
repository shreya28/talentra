"""
Document ingestion: validate → parse → normalise and redact → chunk → extract skills → embed → store.

Each run is a rag_ingestion_job row with per-stage timings. Runs are idempotent: an unchanged
document that is already embedded with the current model is skipped, and a re-run replaces the
document's chunks in one transaction, so readers never see a half-written document.
"""

import hashlib
import time
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.embeddings import embed_texts
from app.ai.privacy import redact_contact_details
from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.database.connection import sessionmaker
from app.database.models import RagChunk, RagCollection, RagDocument, RagIngestionJob, Resume
from app.rag import storage
from app.rag.chunking import chunk_blocks, injection_warnings
from app.rag.document_parser import ParseError, parse_document
from app.rag.skills import load_skill_patterns, match_skills

log = get_logger("talentra.rag.ingestion")


async def ensure_resume_document(db: AsyncSession, resume_id: UUID) -> UUID:
    """Creates (or returns) the rag_document for a resume version. Does not commit."""
    existing = await db.scalar(select(RagDocument.id).where(RagDocument.resume_id == resume_id))
    if existing:
        return existing
    resume = await db.get(Resume, resume_id)
    if resume is None or resume.deleted_at is not None:
        raise LookupError("resume not found")
    collection_id = await db.scalar(select(RagCollection.id).where(RagCollection.code == "resumes"))
    doc_id = uuid7()
    now = datetime.now(UTC)
    await db.execute(insert(RagDocument).values(
        id=doc_id, collection_id=collection_id, resume_id=resume.id, candidate_profile_id=resume.candidate_profile_id,
        title=resume.original_file_name[:255], mime_type=resume.mime_type, sha256=resume.sha256, status="pending",
        chunk_count=0, created_at=now, updated_at=now,
    ))
    return doc_id


class _Stages:
    def __init__(self) -> None:
        self.metrics: dict = {"stagesMs": {}}
        self.current = "start"
        self._t = time.perf_counter()

    def enter(self, stage: str) -> None:
        now = time.perf_counter()
        self.metrics["stagesMs"][self.current] = round((now - self._t) * 1000)
        self.current, self._t = stage, now

    def finish(self) -> dict:
        self.enter("done")
        self.metrics["stagesMs"].pop("start", None)
        self.metrics["stagesMs"].pop("done", None)
        self.metrics["totalMs"] = sum(self.metrics["stagesMs"].values())
        return self.metrics


async def ingest_document(document_id: UUID, *, force: bool = False) -> dict:
    s = get_settings()
    sm = sessionmaker()
    async with sm() as db:
        doc = await db.get(RagDocument, document_id)
        if doc is None:
            raise LookupError(f"document {document_id} not found")
        resume = await db.get(Resume, doc.resume_id) if doc.resume_id else None
        attempt = (await db.scalar(select(func.count()).select_from(RagIngestionJob).where(RagIngestionJob.document_id == document_id))) + 1
        job_id = uuid7()
        now = datetime.now(UTC)
        current_model = s.local_embedding_model if s.embedding_provider == "local" else getattr(s, f"{s.embedding_provider}_embedding_model")

        if (not force and doc.status == "ready" and resume is not None and doc.sha256 == resume.sha256
                and doc.embedding_model == current_model):
            await db.execute(insert(RagIngestionJob).values(id=job_id, document_id=document_id, status="skipped", stage="unchanged",
                                                            attempt=attempt, started_at=now, finished_at=now, created_at=now))
            await db.commit()
            return {"status": "skipped", "documentId": str(document_id), "jobId": str(job_id)}

        await db.execute(insert(RagIngestionJob).values(id=job_id, document_id=document_id, status="running", stage="read",
                                                        attempt=attempt, started_at=now, created_at=now))
        await db.execute(update(RagDocument).where(RagDocument.id == document_id).values(
            status="processing", error_code=None, error_message=None, updated_at=now))
        await db.commit()

    stages = _Stages()
    try:
        if resume is None or resume.deleted_at is not None:
            raise ParseError("source_deleted", "The resume was deleted before it could be processed.")
        stages.enter("read")
        data = storage.read_file(resume.storage_key)
        sha = hashlib.sha256(data).hexdigest()
        if sha != resume.sha256:
            raise ParseError("checksum_mismatch", "The stored file does not match the uploaded file. Upload it again.")

        stages.enter("parse")
        parsed = parse_document(data)
        stages.enter("redact")
        for block in parsed.blocks:
            block.text = redact_contact_details(block.text)

        stages.enter("chunk")
        chunks = chunk_blocks(parsed.blocks, target_tokens=s.chunk_target_tokens, max_tokens=s.chunk_max_tokens)
        if not chunks:
            raise ParseError("no_text", "No readable text was found in the document.")

        stages.enter("skills")
        async with sm() as db:
            skills = match_skills(chunks, await load_skill_patterns(db))
        warnings = injection_warnings(chunks)

        stages.enter("embed")
        embedded = await embed_texts([c.embedding_text() for c in chunks], purpose="rag.embed_resume",
                                     user_id=None, contains_personal_data=True)

        stages.enter("store")
        sections = list(dict.fromkeys(c.section for c in chunks))
        metadata = {
            "kind": parsed.kind,
            "sections": sections,
            "skills": skills,
            "characters": parsed.char_count,
            "injectionWarnings": warnings,
        }
        async with sm() as db, db.begin():
            await db.execute(delete(RagChunk).where(RagChunk.document_id == document_id))
            created = datetime.now(UTC)
            await db.execute(insert(RagChunk), [
                {"id": uuid7(), "document_id": document_id, "ordinal": c.ordinal, "section": c.section,
                 "page_from": c.page_from, "page_to": c.page_to, "content": c.content, "content_hash": c.content_hash,
                 "token_count": c.token_count, "candidate_profile_id": doc.candidate_profile_id,
                 "embedding": vector, "created_at": created}
                for c, vector in zip(chunks, embedded.vectors, strict=True)
            ])
            stages.metrics.update({"pages": parsed.page_count, "characters": parsed.char_count, "chunks": len(chunks),
                                   "sections": len(sections), "skillsMatched": len(skills),
                                   "embeddingTokens": embedded.input_tokens, "injectionWarnings": len(warnings)})
            metrics = stages.finish()
            done = datetime.now(UTC)
            await db.execute(update(RagDocument).where(RagDocument.id == document_id).values(
                status="ready", mime_type=parsed.mime_type, sha256=sha, page_count=parsed.page_count,
                chunk_count=len(chunks), embedding_model=embedded.model, metadata_=metadata, processed_at=done,
                error_code=None, error_message=None, updated_at=done))
            await db.execute(update(RagIngestionJob).where(RagIngestionJob.id == job_id).values(
                status="succeeded", stage="done", metrics=metrics, finished_at=done))
        log.info("document ingested", extra={"fields": {"document_id": str(document_id), "chunks": len(chunks),
                                                         "total_ms": metrics["totalMs"]}})
        return {"status": "succeeded", "documentId": str(document_id), "jobId": str(job_id), "metrics": metrics}

    except Exception as exc:
        code, message = ((exc.code, exc.message) if isinstance(exc, ParseError)
                         else ("processing_error", "Processing failed. It will be retried; if it keeps failing, upload the file again."))
        failed_at = datetime.now(UTC)
        async with sm() as db, db.begin():
            await db.execute(update(RagDocument).where(RagDocument.id == document_id).values(
                status="failed", error_code=code, error_message=message[:500], updated_at=failed_at))
            await db.execute(update(RagIngestionJob).where(RagIngestionJob.id == job_id).values(
                status="failed", stage=stages.current, error_code=code, error_message=message[:500],
                metrics=stages.finish(), finished_at=failed_at))
        if isinstance(exc, ParseError):
            log.info("document rejected", extra={"fields": {"document_id": str(document_id), "code": code}})
            return {"status": "failed", "documentId": str(document_id), "jobId": str(job_id), "errorCode": code}
        log.error("document ingestion failed", exc_info=exc, extra={"fields": {"document_id": str(document_id)}})
        raise

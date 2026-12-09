"""
Indexing of structured sources (candidate profiles and jobs) into the retrieval store, and the
periodic sync that keeps the index in step with the source tables.

Like resume ingestion, each run is a rag_ingestion_job row; unchanged text (same fingerprint and
embedding model) is skipped, and chunks are replaced in one transaction.
"""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import and_, delete, func, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.ai.embeddings import embed_texts
from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.database.connection import sessionmaker
from app.database.models import (
    CandidateCertification,
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateProject,
    CandidateSkill,
    JobRequirement,
    RagChunk,
    RagCollection,
    RagDocument,
    RagIngestionJob,
)
from app.rag.chunking import chunk_blocks, injection_warnings
from app.rag.sources import fingerprint, job_blocks, profile_blocks

log = get_logger("talentra.rag.indexing")
Kind = Literal["profile", "job"]
COLLECTION = {"profile": "candidate_profiles", "job": "jobs"}


def current_embedding_model() -> str:
    s = get_settings()
    return s.local_embedding_model if s.embedding_provider == "local" else getattr(s, f"{s.embedding_provider}_embedding_model")


async def _document(db, kind: Kind, source_id: UUID, title: str) -> RagDocument:
    owner = RagDocument.candidate_profile_id if kind == "profile" else RagDocument.job_requirement_id
    collection_id = await db.scalar(select(RagCollection.id).where(RagCollection.code == COLLECTION[kind]))
    doc = await db.scalar(select(RagDocument).where(RagDocument.collection_id == collection_id, owner == source_id))
    if doc is None:
        now = datetime.now(UTC)
        values = dict(id=uuid7(), collection_id=collection_id, title=title[:255], mime_type="text/plain", sha256="0" * 64,
                      status="pending", chunk_count=0, created_at=now, updated_at=now)
        values["candidate_profile_id" if kind == "profile" else "job_requirement_id"] = source_id
        # The partial unique index makes concurrent creation safe: the loser re-reads the winner's row.
        await db.execute(pg_insert(RagDocument).values(**values).on_conflict_do_nothing())
        doc = await db.scalar(select(RagDocument).where(RagDocument.collection_id == collection_id, owner == source_id))
    return doc


async def index_source(kind: Kind, source_id: UUID, *, force: bool = False) -> dict:
    sm = sessionmaker()
    async with sm() as db:
        blocks = await (profile_blocks(db, source_id) if kind == "profile" else job_blocks(db, source_id))
        if blocks is None:
            removed = await _remove(db, kind, source_id)
            await db.commit()
            return {"status": "removed" if removed else "missing", "source": str(source_id)}
        title = "Candidate profile" if kind == "profile" else (await db.get(JobRequirement, source_id)).title
        doc = await _document(db, kind, source_id, title)
        doc_id = doc.id
        sha = fingerprint(blocks)
        now = datetime.now(UTC)
        job_id = uuid7()
        attempt = (await db.scalar(select(func.count()).select_from(RagIngestionJob).where(RagIngestionJob.document_id == doc_id))) + 1
        if not force and doc.status == "ready" and doc.sha256 == sha and doc.embedding_model == current_embedding_model():
            # Text unchanged: mark it as checked so the sync does not pick it up again.
            await db.execute(update(RagDocument).where(RagDocument.id == doc_id).values(processed_at=now, updated_at=now))
            await db.execute(insert(RagIngestionJob).values(id=job_id, document_id=doc_id, status="skipped", stage="unchanged",
                                                            attempt=attempt, started_at=now, finished_at=now, created_at=now))
            await db.commit()
            return {"status": "skipped", "documentId": str(doc_id)}
        await db.execute(insert(RagIngestionJob).values(id=job_id, document_id=doc_id, status="running", stage="chunk",
                                                        attempt=attempt, started_at=now, created_at=now))
        await db.execute(update(RagDocument).where(RagDocument.id == doc_id).values(status="processing", updated_at=now))
        await db.commit()

    try:
        s = get_settings()
        chunks = chunk_blocks(blocks, target_tokens=s.chunk_target_tokens, max_tokens=s.chunk_max_tokens)
        embedded = await embed_texts([c.embedding_text() for c in chunks], purpose=f"rag.index_{kind}", user_id=None,
                                     contains_personal_data=kind == "profile") if chunks else None
        async with sm() as db, db.begin():
            await db.execute(delete(RagChunk).where(RagChunk.document_id == doc_id))
            if chunks:
                created = datetime.now(UTC)
                await db.execute(insert(RagChunk), [
                    {"id": uuid7(), "document_id": doc_id, "ordinal": c.ordinal, "section": c.section, "page_from": None,
                     "page_to": None, "content": c.content, "content_hash": c.content_hash, "token_count": c.token_count,
                     "candidate_profile_id": source_id if kind == "profile" else None,
                     "job_requirement_id": source_id if kind == "job" else None, "embedding": v, "created_at": created}
                    for c, v in zip(chunks, embedded.vectors, strict=True)
                ])
            done = datetime.now(UTC)
            meta = {"kind": kind, "sections": list(dict.fromkeys(c.section for c in chunks)),
                    "injectionWarnings": injection_warnings(chunks)}
            await db.execute(update(RagDocument).where(RagDocument.id == doc_id).values(
                status="ready", sha256=sha, chunk_count=len(chunks), metadata_=meta, processed_at=done, updated_at=done,
                embedding_model=embedded.model if embedded else current_embedding_model(), error_code=None, error_message=None))
            await db.execute(update(RagIngestionJob).where(RagIngestionJob.id == job_id).values(
                status="succeeded", stage="done", finished_at=done,
                metrics={"chunks": len(chunks), "embeddingTokens": embedded.input_tokens if embedded else 0}))
        return {"status": "succeeded", "documentId": str(doc_id), "chunks": len(chunks)}
    except Exception as exc:
        failed = datetime.now(UTC)
        async with sm() as db, db.begin():
            await db.execute(update(RagDocument).where(RagDocument.id == doc_id).values(
                status="failed", error_code="processing_error", error_message="Indexing failed; it will be retried.", updated_at=failed))
            await db.execute(update(RagIngestionJob).where(RagIngestionJob.id == job_id).values(
                status="failed", error_code="processing_error", error_message=type(exc).__name__, finished_at=failed))
        raise


async def _remove(db, kind: Kind, source_id: UUID) -> bool:
    owner = RagDocument.candidate_profile_id if kind == "profile" else RagDocument.job_requirement_id
    collection_id = select(RagCollection.id).where(RagCollection.code == COLLECTION[kind]).scalar_subquery()
    result = await db.execute(delete(RagDocument).where(RagDocument.collection_id == collection_id, owner == source_id))
    return bool(result.rowcount)


def _latest(fk, profile_id_col, ts):
    """Most recent change in a child table of the profile."""
    return select(func.max(ts)).where(fk == profile_id_col).scalar_subquery()


async def stale_sources(limit: int = 200) -> dict[str, list[UUID]]:
    """Profiles and jobs with no index, or changed since they were last indexed, plus deleted jobs."""
    async with sessionmaker()() as db:
        cp = CandidateProfile
        profiles_coll = select(RagCollection.id).where(RagCollection.code == "candidate_profiles").scalar_subquery()
        jobs_coll = select(RagCollection.id).where(RagCollection.code == "jobs").scalar_subquery()
        changed_at = func.greatest(
            cp.updated_at,
            _latest(CandidateExperience.candidate_profile_id, cp.id, CandidateExperience.updated_at),
            _latest(CandidateEducation.candidate_profile_id, cp.id, CandidateEducation.updated_at),
            _latest(CandidateProject.candidate_profile_id, cp.id, CandidateProject.updated_at),
            _latest(CandidateCertification.candidate_profile_id, cp.id, CandidateCertification.updated_at),
            _latest(CandidateSkill.candidate_profile_id, cp.id, CandidateSkill.created_at),
        )
        doc = RagDocument
        profiles = (await db.execute(
            select(cp.id).outerjoin(doc, and_(doc.candidate_profile_id == cp.id, doc.collection_id == profiles_coll))
            .where(or_(doc.id.is_(None), doc.processed_at.is_(None), doc.processed_at < changed_at))
            .order_by(cp.updated_at.desc()).limit(limit))).scalars().all()
        jr = JobRequirement
        jobs = (await db.execute(
            select(jr.id).outerjoin(doc, and_(doc.job_requirement_id == jr.id, doc.collection_id == jobs_coll))
            .where(jr.deleted_at.is_(None), or_(doc.id.is_(None), doc.processed_at.is_(None), doc.processed_at < jr.updated_at))
            .order_by(jr.updated_at.desc()).limit(limit))).scalars().all()
        deleted_jobs = (await db.execute(
            select(doc.job_requirement_id).join(jr, jr.id == doc.job_requirement_id)
            .where(doc.collection_id == jobs_coll, jr.deleted_at.is_not(None)).limit(limit))).scalars().all()
    return {"profiles": list(profiles), "jobs": list(jobs), "deletedJobs": list(deleted_jobs)}


async def sync_index(limit: int = 200) -> dict:
    todo = await stale_sources(limit)
    counts = {"profiles": 0, "jobs": 0, "skipped": 0, "removed": 0, "failed": 0}
    for kind, key in (("profile", "profiles"), ("job", "jobs")):
        for source_id in todo[key]:
            try:
                result = await index_source(kind, source_id)
                counts["skipped" if result["status"] == "skipped" else key] += 1
            except Exception:
                counts["failed"] += 1
                log.error("indexing failed", exc_info=True, extra={"fields": {"kind": kind, "source": str(source_id)}})
    async with sessionmaker()() as db:
        for job_id in todo["deletedJobs"]:
            counts["removed"] += int(await _remove(db, "job", job_id))
        await db.commit()
    return counts


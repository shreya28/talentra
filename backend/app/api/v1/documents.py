"""
Document intelligence endpoints (AI-04): resume upload, processing status, extracted sections and
skills, reprocessing, removal, and an ingestion-job view for platform administrators.

Candidates see everything extracted from their own resumes. Administrators see processing
metadata only, never resume text: they need to operate the pipeline, not read the documents.
Recruiter access to resume content arrives with permission-aware retrieval (AI-05).
"""

import asyncio
import hashlib
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import audit
from app.core.config import get_settings
from app.core.errors import ApiError, not_found
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.core.permissions import SessionUser
from app.core.security import require_permission
from app.database.connection import get_db
from app.database.models import (
    CandidateProfile,
    CandidateSkill,
    RagChunk,
    RagDocument,
    RagIngestionJob,
    Resume,
)
from app.rag import storage
from app.rag.document_parser import MIME, ParseError, sniff
from app.rag.ingestion import ensure_resume_document

router = APIRouter(prefix="/documents", tags=["documents"])
candidate = require_permission("candidate:own_profile")
platform_admin = require_permission("analytics:platform")
log = get_logger("talentra.documents")

RESUME_KINDS = {"pdf", "docx"}
_FILE_NAME = re.compile(r"[^\w.\- ()]+")


def _clean_file_name(name: str | None, kind: str) -> str:
    base = Path(name or "").name.strip() or f"resume.{kind}"
    base = _FILE_NAME.sub("_", base)[:200]
    return base if base.lower().endswith(f".{kind}") else f"{base}.{kind}"


async def _own_profile_id(db: AsyncSession, user: SessionUser, *, lock: bool = False) -> UUID:
    stmt = select(CandidateProfile.id).where(CandidateProfile.user_id == user.id)
    if lock:
        stmt = stmt.with_for_update()
    profile_id = await db.scalar(stmt)
    if profile_id is None:
        raise ApiError("NOT_FOUND", "Create your candidate profile before uploading a resume")
    return profile_id


async def _enqueue(document_id: UUID, *, force: bool = False) -> bool:
    """Hands a document to the worker. Returns False (and leaves it pending) if the queue is down."""
    from app.workers.celery_app import celery

    try:
        await asyncio.wait_for(asyncio.to_thread(
            celery.send_task, "talentra.rag.ingest_document", args=[str(document_id)], kwargs={"force": force}), 5)
        return True
    except Exception:
        log.error("could not queue document for processing", exc_info=True,
                  extra={"fields": {"document_id": str(document_id)}})
        return False


def _document_summary(doc: RagDocument | None) -> dict:
    if doc is None:
        return {"status": "not_processed", "message": "This resume has not been processed. Use reprocess to read it."}
    meta = doc.metadata_ or {}
    return {
        "documentId": str(doc.id),
        "status": doc.status,
        "errorCode": doc.error_code,
        "message": doc.error_message,
        "pages": doc.page_count,
        "chunks": doc.chunk_count,
        "sections": meta.get("sections", []),
        "skills": meta.get("skills", []),
        "injectionWarnings": len(meta.get("injectionWarnings", [])),
        "processedAt": doc.processed_at.isoformat() if doc.processed_at else None,
    }


def _resume_row(r: Resume) -> dict:
    return {"id": str(r.id), "label": r.label, "version": r.version, "fileName": r.original_file_name,
            "mimeType": r.mime_type, "sizeBytes": r.size_bytes, "isPrimary": r.is_primary,
            "uploadedAt": r.created_at.isoformat()}


async def _load_resume(db: AsyncSession, resume_id: UUID, user: SessionUser, *, allow_admin: bool) -> Resume:
    resume = await db.get(Resume, resume_id)
    if resume is None or resume.deleted_at is not None:
        raise not_found("Resume")
    if allow_admin and user.role in ("admin", "super_admin"):
        return resume
    owner = await db.scalar(select(CandidateProfile.user_id).where(CandidateProfile.id == resume.candidate_profile_id))
    if owner != user.id:
        raise not_found("Resume")  # same answer as missing, so other candidates' resumes are not disclosed
    return resume


@router.get("/resumes", summary="My resumes with processing status")
async def list_resumes(user: SessionUser = Depends(candidate), db: AsyncSession = Depends(get_db)) -> dict:
    profile_id = await _own_profile_id(db, user)
    rows = (await db.execute(
        select(Resume, RagDocument).outerjoin(RagDocument, RagDocument.resume_id == Resume.id)
        .where(Resume.candidate_profile_id == profile_id, Resume.deleted_at.is_(None))
        .order_by(Resume.is_primary.desc(), Resume.version.desc())
    )).all()
    return {"data": [{**_resume_row(r), "processing": _document_summary(d)} for r, d in rows]}


@router.post("/resumes", status_code=202, summary="Upload a resume (PDF or Word); processing runs in the background")
async def upload_resume(
    request: Request,
    file: Annotated[UploadFile, File(description="PDF or .docx, up to 5 MB")],
    label: Annotated[str | None, Form(max_length=120)] = None,
    make_primary: Annotated[bool, Form(alias="makePrimary")] = True,
    user: SessionUser = Depends(candidate),
    db: AsyncSession = Depends(get_db),
) -> dict:
    s = get_settings()
    data = await file.read(s.max_document_bytes + 1)
    if len(data) > s.max_document_bytes:
        raise ApiError("VALIDATION_FAILED", f"The file is larger than {s.max_document_bytes // (1024 * 1024)} MB",
                       [{"path": "file", "message": "File too large"}])
    if not data:
        raise ApiError("VALIDATION_FAILED", "The file is empty", [{"path": "file", "message": "Empty file"}])
    try:
        kind = sniff(data)
    except ParseError as exc:
        raise ApiError("VALIDATION_FAILED", exc.message, [{"path": "file", "message": exc.code}]) from exc
    if kind not in RESUME_KINDS:
        raise ApiError("VALIDATION_FAILED", "Upload your resume as a PDF or Word (.docx) file",
                       [{"path": "file", "message": "unsupported_type"}])

    sha = hashlib.sha256(data).hexdigest()
    profile_id = await _own_profile_id(db, user, lock=True)  # serialises version numbering per candidate
    duplicate = await db.scalar(select(Resume.id).where(
        Resume.candidate_profile_id == profile_id, Resume.sha256 == sha, Resume.deleted_at.is_(None)))
    if duplicate:
        raise ApiError("CONFLICT", "You have already uploaded this file", {"resumeId": str(duplicate)})

    version = (await db.scalar(select(func.max(Resume.version)).where(Resume.candidate_profile_id == profile_id)) or 0) + 1
    has_primary = await db.scalar(select(Resume.id).where(
        Resume.candidate_profile_id == profile_id, Resume.is_primary.is_(True), Resume.deleted_at.is_(None)))
    primary = make_primary or has_primary is None
    resume_id = uuid7()
    key = f"resumes/{profile_id}/{resume_id}.{kind}"
    file_name = _clean_file_name(file.filename, kind)

    # Write the file first (atomically), then the rows; a failed transaction removes the file.
    path = storage.path_for(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    tmp.write_bytes(data)
    os.replace(tmp, path)
    try:
        if primary:
            await db.execute(update(Resume).where(Resume.candidate_profile_id == profile_id, Resume.is_primary.is_(True))
                             .values(is_primary=False))
        await db.execute(insert(Resume).values(
            id=resume_id, candidate_profile_id=profile_id, label=(label or "").strip()[:120] or f"Resume v{version}",
            version=version, storage_key=key, original_file_name=file_name, mime_type=MIME[kind],
            size_bytes=len(data), sha256=sha, is_primary=primary, created_at=datetime.now(UTC)))
        document_id = await ensure_resume_document(db, resume_id)
        await audit(db, actor=user, action="resume.upload", entity_type="resume", entity_id=resume_id,
                    metadata={"version": version, "sizeBytes": len(data), "kind": kind},
                    ip=request.client.host if request.client else None)
        await db.commit()
    except BaseException:
        path.unlink(missing_ok=True)
        raise

    queued = await _enqueue(document_id)
    resume = await db.get(Resume, resume_id)
    doc = await db.get(RagDocument, document_id)
    return {"data": {**_resume_row(resume), "processing": {**_document_summary(doc), "queued": queued}}}


@router.get("/resumes/{resume_id}", summary="What was extracted from a resume")
async def resume_detail(resume_id: UUID, user: SessionUser = Depends(require_permission("job:read_published")),
                        db: AsyncSession = Depends(get_db)) -> dict:
    resume = await _load_resume(db, resume_id, user, allow_admin=True)
    doc = await db.scalar(select(RagDocument).where(RagDocument.resume_id == resume.id))
    jobs = [] if doc is None else (await db.execute(
        select(RagIngestionJob).where(RagIngestionJob.document_id == doc.id)
        .order_by(RagIngestionJob.created_at.desc()).limit(5))).scalars().all()
    body: dict = {
        **_resume_row(resume),
        "processing": _document_summary(doc),
        "history": [{"status": j.status, "stage": j.stage, "attempt": j.attempt, "errorCode": j.error_code,
                     "metrics": j.metrics, "finishedAt": j.finished_at.isoformat() if j.finished_at else None}
                    for j in jobs],
    }
    is_owner = user.role not in ("admin", "super_admin") or await db.scalar(
        select(CandidateProfile.user_id).where(CandidateProfile.id == resume.candidate_profile_id)) == user.id
    if is_owner and doc is not None and doc.status == "ready":
        chunks = (await db.execute(select(RagChunk.section, RagChunk.content, RagChunk.page_from)
                                   .where(RagChunk.document_id == doc.id).order_by(RagChunk.ordinal))).all()
        body["passages"] = [{"section": c.section, "text": c.content, "page": c.page_from} for c in chunks]
        owned = set((await db.execute(select(CandidateSkill.skill_id).where(
            CandidateSkill.candidate_profile_id == resume.candidate_profile_id))).scalars().all())
        for skill in body["processing"]["skills"]:
            skill["onProfile"] = UUID(skill["skillId"]) in owned
    return {"data": body}


@router.post("/resumes/{resume_id}/reprocess", status_code=202, summary="Process a resume again")
async def reprocess(resume_id: UUID, request: Request, user: SessionUser = Depends(require_permission("job:read_published")),
                    db: AsyncSession = Depends(get_db)) -> dict:
    resume = await _load_resume(db, resume_id, user, allow_admin=True)
    document_id = await ensure_resume_document(db, resume.id)
    await db.execute(update(RagDocument).where(RagDocument.id == document_id).values(status="pending", updated_at=datetime.now(UTC)))
    await audit(db, actor=user, action="resume.reprocess", entity_type="resume", entity_id=resume.id,
                ip=request.client.host if request.client else None)
    await db.commit()
    queued = await _enqueue(document_id, force=True)
    if not queued:
        raise ApiError("UNAVAILABLE", "Processing is temporarily unavailable. Try again in a few minutes.",
                       {"reason": "queue_unavailable"})
    return {"data": {"documentId": str(document_id), "status": "pending", "queued": True}}


class ApplySkills(BaseModel):
    skill_ids: list[UUID] = Field(alias="skillIds", min_length=1, max_length=50)


@router.post("/resumes/{resume_id}/apply-skills", summary="Add skills found in my resume to my profile")
async def apply_skills(resume_id: UUID, body: ApplySkills, request: Request, user: SessionUser = Depends(candidate),
                       db: AsyncSession = Depends(get_db)) -> dict:
    resume = await _load_resume(db, resume_id, user, allow_admin=False)
    doc = await db.scalar(select(RagDocument).where(RagDocument.resume_id == resume.id, RagDocument.status == "ready"))
    found = {s["skillId"] for s in ((doc.metadata_ or {}).get("skills", []) if doc else [])}
    chosen = [s for s in body.skill_ids if str(s) in found]
    if not chosen:
        raise ApiError("VALIDATION_FAILED", "Choose skills that were found in this resume",
                       [{"path": "skillIds", "message": "Not found in this resume"}])
    result = await db.execute(
        pg_insert(CandidateSkill).values([
            {"candidate_profile_id": resume.candidate_profile_id, "skill_id": s, "proficiency": 3,
             "created_at": datetime.now(UTC)} for s in chosen
        ]).on_conflict_do_nothing().returning(CandidateSkill.skill_id))
    added = [str(s) for s in result.scalars().all()]
    await audit(db, actor=user, action="profile.skills_from_resume", entity_type="resume", entity_id=resume.id,
                metadata={"added": len(added)}, ip=request.client.host if request.client else None)
    await db.commit()
    return {"data": {"added": added, "alreadyOnProfile": len(chosen) - len(added)}}


@router.delete("/resumes/{resume_id}", summary="Remove a resume and everything extracted from it")
async def remove_resume(resume_id: UUID, request: Request, user: SessionUser = Depends(candidate),
                        db: AsyncSession = Depends(get_db)) -> dict:
    resume = await _load_resume(db, resume_id, user, allow_admin=False)
    now = datetime.now(UTC)
    # Extracted passages and vectors are deleted outright. The resume row is soft-deleted and its
    # file kept, because applications already submitted with it still reference it.
    await db.execute(delete(RagDocument).where(RagDocument.resume_id == resume.id))
    await db.execute(update(Resume).where(Resume.id == resume.id).values(deleted_at=now, is_primary=False))
    promoted = None
    if resume.is_primary:
        promoted = await db.scalar(select(Resume.id).where(
            Resume.candidate_profile_id == resume.candidate_profile_id, Resume.deleted_at.is_(None))
            .order_by(Resume.version.desc()).limit(1))
        if promoted:
            await db.execute(update(Resume).where(Resume.id == promoted).values(is_primary=True))
    await audit(db, actor=user, action="resume.remove", entity_type="resume", entity_id=resume.id,
                ip=request.client.host if request.client else None)
    await db.commit()
    return {"data": {"removed": str(resume.id), "newPrimary": str(promoted) if promoted else None}}


@router.get("/ingestion-jobs", summary="Document processing jobs (platform administrators)")
async def ingestion_jobs(
    status: str | None = Query(None, pattern="^(queued|running|succeeded|failed|skipped)$"),
    limit: int = Query(50, ge=1, le=200),
    _: SessionUser = Depends(platform_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    # File names are personal data and are not returned; ids are enough to operate the pipeline.
    stmt = select(RagIngestionJob).order_by(RagIngestionJob.created_at.desc()).limit(limit)
    if status:
        stmt = stmt.where(RagIngestionJob.status == status)
    rows = (await db.execute(stmt)).scalars().all()
    counts = dict((await db.execute(select(RagIngestionJob.status, func.count()).group_by(RagIngestionJob.status))).all())
    docs = dict((await db.execute(select(RagDocument.status, func.count()).group_by(RagDocument.status))).all())
    return {
        "data": [{"id": str(j.id), "documentId": str(j.document_id), "status": j.status, "stage": j.stage,
                  "attempt": j.attempt, "errorCode": j.error_code, "metrics": j.metrics,
                  "createdAt": j.created_at.isoformat(), "finishedAt": j.finished_at.isoformat() if j.finished_at else None}
                 for j in rows],
        "meta": {"jobsByStatus": counts, "documentsByStatus": docs},
    }

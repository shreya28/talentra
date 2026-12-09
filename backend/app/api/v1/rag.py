"""
Retrieval endpoints (AI-05): permission-aware search, grounded answers with citations, index
status and sync, and retrieval evaluations.

Every signed-in user may search; what they can retrieve is decided inside the SQL by their role
(see app.rag.retrieval). When results include another person's candidate data the read is
audited (counts only; the query text is not stored because it may itself contain personal data).
"""

import asyncio
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import audit
from app.core.errors import ApiError, not_found
from app.core.logging import get_logger
from app.core.permissions import SessionUser, is_platform_admin
from app.core.security import require_permission
from app.database.connection import get_db
from app.database.models import RagChunk, RagCollection, RagDocument, RagEvaluation
from app.rag.answer import answer_question
from app.rag.indexing import stale_sources
from app.rag.retrieval import COLLECTIONS, RetrievalResult, retrieve, touches_candidate_data

router = APIRouter(prefix="/rag", tags=["retrieval"])
signed_in = require_permission("job:read_published")  # every role that can sign in
platform_admin = require_permission("analytics:platform")
log = get_logger("talentra.rag.api")
Collection = Literal["resumes", "candidate_profiles", "jobs", "knowledge", "workforce"]


class SearchBody(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    collections: list[Collection] | None = Field(default=None, max_length=5)
    limit: int = Field(default=8, ge=1, le=20)
    mode: Literal["vector", "keyword", "hybrid"] = "hybrid"
    rerank: bool = True


class AnswerBody(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    collections: list[Collection] | None = Field(default=None, max_length=5)


def _meta(result: RetrievalResult, user: SessionUser) -> dict:
    meta = {"mode": result.mode, "reranked": result.reranker != "none", "timingsMs": result.timings_ms,
            "candidatesConsidered": result.candidates_considered}
    if is_platform_admin(user):  # model names are internal
        meta["reranker"] = result.reranker
    return meta


async def _audit_read(db: AsyncSession, request: Request, user: SessionUser, action: str, result: RetrievalResult) -> None:
    if touches_candidate_data(result.hits, user):
        people = {h.candidate_profile_id for h in result.hits if h.candidate_profile_id}
        await audit(db, actor=user, action=action, entity_type="rag", metadata={
            "results": len(result.hits), "candidates": len(people),
            "collections": sorted({h.collection for h in result.hits})}, ip=request.client.host if request.client else None)
        await db.commit()


@router.post("/search", summary="Search documents you are allowed to see")
async def search(body: SearchBody, request: Request, user: SessionUser = Depends(signed_in),
                 db: AsyncSession = Depends(get_db)) -> dict:
    result = await retrieve(db, user, body.query.strip(), k=body.limit, collections=body.collections,
                            mode=body.mode, rerank=body.rerank)
    await _audit_read(db, request, user, "rag.search", result)
    return {"data": [h.as_dict() for h in result.hits], "meta": _meta(result, user)}


@router.post("/answer", summary="Answer a question from documents you are allowed to see, with citations")
async def answer(body: AnswerBody, request: Request, user: SessionUser = Depends(signed_in),
                 db: AsyncSession = Depends(get_db)) -> dict:
    result = await retrieve(db, user, body.question.strip(), k=6, collections=body.collections)
    await _audit_read(db, request, user, "rag.answer", result)
    out = await answer_question(body.question.strip(), result.hits, user_id=user.id)
    model = out.pop("_model", None)
    if model and is_platform_admin(user):
        out["model"] = model
    labels = dict(zip(out.get("used", []), result.hits, strict=False))
    out["sources"] = [{"label": label, **hit.as_dict()} for label, hit in labels.items()] or [h.as_dict() for h in result.hits]
    return {"data": out, "meta": _meta(result, user)}


@router.get("/index", summary="Index status by collection (platform administrators)")
async def index_status(_: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    docs = (await db.execute(
        select(RagCollection.code, RagDocument.status, func.count(RagDocument.id))
        .join(RagDocument, RagDocument.collection_id == RagCollection.id).group_by(RagCollection.code, RagDocument.status))).all()
    chunks = dict((await db.execute(
        select(RagCollection.code, func.count(RagChunk.id)).join(RagDocument, RagDocument.collection_id == RagCollection.id)
        .join(RagChunk, RagChunk.document_id == RagDocument.id).group_by(RagCollection.code))).all())
    pending = await stale_sources(limit=10_000)
    by_collection: dict[str, dict] = {code: {"documents": {}, "chunks": chunks.get(code, 0)} for code in COLLECTIONS}
    for code, status, n in docs:
        by_collection[code]["documents"][status] = n
    return {"data": {"collections": by_collection,
                     "waitingToIndex": {"profiles": len(pending["profiles"]), "jobs": len(pending["jobs"]),
                                        "deletedJobs": len(pending["deletedJobs"])}}}


async def _send(task: str, **kwargs) -> None:
    from app.workers.celery_app import celery

    try:
        await asyncio.wait_for(asyncio.to_thread(celery.send_task, task, kwargs=kwargs), 5)
    except Exception as exc:
        log.error("could not queue task", exc_info=True, extra={"fields": {"task": task}})
        raise ApiError("UNAVAILABLE", "Background processing is unavailable. Try again in a few minutes.",
                       {"reason": "queue_unavailable"}) from exc


@router.post("/index/sync", status_code=202, summary="Index new and changed profiles and jobs now")
async def sync_now(request: Request, user: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    await _send("talentra.rag.sync_index", limit=500)
    await audit(db, actor=user, action="rag.index_sync", entity_type="rag", ip=request.client.host if request.client else None)
    await db.commit()
    return {"data": {"queued": True}}


@router.post("/evaluations", status_code=202, summary="Run the retrieval evaluation (platform administrators)")
async def start_evaluation(request: Request, k: int = Query(5, ge=1, le=20), user: SessionUser = Depends(platform_admin),
                           db: AsyncSession = Depends(get_db)) -> dict:
    await _send("talentra.rag.run_evaluation", run_by_id=str(user.id), k=k)
    await audit(db, actor=user, action="rag.evaluation_start", entity_type="rag", metadata={"k": k},
                ip=request.client.host if request.client else None)
    await db.commit()
    return {"data": {"queued": True}}


def _evaluation(e: RagEvaluation, *, detail: bool) -> dict:
    out = {"id": str(e.id), "status": e.status, "datasetVersion": e.dataset_version, "k": e.k, "config": e.config,
           "metrics": e.metrics, "error": e.error_message, "durationMs": e.duration_ms,
           "createdAt": e.created_at.isoformat(), "finishedAt": e.finished_at.isoformat() if e.finished_at else None}
    if detail:
        out["perQuery"] = e.per_query
    return out


@router.get("/evaluations", summary="Recent retrieval evaluations (platform administrators)")
async def list_evaluations(limit: int = Query(10, ge=1, le=50), _: SessionUser = Depends(platform_admin),
                           db: AsyncSession = Depends(get_db)) -> dict:
    from app.rag.evaluation import fail_interrupted

    if await fail_interrupted(db):
        await db.commit()
    rows = (await db.execute(select(RagEvaluation).order_by(RagEvaluation.created_at.desc()).limit(limit))).scalars().all()
    return {"data": [_evaluation(e, detail=False) for e in rows]}


@router.get("/evaluations/{evaluation_id}", summary="One evaluation with per-query results")
async def get_evaluation(evaluation_id: UUID, _: SessionUser = Depends(platform_admin), db: AsyncSession = Depends(get_db)) -> dict:
    e = await db.get(RagEvaluation, evaluation_id)
    if e is None:
        raise not_found("Evaluation")
    return {"data": _evaluation(e, detail=True)}

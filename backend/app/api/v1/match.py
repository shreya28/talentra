"""
Match endpoints (AI-06): explainable scores for a job's applicants, suggested candidates, a
refresh, and the bias monitor.

Scores are advisory: nothing here changes an application. Who may see a score follows the same
rules as the pipeline: the application must be one the viewer may work (workable_applications,
which honours assignments, consultancy sourcing and blocks). Candidates do not see their own
scores. Reading another person's match is audited.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import audit
from app.core.errors import forbidden, not_found
from app.core.permissions import SessionUser, has_permission, workable_applications, workable_jobs
from app.core.security import current_user, require_permission
from app.database.connection import get_db
from app.database.models import Application, CandidateMatch, CandidateProfile, City, JobRequirement, RagChunk
from app.matching.monitor import bias_report
from app.matching.scorer import SCORER_VERSION
from app.matching.service import suggest_candidates

router = APIRouter(prefix="/match", tags=["matching"])
platform_admin = require_permission("analytics:platform")
ADVISORY = "Advisory only. Scores support people's judgement; they never move or reject a candidate."


async def pipeline_user(user: SessionUser = Depends(current_user)) -> SessionUser:
    if not (has_permission(user.role, "application:manage") or has_permission(user.role, "application:shortlist")):
        raise forbidden()
    return user


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


async def _workable_job(db: AsyncSession, request: Request, user: SessionUser, job_id: UUID) -> JobRequirement:
    job = await db.scalar(select(JobRequirement).where(JobRequirement.id == job_id, workable_jobs(user)))
    if job is None:
        await audit(db, actor=user, action="job.access_denied", entity_type="job_requirement", entity_id=job_id,
                    outcome="denied", ip=_ip(request))
        await db.commit()
        raise not_found("Job requirement")
    return job


async def _with_snippets(db: AsyncSession, components: list[dict]) -> list[dict]:
    """Adds the passage text behind the semantic part. Read at request time, after the
    permission check, so stored matches never hold candidate text."""
    out = []
    for part in components:
        part = dict(part)
        if part["key"] == "semantic" and part["evidence"]:
            ids = [UUID(p["chunkId"]) for p in part["evidence"]]
            text = dict((await db.execute(select(RagChunk.id, RagChunk.content).where(RagChunk.id.in_(ids)))).all())
            part["evidence"] = [{**p, "text": (text.get(UUID(p["chunkId"])) or "")[:280]} for p in part["evidence"]
                                if UUID(p["chunkId"]) in text]
        out.append(part)
    return out


@router.get("/applications/{application_id}", summary="Explained match score for one application")
async def application_match(application_id: UUID, request: Request, user: SessionUser = Depends(pipeline_user),
                            db: AsyncSession = Depends(get_db)) -> dict:
    app = await db.scalar(select(Application).where(Application.id == application_id, workable_applications(user)))
    if app is None:
        await audit(db, actor=user, action="application.access_denied", entity_type="application",
                    entity_id=application_id, outcome="denied", ip=_ip(request))
        await db.commit()
        raise not_found("Application")
    m = await db.scalar(select(CandidateMatch).where(CandidateMatch.job_requirement_id == app.job_requirement_id,
                                                     CandidateMatch.candidate_profile_id == app.candidate_profile_id))
    await audit(db, actor=user, action="match.view", entity_type="application", entity_id=application_id,
                metadata={"scored": m is not None}, ip=_ip(request))
    await db.commit()
    if m is None:
        return {"data": {"status": "pending", "message": "This applicant has not been scored yet. Scores refresh every few minutes."}}
    return {"data": {
        "status": "scored", "applicationId": str(application_id), "score": m.score,
        "components": await _with_snippets(db, m.components), "computedAt": m.computed_at.isoformat(),
        "current": m.scorer_version == SCORER_VERSION, "note": ADVISORY,
    }}


@router.get("/jobs/{job_id}", summary="Match scores for a job's applicants")
async def job_matches(job_id: UUID, request: Request, user: SessionUser = Depends(pipeline_user),
                      db: AsyncSession = Depends(get_db)) -> dict:
    await _workable_job(db, request, user, job_id)
    rows = (await db.execute(
        select(Application.id, CandidateMatch.score, CandidateMatch.computed_at)
        .join(CandidateMatch, (CandidateMatch.job_requirement_id == Application.job_requirement_id)
              & (CandidateMatch.candidate_profile_id == Application.candidate_profile_id))
        .where(Application.job_requirement_id == job_id, workable_applications(user))
        .order_by(CandidateMatch.score.desc()))).all()
    return {"data": [{"applicationId": str(r.id), "score": r.score, "computedAt": r.computed_at.isoformat()} for r in rows],
            "meta": {"note": ADVISORY}}


@router.post("/jobs/{job_id}/refresh", status_code=202, summary="Re-score a job's applicants now")
async def refresh_job(job_id: UUID, request: Request, user: SessionUser = Depends(pipeline_user),
                      db: AsyncSession = Depends(get_db)) -> dict:
    from app.api.v1.rag import _send

    await _workable_job(db, request, user, job_id)
    await _send("talentra.match.score_job", job_id=str(job_id))
    await audit(db, actor=user, action="match.refresh", entity_type="job_requirement", entity_id=job_id, ip=_ip(request))
    await db.commit()
    return {"data": {"queued": True}}


@router.get("/jobs/{job_id}/suggestions", summary="Suggested candidates who have not applied")
async def job_suggestions(job_id: UUID, request: Request, limit: int = Query(10, ge=1, le=20),
                          user: SessionUser = Depends(require_permission("candidate:search")),
                          db: AsyncSession = Depends(get_db)) -> dict:
    await _workable_job(db, request, user, job_id)
    ranked = await suggest_candidates(db, user, job_id, limit=limit)
    ids = [pid for pid, _ in ranked]
    info = {r.id: r for r in (await db.execute(
        select(CandidateProfile.id, CandidateProfile.headline, CandidateProfile.total_experience_months, City.name.label("city"))
        .outerjoin(City, City.id == CandidateProfile.city_id).where(CandidateProfile.id.in_(ids)))).all()} if ids else {}
    await audit(db, actor=user, action="match.suggestions", entity_type="job_requirement", entity_id=job_id,
                metadata={"candidates": len(ids)}, ip=_ip(request))
    await db.commit()
    data = [{
        "candidateProfileId": str(pid), "headline": info[pid].headline, "experienceMonths": info[pid].total_experience_months,
        "city": info[pid].city, "score": r.score,
        "components": [{k: c[k] for k in ("key", "label", "status", "score", "summary", "effectiveWeight")} for c in r.components],
    } for pid, r in ranked]
    return {"data": data, "meta": {"note": ADVISORY + " Suggestions are recalculated on each request and not stored."}}


@router.get("/monitor", summary="Score distributions by gender and age band (platform administrators)")
async def monitor(job_id: UUID | None = Query(None, alias="jobId"), _: SessionUser = Depends(platform_admin),
                  db: AsyncSession = Depends(get_db)) -> dict:
    return {"data": await bias_report(db, job_id)}

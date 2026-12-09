"""
Scores applicants against their job, stores the result with its explanation, and keeps scores
current. A match is recomputed only when its inputs change (compared by hash), so unchanged
candidates cost a read, not a write.
"""

import dataclasses
import hashlib
import json
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ids import uuid7
from app.core.logging import get_logger
from app.core.permissions import SessionUser, searchable_candidates
from app.database.connection import sessionmaker
from app.database.models import Application, CandidateMatch, CandidateProfile, JobRequirement, RagChunk, RagCollection, RagDocument
from app.matching import facts
from app.matching.scorer import SCORER_VERSION, CandidateFacts, JobFacts, MatchResult, score_match

log = get_logger("talentra.matching")


def _jsonable(value):
    if dataclasses.is_dataclass(value):
        return _jsonable(dataclasses.asdict(value))
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in sorted(value.items(), key=lambda kv: str(kv[0]))}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    if isinstance(value, UUID):
        return str(value)
    return value


def inputs_hash(job: JobFacts, cand: CandidateFacts, semantic, related) -> str:
    payload = {"v": SCORER_VERSION, "job": _jsonable(job), "cand": _jsonable(cand),
               "semantic": _jsonable(semantic), "related": _jsonable(related)}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()


async def evaluate(db: AsyncSession, job: JobFacts, cands: dict[UUID, CandidateFacts],
                   resumes: dict[UUID, UUID], vector) -> dict[UUID, tuple[MatchResult, str]]:
    out = {}
    for pid, cand in cands.items():
        semantic = await facts.semantic_evidence(db, vector, pid, resumes.get(pid))
        related = await facts.related_skills(job, cand)
        out[pid] = (score_match(job, cand, semantic=semantic, related=related), inputs_hash(job, cand, semantic, related))
    return out


async def score_job(job_id: UUID, *, force: bool = False) -> dict:
    """Scores every applicant to one job and stores changed results."""
    counts = {"scored": 0, "unchanged": 0, "removed": 0}
    async with sessionmaker()() as db:
        job = await facts.load_job(db, job_id)
        if job is None:
            res = await db.execute(CandidateMatch.__table__.delete().where(CandidateMatch.job_requirement_id == job_id))
            await db.commit()
            return {**counts, "removed": res.rowcount or 0, "status": "job_missing"}
        apps = (await db.execute(select(Application.candidate_profile_id, Application.resume_id)
                                 .where(Application.job_requirement_id == job_id))).all()
        resume_for = {a.candidate_profile_id: a.resume_id for a in apps}
        cands = await facts.load_candidates(db, list(resume_for), resume_for)
        resumes = await facts.chosen_resumes(db, list(resume_for), resume_for)
        existing = {m.candidate_profile_id: m for m in (await db.execute(
            select(CandidateMatch).where(CandidateMatch.job_requirement_id == job_id))).scalars()}
        results = await evaluate(db, job, cands, resumes, await facts.job_vector(db, job_id))
        now = datetime.now(UTC)
        for pid, (result, digest) in results.items():
            old = existing.get(pid)
            if old is not None and old.inputs_hash == digest and old.scorer_version == SCORER_VERSION and not force:
                old.computed_at = now  # inputs re-checked; nothing to rewrite
                counts["unchanged"] += 1
                continue
            stmt = pg_insert(CandidateMatch).values(
                id=uuid7(), job_requirement_id=job_id, candidate_profile_id=pid, score=result.score,
                components=result.components, scorer_version=SCORER_VERSION, inputs_hash=digest, computed_at=now)
            await db.execute(stmt.on_conflict_do_update(
                index_elements=["job_requirement_id", "candidate_profile_id"],
                set_={"score": stmt.excluded.score, "components": stmt.excluded.components,
                      "scorer_version": stmt.excluded.scorer_version, "inputs_hash": stmt.excluded.inputs_hash,
                      "computed_at": stmt.excluded.computed_at}))
            counts["scored"] += 1
        gone = set(existing) - set(results)  # application removed
        if gone:
            await db.execute(CandidateMatch.__table__.delete().where(CandidateMatch.job_requirement_id == job_id,
                                                                     CandidateMatch.candidate_profile_id.in_(gone)))
            counts["removed"] = len(gone)
        await db.commit()
    return {**counts, "status": "succeeded"}


async def stale_jobs(limit: int = 50) -> list[UUID]:
    """Jobs with an applicant whose match is missing, outdated, or older than its inputs."""
    a, m = Application, CandidateMatch
    job_doc_at = (select(func.max(RagDocument.processed_at)).where(RagDocument.job_requirement_id == a.job_requirement_id)
                  .scalar_subquery())
    changed = func.greatest(a.applied_at, facts.latest_change(a.candidate_profile_id),
                            select(JobRequirement.updated_at).where(JobRequirement.id == a.job_requirement_id).scalar_subquery(),
                            job_doc_at)
    stale = (select(a.job_requirement_id)
             .outerjoin(m, and_(m.job_requirement_id == a.job_requirement_id, m.candidate_profile_id == a.candidate_profile_id))
             .where(or_(m.id.is_(None), m.scorer_version != SCORER_VERSION, m.computed_at < changed)))
    orphaned = (select(m.job_requirement_id).where(~exists().where(a.job_requirement_id == m.job_requirement_id,
                                                                   a.candidate_profile_id == m.candidate_profile_id)))
    async with sessionmaker()() as db:
        rows = (await db.execute(stale.union(orphaned).limit(limit))).scalars().all()
    return list(rows)


async def sync_matches(limit: int = 50) -> dict:
    counts = {"jobs": 0, "scored": 0, "unchanged": 0, "removed": 0, "failed": 0}
    for job_id in await stale_jobs(limit):
        try:
            r = await score_job(job_id)
            counts["jobs"] += 1
            for k in ("scored", "unchanged", "removed"):
                counts[k] += r[k]
        except Exception:
            counts["failed"] += 1
            log.error("match scoring failed", exc_info=True, extra={"fields": {"job": str(job_id)}})
    return counts


async def suggest_candidates(db: AsyncSession, user: SessionUser, job_id: UUID, *, limit: int = 10,
                             pool: int = 40) -> list[tuple[UUID, MatchResult]]:
    """Searchable candidates who have not applied, closest to the job by meaning, then scored.
    The permission filter (searchable_candidates, which honours blocks and visibility) is part of
    the SQL that picks the pool, so no one outside it is ever scored or ranked. Not stored."""
    job = await facts.load_job(db, job_id)
    vector = await facts.job_vector(db, job_id)
    if job is None or vector is None:
        return []
    cp = CandidateProfile
    applied = select(Application.candidate_profile_id).where(Application.job_requirement_id == job_id)
    distance = RagChunk.embedding.cosine_distance(vector.tolist())
    nearest = (select(RagChunk.candidate_profile_id, func.min(distance).label("d"))
               .join(RagDocument, RagDocument.id == RagChunk.document_id)
               .join(RagCollection, RagCollection.id == RagDocument.collection_id)
               .join(cp, cp.id == RagChunk.candidate_profile_id)
               .where(RagCollection.code == "candidate_profiles", RagDocument.status == "ready",
                      cp.open_to_work.is_(True), cp.id.not_in(applied), searchable_candidates(user, cp))
               .group_by(RagChunk.candidate_profile_id).order_by(func.min(distance)).limit(pool))
    ids = (await db.execute(nearest)).scalars().all()
    if not ids:
        return []
    cands = await facts.load_candidates(db, list(ids))
    resumes = await facts.chosen_resumes(db, list(ids), {})
    results = await evaluate(db, job, cands, resumes, vector)
    ranked = sorted(((pid, r) for pid, (r, _) in results.items()), key=lambda x: -x[1].score)
    return ranked[:limit]


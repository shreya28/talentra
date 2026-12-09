"""
Permission-aware hybrid retrieval: vector search and full-text search, fused with Reciprocal Rank
Fusion, then reranked by a local cross-encoder.

Security: the caller's visibility rules are part of each SQL query's WHERE clause and apply
before ranking. Nothing is fetched and filtered afterwards. The rules reuse the policy layer
(app.core.permissions), which is tested for parity with the Next.js policy:

- resumes: the owner; platform admins; and pipeline users for the specific resume a candidate
  attached to an application on a job they may work (the apply screen tells candidates that the
  selected resume is shared with that employer and its assigned recruiters).
- candidate_profiles: anyone who may view the candidate (searchable, or applied to a workable job;
  blocks always win).
- jobs: the public job board (published, unexpired, active organisation) plus workable jobs.
- knowledge, workforce: platform admins only until approved documents exist.

`restrict_documents` can only narrow results further; there is no parameter that widens them.
"""

import asyncio
import threading
import time
from dataclasses import dataclass, field
from typing import Literal
from uuid import UUID

from sqlalchemy import ColumnElement, Text, and_, cast, false, func, or_, select, text, true
from sqlalchemy.dialects.postgresql import TSQUERY
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.ai.embeddings import embed_texts
from app.core.config import get_settings
from app.core.permissions import (
    SessionUser,
    is_platform_admin,
    viewable_candidates,
    workable_applications,
    workable_jobs,
)
from app.database.models import (
    Application,
    CandidateProfile,
    JobRequirement,
    Organisation,
    RagChunk,
    RagCollection,
    RagDocument,
)

COLLECTIONS = ("resumes", "candidate_profiles", "jobs", "knowledge", "workforce")
CANDIDATE_COLLECTIONS = frozenset({"resumes", "candidate_profiles"})
Mode = Literal["vector", "keyword", "hybrid"]
RRF_K = 60
CALLER = object()  # default for usage_user_id: record model usage against the caller


@dataclass(slots=True)
class Hit:
    chunk_id: UUID
    document_id: UUID
    collection: str
    section: str
    content: str
    page: int | None
    candidate_profile_id: UUID | None
    job_requirement_id: UUID | None
    resume_id: UUID | None
    vector_rank: int | None = None
    keyword_rank: int | None = None
    vector_similarity: float | None = None
    keyword_score: float | None = None
    fused_score: float = 0.0
    rerank_score: float | None = None

    def as_dict(self, *, include_text: bool = True) -> dict:
        out = {
            "chunkId": str(self.chunk_id), "documentId": str(self.document_id), "collection": self.collection,
            "section": self.section, "page": self.page,
            "candidateProfileId": str(self.candidate_profile_id) if self.candidate_profile_id else None,
            "jobId": str(self.job_requirement_id) if self.job_requirement_id else None,
            "resumeId": str(self.resume_id) if self.resume_id else None,
            "scores": {"vectorRank": self.vector_rank, "keywordRank": self.keyword_rank,
                       "vectorSimilarity": None if self.vector_similarity is None else round(self.vector_similarity, 4),
                       "keywordScore": None if self.keyword_score is None else round(self.keyword_score, 4),
                       "fused": round(self.fused_score, 5),
                       "rerank": None if self.rerank_score is None else round(self.rerank_score, 4)},
        }
        if include_text:
            out["text"] = self.content
        return out


@dataclass(slots=True)
class RetrievalResult:
    hits: list[Hit]
    mode: Mode
    reranker: str  # model name, or "none"
    timings_ms: dict = field(default_factory=dict)
    candidates_considered: int = 0


# --- permission filter ---------------------------------------------------------------------------

def _public_job(jr) -> ColumnElement[bool]:
    org = aliased(Organisation)
    return and_(
        jr.status == "published", jr.deleted_at.is_(None),
        or_(jr.expires_at.is_(None), jr.expires_at > func.now()),
        select(org.id).where(org.id == jr.organisation_id, org.status == "active", org.deleted_at.is_(None)).exists(),
    )


def visible_chunks(user: SessionUser, c=RagChunk, d=RagDocument, coll=RagCollection) -> ColumnElement[bool]:
    """WHERE clause: chunks this user may retrieve. Built from the policy layer."""
    admin = is_platform_admin(user)
    own = c.candidate_profile_id == user.candidate_profile_id if user.candidate_profile_id else false()

    shared_resume = select(Application.id).where(Application.resume_id == d.resume_id, workable_applications(user)).exists()
    resumes = true() if admin else or_(own, shared_resume)

    cp = aliased(CandidateProfile)
    profile_visible = select(cp.id).where(cp.id == c.candidate_profile_id, viewable_candidates(user, cp)).exists()
    profiles = true() if admin else or_(own, profile_visible)

    jr = aliased(JobRequirement)
    jobs = select(jr.id).where(jr.id == c.job_requirement_id, or_(_public_job(jr), workable_jobs(user, jr))).exists()

    restricted = true() if admin else false()
    return or_(
        and_(coll.code == "resumes", resumes),
        and_(coll.code == "candidate_profiles", profiles),
        and_(coll.code == "jobs", jobs),
        and_(coll.code.in_(("knowledge", "workforce")), restricted),
    )


# --- reranker ------------------------------------------------------------------------------------

class LocalReranker:
    _lock = threading.Lock()
    _models: dict[str, object] = {}

    def __init__(self, model: str):
        self.model = model

    def _score(self, query: str, passages: list[str]) -> list[float]:
        with self._lock:
            if self.model not in self._models:
                from sentence_transformers import CrossEncoder  # heavy import, deferred

                self._models[self.model] = CrossEncoder(self.model, device="cpu")
        return [float(x) for x in self._models[self.model].predict([(query, p) for p in passages], batch_size=32)]

    async def score(self, query: str, passages: list[str]) -> list[float]:
        return await asyncio.to_thread(self._score, query, passages)


def build_reranker() -> LocalReranker | None:
    s = get_settings()
    return LocalReranker(s.local_reranker_model) if s.reranker_provider == "local" else None


# --- retrieval -----------------------------------------------------------------------------------

async def retrieve(
    db: AsyncSession,
    user: SessionUser,
    query: str,
    *,
    k: int = 8,
    collections: list[str] | None = None,
    mode: Mode = "hybrid",
    rerank: bool = True,
    restrict_documents: list[UUID] | None = None,
    candidate_profile_ids: list[UUID] | None = None,
    job_ids: list[UUID] | None = None,
    usage_user_id: UUID | None | object = CALLER,
) -> RetrievalResult:
    s = get_settings()
    timings: dict[str, int] = {}
    wanted = [x for x in (collections or COLLECTIONS) if x in COLLECTIONS]
    pool = s.retrieval_candidates

    c, d, coll = RagChunk, RagDocument, RagCollection
    scope = [visible_chunks(user, c, d, coll), d.status == "ready", coll.code.in_(wanted)]
    if restrict_documents is not None:
        scope.append(d.id.in_(restrict_documents))
    if candidate_profile_ids is not None:
        scope.append(c.candidate_profile_id.in_(candidate_profile_ids))
    if job_ids is not None:
        scope.append(c.job_requirement_id.in_(job_ids))
    base = (select(c.id).join(d, d.id == c.document_id).join(coll, coll.id == d.collection_id).where(*scope))

    vector_ranked: list[tuple[UUID, float]] = []
    keyword_ranked: list[tuple[UUID, float]] = []
    if mode in ("vector", "hybrid"):
        t = time.perf_counter()
        q = await embed_texts([query], purpose="rag.query", user_id=user.id if usage_user_id is CALLER else usage_user_id, contains_personal_data=True)
        timings["embedQuery"] = round((time.perf_counter() - t) * 1000)
        t = time.perf_counter()
        # Filtered HNSW scans keep searching until enough rows pass the filter (pgvector >= 0.8).
        await db.execute(text("SET LOCAL hnsw.iterative_scan = relaxed_order"))
        await db.execute(text("SET LOCAL hnsw.ef_search = 100"))
        distance = c.embedding.cosine_distance(q.vectors[0])
        rows = (await db.execute(base.add_columns(distance.label("dist")).where(c.embedding.is_not(None))
                                 .order_by(distance).limit(pool))).all()
        vector_ranked = sorted(((r.id, 1.0 - float(r.dist)) for r in rows), key=lambda x: -x[1])
        timings["vector"] = round((time.perf_counter() - t) * 1000)
    if mode in ("keyword", "hybrid"):
        t = time.perf_counter()
        # Any query word may match (OR); documents matching more words rank higher. websearch_to_tsquery
        # alone requires every word, which drops good matches that use different wording.
        tsq = cast(func.replace(cast(func.websearch_to_tsquery("english", query), Text), "&", "|"), TSQUERY)
        rank = func.ts_rank_cd(c.search_vector, tsq, 32)
        rows = (await db.execute(base.add_columns(rank.label("score"))
                                 .where(c.search_vector.op("@@")(tsq))
                                 .order_by(rank.desc()).limit(pool))).all()
        keyword_ranked = [(r.id, float(r.score)) for r in rows]
        timings["keyword"] = round((time.perf_counter() - t) * 1000)

    # Reciprocal Rank Fusion.
    fused: dict[UUID, dict] = {}
    for name, ranked in (("vector", vector_ranked), ("keyword", keyword_ranked)):
        for position, (chunk_id, score) in enumerate(ranked, start=1):
            entry = fused.setdefault(chunk_id, {"score": 0.0})
            entry["score"] += 1.0 / (RRF_K + position)
            entry[f"{name}_rank"], entry[f"{name}_score"] = position, score
    order = sorted(fused, key=lambda i: -fused[i]["score"])
    reranker = build_reranker() if rerank else None
    keep = order[: (s.rerank_candidates if reranker else k)]
    if not keep:
        return RetrievalResult([], mode, "none", timings, 0)

    rows = (await db.execute(
        select(c.id, c.document_id, coll.code, c.section, c.content, c.page_from, c.candidate_profile_id,
               c.job_requirement_id, d.resume_id)
        .join(d, d.id == c.document_id).join(coll, coll.id == d.collection_id).where(c.id.in_(keep))
    )).all()
    by_id = {r.id: r for r in rows}
    hits = []
    for chunk_id in keep:
        r, f = by_id[chunk_id], fused[chunk_id]
        hits.append(Hit(r.id, r.document_id, r.code, r.section, r.content, r.page_from, r.candidate_profile_id,
                        r.job_requirement_id, r.resume_id, f.get("vector_rank"), f.get("keyword_rank"),
                        f.get("vector_score"), f.get("keyword_score"), f["score"]))

    if reranker and hits:
        t = time.perf_counter()
        scores = await reranker.score(query, [h.content for h in hits])
        for h, score in zip(hits, scores, strict=True):
            h.rerank_score = score
        hits.sort(key=lambda h: -(h.rerank_score or 0.0))
        timings["rerank"] = round((time.perf_counter() - t) * 1000)

    return RetrievalResult(hits[:k], mode, reranker.model if reranker and hits else "none", timings, len(fused))


def touches_candidate_data(hits: list[Hit], user: SessionUser) -> bool:
    """True when results include another person's candidate data (used for audit)."""
    return any(h.collection in CANDIDATE_COLLECTIONS and h.candidate_profile_id != user.candidate_profile_id for h in hits)

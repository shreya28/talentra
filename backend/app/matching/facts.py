"""
Loads the facts the scorer may use, for one job and a batch of candidates.

This is the only code that reads candidate rows for matching, and it selects named columns only:
skills, resume-detected skills, experience titles and dates, qualification level, and city. It
never selects name, contact details, gender, date of birth, photo or institution name (a test
checks this). Semantic evidence comes from the passages indexed in AI-04 and AI-05.
"""

from collections import defaultdict
from datetime import UTC, date, datetime
from uuid import UUID

import numpy as np
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.embeddings import embed_texts
from app.database.models import (
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateSkill,
    City,
    JobRequirement,
    JobRequirementQualification,
    JobRequirementSkill,
    Qualification,
    RagChunk,
    RagCollection,
    RagDocument,
    Resume,
    Skill,
    WorkType,
)
from app.matching.scorer import (
    CandidateFacts,
    ExperienceItem,
    JobFacts,
    RelatedSkill,
    SemanticEvidence,
    SkillRequirement,
)

# Cosine similarity of skill names. Kept high on purpose: across the 40-skill catalogue, name
# similarity is noisy (Digital Marketing ~ Sales 0.55 scores above PostgreSQL ~ SQL 0.51), so
# only very close pairs (JavaScript ~ Node.js 0.62) earn related-skill credit.
RELATED_SKILL_THRESHOLD = 0.60
TOP_PASSAGES = 3
_skill_vectors: dict[str, np.ndarray] = {}  # catalogue names only, so safe to keep in memory


def _months(start: date, end: date | None) -> int:
    end = end or datetime.now(UTC).date()
    return max(0, (end.year - start.year) * 12 + end.month - start.month)


async def load_job(db: AsyncSession, job_id: UUID) -> JobFacts | None:
    jr = await db.get(JobRequirement, job_id)
    if jr is None or jr.deleted_at is not None:
        return None
    skills = (await db.execute(
        select(Skill.id, Skill.name, JobRequirementSkill.is_mandatory)
        .join(JobRequirementSkill, JobRequirementSkill.skill_id == Skill.id)
        .where(JobRequirementSkill.job_requirement_id == job_id)
        .order_by(JobRequirementSkill.is_mandatory.desc(), Skill.name))).all()
    quals = (await db.execute(
        select(Qualification.name, Qualification.level)
        .join(JobRequirementQualification, JobRequirementQualification.qualification_id == Qualification.id)
        .where(JobRequirementQualification.job_requirement_id == job_id).order_by(Qualification.level))).all()
    city = await db.get(City, jr.city_id) if jr.city_id else None
    work_type = await db.scalar(select(WorkType.code).where(WorkType.id == jr.work_type_id))
    return JobFacts(
        job_id=jr.id, title=jr.title,
        skills=tuple(SkillRequirement(s.id, s.name, s.is_mandatory) for s in skills),
        experience_min_months=jr.experience_min_months or 0, experience_max_months=jr.experience_max_months,
        qualification_level=quals[0].level if quals else None, qualification_names=tuple(q.name for q in quals),
        city_id=city.id if city else None, state_id=city.state_id if city else None,
        city_name=city.name if city else None, work_type=work_type,
    )


async def load_candidates(db: AsyncSession, profile_ids: list[UUID],
                          resume_for: dict[UUID, UUID | None] | None = None) -> dict[UUID, CandidateFacts]:
    """Facts for many candidates in a fixed number of queries. `resume_for` picks the resume whose
    detected skills count (the one attached to the application); otherwise the primary resume."""
    if not profile_ids:
        return {}
    ids = list(profile_ids)
    base = {r.id: r for r in (await db.execute(
        select(CandidateProfile.id, CandidateProfile.total_experience_months, CandidateProfile.city_id)
        .where(CandidateProfile.id.in_(ids)))).all()}
    cities = {c.id: c for c in (await db.execute(
        select(City.id, City.name, City.state_id).where(City.id.in_({r.city_id for r in base.values() if r.city_id})))).all()}

    profile_skills: dict[UUID, dict[UUID, str]] = defaultdict(dict)
    for r in (await db.execute(select(CandidateSkill.candidate_profile_id, Skill.id, Skill.name)
                               .join(Skill, Skill.id == CandidateSkill.skill_id)
                               .where(CandidateSkill.candidate_profile_id.in_(ids)))).all():
        profile_skills[r.candidate_profile_id][r.id] = r.name

    experiences: dict[UUID, list[ExperienceItem]] = defaultdict(list)
    for r in (await db.execute(select(CandidateExperience.candidate_profile_id, CandidateExperience.title,
                                      CandidateExperience.start_date, CandidateExperience.end_date)
                               .where(CandidateExperience.candidate_profile_id.in_(ids))
                               .order_by(CandidateExperience.start_date.desc()))).all():
        experiences[r.candidate_profile_id].append(ExperienceItem(r.title, _months(r.start_date, r.end_date)))

    best_qual: dict[UUID, tuple[int, str]] = {}
    for r in (await db.execute(select(CandidateEducation.candidate_profile_id, Qualification.level, Qualification.name)
                               .join(Qualification, Qualification.id == CandidateEducation.qualification_id)
                               .where(CandidateEducation.candidate_profile_id.in_(ids)))).all():
        if r.candidate_profile_id not in best_qual or r.level > best_qual[r.candidate_profile_id][0]:
            best_qual[r.candidate_profile_id] = (r.level, r.name)

    resume_skills = await _resume_skills(db, ids, resume_for or {})

    out = {}
    for pid, row in base.items():
        city = cities.get(row.city_id)
        lvl = best_qual.get(pid)
        out[pid] = CandidateFacts(
            candidate_profile_id=pid,
            profile_skills=dict(profile_skills[pid]),
            resume_skills={k: v for k, v in resume_skills.get(pid, {}).items() if k not in profile_skills[pid]},
            total_experience_months=row.total_experience_months or 0,
            experiences=tuple(experiences[pid]),
            qualification_level=lvl[0] if lvl else None, qualification_name=lvl[1] if lvl else None,
            city_id=city.id if city else None, state_id=city.state_id if city else None, city_name=city.name if city else None,
        )
    return out


async def chosen_resumes(db: AsyncSession, ids: list[UUID], resume_for: dict[UUID, UUID | None]) -> dict[UUID, UUID]:
    """The resume to use per candidate: the one on the application, else the current primary one."""
    chosen = {pid: rid for pid, rid in resume_for.items() if rid}
    missing = [pid for pid in ids if pid not in chosen]
    if missing:
        for r in (await db.execute(select(Resume.candidate_profile_id, Resume.id)
                                   .where(Resume.candidate_profile_id.in_(missing), Resume.is_primary.is_(True),
                                          Resume.deleted_at.is_(None)))).all():
            chosen[r.candidate_profile_id] = r.id
    return chosen


async def _resume_skills(db: AsyncSession, ids: list[UUID], resume_for: dict[UUID, UUID | None]) -> dict[UUID, dict[UUID, str]]:
    chosen = await chosen_resumes(db, ids, resume_for)
    if not chosen:
        return {}
    out: dict[UUID, dict[UUID, str]] = defaultdict(dict)
    rows = (await db.execute(select(RagDocument.candidate_profile_id, RagDocument.metadata_)
                             .where(RagDocument.resume_id.in_(set(chosen.values())), RagDocument.status == "ready"))).all()
    for r in rows:
        for s in (r.metadata_ or {}).get("skills", []):
            out[r.candidate_profile_id][UUID(s["skillId"])] = s["name"]
    return out


async def job_vector(db: AsyncSession, job_id: UUID) -> np.ndarray | None:
    vectors = (await db.execute(select(RagChunk.embedding).join(RagDocument, RagDocument.id == RagChunk.document_id)
                                .join(RagCollection, RagCollection.id == RagDocument.collection_id)
                                .where(RagCollection.code == "jobs", RagChunk.job_requirement_id == job_id))).scalars().all()
    if not vectors:
        return None
    mean = np.mean(np.array([np.asarray(v, dtype=np.float32) for v in vectors]), axis=0)
    norm = float(np.linalg.norm(mean))
    return mean / norm if norm else None


async def semantic_evidence(db: AsyncSession, vector: np.ndarray | None, profile_id: UUID,
                            resume_id: UUID | None) -> SemanticEvidence | None:
    """Mean similarity of the candidate's closest passages (profile, plus the chosen resume)."""
    if vector is None:
        return None
    distance = RagChunk.embedding.cosine_distance(vector.tolist())
    profile_doc = and_(RagCollection.code == "candidate_profiles", RagDocument.resume_id.is_(None))
    own = or_(profile_doc, RagDocument.resume_id == resume_id) if resume_id else profile_doc
    rows = (await db.execute(
        select(RagChunk.id, RagChunk.section, (1 - distance).label("sim"))
        .join(RagDocument, RagDocument.id == RagChunk.document_id)
        .join(RagCollection, RagCollection.id == RagDocument.collection_id)
        .where(RagChunk.candidate_profile_id == profile_id, RagDocument.status == "ready", own)
        .order_by(distance).limit(TOP_PASSAGES))).all()
    if not rows:
        return None
    return SemanticEvidence(similarity=float(np.mean([r.sim for r in rows])),
                            passages=tuple({"chunkId": str(r.id), "section": r.section, "similarity": round(float(r.sim), 4)}
                                           for r in rows))


async def _vectors(names: set[str]) -> dict[str, np.ndarray]:
    todo = sorted(n for n in names if n not in _skill_vectors)
    if todo:
        result = await embed_texts(todo, purpose="match.skills", user_id=None, contains_personal_data=False)
        for name, vec in zip(todo, result.vectors, strict=True):
            v = np.asarray(vec, dtype=np.float32)
            _skill_vectors[name] = v / (np.linalg.norm(v) or 1.0)
    return {n: _skill_vectors[n] for n in names}


async def related_skills(job: JobFacts, cand: CandidateFacts) -> dict[UUID, RelatedSkill]:
    """For each listed skill the candidate lacks exactly, their most similar skill above the threshold."""
    have = {**cand.profile_skills, **cand.resume_skills}
    lacking = [r for r in job.skills if r.skill_id not in have]
    if not lacking or not have:
        return {}
    vecs = await _vectors({r.name for r in lacking} | set(have.values()))
    out = {}
    for req in lacking:
        best = max(((name, float(vecs[req.name] @ vecs[name])) for name in have.values()), key=lambda x: x[1])
        if best[1] >= RELATED_SKILL_THRESHOLD:
            out[req.skill_id] = RelatedSkill(best[0], round(best[1], 4))
    return out


def latest_change(profile_id_col):
    """When a candidate's matching inputs last changed (profile, child rows, indexed passages)."""
    from app.rag.indexing import _latest

    return func.greatest(
        select(CandidateProfile.updated_at).where(CandidateProfile.id == profile_id_col).scalar_subquery(),
        _latest(CandidateExperience.candidate_profile_id, profile_id_col, CandidateExperience.updated_at),
        _latest(CandidateEducation.candidate_profile_id, profile_id_col, CandidateEducation.updated_at),
        _latest(CandidateSkill.candidate_profile_id, profile_id_col, CandidateSkill.created_at),
        _latest(RagDocument.candidate_profile_id, profile_id_col, RagDocument.processed_at),
    )

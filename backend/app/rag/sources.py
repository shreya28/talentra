"""
Builds retrievable text for structured sources (candidate profiles and job requirements).

Only fields that describe skills, work and requirements are used. Never included: names, contact
details, date of birth, gender, salary, enrolment numbers or institution names (institution is an
excluded input for matching, so it is kept out of the text matching retrieves from).
"""

import hashlib
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.models import (
    CandidateCertification,
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateProject,
    CandidateSkill,
    City,
    EmploymentType,
    JobRequirement,
    JobRequirementSkill,
    JobRole,
    Qualification,
    Skill,
    WorkType,
)
from app.rag.document_parser import Block, normalise


def _month(d: date | None) -> str:
    return d.strftime("%b %Y") if d else ""


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _years(months: int) -> str:
    years, rest = divmod(max(0, months), 12)
    if years == 0:
        return _plural(rest, "month")
    return _plural(years, "year") + (f" {_plural(rest, 'month')}" if rest else "")


def fingerprint(blocks: list[Block]) -> str:
    return hashlib.sha256("\n".join(f"{int(b.is_heading)}|{b.text}" for b in blocks).encode()).hexdigest()


def _section(blocks: list[Block], title: str, lines: list[str]) -> None:
    lines = [normalise(x) for x in lines if x and x.strip()]
    if lines:
        blocks.append(Block(title, is_heading=True))
        blocks.extend(Block(x) for x in lines)


async def profile_blocks(db: AsyncSession, profile_id: UUID) -> list[Block] | None:
    p = await db.get(CandidateProfile, profile_id)
    if p is None:
        return None
    city = await db.scalar(select(City.name).where(City.id == p.city_id)) if p.city_id else None
    blocks: list[Block] = []
    overview = [
        p.headline or "",
        f"Total experience: {_years(p.total_experience_months)}." if p.total_experience_months else "",
        f"Location: {city}." if city else "",
        "Open to new opportunities." if p.open_to_work else "",
    ]
    _section(blocks, "Summary", [*overview, p.summary or ""])

    exps = (await db.execute(select(CandidateExperience).where(CandidateExperience.candidate_profile_id == profile_id)
                             .order_by(CandidateExperience.start_date.desc()))).scalars().all()
    _section(blocks, "Work Experience", [
        f"{e.title} at {e.company_name} ({_month(e.start_date)} to {'present' if e.is_current else _month(e.end_date)})."
        + (f" {e.description}" if e.description else "")
        for e in exps
    ])

    edus = (await db.execute(
        select(CandidateEducation, Qualification.name).outerjoin(Qualification, Qualification.id == CandidateEducation.qualification_id)
        .where(CandidateEducation.candidate_profile_id == profile_id).order_by(CandidateEducation.start_date.desc().nulls_last())
    )).all()
    _section(blocks, "Education", [
        " ".join(x for x in [q or "Studied", f"in {e.field_of_study}" if e.field_of_study else "",
                             f"({e.end_date.year})" if e.end_date else ""] if x) + "."
        for e, q in edus
    ])

    projects = (await db.execute(select(CandidateProject).where(CandidateProject.candidate_profile_id == profile_id))).scalars().all()
    _section(blocks, "Projects", [f"{x.title}." + (f" {x.description}" if x.description else "") for x in projects])

    certs = (await db.execute(select(CandidateCertification).where(CandidateCertification.candidate_profile_id == profile_id))).scalars().all()
    _section(blocks, "Certifications", [f"{c.name}" + (f", {c.issuer}" if c.issuer else "") + "." for c in certs])

    skills = (await db.execute(select(Skill.name).join(CandidateSkill, CandidateSkill.skill_id == Skill.id)
                               .where(CandidateSkill.candidate_profile_id == profile_id).order_by(Skill.name))).scalars().all()
    _section(blocks, "Skills", [", ".join(skills)] if skills else [])
    return blocks


async def job_blocks(db: AsyncSession, job_id: UUID) -> list[Block] | None:
    j = await db.get(JobRequirement, job_id)
    if j is None or j.deleted_at is not None:
        return None
    names = {}
    for model, key in ((City, j.city_id), (EmploymentType, j.employment_type_id), (WorkType, j.work_type_id), (JobRole, j.job_role_id)):
        names[model.__tablename__] = await db.scalar(select(model.name).where(model.id == key)) if key else None
    skills = (await db.execute(select(Skill.name, JobRequirementSkill.is_mandatory)
                               .join(JobRequirementSkill, JobRequirementSkill.skill_id == Skill.id)
                               .where(JobRequirementSkill.job_requirement_id == job_id).order_by(Skill.name))).all()
    required = [n for n, m in skills if m]
    optional = [n for n, m in skills if not m]
    lo, hi = j.experience_min_months, j.experience_max_months
    exp = (f"{_years(lo)} to {_years(hi)}" if lo and hi else f"up to {_years(hi)}" if hi
           else f"at least {_years(lo)}" if lo else "no minimum")

    blocks: list[Block] = []
    _section(blocks, "Summary", [
        j.title + (f" ({names['job_role']})" if names["job_role"] and names["job_role"] != j.title else "") + ".",
        ", ".join(x for x in [names["employment_type"], names["work_type"], names["city"]] if x) + ".",
        f"Experience: {exp}.",
    ])
    _section(blocks, "Skills", [
        f"Required skills: {', '.join(required)}." if required else "",
        f"Preferred skills: {', '.join(optional)}." if optional else "",
    ])
    _section(blocks, "Description", [j.description])
    _section(blocks, "Responsibilities", [j.responsibilities or ""])
    return blocks

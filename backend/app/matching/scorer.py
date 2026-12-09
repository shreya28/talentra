"""
Explainable job-to-candidate scoring (AI-06).

The score is a weighted sum of five parts. Each part reports its own 0–1 score, a plain-language
summary and the evidence behind it, so a reviewer can see exactly why a candidate scored as they
did. A part with nothing to judge (the job sets no requirement) is left out and the remaining
weights are rescaled; a part where the candidate simply has not said (no city, no qualification)
counts as neutral (0.5) rather than as a failure.

The scorer is a pure function over `JobFacts` and `CandidateFacts`. Those records are built only
by `app.matching.facts`, from an allowlist of fields: the candidate's name, gender, age or date of
birth, photo, marital status, religion, caste and institution name have no field here and cannot
reach the score. Scores are advisory; people make every hiring decision.
"""

import re
from dataclasses import dataclass, field
from uuid import UUID

SCORER_VERSION = "match-v1"

WEIGHTS = {"skills": 0.40, "semantic": 0.25, "experience": 0.20, "qualification": 0.10, "location": 0.05}
LABELS = {"skills": "Skills", "semantic": "Overall fit", "experience": "Experience",
          "qualification": "Qualification", "location": "Location"}

# Credit for one required skill, by how it was evidenced.
CREDIT_PROFILE, CREDIT_RESUME, CREDIT_RELATED = 1.0, 0.75, 0.5
NEUTRAL = 0.5  # the candidate has not stated this
# Cosine similarity between job and candidate passages, mapped linearly onto 0–1. Calibrated on
# the labelled evaluation set (app/rag/eval/dataset_v1.json): known job–resume matches scored
# 0.44–0.76, other pairs a median of 0.29 (90th percentile 0.38).
SEMANTIC_FLOOR, SEMANTIC_CEILING = 0.30, 0.65

STOPWORDS = {"and", "the", "for", "with", "senior", "junior", "lead", "head", "intern", "trainee", "associate",
             "assistant", "executive", "officer", "manager", "specialist", "staff", "principal", "chief"}


@dataclass(frozen=True)
class SkillRequirement:
    skill_id: UUID
    name: str
    mandatory: bool


@dataclass(frozen=True)
class JobFacts:
    job_id: UUID
    title: str
    skills: tuple[SkillRequirement, ...]
    experience_min_months: int
    experience_max_months: int | None
    qualification_level: int | None          # lowest level among accepted qualifications
    qualification_names: tuple[str, ...]
    city_id: UUID | None
    state_id: UUID | None
    city_name: str | None
    work_type: str | None                    # onsite | hybrid | remote


@dataclass(frozen=True)
class ExperienceItem:
    title: str
    months: int


@dataclass(frozen=True)
class CandidateFacts:
    """Everything the scorer may know about a candidate. Adding a field here is a fairness
    decision: tests fail if a protected or proxy attribute appears."""
    candidate_profile_id: UUID
    profile_skills: dict[UUID, str] = field(default_factory=dict)
    resume_skills: dict[UUID, str] = field(default_factory=dict)
    total_experience_months: int = 0
    experiences: tuple[ExperienceItem, ...] = ()
    qualification_level: int | None = None
    qualification_name: str | None = None
    city_id: UUID | None = None
    state_id: UUID | None = None
    city_name: str | None = None


@dataclass(frozen=True)
class SemanticEvidence:
    similarity: float                        # mean cosine similarity of the best passages
    passages: tuple[dict, ...]               # [{"chunkId", "section", "similarity"}]


@dataclass(frozen=True)
class RelatedSkill:
    candidate_skill: str
    similarity: float


@dataclass
class MatchResult:
    score: int
    components: list[dict]


def _clamp(x: float) -> float:
    return max(0.0, min(1.0, x))


def _years(months: int) -> str:
    years, rest = divmod(max(0, months), 12)
    if years and rest:
        return f"{years} yr {rest} mo"
    return f"{years} yr" if years else f"{rest} mo"


def _part(key: str, score: float | None, status: str, summary: str, evidence: list | None = None) -> dict:
    return {"key": key, "label": LABELS[key], "weight": WEIGHTS[key], "status": status,
            "score": None if score is None else round(score, 4), "summary": summary, "evidence": evidence or []}


def score_skills(job: JobFacts, cand: CandidateFacts, related: dict[UUID, RelatedSkill]) -> dict:
    if not job.skills:
        return _part("skills", None, "not_applicable", "The job lists no skills.")
    total = earned = 0.0
    evidence, missing_mandatory = [], []
    for req in job.skills:
        weight = 2.0 if req.mandatory else 1.0
        total += weight
        if req.skill_id in cand.profile_skills:
            credit, how = CREDIT_PROFILE, "on profile"
        elif req.skill_id in cand.resume_skills:
            credit, how = CREDIT_RESUME, "found in resume"
        elif req.skill_id in related:
            credit, how = CREDIT_RELATED, f"related: {related[req.skill_id].candidate_skill}"
        else:
            credit, how = 0.0, "missing"
            if req.mandatory:
                missing_mandatory.append(req.name)
        earned += weight * credit
        evidence.append({"skill": req.name, "required": req.mandatory, "match": how, "credit": credit})
    have = sum(1 for e in evidence if e["credit"] > 0)
    summary = f"{have} of {len(job.skills)} listed skills evidenced"
    if missing_mandatory:
        summary += f"; missing required: {', '.join(missing_mandatory)}"
    return _part("skills", earned / total, "scored", summary + ".", evidence)


def score_semantic(semantic: SemanticEvidence | None) -> dict:
    if semantic is None:
        return _part("semantic", None, "not_applicable", "Not available: the job or profile has not been indexed yet.")
    s = _clamp((semantic.similarity - SEMANTIC_FLOOR) / (SEMANTIC_CEILING - SEMANTIC_FLOOR))
    strength = "strong" if s >= 0.7 else "moderate" if s >= 0.4 else "weak"
    sections = sorted({p["section"] for p in semantic.passages if p.get("section")})
    where = f" (closest: {', '.join(sections)})" if sections else ""
    return _part("semantic", s, "scored", f"{strength.capitalize()} similarity between the job and the profile{where}.",
                 list(semantic.passages))


def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z][a-z+#.]{2,}", text.lower()) if t not in STOPWORDS}


def score_experience(job: JobFacts, cand: CandidateFacts) -> dict:
    lo, hi = job.experience_min_months, job.experience_max_months
    if not lo and hi is None:
        return _part("experience", None, "not_applicable", "The job sets no experience range.")
    total = cand.total_experience_months
    if lo and total < lo:
        total_fit, where = total / lo, "below the range"
    elif hi is not None and total > hi:
        total_fit, where = (1.0 if total <= hi * 1.5 else 0.8), "above the range"
    else:
        total_fit, where = 1.0, "within the range"
    job_words = _tokens(job.title)
    relevant = [e for e in cand.experiences if job_words & _tokens(e.title)]
    relevant_months = sum(e.months for e in relevant)
    relevant_fit = _clamp(relevant_months / lo) if lo else (1.0 if relevant else NEUTRAL)
    s = 0.7 * total_fit + 0.3 * relevant_fit
    wanted = f"{_years(lo)} to {_years(hi)}" if hi is not None else f"at least {_years(lo)}"
    summary = f"{_years(total)} in total, {where} ({wanted}); {_years(relevant_months)} in similar roles."
    evidence = [{"title": e.title, "months": e.months} for e in relevant]
    return _part("experience", s, "scored", summary, evidence)


def score_qualification(job: JobFacts, cand: CandidateFacts) -> dict:
    if job.qualification_level is None:
        return _part("qualification", None, "not_applicable", "The job lists no qualification.")
    accepted = ", ".join(job.qualification_names)
    if cand.qualification_level is None:
        return _part("qualification", NEUTRAL, "no_data", f"Not stated on the profile. Accepted: {accepted}.")
    gap = job.qualification_level - cand.qualification_level
    s = 1.0 if gap <= 0 else 0.5 if gap <= 10 else 0.0
    verdict = "meets" if gap <= 0 else "is one level below" if gap <= 10 else "is below"
    return _part("qualification", s, "scored", f"{cand.qualification_name} {verdict} the accepted level ({accepted}).")


def score_location(job: JobFacts, cand: CandidateFacts) -> dict:
    if job.work_type == "remote" or job.city_id is None:
        return _part("location", 1.0, "scored", "Remote role: location does not matter.")
    if cand.city_id is None:
        return _part("location", NEUTRAL, "no_data", f"Candidate city not stated; job is in {job.city_name}.")
    if cand.city_id == job.city_id:
        return _part("location", 1.0, "scored", f"Based in {job.city_name}.")
    if cand.state_id is not None and cand.state_id == job.state_id:
        return _part("location", 0.6, "scored", f"Based in {cand.city_name}, same state as {job.city_name}.")
    return _part("location", 0.2, "scored", f"Based in {cand.city_name}; the job is in {job.city_name}.")


def score_match(job: JobFacts, cand: CandidateFacts, *, semantic: SemanticEvidence | None,
                related: dict[UUID, RelatedSkill] | None = None) -> MatchResult:
    parts = [
        score_skills(job, cand, related or {}),
        score_semantic(semantic),
        score_experience(job, cand),
        score_qualification(job, cand),
        score_location(job, cand),
    ]
    counted = [p for p in parts if p["score"] is not None]
    weight = sum(p["weight"] for p in counted)
    total = sum(p["weight"] * p["score"] for p in counted) / weight if weight else 0.0
    for p in parts:  # the share of the final score each part actually carried
        p["effectiveWeight"] = round(p["weight"] / weight, 4) if p["score"] is not None and weight else 0.0
    return MatchResult(score=round(100 * total), components=parts)

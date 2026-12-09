"""
Bias monitor for match scores (platform administrators only).

Compares stored score distributions across gender and age band where candidates have chosen to
provide them. It is a monitor only: nothing here is read by the scorer or changes any score. Groups
smaller than MIN_GROUP are reported as suppressed, so no small group (or person) can be singled
out. The selection-rate ratio uses the four-fifths rule of thumb: a group whose share of strong
matches is under 0.8 of the best group's is flagged for human review, not as proof of bias.
"""

from datetime import UTC, date, datetime
from statistics import mean, median
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.models import CandidateMatch, CandidateProfile

MIN_GROUP = 5
STRONG = 60  # a score at or above this counts as a strong match for the selection-rate check
FOUR_FIFTHS = 0.8


def age_band(dob: date | None, today: date) -> str | None:
    if dob is None:
        return None
    age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    for upper, label in ((25, "under 25"), (35, "25–34"), (45, "35–44"), (55, "45–54")):
        if age < upper:
            return label
    return "55 and over"


def _groups(rows: list[tuple[str | None, int]]) -> dict:
    by: dict[str, list[int]] = {}
    unknown = 0
    for group, score in rows:
        if group is None:
            unknown += 1
        else:
            by.setdefault(group, []).append(score)
    reported, suppressed = {}, 0
    for g, scores in sorted(by.items()):
        if len(scores) < MIN_GROUP:
            suppressed += len(scores)
            continue
        reported[g] = {"count": len(scores), "mean": round(mean(scores), 1), "median": median(scores),
                       "strongShare": round(sum(s >= STRONG for s in scores) / len(scores), 3)}
    best = max((v["strongShare"] for v in reported.values()), default=0)
    for v in reported.values():
        v["ratioToBest"] = round(v["strongShare"] / best, 3) if best else None
        v["flag"] = bool(best and v["strongShare"] / best < FOUR_FIFTHS)
    status = "ok" if len(reported) >= 2 else "insufficient_data"
    return {"status": status, "groups": reported, "notStated": unknown, "suppressedSmallGroups": suppressed}


async def bias_report(db: AsyncSession, job_id: UUID | None = None) -> dict:
    q = (select(CandidateMatch.score, CandidateProfile.gender, CandidateProfile.date_of_birth)
         .join(CandidateProfile, CandidateProfile.id == CandidateMatch.candidate_profile_id))
    if job_id:
        q = q.where(CandidateMatch.job_requirement_id == job_id)
    rows = (await db.execute(q)).all()
    today = datetime.now(UTC).date()
    return {
        "matches": len(rows),
        "strongThreshold": STRONG,
        "minimumGroupSize": MIN_GROUP,
        "gender": _groups([((r.gender or "").strip().lower() or None, r.score) for r in rows]),
        "ageBand": _groups([(age_band(r.date_of_birth, today), r.score) for r in rows]),
        "note": "Monitor only. These attributes are never used to compute a score.",
    }

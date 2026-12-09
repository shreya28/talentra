"""
The warehouse pipelines (AI-08). Each reads named columns only: no names, contact details,
gender, date of birth or institution leave the transactional tables.

Order matters only for readers (facts refer to dimension keys); there are no foreign keys in
the warehouse, so pipelines can be re-run independently.
"""

from datetime import UTC, date, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.data_engineering.framework import Issue, Pipeline, date_key

SINCE = "(CAST(:since AS timestamptz) IS NULL OR {col} > CAST(:since AS timestamptz))"
FUTURE_TOLERANCE = timedelta(minutes=5)
DATE_FROM = date(2020, 1, 1)
DATE_AHEAD_DAYS = 730


async def _rows(db: AsyncSession, sql: str, since: datetime | None) -> list[dict]:
    return [dict(r) for r in (await db.execute(text(sql), {"since": since})).mappings().all()]


def _days(a: datetime, b: datetime) -> float:
    return round((b - a).total_seconds() / 86400, 2)


# --- dim_date ------------------------------------------------------------------------------------
async def _dates(db: AsyncSession, since: datetime | None) -> list[dict]:
    last = await db.scalar(text("SELECT max(date) FROM analytics.dim_date"))
    start = DATE_FROM if (last is None or since is None) else last + timedelta(days=1)
    end = datetime.now(UTC).date() + timedelta(days=DATE_AHEAD_DAYS)
    now = datetime.now(UTC)
    out, d = [], start
    while d <= end:
        out.append({"date": d, "_changed_at": now})
        d += timedelta(days=1)
    return out


def _date_row(r: dict) -> list[dict]:
    d: date = r["date"]
    iso = d.isocalendar()
    return [{"date_key": date_key(d), "date": d, "year": d.year, "quarter": (d.month - 1) // 3 + 1, "month": d.month,
             "iso_week": iso.week, "day_of_week": iso.weekday, "is_weekend": iso.weekday >= 6}]


DIM_DATE = Pipeline(
    code="dim_date", name="Calendar", description="One row per day from 2020 to two years ahead.",
    target="analytics.dim_date", entity_type="date", key="date", extract=_dates, transform=_date_row,
    target_key="date_key", conflict=("date_key",), live_keys_sql="SELECT date_key FROM analytics.dim_date", stamp=False,
)


# --- dim_location ------------------------------------------------------------------------------
async def _locations(db, since):
    return await _rows(db, f"""
        SELECT c.id, c.name AS city_name, c.state_id, s.name AS state_name, c.is_active,
               greatest(c.updated_at, s.updated_at) AS _changed_at
        FROM city c JOIN state s ON s.id = c.state_id
        WHERE {SINCE.format(col="greatest(c.updated_at, s.updated_at)")}""", since)


DIM_LOCATION = Pipeline(
    code="dim_location", name="Locations", description="Cities with their states.",
    target="analytics.dim_location", entity_type="city", key="id", extract=_locations,
    transform=lambda r: [{"city_id": r["id"], "city_name": r["city_name"], "state_id": r["state_id"],
                          "state_name": r["state_name"], "is_active": r["is_active"]}],
    target_key="city_id", conflict=("city_id",), live_keys_sql="SELECT id FROM city",
)


# --- dim_skill -----------------------------------------------------------------------------------
async def _skills(db, since):
    return await _rows(db, f"SELECT id, name, is_active, updated_at AS _changed_at FROM skill WHERE {SINCE.format(col='updated_at')}", since)


DIM_SKILL = Pipeline(
    code="dim_skill", name="Skills", description="The skill catalogue.",
    target="analytics.dim_skill", entity_type="skill", key="id", extract=_skills,
    transform=lambda r: [{"skill_id": r["id"], "name": r["name"], "is_active": r["is_active"]}],
    target_key="skill_id", conflict=("skill_id",), live_keys_sql="SELECT id FROM skill",
    rules=(lambda r: Issue("blank_name", "error", "The skill has no name.") if not (r["name"] or "").strip() else None,),
)


# --- dim_employer --------------------------------------------------------------------------------
async def _employers(db, since):
    return await _rows(db, f"""
        SELECT id, name, type::text AS type, status::text AS status, verification_status::text AS verification_status,
               created_at, deleted_at IS NOT NULL AS is_deleted, updated_at AS _changed_at
        FROM organisation WHERE {SINCE.format(col='updated_at')}""", since)


DIM_EMPLOYER = Pipeline(
    code="dim_employer", name="Employers", description="Organisations (companies, consultancies, institutions).",
    target="analytics.dim_employer", entity_type="organisation", key="id", extract=_employers,
    transform=lambda r: [{"organisation_id": r["id"], "name": r["name"], "type": r["type"], "status": r["status"],
                          "verification_status": r["verification_status"], "created_date_key": date_key(r["created_at"]),
                          "is_deleted": r["is_deleted"]}],
    target_key="organisation_id", conflict=("organisation_id",), live_keys_sql="SELECT id FROM organisation",
    rules=(lambda r: Issue("blank_name", "error", "The organisation has no name.") if not (r["name"] or "").strip() else None,),
)


# --- dim_job -------------------------------------------------------------------------------------
async def _jobs(db, since):
    # job_requirement_skill rows carry no timestamp; skill edits are picked up when the job row is
    # saved, and by the nightly full refresh.
    return await _rows(db, f"""
        SELECT j.id, j.organisation_id, j.title, j.status::text AS status, j.city_id, wt.code AS work_type,
               et.name AS employment_type, j.positions, j.experience_min_months, j.experience_max_months,
               j.salary_min, j.salary_max, j.is_open_to_consultants, j.published_at, j.closed_at,
               j.deleted_at IS NOT NULL AS is_deleted,
               coalesce((SELECT array_agg(s.skill_id ORDER BY s.skill_id) FROM job_requirement_skill s
                         WHERE s.job_requirement_id = j.id), '{{}}') AS skill_ids,
               j.updated_at AS _changed_at
        FROM job_requirement j
        LEFT JOIN work_type wt ON wt.id = j.work_type_id
        LEFT JOIN employment_type et ON et.id = j.employment_type_id
        WHERE {SINCE.format(col="j.updated_at")}""", since)


def _job_rules():
    def inverted(r):
        hi = r["experience_max_months"]
        if hi is not None and r["experience_min_months"] > hi:
            return Issue("experience_range_inverted", "error", "Minimum experience is above the maximum.",
                         {"min": r["experience_min_months"], "max": hi})
        return None

    def salary(r):
        if r["salary_min"] is not None and r["salary_max"] is not None and r["salary_min"] > r["salary_max"]:
            return Issue("salary_range_inverted", "warning", "Minimum salary is above the maximum.")
        return None

    def published_without_date(r):
        if r["status"] == "published" and r["published_at"] is None:
            return Issue("published_without_date", "warning", "The job is published but has no publish date.")
        return None

    def no_skills(r):
        if r["status"] == "published" and not r["skill_ids"]:
            return Issue("published_without_skills", "warning", "The published job lists no skills, so matching cannot use them.")
        return None

    return (inverted, salary, published_without_date, no_skills)


DIM_JOB = Pipeline(
    code="dim_job", name="Jobs", description="Job requirements with their skills.",
    target="analytics.dim_job", entity_type="job_requirement", key="id", extract=_jobs,
    transform=lambda r: [{"job_id": r["id"], "organisation_id": r["organisation_id"], "title": r["title"], "status": r["status"],
                          "city_id": r["city_id"], "work_type": r["work_type"], "employment_type": r["employment_type"],
                          "positions": r["positions"], "experience_min_months": r["experience_min_months"],
                          "experience_max_months": r["experience_max_months"], "is_open_to_consultants": r["is_open_to_consultants"],
                          "skill_ids": list(r["skill_ids"]), "published_date_key": date_key(r["published_at"]),
                          "closed_date_key": date_key(r["closed_at"]), "is_deleted": r["is_deleted"]}],
    target_key="job_id", conflict=("job_id",), live_keys_sql="SELECT id FROM job_requirement", rules=_job_rules(),
)


# --- dim_candidate (no personal identifiers) ------------------------------------------------------
EXPERIENCE_BANDS = ((12, "0-1y"), (36, "1-3y"), (60, "3-5y"), (120, "5-10y"))


def experience_band(months: int) -> str:
    return next((label for limit, label in EXPERIENCE_BANDS if months < limit), "10y+")


async def _candidates(db, since):
    changed = """greatest(p.updated_at,
        (SELECT max(cs.created_at) FROM candidate_skill cs WHERE cs.candidate_profile_id = p.id),
        (SELECT max(ce.updated_at) FROM candidate_education ce WHERE ce.candidate_profile_id = p.id))"""
    return await _rows(db, f"""
        SELECT p.id, p.city_id, p.total_experience_months, p.open_to_work, p.visibility::text AS visibility,
               p.completion_score, p.created_at,
               (SELECT max(q.level) FROM candidate_education ce JOIN qualification q ON q.id = ce.qualification_id
                 WHERE ce.candidate_profile_id = p.id) AS qualification_level,
               coalesce((SELECT array_agg(cs.skill_id ORDER BY cs.skill_id) FROM candidate_skill cs
                         WHERE cs.candidate_profile_id = p.id), '{{}}') AS skill_ids,
               {changed} AS _changed_at
        FROM candidate_profile p WHERE {SINCE.format(col=changed)}""", since)


def _candidate_rules():
    def experience(r):
        m = r["total_experience_months"]
        if m < 0 or m > 600:
            return Issue("experience_out_of_range", "error", "Total experience is negative or over 50 years.", {"months": m})
        return None

    def completion(r):
        if not 0 <= r["completion_score"] <= 100:
            return Issue("completion_out_of_range", "error", "Profile completion is outside 0 to 100.", {"score": r["completion_score"]})
        return None

    return (experience, completion)


DIM_CANDIDATE = Pipeline(
    code="dim_candidate", name="Candidates", description="Candidate profiles with banded, non-identifying attributes only.",
    target="analytics.dim_candidate", entity_type="candidate_profile", key="id", extract=_candidates,
    transform=lambda r: [{"candidate_profile_id": r["id"], "city_id": r["city_id"],
                          "experience_band": experience_band(r["total_experience_months"]),
                          "qualification_level": r["qualification_level"], "open_to_work": r["open_to_work"],
                          "visibility": r["visibility"], "completion_score": r["completion_score"],
                          "skill_ids": list(r["skill_ids"]), "created_month": r["created_at"].astimezone(UTC).date().replace(day=1)}],
    target_key="candidate_profile_id", conflict=("candidate_profile_id",), live_keys_sql="SELECT id FROM candidate_profile",
    rules=_candidate_rules(),
)


# --- fact_applications ---------------------------------------------------------------------------
STAGES = {"shortlisted": "shortlisted_at", "interview": "interviewed_at", "offered": "offered_at", "joined": "joined_at",
          "rejected": "rejected_at", "withdrawn": "withdrawn_at"}
APP_CHANGED = "greatest(a.updated_at, (SELECT max(h.created_at) FROM application_status_history h WHERE h.application_id = a.id))"


async def _applications(db, since):
    stage_cols = ", ".join(
        f"(SELECT min(h.created_at) FROM application_status_history h WHERE h.application_id = a.id AND h.to_status = '{s}') AS {c}"
        for s, c in STAGES.items())
    return await _rows(db, f"""
        SELECT a.id, a.job_requirement_id, j.organisation_id, a.candidate_profile_id, a.status::text AS status,
               a.sourced_by_id IS NOT NULL AS sourced, a.applied_at, a.status_changed_at, {stage_cols},
               {APP_CHANGED} AS _changed_at
        FROM application a JOIN job_requirement j ON j.id = a.job_requirement_id
        WHERE {SINCE.format(col=APP_CHANGED)}""", since)


def _application_rules():
    def future(r):
        if r["applied_at"] > datetime.now(UTC) + FUTURE_TOLERANCE:
            return Issue("applied_in_future", "error", "The application date is in the future.", {"appliedAt": r["applied_at"].isoformat()})
        return None

    def missing_history(r):
        col = STAGES.get(r["status"])
        if col and r[col] is None:
            return Issue("missing_status_history", "warning",
                         f"The application is at {r['status']} but its history has no move to that stage.")
        return None

    def out_of_order(r):
        early = [c for c in STAGES.values() if r[c] is not None and r[c] < r["applied_at"] - FUTURE_TOLERANCE]
        if early:
            return Issue("stage_before_application", "warning", "A stage is dated before the application.", {"stages": early})
        if r["joined_at"] and r["offered_at"] and r["joined_at"] < r["offered_at"]:
            return Issue("joined_before_offer", "warning", "The joining date is before the offer date.")
        return None

    def joined_without_offer(r):
        if r["status"] == "joined" and r["offered_at"] is None:
            return Issue("joined_without_offer", "warning", "The candidate joined without a recorded offer.")
        return None

    return (future, missing_history, out_of_order, joined_without_offer)


FACT_APPLICATIONS = Pipeline(
    code="fact_applications", name="Applications", description="One row per application, with the date each stage was first reached.",
    target="analytics.fact_applications", entity_type="application", key="id", extract=_applications,
    transform=lambda r: [{"application_id": r["id"], "job_id": r["job_requirement_id"], "organisation_id": r["organisation_id"],
                          "candidate_profile_id": r["candidate_profile_id"], "current_status": r["status"], "sourced": r["sourced"],
                          "applied_at": r["applied_at"], "applied_date_key": date_key(r["applied_at"]),
                          "status_changed_at": r["status_changed_at"], **{c: r[c] for c in STAGES.values()}}],
    target_key="application_id", conflict=("application_id",), live_keys_sql="SELECT id FROM application",
    rules=_application_rules(), depends_on=("dim_job", "dim_candidate", "dim_date"),
)


# --- fact_hiring ---------------------------------------------------------------------------------
async def _hires(db, since):
    return await _rows(db, f"""
        SELECT a.id, a.job_requirement_id, j.organisation_id, a.candidate_profile_id, a.applied_at, a.status_changed_at,
               (SELECT min(h.created_at) FROM application_status_history h WHERE h.application_id = a.id AND h.to_status = 'offered') AS offered_at,
               (SELECT min(h.created_at) FROM application_status_history h WHERE h.application_id = a.id AND h.to_status = 'joined') AS joined_at,
               {APP_CHANGED} AS _changed_at
        FROM application a JOIN job_requirement j ON j.id = a.job_requirement_id
        WHERE a.status = 'joined' AND {SINCE.format(col=APP_CHANGED)}""", since)


def _hire_joined(r) -> datetime:
    return r["joined_at"] or r["status_changed_at"]


def _hire_rules():
    def no_date(r):
        if r["joined_at"] is None:
            return Issue("joined_date_from_status", "warning", "No joining move in the history; the last status change date is used.")
        return None

    def negative(r):
        if _hire_joined(r) < r["applied_at"]:
            return Issue("negative_time_to_hire", "error", "The joining date is before the application date.")
        return None

    return (no_date, negative)


FACT_HIRING = Pipeline(
    code="fact_hiring", name="Hires", description="One row per application that ended in joining, with time to hire.",
    target="analytics.fact_hiring", entity_type="application", key="id", extract=_hires,
    transform=lambda r: [{"application_id": r["id"], "job_id": r["job_requirement_id"], "organisation_id": r["organisation_id"],
                          "candidate_profile_id": r["candidate_profile_id"], "applied_at": r["applied_at"], "offered_at": r["offered_at"],
                          "joined_at": _hire_joined(r), "joined_date_key": date_key(_hire_joined(r)),
                          "days_to_hire": _days(r["applied_at"], _hire_joined(r))}],
    target_key="application_id", conflict=("application_id",),
    live_keys_sql="SELECT id FROM application WHERE status = 'joined'", rules=_hire_rules(),
    depends_on=("fact_applications",),
)


# --- fact_interviews -----------------------------------------------------------------------------
INTERVIEW_CHANGED = "greatest(i.updated_at, (SELECT max(f.created_at) FROM interview_feedback f WHERE f.interview_id = i.id))"


async def _interviews(db, since):
    return await _rows(db, f"""
        SELECT i.id, i.application_id, a.job_requirement_id, j.organisation_id, i.round, i.status::text AS status,
               i.scheduled_at, i.duration_minutes, a.applied_at,
               (SELECT count(*) FROM interview_feedback f WHERE f.interview_id = i.id) AS feedback_count,
               (SELECT avg(f.rating) FROM interview_feedback f WHERE f.interview_id = i.id) AS average_rating,
               {INTERVIEW_CHANGED} AS _changed_at
        FROM interview i JOIN application a ON a.id = i.application_id JOIN job_requirement j ON j.id = a.job_requirement_id
        WHERE {SINCE.format(col=INTERVIEW_CHANGED)}""", since)


def _interview_rules():
    def duration(r):
        if not 0 < r["duration_minutes"] <= 480:
            return Issue("invalid_duration", "error", "The interview length is not between 1 minute and 8 hours.", {"minutes": r["duration_minutes"]})
        return None

    def before_application(r):
        if r["scheduled_at"] < r["applied_at"] - FUTURE_TOLERANCE:
            return Issue("scheduled_before_application", "warning", "The interview is dated before the application.")
        return None

    def rating(r):
        if r["average_rating"] is not None and not 1 <= float(r["average_rating"]) <= 5:
            return Issue("rating_out_of_range", "error", "Interview ratings are outside 1 to 5.")
        return None

    def no_feedback(r):
        if r["status"] == "completed" and r["feedback_count"] == 0:
            return Issue("completed_without_feedback", "warning", "The interview is completed but has no feedback.")
        return None

    return (duration, before_application, rating, no_feedback)


FACT_INTERVIEWS = Pipeline(
    code="fact_interviews", name="Interviews", description="One row per interview, with feedback counts and average rating.",
    target="analytics.fact_interviews", entity_type="interview", key="id", extract=_interviews,
    transform=lambda r: [{"interview_id": r["id"], "application_id": r["application_id"], "job_id": r["job_requirement_id"],
                          "organisation_id": r["organisation_id"], "round": r["round"], "status": r["status"],
                          "scheduled_at": r["scheduled_at"], "scheduled_date_key": date_key(r["scheduled_at"]),
                          "duration_minutes": r["duration_minutes"], "feedback_count": r["feedback_count"],
                          "average_rating": round(float(r["average_rating"]), 2) if r["average_rating"] is not None else None}],
    target_key="interview_id", conflict=("interview_id",), live_keys_sql="SELECT id FROM interview", rules=_interview_rules(),
    depends_on=("fact_applications",),
)


# --- fact_recruiter_activity ---------------------------------------------------------------------
async def _activity(db, since):
    """Whole days touched since the watermark are recounted, so a day is never half-loaded.
    Events with no actor (system work) are not activity and are not counted."""
    return await _rows(db, """
        WITH days AS (SELECT DISTINCT (created_at AT TIME ZONE 'UTC')::date AS d FROM audit_log
                      WHERE actor_id IS NOT NULL AND (CAST(:since AS timestamptz) IS NULL OR created_at > CAST(:since AS timestamptz)))
        SELECT (l.created_at AT TIME ZONE 'UTC')::date AS activity_date, l.actor_id,
               coalesce(l.actor_role::text, 'unknown') AS actor_role, l.action, l.outcome::text AS outcome,
               count(*) AS event_count, max(l.created_at) AS _changed_at
        FROM audit_log l JOIN days ON days.d = (l.created_at AT TIME ZONE 'UTC')::date
        WHERE l.actor_id IS NOT NULL
        GROUP BY 1, 2, 3, 4, 5""", since)


FACT_RECRUITER_ACTIVITY = Pipeline(
    code="fact_recruiter_activity", name="User activity", description="Audited actions per person, per day, action and outcome.",
    target="analytics.fact_recruiter_activity", entity_type="user_account", key="actor_id", extract=_activity,
    transform=lambda r: [{"activity_date": r["activity_date"], "date_key": date_key(r["activity_date"]), "actor_id": r["actor_id"],
                          "actor_role": r["actor_role"], "action": r["action"], "outcome": r["outcome"], "event_count": r["event_count"]}],
    target_key="actor_id", conflict=("activity_date", "actor_id", "action", "outcome"),
    live_keys_sql="SELECT id FROM user_account",
)


# --- fact_subscriptions --------------------------------------------------------------------------
async def _subscriptions(db, since):
    return await _rows(db, f"""
        SELECT s.id, s.organisation_id, s.status::text AS status, s.current_period_start, s.current_period_end, s.cancelled_at,
               p.code AS plan_code, p.audience, p.price, p.currency_code, p.interval::text AS billing_interval,
               greatest(s.updated_at, p.updated_at) AS _changed_at
        FROM subscription s JOIN subscription_plan p ON p.id = s.subscription_plan_id
        WHERE {SINCE.format(col="greatest(s.updated_at, p.updated_at)")}""", since)


def _months(r) -> list[date]:
    start = r["current_period_start"].astimezone(UTC).date().replace(day=1)
    end = min(r["current_period_end"], r["cancelled_at"] or r["current_period_end"], datetime.now(UTC)).astimezone(UTC).date().replace(day=1)
    out = []
    while start <= end:
        out.append(start)
        start = (start + timedelta(days=32)).replace(day=1)
    return out


def _subscription_rules():
    def period(r):
        if r["current_period_end"] < r["current_period_start"]:
            return Issue("period_end_before_start", "error", "The subscription period ends before it starts.")
        return None

    def cancelled(r):
        if r["status"] == "cancelled" and r["cancelled_at"] is None:
            return Issue("cancelled_without_date", "warning", "The subscription is cancelled but has no cancellation date.")
        return None

    return (period, cancelled)


FACT_SUBSCRIPTIONS = Pipeline(
    code="fact_subscriptions", name="Subscriptions", description="One row per subscription per active month.",
    target="analytics.fact_subscriptions", entity_type="subscription", key="id", extract=_subscriptions,
    transform=lambda r: [{"subscription_id": r["id"], "month": m, "organisation_id": r["organisation_id"], "plan_code": r["plan_code"],
                          "audience": r["audience"], "status": r["status"], "price": r["price"], "currency_code": r["currency_code"],
                          "billing_interval": r["billing_interval"]} for m in _months(r)],
    target_key="subscription_id", conflict=("subscription_id", "month"), live_keys_sql="SELECT id FROM subscription",
    rules=_subscription_rules(), replace_by_key=True,
)


PIPELINES: dict[str, Pipeline] = {p.code: p for p in (
    DIM_DATE, DIM_LOCATION, DIM_SKILL, DIM_EMPLOYER, DIM_JOB, DIM_CANDIDATE,
    FACT_APPLICATIONS, FACT_HIRING, FACT_INTERVIEWS, FACT_RECRUITER_ACTIVITY, FACT_SUBSCRIPTIONS,
)}

"""
Workforce intelligence (AI-09): the first reader of the analytics warehouse built in AI-08.

Scope: platform administrators see the whole platform (optionally one organisation); employers and
account administrators see their own organisation only. Every figure is an aggregate. Observed
figures and estimates are returned separately, and estimates carry their sample size and interval.
Nothing here writes data or makes a decision about a person.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import SessionUser, has_permission
from app.workforce import analysis

STAGES = ("applied", "shortlisted", "interview", "offered", "joined")
RESOLVED = ("joined", "rejected", "withdrawn", "offer_declined")
SHORTAGE_RATIO = 3  # fewer visible open-to-work candidates than this per open position counts as a shortage
FORECAST_WEEKS = 8
FORECAST_MONTHS = 3
SOURCE_PIPELINES = ("dim_job", "dim_candidate", "dim_skill", "fact_applications", "fact_hiring", "fact_interviews")

# "Reached" a stage: a timestamp at that stage or later, or a current status at that stage or later.
_LATER = {
    "shortlisted": (("shortlisted_at", "interviewed_at", "offered_at", "joined_at"), ("shortlisted", "interview", "offered", "offer_declined", "joined")),
    "interview": (("interviewed_at", "offered_at", "joined_at"), ("interview", "offered", "offer_declined", "joined")),
    "offered": (("offered_at", "joined_at"), ("offered", "offer_declined", "joined")),
    "joined": (("joined_at",), ("joined",)),
}


def _reached(stage: str) -> str:
    if stage == "applied":
        return "TRUE"
    cols, statuses = _LATER[stage]
    return "(" + " OR ".join([f"{c} IS NOT NULL" for c in cols] + [f"current_status IN ({', '.join(repr(s) for s in statuses)})"]) + ")"


_RESOLVED_SQL = f"current_status IN ({', '.join(repr(s) for s in RESOLVED)})"
_ORG = "(CAST(:org AS uuid) IS NULL OR {t}.organisation_id = CAST(:org AS uuid))"


@dataclass(frozen=True)
class Scope:
    kind: str                       # platform | organisation
    organisation_id: UUID | None
    organisation_name: str | None = None

    def json(self) -> dict:
        return {"kind": self.kind, "organisationId": str(self.organisation_id) if self.organisation_id else None,
                "organisationName": self.organisation_name}


def can_view(user: SessionUser) -> bool:
    return has_permission(user.role, "analytics:platform") or (
        has_permission(user.role, "analytics:organisation") and has_permission(user.role, "job:manage_org"))


async def resolve_scope(db: AsyncSession, user: SessionUser, organisation_id: UUID | None) -> Scope:
    if has_permission(user.role, "analytics:platform"):
        if organisation_id is None:
            return Scope("platform", None)
        name = await db.scalar(text("SELECT name FROM analytics.dim_employer WHERE organisation_id = :o"), {"o": organisation_id})
        if name is None:
            raise ApiError("NOT_FOUND", "That organisation has no data in the warehouse.")
        return Scope("organisation", organisation_id, name)
    if not can_view(user):
        raise ApiError("FORBIDDEN", "You do not have access to workforce intelligence.")
    if user.organisation_id is None:
        raise ApiError("FORBIDDEN", "You are not an active member of an organisation.")
    if organisation_id is not None and organisation_id != user.organisation_id:
        raise ApiError("FORBIDDEN", "You can only see your own organisation.")
    name = await db.scalar(text("SELECT name FROM analytics.dim_employer WHERE organisation_id = :o"), {"o": user.organisation_id})
    return Scope("organisation", user.organisation_id, name)


async def _rows(db: AsyncSession, sql: str, **params) -> list[dict]:
    return [dict(r) for r in (await db.execute(text(sql), params)).mappings().all()]


async def freshness(db: AsyncSession) -> dict:
    """When the warehouse tables used here last loaded successfully. Figures are as of then."""
    rows = await _rows(db, """
        SELECT p.code, max(e.finished_at) AS loaded_at
        FROM data_pipeline p LEFT JOIN data_pipeline_execution e
          ON e.pipeline_id = p.id AND e.status IN ('succeeded', 'succeeded_with_issues')
        WHERE p.code = ANY(:codes) GROUP BY p.code""", codes=list(SOURCE_PIPELINES))
    loaded = {r["code"]: r["loaded_at"] for r in rows}
    missing = [c for c in SOURCE_PIPELINES if not loaded.get(c)]
    oldest = min((v for v in loaded.values() if v), default=None)
    return {"asOf": oldest.isoformat() if oldest else None, "neverLoaded": missing,
            "pipelines": {c: (loaded[c].isoformat() if loaded.get(c) else None) for c in SOURCE_PIPELINES}}


def _today() -> date:
    return datetime.now(UTC).date()


def _window(days: int) -> tuple[datetime, datetime]:
    until = datetime.now(UTC)
    return until - timedelta(days=days), until


# -------------------------------------------------------------------------------------------- insights
async def insights(db: AsyncSession, scope: Scope, days: int) -> dict:
    since, until = _window(days)
    org = scope.organisation_id
    reached = ",\n".join(f"count(*) FILTER (WHERE {_reached(s)}) AS {s}" for s in STAGES)
    resolved = ",\n".join(f"count(*) FILTER (WHERE {_RESOLVED_SQL} AND {_reached(s)}) AS r_{s}" for s in STAGES)
    joined_from = ",\n".join(f"count(*) FILTER (WHERE {_RESOLVED_SQL} AND {_reached(s)} AND {_reached('joined')}) AS j_{s}"
                             for s in STAGES)
    waiting = ",\n".join(f"count(*) FILTER (WHERE current_status = '{s}') AS w_{s}" for s in STAGES[:-1])
    gaps = ",\n".join(
        f"percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM {b} - {a}) / 86400) "
        f"FILTER (WHERE {a} IS NOT NULL AND {b} IS NOT NULL AND {b} >= {a}) AS d_{n}"
        for n, a, b in (("shortlisted", "applied_at", "shortlisted_at"), ("interview", "shortlisted_at", "interviewed_at"),
                        ("offered", "interviewed_at", "offered_at"), ("joined", "offered_at", "joined_at")))
    f = (await _rows(db, f"""
        SELECT {reached},
               count(*) FILTER (WHERE current_status = 'rejected') AS rejected,
               count(*) FILTER (WHERE current_status = 'withdrawn') AS withdrawn,
               count(*) FILTER (WHERE current_status = 'offer_declined') AS offer_declined,
               count(*) FILTER (WHERE NOT {_RESOLVED_SQL}) AS in_progress,
               {waiting},
               count(*) FILTER (WHERE sourced) AS sourced,
               {resolved}, {joined_from}, {gaps}
        FROM analytics.fact_applications a
        WHERE applied_at >= :since AND applied_at < :until AND {_ORG.format(t='a')}""", since=since, until=until, org=org))[0]

    funnel = [{"stage": s, "reached": f[s]} for s in STAGES]
    steps, bottleneck = [], None
    for a, b in zip(STAGES, STAGES[1:], strict=False):
        # Applications still sitting at the earlier stage have not been decided yet, so they are left
        # out of the rate; otherwise every recent stage would look like a bottleneck.
        r = analysis.rate(f[b], f[a] - f[f"w_{a}"])
        d = f[f"d_{b}"]
        step = {"from": a, "to": b, "reachedFrom": f[a], "awaiting": f[f"w_{a}"], **r,
                "medianDays": round(float(d), 1) if d is not None else None}
        steps.append(step)
        if r["enough"] and (bottleneck is None or r["rate"] < bottleneck["rate"]):
            bottleneck = step
    progression = [{"stage": s, **analysis.rate(f[f"j_{s}"], f[f"r_{s}"])} for s in STAGES[:-1]]

    hires = (await _rows(db, f"""
        SELECT count(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY days_to_hire) AS median_days
        FROM analytics.fact_hiring h WHERE joined_at >= :since AND joined_at < :until AND {_ORG.format(t='h')}""",
        since=since, until=until, org=org))[0]
    offers = (await _rows(db, f"""
        SELECT count(*) FILTER (WHERE current_status = 'joined') AS joined,
               count(*) FILTER (WHERE current_status IN ('joined', 'offer_declined')) AS decided
        FROM analytics.fact_applications a
        WHERE offered_at >= :since AND offered_at < :until AND {_ORG.format(t='a')}""", since=since, until=until, org=org))[0]
    interviews = (await _rows(db, f"""
        SELECT count(*) AS scheduled, count(*) FILTER (WHERE status = 'completed') AS completed,
               avg(average_rating) FILTER (WHERE status = 'completed') AS rating
        FROM analytics.fact_interviews i WHERE scheduled_at >= :since AND scheduled_at < :until AND {_ORG.format(t='i')}""",
        since=since, until=until, org=org))[0]
    jobs = (await _rows(db, f"""
        SELECT count(*) FILTER (WHERE status = 'published') AS open_jobs,
               coalesce(sum(positions) FILTER (WHERE status = 'published'), 0) AS open_positions
        FROM analytics.dim_job j WHERE NOT is_deleted AND {_ORG.format(t='j')}""", org=org))[0]

    out = {
        "scope": scope.json(), "days": days, "since": since.isoformat(), "until": until.isoformat(),
        "freshness": await freshness(db),
        "observed": {
            "applications": f["applied"], "inProgress": f["in_progress"], "sourced": f["sourced"],
            "rejected": f["rejected"], "withdrawn": f["withdrawn"], "offerDeclined": f["offer_declined"],
            "hires": hires["n"], "medianDaysToHire": round(float(hires["median_days"]), 1) if hires["median_days"] is not None else None,
            "offerAcceptance": analysis.rate(offers["joined"], offers["decided"], min_n=10),
            "interviewsScheduled": interviews["scheduled"], "interviewsCompleted": interviews["completed"],
            "averageInterviewRating": round(float(interviews["rating"]), 2) if interviews["rating"] is not None else None,
            "openJobs": jobs["open_jobs"], "openPositions": int(jobs["open_positions"]),
            "funnel": funnel, "steps": steps,
            "bottleneck": _bottleneck(bottleneck, steps),
        },
        "estimates": {
            "progression": progression,
            "method": ("Share of resolved applications (joined, rejected, withdrawn or offer declined) that reached each stage "
                       "and went on to join. 95% Wilson interval. Shown only with at least "
                       f"{analysis.MIN_RATE_SAMPLE} resolved applications."),
        },
        "notes": [
            f"{f['in_progress']} of {f['applied']} applications are still in progress, so recent conversion rates can rise as they move on.",
            "Stage conversion counts an application at every stage it reached, including ones later rejected. "
            "Applications still waiting at a stage are left out of that stage's conversion rate.",
        ],
    }
    if scope.kind == "platform":
        out["organisations"] = await _organisations(db, since, until)
    return out


def _bottleneck(lowest: dict | None, steps: list[dict]) -> dict | None:
    """The step with the lowest conversion, and whether it is clearly lower: its interval sits
    entirely below every other measurable step's interval."""
    if lowest is None:
        return None
    others = [s for s in steps if s["enough"] and s is not lowest]
    clear = bool(others) and all(lowest["high"] < s["low"] for s in others)
    return {"from": lowest["from"], "to": lowest["to"], "rate": lowest["rate"], "clearlyLowest": clear}


async def _organisations(db: AsyncSession, since: datetime, until: datetime) -> list[dict]:
    rows = await _rows(db, f"""
        SELECT e.organisation_id, e.name,
          (SELECT count(*) FROM analytics.dim_job j WHERE j.organisation_id = e.organisation_id AND NOT j.is_deleted
             AND j.status = 'published') AS open_jobs,
          (SELECT count(*) FROM analytics.fact_applications a WHERE a.organisation_id = e.organisation_id
             AND a.applied_at >= :since AND a.applied_at < :until) AS applications,
          (SELECT count(*) FROM analytics.fact_applications a WHERE a.organisation_id = e.organisation_id
             AND a.applied_at >= :since AND a.applied_at < :until AND {_reached('shortlisted')}) AS shortlisted,
          (SELECT count(*) FROM analytics.fact_hiring h WHERE h.organisation_id = e.organisation_id
             AND h.joined_at >= :since AND h.joined_at < :until) AS hires,
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY days_to_hire) FROM analytics.fact_hiring h
             WHERE h.organisation_id = e.organisation_id AND h.joined_at >= :since AND h.joined_at < :until) AS median_days
        FROM analytics.dim_employer e WHERE NOT e.is_deleted
        ORDER BY applications DESC, e.name""", since=since, until=until)
    return [{"organisationId": str(r["organisation_id"]), "name": r["name"], "openJobs": r["open_jobs"],
             "applications": r["applications"], "hires": r["hires"],
             "shortlistRate": analysis.rate(r["shortlisted"], r["applications"]),
             "medianDaysToHire": round(float(r["median_days"]), 1) if r["median_days"] is not None else None}
            for r in rows if r["applications"] or r["open_jobs"] or r["hires"]]


# ------------------------------------------------------------------------------------- monthly trends
async def recruitment_trends(db: AsyncSession, scope: Scope, months: int) -> dict:
    org = scope.organisation_id
    rows = await _rows(db, f"""
        WITH m AS (
          SELECT generate_series(date_trunc('month', now() AT TIME ZONE 'UTC') - make_interval(months => :n - 1),
                                 date_trunc('month', now() AT TIME ZONE 'UTC'), interval '1 month')::date AS month)
        SELECT m.month,
          (SELECT count(*) FROM analytics.fact_applications a WHERE {_ORG.format(t='a')}
             AND (a.applied_at AT TIME ZONE 'UTC') >= m.month AND (a.applied_at AT TIME ZONE 'UTC') < m.month + interval '1 month') AS applications,
          (SELECT count(*) FROM analytics.fact_applications a WHERE {_ORG.format(t='a')}
             AND (a.shortlisted_at AT TIME ZONE 'UTC') >= m.month AND (a.shortlisted_at AT TIME ZONE 'UTC') < m.month + interval '1 month') AS shortlisted,
          (SELECT count(*) FROM analytics.fact_interviews i WHERE {_ORG.format(t='i')}
             AND (i.scheduled_at AT TIME ZONE 'UTC') >= m.month AND (i.scheduled_at AT TIME ZONE 'UTC') < m.month + interval '1 month') AS interviews,
          (SELECT count(*) FROM analytics.fact_applications a WHERE {_ORG.format(t='a')}
             AND (a.offered_at AT TIME ZONE 'UTC') >= m.month AND (a.offered_at AT TIME ZONE 'UTC') < m.month + interval '1 month') AS offers,
          (SELECT count(*) FROM analytics.fact_hiring h WHERE {_ORG.format(t='h')}
             AND (h.joined_at AT TIME ZONE 'UTC') >= m.month AND (h.joined_at AT TIME ZONE 'UTC') < m.month + interval '1 month') AS hires,
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY days_to_hire) FROM analytics.fact_hiring h WHERE {_ORG.format(t='h')}
             AND (h.joined_at AT TIME ZONE 'UTC') >= m.month AND (h.joined_at AT TIME ZONE 'UTC') < m.month + interval '1 month') AS median_days,
          (SELECT count(*) FROM analytics.dim_job j WHERE {_ORG.format(t='j')} AND NOT j.is_deleted
             AND j.published_date_key / 100 = to_char(m.month, 'YYYYMM')::int) AS jobs_published
        FROM m ORDER BY m.month""", n=months, org=org)
    current = _today().replace(day=1)
    first = await db.scalar(text(f"SELECT min(applied_at) FROM analytics.fact_applications a WHERE {_ORG.format(t='a')}"), {"org": org})
    return {
        "scope": scope.json(), "months": months, "freshness": await freshness(db),
        "historyStarts": first.isoformat() if first else None,
        "series": [{"month": r["month"].isoformat(), "partial": r["month"] >= current,
                    "beforeHistory": bool(first) and r["month"] < first.date().replace(day=1),
                    "applications": r["applications"], "shortlisted": r["shortlisted"], "interviews": r["interviews"],
                    "offers": r["offers"], "hires": r["hires"], "jobsPublished": r["jobs_published"],
                    "medianDaysToHire": round(float(r["median_days"]), 1) if r["median_days"] is not None else None}
                   for r in rows],
        "notes": ["Months are calendar months in UTC. The current month is partial.",
                  "Each count is dated by its own event: applications by application date, hires by joining date."],
    }


# ----------------------------------------------------------------------------------------- skill demand
async def skill_demand(db: AsyncSession, scope: Scope, days: int, limit: int) -> dict:
    since, _ = _window(days)
    mid = since + (datetime.now(UTC) - since) / 2
    key = lambda d: int(d.strftime("%Y%m%d"))  # noqa: E731
    rows = await _rows(db, f"""
        WITH j AS (
          SELECT job_id, status, positions, published_date_key, unnest(skill_ids) AS skill_id
          FROM analytics.dim_job j WHERE NOT is_deleted AND {_ORG.format(t='j')}),
        demand AS (
          SELECT skill_id,
                 count(*) FILTER (WHERE status = 'published') AS open_jobs,
                 coalesce(sum(positions) FILTER (WHERE status = 'published'), 0) AS open_positions,
                 count(*) FILTER (WHERE published_date_key >= :since_key) AS published_window,
                 count(*) FILTER (WHERE published_date_key >= :since_key AND published_date_key < :mid_key) AS published_earlier,
                 count(*) FILTER (WHERE published_date_key >= :mid_key) AS published_recent
          FROM j GROUP BY skill_id),
        apps AS (
          SELECT j.skill_id, count(*) AS n FROM analytics.fact_applications a JOIN j ON j.job_id = a.job_id
          WHERE a.applied_at >= :since GROUP BY j.skill_id),
        supply AS (
          SELECT unnest(skill_ids) AS skill_id, count(*) AS n FROM analytics.dim_candidate
          WHERE open_to_work AND visibility <> 'private' GROUP BY 1)
        SELECT d.skill_id, s.name, d.open_jobs, d.open_positions, d.published_window, d.published_earlier,
               d.published_recent, coalesce(apps.n, 0) AS applications, coalesce(supply.n, 0) AS candidates
        FROM demand d JOIN analytics.dim_skill s ON s.skill_id = d.skill_id
        LEFT JOIN apps ON apps.skill_id = d.skill_id LEFT JOIN supply ON supply.skill_id = d.skill_id
        WHERE d.open_jobs > 0 OR d.published_window > 0
        ORDER BY d.open_jobs DESC, d.published_window DESC, s.name LIMIT :limit""",
        org=scope.organisation_id, since=since, since_key=key(since), mid_key=key(mid), limit=limit)
    first = await db.scalar(text(f"SELECT min(published_date_key) FROM analytics.dim_job j WHERE NOT is_deleted AND {_ORG.format(t='j')}"),
                            {"org": scope.organisation_id})
    covered = first is not None and first <= key(since)  # a trend needs history for the whole period
    skills = []
    for r in rows:
        positions = int(r["open_positions"])
        per_position = round(r["candidates"] / positions, 2) if positions else None
        skills.append({
            "skillId": str(r["skill_id"]), "skill": r["name"], "openJobs": r["open_jobs"], "openPositions": positions,
            "jobsPublished": r["published_window"], "applications": r["applications"], "candidates": r["candidates"],
            "candidatesPerPosition": per_position,
            "shortage": per_position is not None and per_position < SHORTAGE_RATIO,
            "trend": analysis.trend_direction(r["published_earlier"], r["published_recent"]) if covered else "insufficient",
            "publishedEarlier": r["published_earlier"], "publishedRecent": r["published_recent"],
        })
    return {
        "scope": scope.json(), "days": days, "since": since.isoformat(), "freshness": await freshness(db), "skills": skills,
        "trendAvailable": covered,
        "historyStarts": date(first // 10000, first // 100 % 100, first % 100).isoformat() if first else None,
        "definitions": {
            "candidates": "Open-to-work candidates whose profiles employers can see, across the platform.",
            "shortage": f"Fewer than {SHORTAGE_RATIO} such candidates per open position.",
            "trend": ("Jobs published asking for the skill in the second half of the period against the first half. "
                      "'Insufficient' when fewer than 6 jobs or when the period starts before the job history does; "
                      "'rising' or 'falling' only when the change is statistically clear."),
        },
    }


# ---------------------------------------------------------------------------------------------- forecast
async def forecast(db: AsyncSession, scope: Scope) -> dict:
    org = scope.organisation_id
    weeks = await _rows(db, f"""
        WITH b AS (SELECT date_trunc('week', min(applied_at) AT TIME ZONE 'UTC') AS first
                   FROM analytics.fact_applications a WHERE {_ORG.format(t='a')}),
        w AS (SELECT generate_series((SELECT first FROM b) + interval '1 week',   -- the first week is partial
                                     date_trunc('week', now() AT TIME ZONE 'UTC') - interval '1 week',
                                     interval '1 week') AS wk)
        SELECT w.wk::date AS week,
          (SELECT count(*) FROM analytics.fact_applications a WHERE {_ORG.format(t='a')}
             AND (a.applied_at AT TIME ZONE 'UTC') >= w.wk AND (a.applied_at AT TIME ZONE 'UTC') < w.wk + interval '1 week') AS applications,
          (SELECT count(*) FROM analytics.fact_hiring h WHERE {_ORG.format(t='h')}
             AND (h.joined_at AT TIME ZONE 'UTC') >= w.wk AND (h.joined_at AT TIME ZONE 'UTC') < w.wk + interval '1 week') AS hires
        FROM w ORDER BY w.wk""", org=org)
    this_week = _today() - timedelta(days=_today().weekday())
    ahead = [(this_week + timedelta(weeks=i)).isoformat() for i in range(FORECAST_WEEKS)]

    def series(name: str) -> dict:
        y = [float(r[name]) for r in weeks]
        fc = analysis.forecast(y, ahead, min_periods=analysis.MIN_WEEKS, unit="week")
        return {"history": [{"period": r["week"].isoformat(), "value": r[name]} for r in weeks], "forecast": fc.json()}

    skills = await _skill_forecasts(db, org)
    series_out = {"applications": series("applications"), "hires": series("hires")}
    states = [s["forecast"]["state"] for s in series_out.values()]
    return {
        "scope": scope.json(), "freshness": await freshness(db),
        "state": "available" if "available" in states else states[0],
        "series": series_out, "skills": skills,
        "method": {
            "models": "Recent level (mean of the last 8 periods), or a linear trend when its backtest error is at least 10% lower.",
            "backtest": f"One-step-ahead forecasts over the last {analysis.BACKTEST_PERIODS} periods, refitting each time, "
                        "compared with repeating the previous period (the naive baseline).",
            "interval": "An empirical 80% band from the 10th to 90th percentile of backtest errors.",
            "drift": f"A level shift is flagged when the last {analysis.DRIFT_RECENT} periods differ from the earlier mean "
                     f"by {analysis.DRIFT_Z:g} or more standard errors.",
            "requirements": f"At least {analysis.MIN_WEEKS} complete weeks (weekly series) or {analysis.MIN_MONTHS} complete "
                            f"months (skill demand), and an average of at least {analysis.MIN_MEAN_PER_PERIOD:g} per period.",
        },
        "limitations": [
            "Forecasts extend recent history; they cannot anticipate events the history does not contain, such as a new client or a hiring freeze.",
            "No external market data is used. Figures describe this platform only.",
            "Seasonality is not modelled; that would need at least two years of history.",
        ],
    }


async def _skill_forecasts(db: AsyncSession, org: UUID | None, top: int = 5) -> list[dict]:
    rows = await _rows(db, f"""
        WITH j AS (SELECT unnest(skill_ids) AS skill_id, published_date_key FROM analytics.dim_job j
                   WHERE NOT is_deleted AND published_date_key IS NOT NULL AND {_ORG.format(t='j')}),
        top AS (SELECT skill_id FROM j GROUP BY skill_id ORDER BY count(*) DESC, skill_id LIMIT :top),
        b AS (SELECT to_date(min(published_date_key)::text, 'YYYYMMDD') AS first FROM j),
        m AS (SELECT generate_series(date_trunc('month', (SELECT first FROM b)) + interval '1 month',
                                     date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month',
                                     interval '1 month')::date AS month)
        SELECT t.skill_id, s.name, m.month,
               (SELECT count(*) FROM j WHERE j.skill_id = t.skill_id
                  AND j.published_date_key / 100 = to_char(m.month, 'YYYYMM')::int) AS jobs
        FROM top t JOIN analytics.dim_skill s ON s.skill_id = t.skill_id LEFT JOIN m ON TRUE
        ORDER BY s.name, m.month""", org=org, top=top)
    first_month = _today().replace(day=1)
    ahead = []
    for _ in range(FORECAST_MONTHS):
        ahead.append(first_month.isoformat())
        first_month = (first_month + timedelta(days=32)).replace(day=1)
    by_skill: dict = {}
    for r in rows:
        by_skill.setdefault((r["skill_id"], r["name"]), []).append(r)
    out = []
    for (sid, name), rs in by_skill.items():
        rs = [r for r in rs if r["month"] is not None]
        y = [float(r["jobs"]) for r in rs]
        fc = analysis.forecast(y, ahead, min_periods=analysis.MIN_MONTHS, unit="month")
        out.append({"skillId": str(sid), "skill": name,
                    "history": [{"period": r["month"].isoformat(), "value": r["jobs"]} for r in rs], "forecast": fc.json()})
    return out

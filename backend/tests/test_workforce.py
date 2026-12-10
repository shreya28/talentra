"""
AI-09: workforce intelligence.

The statistics are tested on synthetic series with known shapes. The warehouse figures are tested
by loading the seeded test database through the real AI-08 pipelines and reconciling every number
with the transactional tables, so nothing on the page can drift from what actually happened.
"""

import random
from datetime import UTC, datetime

import pytest
from sqlalchemy import select, text

from app.data_engineering.framework import run_pipeline
from app.data_engineering.pipelines import PIPELINES
from app.database.models import OrganisationMember
from app.workforce import analysis, service
from tests.conftest import APP_ORIGIN

LOADED = {"done": False}
WAREHOUSE = ("dim_date", "dim_skill", "dim_employer", "dim_job", "dim_candidate", "fact_applications", "fact_hiring",
             "fact_interviews")


def auth(token: str) -> dict:
    return {"cookie": f"talentra_session={token}", "origin": APP_ORIGIN}


@pytest.fixture
async def warehouse():
    if not LOADED["done"]:
        for code in WAREHOUSE:
            r = await run_pipeline(PIPELINES[code], trigger="manual", full=True)
            assert r.status in ("succeeded", "succeeded_with_issues"), code
        LOADED["done"] = True


# ---------------------------------------------------------------------------------------- statistics
def test_wilson_interval():
    lo, hi = analysis.wilson(50, 100)
    assert lo == pytest.approx(0.4038, abs=1e-3) and hi == pytest.approx(0.5962, abs=1e-3)
    lo, hi = analysis.wilson(0, 20)
    assert lo == 0 and 0 < hi < 0.2
    assert analysis.wilson(0, 0) is None


def test_rates_hide_intervals_on_small_samples():
    small = analysis.rate(5, 10)
    assert small["rate"] == 0.5 and small["low"] is None and not small["enough"]
    big = analysis.rate(30, 60)
    assert big["enough"] and big["low"] < 0.5 < big["high"]
    assert analysis.rate(0, 0)["rate"] is None


def _weeks(n):
    return [f"w{i}" for i in range(n)]


def test_no_forecast_without_enough_history():
    fc = analysis.forecast([10.0] * 12, _weeks(4), min_periods=26, unit="week")
    assert fc.state == "insufficient_history" and fc.points == [] and "12 complete weeks" in fc.reason


def test_no_forecast_when_counts_are_sparse():
    fc = analysis.forecast([0.0, 1.0, 0.0, 2.0] * 10, _weeks(4), min_periods=26, unit="week")
    assert fc.state == "too_sparse" and fc.points == []


def test_trend_is_found_and_banded():
    rng = random.Random(7)
    y = [20 + 1.5 * t + rng.uniform(-2, 2) for t in range(40)]
    fc = analysis.forecast(y, _weeks(4), min_periods=26, unit="week")
    assert fc.state == "available" and fc.method == "trend"
    values = [p["value"] for p in fc.points]
    assert values == sorted(values) and values[0] == pytest.approx(20 + 1.5 * 40, abs=4)
    assert all(p["low"] <= p["value"] <= p["high"] and p["low"] >= 0 for p in fc.points)
    assert fc.backtest["periods"] == analysis.BACKTEST_PERIODS and fc.backtest["beatsNaive"]


def test_flat_series_uses_the_level_and_never_goes_negative():
    rng = random.Random(3)
    y = [10 + rng.uniform(-3, 3) for _ in range(30)]
    fc = analysis.forecast(y, _weeks(3), min_periods=26, unit="week")
    assert fc.method == "level" and all(8 <= p["value"] <= 12 for p in fc.points)
    falling = analysis.forecast([max(0.0, 60 - 2.0 * t) for t in range(30)], _weeks(8), min_periods=26, unit="week")
    assert all(p["low"] >= 0 and p["value"] >= 0 for p in falling.points)


def test_level_shift_is_flagged():
    assert analysis.level_shift([10.0] * 20 + [30.0] * 8)["shift"]
    assert not analysis.level_shift([10.0, 11.0, 9.0, 10.0] * 7)["shift"]
    assert not analysis.level_shift([10.0] * 10)["checked"]


def test_trend_direction_needs_evidence():
    assert analysis.trend_direction(1, 3) == "insufficient"
    assert analysis.trend_direction(5, 25) == "rising"
    assert analysis.trend_direction(25, 5) == "falling"
    assert analysis.trend_direction(10, 13) == "steady"


# ------------------------------------------------------------------------------------ warehouse figures
async def _scope(db, user_by_role, role="super_admin", org=None):
    from app.core.security import load_user_principal
    u = await load_user_principal(db, (await user_by_role(role)).id)
    return u, await service.resolve_scope(db, u, org)


async def test_insights_reconcile_with_source_tables(db, warehouse, user_by_role):
    _, scope = await _scope(db, user_by_role)
    out = await service.insights(db, scope, 365)
    since = datetime.fromisoformat(out["since"])
    apps = await db.scalar(text("SELECT count(*) FROM application a JOIN job_requirement j ON j.id = a.job_requirement_id "
                                "WHERE a.applied_at >= :s AND j.deleted_at IS NULL"), {"s": since})
    # fact_hiring itself is reconciled with the status history in test_pipelines.
    hires = await db.scalar(text("SELECT count(*) FROM analytics.fact_hiring WHERE joined_at >= :s"), {"s": since})
    o = out["observed"]
    assert o["applications"] == apps and o["hires"] == hires and o["applications"] > 0
    reached = [s["reached"] for s in o["funnel"]]
    assert reached == sorted(reached, reverse=True)
    for step in o["steps"]:
        assert step["denominator"] == step["reachedFrom"] - step["awaiting"]
        if step["enough"]:
            assert step["low"] <= step["rate"] <= step["high"]
    for p in out["estimates"]["progression"]:
        assert p["enough"] == (p["denominator"] >= analysis.MIN_RATE_SAMPLE)
    assert out["scope"]["kind"] == "platform" and out["organisations"]
    assert sum(r["applications"] for r in out["organisations"]) == o["applications"]


async def test_employer_sees_only_their_organisation(db, warehouse, user_by_role):
    employer, scope = await _scope(db, user_by_role, "employer")
    assert scope.kind == "organisation" and scope.organisation_id == employer.organisation_id
    own = await service.insights(db, scope, 365)
    assert "organisations" not in own
    _, as_admin = await _scope(db, user_by_role, "super_admin", employer.organisation_id)
    same = await service.insights(db, as_admin, 365)
    assert own["observed"]["applications"] == same["observed"]["applications"]
    expected = await db.scalar(text("SELECT count(*) FROM application a JOIN job_requirement j ON j.id = a.job_requirement_id "
                                    "WHERE j.organisation_id = :o AND j.deleted_at IS NULL AND a.applied_at >= :s"),
                               {"o": employer.organisation_id, "s": datetime.fromisoformat(own["since"])})
    assert own["observed"]["applications"] == expected


async def test_monthly_trends_add_up(db, warehouse, user_by_role):
    _, scope = await _scope(db, user_by_role)
    t = await service.recruitment_trends(db, scope, 36)
    total = await db.scalar(text("SELECT count(*) FROM analytics.fact_applications "
                                 "WHERE applied_at >= date_trunc('month', now() AT TIME ZONE 'UTC') - interval '35 months'"))
    assert sum(m["applications"] for m in t["series"]) == total
    assert t["series"][-1]["partial"] and not t["series"][0]["partial"]
    assert t["series"][0]["beforeHistory"] and t["series"][0]["applications"] == 0


async def test_skill_demand_matches_open_jobs(db, warehouse, user_by_role):
    _, scope = await _scope(db, user_by_role)
    d = await service.skill_demand(db, scope, 180, 100)
    assert d["skills"]
    source = dict((await db.execute(text("""
        SELECT s.name, count(DISTINCT j.id) FROM job_requirement j
        JOIN job_requirement_skill js ON js.job_requirement_id = j.id JOIN skill s ON s.id = js.skill_id
        WHERE j.status = 'published' AND j.deleted_at IS NULL GROUP BY s.name"""))).all())
    for s in d["skills"]:
        assert s["openJobs"] == source.get(s["skill"], 0), s["skill"]
        assert s["shortage"] == (s["openPositions"] > 0 and s["candidates"] / s["openPositions"] < service.SHORTAGE_RATIO)
    if not d["trendAvailable"]:  # the seed is younger than the period, so no trend is claimed
        assert {s["trend"] for s in d["skills"]} == {"insufficient"}


async def test_seed_history_is_too_short_to_forecast(db, warehouse, user_by_role):
    _, scope = await _scope(db, user_by_role)
    f = await service.forecast(db, scope)
    first = await db.scalar(text("SELECT min(applied_at) FROM analytics.fact_applications"))
    weeks = (datetime.now(UTC) - first).days // 7
    if weeks < analysis.MIN_WEEKS:
        assert f["state"] == "insufficient_history"
        for s in f["series"].values():
            assert s["forecast"]["points"] == [] and s["forecast"]["periodsAvailable"] < analysis.MIN_WEEKS
        assert all(s["forecast"]["points"] == [] for s in f["skills"])
    assert sum(h["value"] for h in f["series"]["applications"]["history"]) <= \
        await db.scalar(text("SELECT count(*) FROM analytics.fact_applications"))


# ------------------------------------------------------------------------------------------------ API
async def test_api_access_rules(db, client, sign_in, user_by_role, warehouse):
    candidate = await user_by_role("candidate")
    r = await client.get("/api/v1/workforce/insights", headers=auth(await sign_in(candidate.id)))
    assert r.status_code == 403
    assert (await client.get("/api/v1/workforce/forecast")).status_code == 401

    employer = await user_by_role("employer")
    token = await sign_in(employer.id)
    for path in ("insights", "recruitment-trends", "skill-demand", "forecast"):
        r = await client.get(f"/api/v1/workforce/{path}", headers=auth(token))
        assert r.status_code == 200, path
        assert r.json()["data"]["scope"]["kind"] == "organisation"
    own = await db.scalar(select(OrganisationMember.organisation_id).where(OrganisationMember.user_id == employer.id,
                                                                           OrganisationMember.is_active.is_(True)))
    other = await db.scalar(text("SELECT organisation_id FROM analytics.dim_employer WHERE organisation_id <> :o LIMIT 1"), {"o": own})
    r = await client.get(f"/api/v1/workforce/insights?organisationId={other}", headers=auth(token))
    assert r.status_code == 403

    admin = await sign_in((await user_by_role("super_admin")).id)
    r = await client.get(f"/api/v1/workforce/insights?organisationId={other}", headers=auth(admin))
    assert r.status_code == 200 and r.json()["data"]["scope"]["organisationId"] == str(other)
    r = await client.get("/api/v1/workforce/insights?organisationId=00000000-0000-0000-0000-000000000000", headers=auth(admin))
    assert r.status_code == 404
    r = await client.get("/api/v1/workforce/insights?days=5", headers=auth(admin))
    assert r.status_code == 422


def test_nothing_personal_is_returned():
    """The service only selects aggregates; no personal column name appears in its SQL."""
    import inspect
    src = inspect.getsource(service).lower()
    for col in ("email", "phone", "first_name", "last_name", "date_of_birth", "gender", "salary", "full_name"):
        assert col not in src, col

"""
AI-08: pipeline framework, warehouse pipelines, data quality and the pipelines API.

The framework is exercised with a throwaway pipeline over scratch tables (analytics._test_*), so
rejected, flagged and removed records can be produced without corrupting seeded data. The real
pipelines are run against the seeded test database and reconciled with their sources.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, func, select, text

from app.api.v1 import pipelines as pipelines_api
from app.data_engineering import framework, service
from app.data_engineering.framework import Issue, Pipeline, date_key, run_pipeline
from app.data_engineering.pipelines import (
    DIM_DATE,
    FACT_APPLICATIONS,
    FACT_HIRING,
    FACT_INTERVIEWS,
    FACT_SUBSCRIPTIONS,
    PIPELINES,
    _months,
    experience_band,
)
from app.database.connection import get_engine
from app.database.models import AuditLog, DataIngestionWatermark, DataPipeline, DataPipelineExecution, DataQualityIssue
from tests.conftest import APP_ORIGIN

TEST_CODE = "_test_pipe"
NOW = datetime.now(UTC)


def auth(token: str) -> dict:
    return {"cookie": f"talentra_session={token}", "origin": APP_ORIGIN}


# ---------------------------------------------------------------------------------------- pure rules
def test_date_key_and_bands():
    assert date_key(datetime(2026, 3, 4, 23, 30, tzinfo=UTC)) == 20260304
    assert date_key(None) is None
    assert [experience_band(m) for m in (0, 11, 12, 35, 36, 59, 60, 119, 120, 400)] == \
        ["0-1y", "0-1y", "1-3y", "1-3y", "3-5y", "3-5y", "5-10y", "5-10y", "10y+", "10y+"]


def test_dim_date_row():
    row = DIM_DATE.transform({"date": datetime(2026, 12, 6).date()})[0]  # a Sunday
    assert row == {"date_key": 20261206, "date": datetime(2026, 12, 6).date(), "year": 2026, "quarter": 4, "month": 12,
                   "iso_week": 49, "day_of_week": 7, "is_weekend": True}


def _app_row(**over):
    base = {"id": uuid.uuid4(), "status": "applied", "applied_at": NOW - timedelta(days=10),
            **{c: None for c in ("shortlisted_at", "interviewed_at", "offered_at", "joined_at", "rejected_at", "withdrawn_at")}}
    return base | over


def _rules(p: Pipeline, row: dict) -> dict[str, str]:
    return {i.rule: i.severity for rule in p.rules if (i := rule(row))}


def test_application_rules():
    assert _rules(FACT_APPLICATIONS, _app_row()) == {}
    assert _rules(FACT_APPLICATIONS, _app_row(applied_at=NOW + timedelta(days=1))) == {"applied_in_future": "error"}
    assert _rules(FACT_APPLICATIONS, _app_row(status="shortlisted")) == {"missing_status_history": "warning"}
    early = _app_row(status="shortlisted", shortlisted_at=NOW - timedelta(days=20))
    assert _rules(FACT_APPLICATIONS, early) == {"stage_before_application": "warning"}
    joined = _app_row(status="joined", joined_at=NOW - timedelta(days=1))
    assert _rules(FACT_APPLICATIONS, joined) == {"joined_without_offer": "warning"}
    backwards = _app_row(status="joined", offered_at=NOW - timedelta(days=1), joined_at=NOW - timedelta(days=2))
    assert _rules(FACT_APPLICATIONS, backwards) == {"joined_before_offer": "warning"}


def test_hire_rules_and_time_to_hire():
    applied = NOW - timedelta(days=30)
    row = {"id": uuid.uuid4(), "job_requirement_id": uuid.uuid4(), "organisation_id": uuid.uuid4(),
           "candidate_profile_id": uuid.uuid4(), "applied_at": applied, "offered_at": applied + timedelta(days=20),
           "joined_at": applied + timedelta(days=25, hours=12), "status_changed_at": NOW}
    assert _rules(FACT_HIRING, row) == {}
    assert FACT_HIRING.transform(row)[0]["days_to_hire"] == 25.5
    no_move = row | {"joined_at": None}
    assert _rules(FACT_HIRING, no_move) == {"joined_date_from_status": "warning"}
    assert FACT_HIRING.transform(no_move)[0]["joined_at"] == NOW
    assert _rules(FACT_HIRING, row | {"joined_at": applied - timedelta(days=1)}) == {"negative_time_to_hire": "error"}


def test_interview_rules():
    ok = {"duration_minutes": 45, "scheduled_at": NOW, "applied_at": NOW - timedelta(days=3), "average_rating": 4.0,
          "status": "completed", "feedback_count": 1}
    assert _rules(FACT_INTERVIEWS, ok) == {}
    assert _rules(FACT_INTERVIEWS, ok | {"duration_minutes": 0}) == {"invalid_duration": "error"}
    assert _rules(FACT_INTERVIEWS, ok | {"average_rating": 7}) == {"rating_out_of_range": "error"}
    assert _rules(FACT_INTERVIEWS, ok | {"feedback_count": 0, "average_rating": None}) == {"completed_without_feedback": "warning"}
    assert _rules(FACT_INTERVIEWS, ok | {"scheduled_at": NOW - timedelta(days=9)}) == {"scheduled_before_application": "warning"}


def test_subscription_months():
    row = {"current_period_start": datetime(2026, 1, 15, tzinfo=UTC), "current_period_end": datetime(2026, 4, 14, tzinfo=UTC),
           "cancelled_at": None}
    assert [m.month for m in _months(row)] == [1, 2, 3, 4]
    cancelled = row | {"cancelled_at": datetime(2026, 2, 10, tzinfo=UTC)}
    assert [m.month for m in _months(cancelled)] == [1, 2]
    assert _rules(FACT_SUBSCRIPTIONS, row | {"status": "cancelled"}) == {"cancelled_without_date": "warning"}
    assert _rules(FACT_SUBSCRIPTIONS, row | {"status": "active", "current_period_end": datetime(2025, 1, 1, tzinfo=UTC)}) == \
        {"period_end_before_start": "error"}


# --------------------------------------------------------------------------------- framework (scratch)
@pytest.fixture
async def scratch(db):
    await db.execute(text("CREATE TABLE IF NOT EXISTS analytics._test_source (id UUID PRIMARY KEY, value INTEGER NOT NULL, "
                          "updated_at TIMESTAMPTZ NOT NULL)"))
    await db.execute(text("CREATE TABLE IF NOT EXISTS analytics._test_target (id UUID PRIMARY KEY, value INTEGER NOT NULL, "
                          "loaded_at TIMESTAMPTZ NOT NULL)"))
    await db.execute(text("TRUNCATE analytics._test_source, analytics._test_target"))
    await db.execute(delete(DataPipeline).where(DataPipeline.code == TEST_CODE))
    await db.commit()
    yield
    await db.execute(text("DROP TABLE IF EXISTS analytics._test_source, analytics._test_target"))
    await db.execute(delete(DataPipeline).where(DataPipeline.code == TEST_CODE))
    await db.commit()


def _scratch_pipeline(**over) -> Pipeline:
    seen: list = []

    async def extract(db, since):
        seen.append(since)
        rows = await db.execute(text("SELECT id, value, updated_at AS _changed_at FROM analytics._test_source "
                                     "WHERE CAST(:since AS timestamptz) IS NULL OR updated_at > CAST(:since AS timestamptz)"), {"since": since})
        return [dict(r) for r in rows.mappings().all()]

    def negative(r):
        return Issue("negative", "error", "Value is negative.", {"value": r["value"]}) if r["value"] < 0 else None

    def large(r):
        return Issue("large", "warning", "Value is unusually large.") if r["value"] > 100 else None

    p = Pipeline(code=TEST_CODE, name="Test", description="Scratch pipeline for tests.", target="analytics._test_target",
                 entity_type="test", key="id", extract=extract,
                 transform=lambda r: [{"id": r["id"], "value": r["value"]}], target_key="id", conflict=("id",),
                 live_keys_sql="SELECT id FROM analytics._test_source", rules=(negative, large))
    p = Pipeline(**{**p.__dict__, **over})
    return p, seen


async def _source(db, *rows: tuple[uuid.UUID, int], at: datetime | None = None):
    for rid, value in rows:
        await db.execute(text("INSERT INTO analytics._test_source VALUES (:id, :v, :t) ON CONFLICT (id) DO UPDATE SET value = :v, updated_at = :t"),
                         {"id": rid, "v": value, "t": at or datetime.now(UTC)})
    await db.commit()


async def _target(db) -> dict:
    return dict((await db.execute(text("SELECT id, value FROM analytics._test_target"))).all())


async def _open_issues(db) -> dict:
    rows = await db.execute(select(DataQualityIssue.entity_id, DataQualityIssue.rule).join(DataPipeline, DataPipeline.id == DataQualityIssue.pipeline_id)
                            .where(DataPipeline.code == TEST_CODE, DataQualityIssue.status == "open"))
    return {e: r for e, r in rows.all()}


async def test_rejects_flags_and_records_everything(db, scratch):
    good, bad, big = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    await _source(db, (good, 5), (bad, -1), (big, 500))
    p, _ = _scratch_pipeline()
    r = await run_pipeline(p, trigger="manual")
    assert (r.status, r.extracted, r.loaded, r.rejected, r.flagged) == ("succeeded_with_issues", 3, 2, 1, 1)
    assert await _target(db) == {good: 5, big: 500}  # the rejected row is not loaded, the flagged one is
    assert await _open_issues(db) == {bad: "negative", big: "large"}

    ex = await db.get(DataPipelineExecution, r.execution_id)
    assert ex.status == "succeeded_with_issues" and ex.finished_at and ex.rows_rejected == 1 and ex.rows_flagged == 1
    assert set(ex.stage_ms) >= {"extract", "validate", "transform", "load", "monitor", "targetRows"}
    assert ex.stage_ms["targetRows"] == 2

    # Re-checking the same broken record does not duplicate its open issue.
    await run_pipeline(p, full=True)
    n = await db.scalar(select(func.count()).select_from(DataQualityIssue).where(DataQualityIssue.entity_id == bad))
    assert n == 1


async def test_fixed_records_resolve_and_broken_records_leave(db, scratch):
    a, b = uuid.uuid4(), uuid.uuid4()
    await _source(db, (a, -3), (b, 7))
    p, _ = _scratch_pipeline()
    await run_pipeline(p)
    assert await _target(db) == {b: 7}

    await _source(db, (a, 4), (b, -9))  # a is fixed at source; b breaks after it was loaded
    r = await run_pipeline(p)
    assert r.status == "succeeded_with_issues"
    assert await _target(db) == {a: 4}  # b's old copy is removed, not left stale
    assert await _open_issues(db) == {b: "negative"}
    resolved = (await db.execute(select(DataQualityIssue.status, DataQualityIssue.resolution).where(DataQualityIssue.entity_id == a))).one()
    assert resolved == ("resolved", "Passed on a later check.")


async def test_deleted_sources_are_removed(db, scratch):
    a, b = uuid.uuid4(), uuid.uuid4()
    await _source(db, (a, 1), (b, 2))
    p, _ = _scratch_pipeline()
    await run_pipeline(p)
    await db.execute(text("DELETE FROM analytics._test_source WHERE id = :id"), {"id": a})
    await db.commit()
    r = await run_pipeline(p)
    assert r.removed == 1 and await _target(db) == {b: 2}


async def test_watermark_reads_only_changes_but_keeps_recent_rows(db, scratch):
    old, recent = uuid.uuid4(), uuid.uuid4()
    await _source(db, (old, 1), at=datetime.now(UTC) - timedelta(days=2))
    await _source(db, (recent, 2))
    p, seen = _scratch_pipeline()
    first = await run_pipeline(p)
    assert first.extracted == 2 and seen[0] is None
    mark = await db.scalar(select(DataIngestionWatermark.value).join(DataPipeline, DataPipeline.id == DataIngestionWatermark.pipeline_id)
                           .where(DataPipeline.code == TEST_CODE))
    # Never past "read time minus the overlap", so a row committed late is not skipped.
    assert mark <= datetime.now(UTC) - framework.OVERLAP

    second = await run_pipeline(p)
    assert seen[1] == mark
    assert second.extracted == 1  # the old row is not read again; the recent one is, harmlessly

    full = await run_pipeline(p, full=True)
    assert seen[2] is None and full.extracted == 2


async def test_failure_is_recorded_and_loads_nothing(db, scratch):
    await _source(db, (uuid.uuid4(), 1))

    async def broken(db, since):
        raise RuntimeError("source unreachable: secret detail")

    p, _ = _scratch_pipeline(extract=broken)
    r = await run_pipeline(p)
    assert r.status == "failed"
    ex = await db.get(DataPipelineExecution, r.execution_id)
    assert ex.status == "failed" and ex.finished_at is not None
    assert ex.error_message == "RuntimeError: the run failed and nothing was loaded."  # no internals in the record
    assert await _target(db) == {}


async def test_one_run_at_a_time(db, scratch):
    p, _ = _scratch_pipeline()
    async with get_engine().connect() as conn:
        assert await conn.scalar(select(func.pg_try_advisory_lock(framework._lock_key(TEST_CODE))))
        try:
            r = await run_pipeline(p)
        finally:
            await conn.scalar(select(func.pg_advisory_unlock(framework._lock_key(TEST_CODE))))
            await conn.commit()
    assert r.status == "skipped" and r.execution_id is None


async def test_stale_running_runs_are_closed(db, scratch):
    p, _ = _scratch_pipeline()
    r = await run_pipeline(p)
    await db.execute(text("UPDATE data_pipeline_execution SET status = 'running', finished_at = NULL, started_at = now() - interval '2 hours' "
                          "WHERE id = :id"), {"id": r.execution_id})
    await db.commit()
    assert await service.close_stale_runs(db) >= 1
    db.expire_all()
    ex = await db.get(DataPipelineExecution, r.execution_id)
    assert ex.status == "failed" and ex.error_message.startswith("interrupted")


# ------------------------------------------------------------------------------ real pipelines (seed)
PERSONAL = {"name", "full_name", "email", "phone", "gender", "date_of_birth", "institution_id", "institution_name",
            "headline", "summary", "current_salary", "expected_salary", "photo_url", "marital_status"}


async def test_warehouse_has_no_personal_identifiers(db):
    rows = await db.execute(text("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'analytics' "
                                 "AND table_name IN ('dim_candidate', 'fact_applications', 'fact_hiring', 'fact_interviews')"))
    cols = {c for _, c in rows.all()}
    assert cols and not (cols & PERSONAL)


async def test_real_pipelines_reconcile_with_sources(db):
    results = await service.run_now(list(PIPELINES), True, None)
    assert all(v["status"] in ("succeeded", "succeeded_with_issues") for v in results.values()), results

    async def n(sql):
        return await db.scalar(text(sql))

    assert await n("SELECT count(*) FROM analytics.fact_applications") == await n("SELECT count(*) FROM application") - \
        await n("SELECT count(*) FROM data_quality_issue i JOIN data_pipeline p ON p.id = i.pipeline_id "
                "WHERE p.code = 'fact_applications' AND i.status = 'open' AND i.severity = 'error'")
    assert await n("SELECT count(*) FROM analytics.fact_hiring") <= await n("SELECT count(*) FROM application WHERE status = 'joined'")
    assert await n("SELECT count(*) FROM analytics.dim_candidate") == await n("SELECT count(*) FROM candidate_profile")
    assert await n("SELECT count(*) FROM analytics.dim_job") == await n("SELECT count(*) FROM job_requirement")
    assert await n("SELECT count(*) FROM analytics.fact_interviews") == await n("SELECT count(*) FROM interview")
    # Stage dates come from the history: every application that reached shortlisting has the date.
    assert await n("SELECT count(*) FROM analytics.fact_applications WHERE shortlisted_at IS NOT NULL") == \
        await n("SELECT count(DISTINCT application_id) FROM application_status_history WHERE to_status = 'shortlisted'")
    assert await n("SELECT count(*) FROM analytics.dim_date WHERE date = current_date") == 1
    assert await n("SELECT count(*) FROM analytics.fact_hiring WHERE days_to_hire < 0") == 0

    # A second, incremental run reads only what changed since the watermark.
    again = await run_pipeline(FACT_APPLICATIONS)
    assert again.status in ("succeeded", "succeeded_with_issues")
    assert again.extracted < await n("SELECT count(*) FROM application")


async def test_run_due_respects_intervals(db, monkeypatch):
    calls = []

    async def fake_run(p, **kw):
        calls.append((p.code, kw))
        return framework.RunResult(uuid.uuid4(), "succeeded")

    monkeypatch.setattr(service, "run_pipeline", fake_run)
    await service.ensure_registered(db, PIPELINES.values())
    await db.execute(text("UPDATE data_pipeline SET is_enabled = (code <> 'dim_date') WHERE code = ANY(:c)"), {"c": list(PIPELINES)})
    await db.commit()
    try:
        out = await service.run_due()
        ran = [c for c, _ in calls]
        assert "dim_date" not in ran  # disabled
        assert ran == [c for c in PIPELINES if c in ran]  # dependency order
        # Pipelines that already ran within their interval are skipped.
        recent = await db.scalars(select(DataPipeline.code).join(DataPipelineExecution, DataPipelineExecution.pipeline_id == DataPipeline.id)
                                  .where(DataPipelineExecution.started_at > datetime.now(UTC) - timedelta(seconds=900)))
        assert not set(recent.all()) & set(ran)
        assert set(out["ran"]) == set(ran)
    finally:
        await db.execute(text("UPDATE data_pipeline SET is_enabled = true WHERE code = ANY(:c)"), {"c": list(PIPELINES)})
        await db.commit()


# ------------------------------------------------------------------------------------------------ API
async def test_api_is_platform_admin_only(client, sign_in, user_by_role):
    for role in ("employer", "recruiter", "candidate"):
        token = await sign_in((await user_by_role(role)).id)
        for method, path in (("GET", "/api/v1/pipelines"), ("GET", "/api/v1/pipelines/issues"), ("POST", "/api/v1/pipelines/runs")):
            r = await client.request(method, path, headers=auth(token), json={} if method == "POST" else None)
            assert r.status_code == 403, (role, path, r.text)


async def test_api_overview_runs_and_review(db, client, sign_in, user_by_role, scratch, monkeypatch):
    admin = await user_by_role("super_admin")
    token = await sign_in(admin.id)

    r = await client.get("/api/v1/pipelines", headers=auth(token))
    assert r.status_code == 200
    body = r.json()["data"]["pipelines"]
    assert [p["code"] for p in body] == list(PIPELINES)
    assert {"targetRows", "lastRun", "stale", "openIssues", "watermark"} <= set(body[0])

    sent = []

    async def fake_send(task, **kwargs):
        sent.append((task, kwargs))

    monkeypatch.setattr(pipelines_api, "_send", fake_send)
    r = await client.post("/api/v1/pipelines/runs", headers=auth(token), json={"pipelines": ["nope"]})
    assert r.status_code == 422
    r = await client.post("/api/v1/pipelines/runs", headers=auth(token), json={"pipelines": ["fact_hiring", "dim_job"], "fullRefresh": True})
    assert r.status_code == 202
    assert sent == [("talentra.pipelines.run", {"codes": ["fact_hiring", "dim_job"], "full": True, "user_id": str(admin.id)})]
    assert await db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "pipeline.run", AuditLog.actor_id == admin.id)) >= 1

    # An issue produced by a real run can be reviewed once, and the review is audited.
    bad = uuid.uuid4()
    await _source(db, (bad, -5))
    p, _ = _scratch_pipeline()
    run = await run_pipeline(p, trigger="manual", triggered_by=admin.id)
    r = await client.get(f"/api/v1/pipelines/executions?pipeline={TEST_CODE}", headers=auth(token))
    assert r.status_code == 422  # only registered warehouse pipelines can be named
    r = await client.get("/api/v1/pipelines/executions", headers=auth(token))
    assert any(e["id"] == str(run.execution_id) for e in r.json()["data"])
    issue_id = await db.scalar(select(DataQualityIssue.id).where(DataQualityIssue.entity_id == bad))
    r = await client.get("/api/v1/pipelines/issues?severity=error", headers=auth(token))
    assert any(i["id"] == str(issue_id) for i in r.json()["data"])

    r = await client.post(f"/api/v1/pipelines/issues/{issue_id}/review", headers=auth(token), json={"status": "ignored", "note": "no"})
    assert r.status_code == 422  # a note is required
    r = await client.post(f"/api/v1/pipelines/issues/{issue_id}/review", headers=auth(token),
                          json={"status": "ignored", "note": "Known test record."})
    assert r.status_code == 200 and r.json()["data"]["status"] == "ignored"
    r = await client.post(f"/api/v1/pipelines/issues/{issue_id}/review", headers=auth(token),
                          json={"status": "resolved", "note": "Again."})
    assert r.status_code == 409
    assert await db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.action == "pipeline.issue_ignored", AuditLog.entity_id == issue_id)) == 1
    # Ignoring an error does not load the record.
    assert bad not in await _target(db)

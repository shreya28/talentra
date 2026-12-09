"""Scheduling, history and data-quality review for the warehouse pipelines (AI-08)."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.data_engineering.framework import ensure_registered, run_pipeline
from app.data_engineering.pipelines import PIPELINES
from app.database.connection import sessionmaker
from app.database.models import DataIngestionWatermark, DataPipeline, DataPipelineExecution, DataQualityIssue

FULL_REFRESH_EVERY = timedelta(hours=24)
STALE_AFTER = timedelta(hours=1)


async def close_stale_runs(db: AsyncSession) -> int:
    """A run still 'running' an hour later lost its worker; it is closed as failed, never left open."""
    result = await db.execute(update(DataPipelineExecution).where(
        DataPipelineExecution.status == "running", DataPipelineExecution.started_at < datetime.now(UTC) - STALE_AFTER,
    ).values(status="failed", finished_at=datetime.now(UTC), error_message="interrupted: the worker stopped before the run finished."))
    await db.commit()
    return result.rowcount


async def run_due() -> dict:
    """Runs every enabled pipeline whose interval has passed, in dependency order. A full refresh
    runs once a day so changes without timestamps (for example job skills) are picked up."""
    now = datetime.now(UTC)
    async with sessionmaker()() as db:
        await ensure_registered(db, PIPELINES.values())
        stale = await close_stale_runs(db)
        rows = (await db.execute(select(DataPipeline))).scalars().all()
        config = {p.code: (p.is_enabled, p.schedule_seconds, p.id) for p in rows}
        last = dict((await db.execute(select(DataPipelineExecution.pipeline_id, func.max(DataPipelineExecution.started_at))
                                      .group_by(DataPipelineExecution.pipeline_id))).all())
        last_full = dict((await db.execute(select(DataPipelineExecution.pipeline_id, func.max(DataPipelineExecution.started_at))
                                           .where(DataPipelineExecution.full_refresh, DataPipelineExecution.status != "failed")
                                           .group_by(DataPipelineExecution.pipeline_id))).all())
    ran = {}
    for code, p in PIPELINES.items():
        enabled, every, pid = config[code]
        if not enabled or (last.get(pid) and last[pid] > now - timedelta(seconds=every)):
            continue
        full = not last_full.get(pid) or last_full[pid] < now - FULL_REFRESH_EVERY
        ran[code] = (await run_pipeline(p, trigger="schedule", full=full)).status
    return {"ran": ran, "closedStale": stale}


async def run_now(codes: list[str], full: bool, user_id: UUID) -> dict:
    out = {}
    for code in [c for c in PIPELINES if c in codes]:  # dependency order, whatever order was asked
        r = await run_pipeline(PIPELINES[code], trigger="manual", full=full, triggered_by=user_id)
        out[code] = {"status": r.status, "executionId": str(r.execution_id) if r.execution_id else None}
    return out


def check_codes(codes: list[str] | None) -> list[str]:
    if not codes:
        return list(PIPELINES)
    unknown = [c for c in codes if c not in PIPELINES]
    if unknown:
        raise ApiError("VALIDATION_FAILED", "Unknown pipeline.", {"unknown": unknown})
    return codes


def execution_json(e: DataPipelineExecution, code: str | None = None) -> dict:
    return {
        "id": str(e.id), "pipeline": code, "status": e.status, "trigger": e.trigger, "fullRefresh": e.full_refresh,
        "rowsExtracted": e.rows_extracted, "rowsLoaded": e.rows_loaded, "rowsRejected": e.rows_rejected,
        "rowsFlagged": e.rows_flagged, "rowsRemoved": e.rows_removed, "stageMs": e.stage_ms, "error": e.error_message,
        "watermarkFrom": e.watermark_from.isoformat() if e.watermark_from else None,
        "watermarkTo": e.watermark_to.isoformat() if e.watermark_to else None,
        "startedAt": e.started_at.isoformat(), "finishedAt": e.finished_at.isoformat() if e.finished_at else None,
        "durationMs": round((e.finished_at - e.started_at).total_seconds() * 1000) if e.finished_at else None,
    }


async def overview(db: AsyncSession) -> dict:
    await ensure_registered(db, PIPELINES.values())
    pipes = {p.id: p for p in (await db.execute(select(DataPipeline))).scalars().all()}
    latest = (await db.execute(
        select(DataPipelineExecution).distinct(DataPipelineExecution.pipeline_id)
        .order_by(DataPipelineExecution.pipeline_id, DataPipelineExecution.started_at.desc()))).scalars().all()
    latest_by = {e.pipeline_id: e for e in latest}
    last_ok = dict((await db.execute(select(DataPipelineExecution.pipeline_id, func.max(DataPipelineExecution.finished_at))
                                     .where(DataPipelineExecution.status.in_(["succeeded", "succeeded_with_issues"]))
                                     .group_by(DataPipelineExecution.pipeline_id))).all())
    open_issues: dict = {}
    for pid, severity, n in (await db.execute(select(DataQualityIssue.pipeline_id, DataQualityIssue.severity, func.count())
                                               .where(DataQualityIssue.status == "open")
                                               .group_by(DataQualityIssue.pipeline_id, DataQualityIssue.severity))).all():
        open_issues.setdefault(pid, {"error": 0, "warning": 0})[severity] = n
    marks = dict((await db.execute(select(DataIngestionWatermark.pipeline_id, DataIngestionWatermark.value))).all())
    by_code = {p.code: p for p in pipes.values()}
    now = datetime.now(UTC)
    out = []
    for code, spec in PIPELINES.items():
        row = by_code[code]
        last = latest_by.get(row.id)
        rows = await db.scalar(text(f"SELECT count(*) FROM {spec.target}"))  # noqa: S608 - fixed table names from code
        ok_at = last_ok.get(row.id)
        out.append({
            "code": code, "name": row.name, "description": row.description, "target": row.target_table,
            "enabled": row.is_enabled, "scheduleSeconds": row.schedule_seconds, "dependsOn": list(spec.depends_on),
            "targetRows": rows, "watermark": marks[row.id].isoformat() if row.id in marks else None,
            "lastRun": execution_json(last, code) if last else None,
            "lastSuccessAt": ok_at.isoformat() if ok_at else None,
            # Stale: no successful run within two intervals. Never run counts as stale.
            "stale": ok_at is None or ok_at < now - timedelta(seconds=2 * row.schedule_seconds),
            "openIssues": open_issues.get(row.id, {"error": 0, "warning": 0}),
        })
    return {"pipelines": out, "generatedAt": now.isoformat()}


async def executions(db: AsyncSession, code: str | None, limit: int) -> list[dict]:
    q = (select(DataPipelineExecution, DataPipeline.code).join(DataPipeline, DataPipeline.id == DataPipelineExecution.pipeline_id)
         .order_by(DataPipelineExecution.started_at.desc()).limit(limit))
    if code:
        q = q.where(DataPipeline.code == code)
    return [execution_json(e, c) for e, c in (await db.execute(q)).all()]


async def issues(db: AsyncSession, *, code: str | None, status: str | None, severity: str | None, limit: int) -> list[dict]:
    q = (select(DataQualityIssue, DataPipeline.code).join(DataPipeline, DataPipeline.id == DataQualityIssue.pipeline_id)
         .order_by(DataQualityIssue.created_at.desc()).limit(limit))
    if code:
        q = q.where(DataPipeline.code == code)
    if status:
        q = q.where(DataQualityIssue.status == status)
    if severity:
        q = q.where(DataQualityIssue.severity == severity)
    return [issue_json(i, c) for i, c in (await db.execute(q)).all()]


def issue_json(i: DataQualityIssue, code: str) -> dict:
    return {
        "id": str(i.id), "pipeline": code, "executionId": str(i.execution_id), "rule": i.rule, "severity": i.severity,
        "entityType": i.entity_type, "entityId": str(i.entity_id), "message": i.message, "details": i.details,
        "status": i.status, "resolution": i.resolution, "createdAt": i.created_at.isoformat(),
        "resolvedAt": i.resolved_at.isoformat() if i.resolved_at else None,
    }


async def review_issue(db: AsyncSession, issue_id: UUID, *, status: str, note: str, user_id: UUID) -> dict:
    """An administrator marks an issue resolved (fixed at source) or ignored (accepted as is).
    Ignoring an error does not load the record: only a passing check does."""
    row = (await db.execute(select(DataQualityIssue, DataPipeline.code).join(DataPipeline, DataPipeline.id == DataQualityIssue.pipeline_id)
                            .where(DataQualityIssue.id == issue_id).with_for_update(of=DataQualityIssue))).first()
    if row is None:
        raise ApiError("NOT_FOUND", "Data quality issue not found.")
    issue, code = row
    if issue.status != "open":
        raise ApiError("CONFLICT", "This issue has already been reviewed.", {"status": issue.status})
    issue.status, issue.resolution = status, note
    issue.resolved_by_id, issue.resolved_at = user_id, datetime.now(UTC)
    return issue_json(issue, code)

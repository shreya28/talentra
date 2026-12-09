"""
Pipeline framework (AI-08): extract → validate → transform → load → monitor.

- Incremental: each pipeline reads rows changed since its watermark, with a short overlap so a
  transaction that committed late is not missed. Loads are idempotent upserts on natural keys,
  so re-reading a row is harmless. A full refresh ignores the watermark.
- Nothing is dropped silently: a row that fails an `error` rule is not loaded (and removed from
  the warehouse if an older copy was there) and recorded as a `data_quality_issue`; a `warning`
  rule loads the row and records the issue. When a row passes again, its open issue is resolved.
- Rows whose source record no longer exists are removed from the target (`rows_removed`).
- One run per pipeline at a time (a Postgres advisory lock); every run writes
  `data_pipeline_execution` with counts and per-stage timings, including failures.
"""

import hashlib
import time
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import func, select, text, true, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.database.connection import get_engine, sessionmaker
from app.database.models import DataIngestionWatermark, DataPipeline, DataPipelineExecution, DataQualityIssue

log = get_logger("talentra.pipelines")
OVERLAP = timedelta(minutes=5)
BATCH = 500


@dataclass(frozen=True)
class Issue:
    rule: str
    severity: Literal["error", "warning"]
    message: str
    details: dict | None = None


@dataclass(frozen=True)
class Pipeline:
    code: str
    name: str
    description: str
    target: str                                   # analytics.<table>
    entity_type: str                              # what entity_id in issues refers to
    key: str                                      # column in extracted rows that identifies the source record
    extract: Callable[[AsyncSession, datetime | None], Awaitable[list[dict]]]
    transform: Callable[[dict], list[dict]]       # one source row → zero or more target rows
    target_key: str                               # target column holding the source key, for removal
    conflict: tuple[str, ...]                     # target primary key, for upserts
    live_keys_sql: str                            # SELECT of source keys that should exist in the target
    rules: tuple[Callable[[dict], Issue | None], ...] = ()
    replace_by_key: bool = False                  # delete the source key's target rows before loading
    stamp: bool = True                            # the target has a loaded_at column
    depends_on: tuple[str, ...] = field(default_factory=tuple)


def date_key(value: datetime | date | None) -> int | None:
    if value is None:
        return None
    d = value.astimezone(UTC).date() if isinstance(value, datetime) else value
    return d.year * 10000 + d.month * 100 + d.day


def _lock_key(code: str) -> int:
    return int.from_bytes(hashlib.sha256(f"pipeline:{code}".encode()).digest()[:8], "big", signed=True)


def _clean(value):
    """Postgres rejects NUL bytes in text; keep everything else exactly."""
    return value.replace("\x00", "") if isinstance(value, str) else value


async def ensure_registered(db: AsyncSession, pipelines: Iterable[Pipeline]) -> dict[str, UUID]:
    """Pipelines are defined in code; their rows are created or refreshed here."""
    now = datetime.now(UTC)
    default = get_settings().pipeline_default_schedule_seconds
    for p in pipelines:
        await db.execute(insert(DataPipeline).values(
            id=uuid7(), code=p.code, name=p.name, description=p.description, target_table=p.target,
            schedule_seconds=default, is_enabled=True, created_at=now, updated_at=now,
        ).on_conflict_do_update(index_elements=["code"], set_={
            "name": p.name, "description": p.description, "target_table": p.target, "updated_at": now}))
    await db.commit()
    return dict((await db.execute(select(DataPipeline.code, DataPipeline.id))).all())


@dataclass
class RunResult:
    execution_id: UUID | None
    status: str
    extracted: int = 0
    loaded: int = 0
    rejected: int = 0
    flagged: int = 0
    removed: int = 0


async def run_pipeline(p: Pipeline, *, trigger: str = "schedule", full: bool = False,
                       triggered_by: UUID | None = None) -> RunResult:
    async with sessionmaker()() as db:
        ids = await ensure_registered(db, [p])
    pipeline_id = ids[p.code]

    async with get_engine().connect() as lock_conn:
        if not await lock_conn.scalar(select(func.pg_try_advisory_lock(_lock_key(p.code)))):
            return RunResult(None, "skipped")
        try:
            return await _run_locked(p, pipeline_id, trigger, full, triggered_by)
        finally:
            await lock_conn.scalar(select(func.pg_advisory_unlock(_lock_key(p.code))))
            await lock_conn.commit()


async def _run_locked(p: Pipeline, pipeline_id: UUID, trigger: str, full: bool, triggered_by: UUID | None) -> RunResult:
    stages: dict[str, int] = {}
    execution_id = uuid7()
    async with sessionmaker()() as db:
        mark = None if full else await db.scalar(select(DataIngestionWatermark.value).where(DataIngestionWatermark.pipeline_id == pipeline_id))
        await db.execute(insert(DataPipelineExecution).values(
            id=execution_id, pipeline_id=pipeline_id, status="running", trigger=trigger, full_refresh=full,
            triggered_by_id=triggered_by, watermark_from=mark, started_at=datetime.now(UTC)))
        await db.commit()

    result = RunResult(execution_id, "running")
    try:
        async with sessionmaker()() as db:
            # extract
            t = time.perf_counter()
            read_at = datetime.now(UTC)
            rows = await p.extract(db, mark)
            stages["extract"] = round((time.perf_counter() - t) * 1000)
            result.extracted = len(rows)

            # validate
            t = time.perf_counter()
            issues: dict[UUID, list[Issue]] = {}
            for row in rows:
                found = [i for rule in p.rules if (i := rule(row)) is not None]
                if found:
                    issues[row[p.key]] = found
            rejected = {k for k, found in issues.items() if any(i.severity == "error" for i in found)}
            flagged = {k for k, found in issues.items() if k not in rejected}
            stages["validate"] = round((time.perf_counter() - t) * 1000)

            # transform
            t = time.perf_counter()
            loaded_at = datetime.now(UTC)
            out = []
            for row in rows:
                if row[p.key] in rejected:
                    continue
                for target_row in p.transform(row):
                    out.append({k: _clean(v) for k, v in target_row.items()} | ({"loaded_at": loaded_at} if p.stamp else {}))
            stages["transform"] = round((time.perf_counter() - t) * 1000)

            # load (one transaction: upserts, rejected rows removed, missing sources removed, issues)
            t = time.perf_counter()
            keys = [row[p.key] for row in rows]
            if p.replace_by_key and keys:
                await _delete_keys(db, p, keys)
            elif rejected:
                await _delete_keys(db, p, list(rejected))
            for i in range(0, len(out), BATCH):
                await _upsert(db, p, out[i:i + BATCH])
            removed = (await db.execute(text(
                f"DELETE FROM {p.target} WHERE {p.target_key} NOT IN ({p.live_keys_sql})"))).rowcount  # noqa: S608 - fixed SQL from code
            if p.rules:
                await _record_issues(db, p, pipeline_id, execution_id, keys, issues)
            # The watermark never passes "extract start minus the overlap": a row stamped just before
            # the read but committed after it is read next time. Older rows are not read again.
            newest = max((row["_changed_at"] for row in rows if row["_changed_at"] is not None), default=None)
            new_mark = max(filter(None, [mark, min(newest, read_at - OVERLAP) if newest else None]), default=None)
            if new_mark is not None:
                await db.execute(insert(DataIngestionWatermark).values(
                    pipeline_id=pipeline_id, source=p.entity_type, value=new_mark, updated_at=datetime.now(UTC),
                ).on_conflict_do_update(index_elements=["pipeline_id"], set_={"value": new_mark, "updated_at": datetime.now(UTC)}))
            await db.commit()
            stages["load"] = round((time.perf_counter() - t) * 1000)

            result.loaded, result.rejected, result.flagged, result.removed = len(out), len(rejected), len(flagged), removed

            # monitor: what the target holds now
            t = time.perf_counter()
            target_rows = await db.scalar(text(f"SELECT count(*) FROM {p.target}"))  # noqa: S608 - fixed SQL from code
            stages["monitor"] = round((time.perf_counter() - t) * 1000)

        result.status = "succeeded_with_issues" if (rejected or flagged) else "succeeded"
        await _finish(execution_id, result, stages | {"targetRows": target_rows}, new_mark, None)
    except Exception as exc:
        log.error("pipeline failed", exc_info=True, extra={"fields": {"pipeline": p.code}})
        result.status = "failed"
        await _finish(execution_id, result, stages, None, f"{type(exc).__name__}: the run failed and nothing was loaded.")
    return result


async def _delete_keys(db: AsyncSession, p: Pipeline, keys: list) -> None:
    await db.execute(text(f"DELETE FROM {p.target} WHERE {p.target_key} = ANY(:keys)"), {"keys": keys})  # noqa: S608


async def _upsert(db: AsyncSession, p: Pipeline, rows: list[dict]) -> None:
    cols = list(rows[0].keys())
    updates = ", ".join(f"{c} = EXCLUDED.{c}" for c in cols if c not in p.conflict)
    sql = (f"INSERT INTO {p.target} ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)}) "  # noqa: S608
           f"ON CONFLICT ({', '.join(p.conflict)}) DO UPDATE SET {updates}")
    await db.execute(text(sql), rows)


async def _record_issues(db: AsyncSession, p: Pipeline, pipeline_id: UUID, execution_id: UUID, keys: list,
                         issues: dict[UUID, list[Issue]]) -> None:
    now = datetime.now(UTC)
    for entity_id, found in issues.items():
        for i in found:
            await db.execute(insert(DataQualityIssue).values(
                id=uuid7(), pipeline_id=pipeline_id, execution_id=execution_id, rule=i.rule, severity=i.severity,
                entity_type=p.entity_type, entity_id=entity_id, message=i.message[:500], details=i.details,
                status="open", created_at=now,
            ).on_conflict_do_nothing(index_elements=["pipeline_id", "rule", "entity_id"], index_where=text("status = 'open'")))
    # A record that was checked again and no longer breaks a rule has that issue resolved.
    for entity_id in keys:
        still = [i.rule for i in issues.get(entity_id, [])]
        await db.execute(update(DataQualityIssue).where(
            DataQualityIssue.pipeline_id == pipeline_id, DataQualityIssue.entity_id == entity_id,
            DataQualityIssue.status == "open", DataQualityIssue.rule.not_in(still) if still else true(),
        ).values(status="resolved", resolved_at=now, resolution="Passed on a later check."))


async def _finish(execution_id: UUID, r: RunResult, stages: dict, mark: datetime | None, error: str | None) -> None:
    async with sessionmaker()() as db:
        await db.execute(update(DataPipelineExecution).where(DataPipelineExecution.id == execution_id).values(
            status=r.status, rows_extracted=r.extracted, rows_loaded=r.loaded, rows_rejected=r.rejected,
            rows_flagged=r.flagged, rows_removed=r.removed, stage_ms=stages, watermark_to=mark,
            error_message=error, finished_at=datetime.now(UTC)))
        await db.commit()

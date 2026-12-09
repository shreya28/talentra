"""
Platform operations (platform admins): a read-only health check over the audit trail, sign-ins,
document indexing, match scoring and AI usage, with simple anomaly rules. It changes nothing.
"""

from datetime import UTC, datetime, timedelta

from pydantic import BaseModel
from sqlalchemy import case, func, select

from app.agents.base import AgentSpec
from app.agents.runtime import AgentContext, AgentGraph, AgentState, Step, report
from app.core.permissions import is_platform_admin
from app.database.models import AiUsageRecord, AuditLog, LoginEvent, RagIngestionJob
from app.matching.service import stale_jobs

SPIKE_FACTOR = 3        # today's count above 3x the previous days' daily average
SPIKE_MIN = 10          # and at least this many, so small numbers are not flagged
AI_ERROR_RATE = 0.2     # share of failed AI calls that counts as unhealthy


class Input(BaseModel):
    pass


class State(AgentState):
    audit: dict = {}
    logins: dict = {}
    indexing: dict = {}
    ai: dict = {}
    anomalies: list[str] = []


def _split(col, now):
    """Count in the last 24 hours, and the daily average over the 6 days before."""
    day = now - timedelta(days=1)
    return (func.count().filter(col >= day), func.count().filter(col < day, col >= now - timedelta(days=7)))


async def audit_summary(state: State, ctx: AgentContext) -> Step:
    now = datetime.now(UTC)

    async def load():
        today, before = _split(AuditLog.created_at, now)
        denied = (await ctx.db.execute(select(today, before).where(AuditLog.outcome == "denied"))).one()
        top = (await ctx.db.execute(select(AuditLog.action, func.count()).where(AuditLog.created_at >= now - timedelta(days=7))
                                    .group_by(AuditLog.action).order_by(func.count().desc()).limit(8))).all()
        total = await ctx.db.scalar(select(func.count()).where(AuditLog.created_at >= now - timedelta(days=7)))
        return {"total": total, "deniedToday": denied[0], "deniedDailyAvg": round(denied[1] / 6, 1), "top": [[a, n] for a, n in top]}
    a = await ctx.tool("audit_summary", {"days": 7}, load, summarise=lambda a: f"{a['total']} events")
    return Step({"audit": a}, f"{a['total']} audit events in 7 days; {a['deniedToday']} denied in the last 24 hours.")


async def sign_in_health(state: State, ctx: AgentContext) -> Step:
    now = datetime.now(UTC)

    async def load():
        today, before = _split(LoginEvent.created_at, now)
        r = (await ctx.db.execute(select(today, before).where(LoginEvent.succeeded.is_(False)))).one()
        return {"failedToday": r[0], "failedDailyAvg": round(r[1] / 6, 1)}
    s = await ctx.tool("sign_in_health", {}, load, summarise=lambda s: f"{s['failedToday']} failed today")
    return Step({"logins": s}, f"{s['failedToday']} failed sign-ins in the last 24 hours.")


async def pipeline_health(state: State, ctx: AgentContext) -> Step:
    now = datetime.now(UTC)

    async def load():
        rows = dict((await ctx.db.execute(select(RagIngestionJob.status, func.count())
                                          .where(RagIngestionJob.created_at >= now - timedelta(days=1))
                                          .group_by(RagIngestionJob.status))).all())
        waiting = await ctx.db.scalar(select(func.count()).where(RagIngestionJob.status.in_(("queued", "running")),
                                                                 RagIngestionJob.created_at < now - timedelta(minutes=30)))
        stale = await stale_jobs(limit=500)
        return {"jobs24h": rows, "stuck": waiting, "jobsAwaitingScores": len(stale)}
    i = await ctx.tool("pipeline_health", {}, load, summarise=lambda i: f"{i['stuck']} stuck")
    return Step({"indexing": i}, f"Indexing: {i['jobs24h'].get('failed', 0)} failed and {i['stuck']} stuck; "
                                 f"{i['jobsAwaitingScores']} jobs awaiting match scores.")


async def ai_usage(state: State, ctx: AgentContext) -> Step:
    now = datetime.now(UTC)

    async def load():
        r = (await ctx.db.execute(select(
            func.count(), func.count().filter(AiUsageRecord.status == "error"), func.count().filter(AiUsageRecord.status == "blocked"),
            func.coalesce(func.sum(AiUsageRecord.input_tokens + AiUsageRecord.output_tokens), 0),
            func.coalesce(func.sum(case((AiUsageRecord.cost_usd.is_(None), 0), else_=AiUsageRecord.cost_usd)), 0))
            .where(AiUsageRecord.created_at >= now - timedelta(days=7)))).one()
        return {"calls": r[0], "errors": r[1], "blocked": r[2], "tokens": int(r[3]), "costUsd": float(r[4])}
    u = await ctx.tool("ai_usage", {"days": 7}, load, summarise=lambda u: f"{u['calls']} calls")
    return Step({"ai": u}, f"{u['calls']} AI calls in 7 days; {u['errors']} errors, {u['blocked']} blocked by policy.")


async def scan_anomalies(state: State, ctx: AgentContext) -> Step:
    found = []
    a, s, i, u = state.audit, state.logins, state.indexing, state.ai
    if a["deniedToday"] >= SPIKE_MIN and a["deniedToday"] > SPIKE_FACTOR * a["deniedDailyAvg"]:
        found.append(f"Denied-access events spiked: {a['deniedToday']} in 24 hours against a daily average of {a['deniedDailyAvg']}.")
    if s["failedToday"] >= SPIKE_MIN and s["failedToday"] > SPIKE_FACTOR * s["failedDailyAvg"]:
        found.append(f"Failed sign-ins spiked: {s['failedToday']} in 24 hours against a daily average of {s['failedDailyAvg']}.")
    if i["stuck"]:
        found.append(f"{i['stuck']} document indexing jobs have been waiting for more than 30 minutes.")
    if i["jobs24h"].get("failed", 0):
        found.append(f"{i['jobs24h']['failed']} document indexing jobs failed in the last 24 hours.")
    if u["calls"] >= 10 and u["errors"] / u["calls"] > AI_ERROR_RATE:
        found.append(f"{round(100 * u['errors'] / u['calls'])}% of AI calls failed in the last 7 days.")
    return Step({"anomalies": found}, f"Found {len(found)} things that need attention." if found else "Found nothing unusual.")


async def write_report(state: State, ctx: AgentContext) -> Step:
    a, s, i, u = state.audit, state.logins, state.indexing, state.ai
    sections = [
        {"kind": "list", "title": "Needs attention", "items": state.anomalies or ["Nothing unusual was found."]},
        {"kind": "metrics", "title": "Last 24 hours", "items": [
            {"label": "Denied access", "value": a["deniedToday"]}, {"label": "Failed sign-ins", "value": s["failedToday"]},
            {"label": "Indexing failures", "value": i["jobs24h"].get("failed", 0)}, {"label": "Stuck indexing jobs", "value": i["stuck"]}]},
        {"kind": "metrics", "title": "Last 7 days", "items": [
            {"label": "Audit events", "value": a["total"]}, {"label": "AI calls", "value": u["calls"]},
            {"label": "AI errors", "value": u["errors"]}, {"label": "Blocked by data policy", "value": u["blocked"]},
            {"label": "Jobs awaiting match scores", "value": i["jobsAwaitingScores"]}]},
        {"kind": "table", "title": "Most frequent audit actions (7 days)", "columns": ["Action", "Count"], "rows": a["top"]},
    ]
    rep = report("Platform health", f"{len(state.anomalies)} items need attention." if state.anomalies else "Nothing unusual was found.",
                 sections, notes=["Read-only. Rules: a spike is more than 3 times the previous daily average and at least 10 events."])
    return Step({"report": rep, "halt": True}, "Wrote the platform health report.")


SPEC = AgentSpec(
    name="platform_ops",
    label="Platform operations",
    description="Checks the audit trail, sign-ins, indexing, match scoring and AI usage, and flags anything unusual.",
    allowed=is_platform_admin,
    input_model=Input,
    graph=AgentGraph(State, [("audit_summary", audit_summary), ("sign_in_health", sign_in_health),
                             ("pipeline_health", pipeline_health), ("ai_usage", ai_usage),
                             ("scan_anomalies", scan_anomalies), ("write_report", write_report)]),
    initial_state=lambda i: State(),
    keywords=("platform", "health", "anomal", "audit", "incident", "operations", "ops"),
)

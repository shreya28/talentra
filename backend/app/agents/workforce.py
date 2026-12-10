"""
Workforce intelligence: hiring funnel, skill demand against available supply, and the forecast
from the warehouse (AI-09), or the reason none can be made yet.
Employers and account admins see their own organisation; platform admins see the platform.
Read-only, aggregate counts only.
"""

from datetime import UTC, datetime, timedelta

from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select, true

from app.agents.base import AgentSpec
from app.agents.runtime import AgentContext, AgentGraph, AgentHalt, AgentState, Step, report
from app.core.permissions import SessionUser, has_permission
from app.database.models import Application, CandidateProfile, CandidateSkill, JobRequirement, JobRequirementSkill, Skill
from app.workforce import service as wf

FUNNEL = ("applied", "shortlisted", "interview", "offered", "joined")


class Input(BaseModel):
    days: int = Field(90, ge=7, le=365)


class State(AgentState):
    days: int
    scope: str = "organisation"
    funnel: dict = {}
    demand: list[dict] = []
    forecast: dict = {}


def _allowed(u: SessionUser) -> bool:
    return has_permission(u.role, "analytics:platform") or (
        has_permission(u.role, "analytics:organisation") and has_permission(u.role, "job:manage_org"))


def _jobs(ctx: AgentContext):
    if has_permission(ctx.user.role, "analytics:platform"):
        return true()
    return JobRequirement.organisation_id == ctx.user.organisation_id


async def set_scope(state: State, ctx: AgentContext) -> Step:
    platform = has_permission(ctx.user.role, "analytics:platform")
    if not platform and ctx.user.organisation_id is None:
        raise AgentHalt("no_organisation", "You are not an active member of an organisation.")
    scope = "platform" if platform else "organisation"
    return Step({"scope": scope}, "Scope: the whole platform." if platform else "Scope: your organisation's jobs.")


async def hiring_funnel(state: State, ctx: AgentContext) -> Step:
    since = datetime.now(UTC) - timedelta(days=state.days)

    async def load():
        rows = (await ctx.db.execute(
            select(Application.status, func.count()).join(JobRequirement, JobRequirement.id == Application.job_requirement_id)
            .where(_jobs(ctx), JobRequirement.deleted_at.is_(None), Application.applied_at >= since)
            .group_by(Application.status))).all()
        return {s: n for s, n in rows}
    counts = await ctx.tool("hiring_funnel", {"days": state.days}, load, summarise=lambda c: f"{sum(c.values())} applications")
    # "Reached" counts everyone at that stage or beyond (rejections are counted at Applied only).
    reached, running = {}, 0
    for stage in reversed(FUNNEL):
        running += counts.get(stage, 0)
        reached[stage] = running
    reached["applied"] = sum(counts.values())
    reached["offered"] += counts.get("offer_declined", 0)  # a declined offer was still an offer
    funnel = {"reached": reached, "rejected": counts.get("rejected", 0), "withdrawn": counts.get("withdrawn", 0)}
    return Step({"funnel": funnel}, f"{reached['applied']} applications in the last {state.days} days; {reached['joined']} joined.")


async def skill_demand(state: State, ctx: AgentContext) -> Step:
    async def load():
        demand = (await ctx.db.execute(
            select(Skill.id, Skill.name, func.count(func.distinct(JobRequirement.id)).label("jobs"))
            .join(JobRequirementSkill, JobRequirementSkill.skill_id == Skill.id)
            .join(JobRequirement, JobRequirement.id == JobRequirementSkill.job_requirement_id)
            .where(_jobs(ctx), JobRequirement.status == "published", JobRequirement.deleted_at.is_(None))
            .group_by(Skill.id, Skill.name).order_by(func.count(func.distinct(JobRequirement.id)).desc()).limit(10))).all()
        ids = [d.id for d in demand]
        supply = dict((await ctx.db.execute(
            select(CandidateSkill.skill_id, func.count(func.distinct(CandidateSkill.candidate_profile_id)))
            .join(CandidateProfile, and_(CandidateProfile.id == CandidateSkill.candidate_profile_id, CandidateProfile.open_to_work.is_(True)))
            .where(CandidateSkill.skill_id.in_(ids)).group_by(CandidateSkill.skill_id))).all()) if ids else {}
        return [{"skill": d.name, "openJobs": d.jobs, "candidates": supply.get(d.id, 0)} for d in demand]
    demand = await ctx.tool("skill_demand", {}, load, summarise=lambda d: f"{len(d)} skills")
    return Step({"demand": demand}, f"Compared demand and supply for the top {len(demand)} skills in open jobs.")


async def forecast_readiness(state: State, ctx: AgentContext) -> Step:
    async def load():
        scope = await wf.resolve_scope(ctx.db, ctx.user, None)
        return (await wf.forecast(ctx.db, scope))["series"]["applications"]["forecast"]
    fc = await ctx.tool("application_forecast", {}, load, summarise=lambda f: f["state"])
    return Step({"forecast": fc}, f"Forecast state: {fc['state'].replace('_', ' ')}.")


async def write_report(state: State, ctx: AgentContext) -> Step:
    r = state.funnel["reached"]
    def pct(a, b):
        return f"{round(100 * a / b)}%" if b else "—"
    sections = [
        {"kind": "metrics", "title": f"Hiring funnel, last {state.days} days", "items": [
            {"label": "Applied", "value": r["applied"]}, {"label": "Shortlisted", "value": r["shortlisted"]},
            {"label": "Interviewed", "value": r["interview"]}, {"label": "Offered", "value": r["offered"]},
            {"label": "Joined", "value": r["joined"]}]},
        {"kind": "table", "title": "Stage conversion", "columns": ["From", "To", "Conversion"], "rows": [
            [a.capitalize(), b.capitalize(), pct(r[b], r[a])] for a, b in zip(FUNNEL, FUNNEL[1:], strict=False)]},
        {"kind": "table", "title": "Skill demand and supply", "columns": ["Skill", "Open jobs asking", "Open-to-work candidates with it"],
         "rows": [[d["skill"], d["openJobs"], d["candidates"]] for d in state.demand]},
    ]
    fc = state.forecast
    if fc.get("state") == "available":
        nxt = fc["points"][0]
        forecast = (f"Estimate, not an observation: about {nxt['value']:g} applications in the week of {nxt['period']} "
                    f"(80% range {nxt['low']:g} to {nxt['high']:g}), using a {fc['method']} model.")
        if fc["backtest"] and not fc["backtest"]["beatsNaive"]:
            forecast += " In backtesting it was no more accurate than repeating last week's figure."
        if fc.get("drift", {}).get("shift"):
            forecast += " Recent weeks differ markedly from earlier ones, so treat this with extra caution."
    else:
        forecast = f"No forecast is shown. {fc.get('reason', '')}"
    sections.append({"kind": "text", "title": "Forecast", "body": forecast})
    rep = report("Workforce overview" + (" (platform)" if state.scope == "platform" else ""),
                 f"{r['applied']} applications and {r['joined']} joins in the last {state.days} days.", sections,
                 notes=["Counts come straight from the database. Rejected and withdrawn applications count as Applied only."])
    return Step({"report": rep, "halt": True}, "Wrote the workforce overview.")


SPEC = AgentSpec(
    name="workforce",
    label="Workforce intelligence",
    description="Shows your hiring funnel, skill demand against supply, and whether there is enough history to forecast.",
    allowed=_allowed,
    input_model=Input,
    graph=AgentGraph(State, [("set_scope", set_scope), ("hiring_funnel", hiring_funnel), ("skill_demand", skill_demand),
                             ("forecast_readiness", forecast_readiness), ("write_report", write_report)]),
    initial_state=lambda i: State(days=i.days),
    keywords=("workforce", "funnel", "demand", "forecast", "hiring trend", "conversion"),
)

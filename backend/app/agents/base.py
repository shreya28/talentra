"""Shared pieces for agent definitions: the spec every agent exports and common tools."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Literal
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.runtime import AgentContext, AgentGraph, AgentHalt, AgentState, Step, report
from app.core.permissions import SessionUser, workable_jobs
from app.database.models import JobRequirement

ApprovalExecutor = Callable[[AsyncSession, SessionUser, dict], Awaitable[dict]]


@dataclass(frozen=True)
class AgentSpec:
    name: str
    label: str
    description: str
    allowed: Callable[[SessionUser], bool]
    input_model: type[BaseModel]
    graph: AgentGraph
    initial_state: Callable[[BaseModel], AgentState]
    # How an approved action is carried out: "server" runs `execute` in the backend; "client" means
    # the approver's browser performs it through the existing endpoint, then reports back.
    approval_mode: Literal["server", "client", "none"] = "none"
    execute: ApprovalExecutor | None = None
    keywords: tuple[str, ...] = field(default_factory=tuple)  # rule-based routing hints


async def workable_job(ctx: AgentContext, job_id: UUID) -> JobRequirement:
    async def load():
        job = await ctx.db.scalar(select(JobRequirement).where(JobRequirement.id == job_id, workable_jobs(ctx.user)))
        if job is None:
            raise AgentHalt("job_not_found", "That job was not found, or you do not work on it.")
        return job
    return await ctx.tool("load_job", {"jobId": str(job_id)}, load, summarise=lambda j: j.title)


async def record_decision(state: AgentState, ctx: AgentContext) -> Step:
    """Shared final node after an approval: folds the decision into the report."""
    decision = state.decision or {}
    rep = dict(state.report or report("Result", "", []))
    status = decision.get("status")
    if status == "executed":
        line = decision.get("summary") or "Approved and carried out."
    elif status == "rejected":
        line = "Not approved, so nothing was changed."
    elif status == "expired":
        line = "The approval expired, so nothing was changed."
    else:
        line = "Approved."
    rep["sections"] = [*rep.get("sections", []), {"kind": "text", "title": "Decision", "body": line + (
        f" Note: {decision['note']}" if decision.get("note") else "")}]
    rep["summary"] = line
    return Step({"report": rep, "halt": True}, line)


def by_name(name: str) -> str:
    return name.split()[0] if name else "Candidate"

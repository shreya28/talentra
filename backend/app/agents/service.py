"""
Orchestrator and execution service (AI-07).

- Routing: an explicit agent choice wins. Otherwise the request text is classified by a language
  model when one is connected and policy allows it, else by keyword rules. The chosen agent is
  then permission-checked; a refusal is recorded (status `refused`, audit `denied`) and never
  falls back to another, more privileged agent.
- Runs happen in the worker. Before each run (and each resume) the user's principal is rebuilt
  from the database, so a suspension or role change since queuing stops the run.
- Approvals: a run that asks for approval is checkpointed as `awaiting_approval`. A decision by
  an allowed person either carries out the action in the backend (outreach, interview kit) or,
  for shortlisting, hands the approved moves to the approver's browser, which performs them
  through the existing status endpoint and reports back; the backend verifies the result. The run
  then resumes from its checkpoint to record the outcome.
"""

from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ValidationError
from sqlalchemy import insert, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents import career, interview, platform_ops, recruitment, sourcing, workforce
from app.agents.base import AgentSpec
from app.agents.runtime import AgentContext, AgentHalt, report, run_graph
from app.ai import llm
from app.ai.privacy import PersonalDataBlocked
from app.core.audit import audit
from app.core.config import get_settings
from app.core.errors import ApiError, forbidden, not_found
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.core.permissions import SessionUser, has_permission, is_platform_admin
from app.core.security import load_user_principal
from app.database.connection import sessionmaker
from app.database.models import AiAgentExecution, AiApproval, Application

log = get_logger("talentra.agents")

AGENTS: dict[str, AgentSpec] = {s.name: s for s in (recruitment.SPEC, career.SPEC, interview.SPEC, sourcing.SPEC,
                                                     workforce.SPEC, platform_ops.SPEC)}
TERMINAL = ("succeeded", "failed", "refused", "cancelled")
SHORTLISTED_OR_LATER = ("shortlisted", "interview", "offered", "joined", "offer_declined")


# --- routing -------------------------------------------------------------------------------------
class _Route(BaseModel):
    agent: Literal["recruitment", "career", "interview", "sourcing", "workforce", "platform_ops", "none"]


ROUTER_PROMPT = ("Pick the one agent that should handle the user's request. Agents: " +
                 "; ".join(f"{s.name}: {s.description}" for s in AGENTS.values()) +
                 ". Answer 'none' if none fits.")


def route_by_rules(text: str) -> str | None:
    t = text.lower()
    scores = {name: sum(1 for k in spec.keywords if k in t) for name, spec in AGENTS.items()}
    best = max(scores.values())
    leaders = [n for n, s in scores.items() if s == best]
    return leaders[0] if best > 0 and len(leaders) == 1 else None


async def route(user: SessionUser, agent: str | None, text: str | None, transport=None) -> tuple[str, str]:
    if agent:
        if agent not in AGENTS:
            raise ApiError("VALIDATION_FAILED", "Unknown agent.", {"agent": agent})
        return agent, "explicit"
    if not text or not text.strip():
        raise ApiError("VALIDATION_FAILED", "Choose an agent or describe what you need.")
    try:
        # The request is the user's own free text and may name people, so it is treated as personal data.
        result = await llm.chat([llm.ChatMessage("system", ROUTER_PROMPT), llm.ChatMessage("user", text[:1000])],
                                purpose="agent.route", user_id=user.id, contains_personal_data=True,
                                output_model=_Route, max_tokens=50, temperature=0, transport=transport)
        if result.parsed.agent != "none":
            return result.parsed.agent, "model"
    except (llm.AiNotConfigured, PersonalDataBlocked, ApiError):
        pass
    name = route_by_rules(text)
    if name is None:
        raise ApiError("VALIDATION_FAILED", "Could not tell which agent you need. Choose one from the list.")
    return name, "rules"


# --- starting ------------------------------------------------------------------------------------
async def start(db: AsyncSession, user: SessionUser, *, agent: str | None, text: str | None, data: dict,
                ip: str | None = None, transport=None) -> AiAgentExecution:
    name, routed_by = await route(user, agent, text, transport)
    spec = AGENTS[name]
    now = datetime.now(UTC)
    if not spec.allowed(user):
        row = AiAgentExecution(id=uuid7(), agent=name, user_id=user.id, organisation_id=user.organisation_id, status="refused",
                               request=(text or None) and text[:1000], input={}, routed_by=routed_by, error_code="not_allowed",
                               error_message=f"Your role cannot use {spec.label}.", step_count=0, input_tokens=0,
                               output_tokens=0, created_at=now, finished_at=now, updated_at=now)
        db.add(row)
        await audit(db, actor=user, action="agent.run", entity_type="ai_agent_execution", entity_id=row.id, outcome="denied",
                    metadata={"agent": name, "routedBy": routed_by}, ip=ip)
        await db.commit()
        return row
    try:
        parsed = spec.input_model.model_validate(data or {})
    except ValidationError as exc:
        fields = {".".join(str(p) for p in e["loc"]): e["msg"] for e in exc.errors()}
        raise ApiError("VALIDATION_FAILED", f"{spec.label} needs more information.", {"fields": fields}) from exc
    row = AiAgentExecution(id=uuid7(), agent=name, user_id=user.id, organisation_id=user.organisation_id, status="queued",
                           request=(text or None) and text[:1000], input=parsed.model_dump(mode="json", by_alias=True),
                           routed_by=routed_by, step_count=0, input_tokens=0, output_tokens=0, created_at=now, updated_at=now)
    db.add(row)
    await audit(db, actor=user, action="agent.run", entity_type="ai_agent_execution", entity_id=row.id,
                metadata={"agent": name, "routedBy": routed_by}, ip=ip)
    await db.commit()
    return row


# --- running (worker) ----------------------------------------------------------------------------
async def _finish(execution_id: UUID, **values) -> None:
    now = datetime.now(UTC)
    async with sessionmaker()() as db:
        await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == execution_id)
                         .values(finished_at=now, updated_at=now, **values))
        await db.commit()


async def run_execution(execution_id: UUID, *, transport=None) -> str:
    """Claims a queued execution and runs it to completion, refusal, failure or an approval gate."""
    now = datetime.now(UTC)
    async with sessionmaker()() as db:
        row = (await db.execute(update(AiAgentExecution)
                                .where(AiAgentExecution.id == execution_id, AiAgentExecution.status == "queued")
                                .values(status="running", started_at=now, updated_at=now)
                                .returning(AiAgentExecution))).scalar_one_or_none()
        await db.commit()
        if row is None:
            return "skipped"
        # Plain values: rollbacks below expire ORM objects, and reloading them would need I/O.
        eid, agent, user_id, saved, inp = row.id, row.agent, row.user_id, row.state, row.input
        seq, in_tok, out_tok = row.step_count, row.input_tokens, row.output_tokens
        spec = AGENTS.get(agent)
        user = await load_user_principal(db, user_id)
        if spec is None or user is None or not spec.allowed(user):
            await _finish(eid, status="refused", error_code="not_allowed",
                          error_message="This account can no longer run this agent.", state=None)
            return "refused"

        state = (spec.graph.state_cls.model_validate(saved) if saved
                 else spec.initial_state(spec.input_model.model_validate(inp)))
        ctx = AgentContext(execution_id=eid, user=user, db=db, seq=seq,
                           tokens_used=in_tok + out_tok, transport=transport)
        ctx.input_tokens, ctx.output_tokens = in_tok, out_tok
        try:
            final = await run_graph(spec.graph, state, ctx)
        except AgentHalt as halt:
            await db.rollback()
            await _finish(eid, status=halt.status, error_code=halt.code, error_message=halt.message, state=None,
                          input_tokens=ctx.input_tokens, output_tokens=ctx.output_tokens)
            return halt.status
        except Exception:
            await db.rollback()
            log.error("agent run failed", exc_info=True, extra={"fields": {"execution": str(eid), "agent": agent}})
            await _finish(eid, status="failed", error_code="internal", error_message="The run failed unexpectedly.",
                          state=None, input_tokens=ctx.input_tokens, output_tokens=ctx.output_tokens)
            return "failed"
        await db.rollback()  # agents only read through this session; nothing to keep

        now = datetime.now(UTC)
        tokens = {"input_tokens": ctx.input_tokens, "output_tokens": ctx.output_tokens, "updated_at": now}
        if final.approval and final.phase == "start":
            a = final.approval
            await db.execute(insert(AiApproval).values(
                id=uuid7(), execution_id=eid, kind=a["kind"], status="pending", required_permission=a["permission"],
                summary=a["summary"][:500], payload=a["payload"], created_at=now,
                expires_at=now + timedelta(hours=get_settings().agent_approval_ttl_hours)))
            await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == eid).values(
                status="awaiting_approval", state=final.model_dump(mode="json"), output=final.report, **tokens))
            await db.commit()
            return "awaiting_approval"
        await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == eid).values(
            status="succeeded", state=None, output=final.report, finished_at=now, **tokens))
        await db.commit()
        return "succeeded"


# --- reading -------------------------------------------------------------------------------------
def visible_executions(user: SessionUser):
    """Your own runs; platform administrators may open any run."""
    return true() if is_platform_admin(user) else AiAgentExecution.user_id == user.id


async def get_visible(db: AsyncSession, user: SessionUser, execution_id: UUID) -> AiAgentExecution:
    row = await db.scalar(select(AiAgentExecution).where(AiAgentExecution.id == execution_id, visible_executions(user)))
    if row is None:
        raise not_found("Execution")
    return row


async def housekeeping(db: AsyncSession) -> None:
    """Expires approvals past their deadline (closing their runs) and fails runs a crashed worker
    left behind. Safe to call often."""
    now = datetime.now(UTC)
    expired = (await db.execute(update(AiApproval).where(AiApproval.status == "pending", AiApproval.expires_at < now)
                                .values(status="expired").returning(AiApproval.execution_id))).scalars().all()
    for eid in expired:
        row = await db.scalar(select(AiAgentExecution).where(AiAgentExecution.id == eid).execution_options(populate_existing=True))
        out = dict(row.output or report("Result", "", []))
        out["sections"] = [*out.get("sections", []), {"kind": "text", "title": "Decision",
                                                     "body": "The approval expired, so nothing was changed."}]
        out["summary"] = "The approval expired, so nothing was changed."
        await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == eid, AiAgentExecution.status == "awaiting_approval")
                         .values(status="cancelled", error_code="approval_expired", error_message="The approval expired.",
                                 output=out, state=None, finished_at=now, updated_at=now))
    stale = now - timedelta(seconds=get_settings().agent_timeout_seconds + 120)
    await db.execute(update(AiAgentExecution).where(AiAgentExecution.status == "running", AiAgentExecution.updated_at < stale)
                     .values(status="failed", error_code="interrupted", error_message="The run was interrupted.",
                             finished_at=now, updated_at=now))
    await db.commit()


# --- approvals -----------------------------------------------------------------------------------
async def _approval_for(db: AsyncSession, user: SessionUser, approval_id: UUID) -> tuple[AiApproval, AiAgentExecution]:
    fresh = {"populate_existing": True}  # always re-read: another request may have just decided it
    approval = await db.scalar(select(AiApproval).where(AiApproval.id == approval_id).execution_options(**fresh))
    if approval is None:
        raise not_found("Approval")
    execution = await db.scalar(select(AiAgentExecution).where(AiAgentExecution.id == approval.execution_id).execution_options(**fresh))
    if execution.user_id != user.id and not is_platform_admin(user):
        raise not_found("Approval")
    if not has_permission(user.role, approval.required_permission):
        raise forbidden("Your role cannot approve this.")
    return approval, execution


async def _resume(db: AsyncSession, execution: AiAgentExecution, decision: dict) -> None:
    state = dict(execution.state or {})
    state.update(phase="resume", halt=False, decision=decision)
    await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == execution.id, AiAgentExecution.status == "awaiting_approval")
                     .values(status="queued", state=state, updated_at=datetime.now(UTC)))


async def decide(db: AsyncSession, user: SessionUser, approval_id: UUID, approve: bool, note: str | None,
                 ip: str | None = None) -> dict:
    """Records a decision. Returns {"approval", "resume": bool}; when the action runs in the
    browser, the approval is `approved` and its payload tells the browser what to do."""
    approval, execution = await _approval_for(db, user, approval_id)
    spec = AGENTS[execution.agent]
    now = datetime.now(UTC)
    if approval.expires_at < now:
        raise ApiError("CONFLICT", "This approval has expired.")
    status = "rejected" if not approve else ("approved" if spec.approval_mode == "client" else "executed")
    claimed = await db.execute(update(AiApproval).where(AiApproval.id == approval.id, AiApproval.status == "pending")
                               .values(status=status, decided_by_id=user.id, decided_at=now, decision_note=note))
    if claimed.rowcount != 1:
        raise ApiError("CONFLICT", "This approval has already been decided.")
    result = None
    if status == "executed":
        try:
            result = await spec.execute(db, user, approval.payload)
        except (PermissionError, LookupError) as exc:
            await db.rollback()
            raise ApiError("CONFLICT", "This can no longer be carried out: the records changed or are outside your access.",
                           {"reason": str(exc)}) from exc
        await db.execute(update(AiApproval).where(AiApproval.id == approval.id).values(result=result))
    await audit(db, actor=user, action=f"agent.approval.{'approved' if approve else 'rejected'}", entity_type="ai_approval",
                entity_id=approval.id, metadata={"agent": execution.agent, "kind": approval.kind}, ip=ip)
    resume = status in ("executed", "rejected")
    if resume:
        await _resume(db, execution, {"status": status, "note": note, "summary": (result or {}).get("summary")})
    await db.commit()
    return {"status": status, "payload": approval.payload if status == "approved" else None, "result": result, "resume": resume}


async def complete(db: AsyncSession, user: SessionUser, approval_id: UUID, ip: str | None = None) -> dict:
    """For browser-performed approvals (shortlist): verifies what actually changed, then closes the
    approval and resumes the run. What is recorded comes from the database, not the browser."""
    approval, execution = await _approval_for(db, user, approval_id)
    if approval.status != "approved" or approval.decided_by_id != user.id:
        raise ApiError("CONFLICT", "This approval is not waiting for you to finish it.")
    ids = [UUID(a["applicationId"]) for a in approval.payload["applications"]]
    statuses = dict((await db.execute(select(Application.id, Application.status).where(Application.id.in_(ids)))).all())
    moved = [str(i) for i in ids if statuses.get(i) in SHORTLISTED_OR_LATER]
    not_moved = [str(i) for i in ids if str(i) not in moved]
    summary = f"Shortlisted {len(moved)} of {len(ids)} applicants" + (
        f"; {len(not_moved)} could not be moved (their stage changed or you lack access)." if not_moved else ".")
    result = {"summary": summary, "shortlisted": moved, "notMoved": not_moved}
    done = await db.execute(update(AiApproval).where(AiApproval.id == approval.id, AiApproval.status == "approved")
                            .values(status="executed", result=result))
    if done.rowcount != 1:
        raise ApiError("CONFLICT", "This approval was already finished.")
    await audit(db, actor=user, action="agent.approval.executed", entity_type="ai_approval", entity_id=approval.id,
                metadata={"agent": execution.agent, "shortlisted": len(moved), "notMoved": len(not_moved)}, ip=ip)
    await _resume(db, execution, {"status": "executed", "note": approval.decision_note, "summary": summary})
    await db.commit()
    return result


async def cancel(db: AsyncSession, user: SessionUser, execution_id: UUID) -> None:
    row = await get_visible(db, user, execution_id)
    if row.user_id != user.id:
        raise forbidden("Only the person who started a run can cancel it.")
    now = datetime.now(UTC)
    res = await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == row.id,
                                                         AiAgentExecution.status.in_(("queued", "awaiting_approval")))
                           .values(status="cancelled", error_code="cancelled", error_message="Cancelled by the user.",
                                   state=None, finished_at=now, updated_at=now))
    if res.rowcount != 1:
        raise ApiError("CONFLICT", "Only queued runs or runs waiting for approval can be cancelled.")
    await db.execute(update(AiApproval).where(AiApproval.execution_id == row.id, AiApproval.status == "pending")
                     .values(status="rejected", decided_by_id=user.id, decided_at=now, decision_note="Run cancelled."))
    await audit(db, actor=user, action="agent.cancel", entity_type="ai_agent_execution", entity_id=row.id)
    await db.commit()


def model_connected() -> bool:
    s = get_settings()
    return any(p["ready"] and p["default"] for p in llm.provider_status(s))


"""
Agent endpoints (AI-07): list agents, start a run, follow it live (server-sent events), decide
approvals, cancel. Runs execute in the worker; this API never runs an agent inline.
"""

import asyncio
import json
import time
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents import service
from app.core.errors import ApiError
from app.core.logging import get_logger
from app.core.permissions import SessionUser
from app.core.security import current_user
from app.database.connection import get_db, sessionmaker
from app.database.models import AiAgentExecution, AiAgentExecutionStep, AiApproval, AiToolExecution

router = APIRouter(prefix="/agents", tags=["agents"])
log = get_logger("talentra.agents")
STREAM_POLL_SECONDS = 0.5
STREAM_MAX_SECONDS = 600


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _execution(row: AiAgentExecution, *, full: bool = False) -> dict:
    out = {
        "id": str(row.id), "agent": row.agent, "label": service.AGENTS[row.agent].label if row.agent in service.AGENTS else row.agent,
        "status": row.status, "request": row.request, "routedBy": row.routed_by, "input": row.input,
        "errorCode": row.error_code, "errorMessage": row.error_message, "stepCount": row.step_count,
        "tokens": row.input_tokens + row.output_tokens, "createdAt": row.created_at.isoformat(),
        "finishedAt": row.finished_at.isoformat() if row.finished_at else None,
    }
    if full:
        out["output"] = row.output
    return out


def _step(s: AiAgentExecutionStep) -> dict:
    return {"seq": s.seq, "node": s.node, "status": s.status, "summary": s.summary, "detail": s.detail,
            "durationMs": s.duration_ms, "at": s.created_at.isoformat()}


def _approval(a: AiApproval) -> dict:
    return {"id": str(a.id), "executionId": str(a.execution_id), "kind": a.kind, "status": a.status, "summary": a.summary,
            "payload": a.payload, "result": a.result, "decisionNote": a.decision_note,
            "decidedAt": a.decided_at.isoformat() if a.decided_at else None, "expiresAt": a.expires_at.isoformat(),
            "createdAt": a.created_at.isoformat()}


async def _queue(execution_id: UUID) -> None:
    from app.api.v1.rag import _send

    try:
        await _send("talentra.agents.run", execution_id=str(execution_id))
    except ApiError:
        await service._finish(execution_id, status="failed", error_code="queue_unavailable",
                              error_message="Background processing is unavailable.")
        raise


@router.get("", summary="Agents you can run")
async def list_agents(user: SessionUser = Depends(current_user)) -> dict:
    return {"data": {
        "agents": [{"name": s.name, "label": s.label, "description": s.description, "approval": s.approval_mode != "none"}
                   for s in service.AGENTS.values() if s.allowed(user)],
        # Whether a language model is connected; vendor and model names are not shown here.
        "languageModel": "connected" if await service.model_connected() else "not_connected",
    }}


class StartBody(BaseModel):
    agent: str | None = Field(None, max_length=40)
    request: str | None = Field(None, max_length=1000)
    input: dict = Field(default_factory=dict)


@router.post("/executions", status_code=201, summary="Start an agent run")
async def start_run(body: StartBody, request: Request, user: SessionUser = Depends(current_user),
                    db: AsyncSession = Depends(get_db)) -> dict:
    row = await service.start(db, user, agent=body.agent, text=body.request, data=body.input, ip=_ip(request))
    if row.status == "queued":
        await _queue(row.id)
    return {"data": _execution(row, full=True)}


@router.get("/executions", summary="Your recent runs")
async def list_runs(limit: int = Query(20, ge=1, le=100), user: SessionUser = Depends(current_user),
                    db: AsyncSession = Depends(get_db)) -> dict:
    await service.housekeeping(db)
    rows = (await db.scalars(select(AiAgentExecution).where(AiAgentExecution.user_id == user.id)
                             .order_by(AiAgentExecution.created_at.desc()).limit(limit))).all()
    return {"data": [_execution(r) for r in rows]}


@router.get("/executions/{execution_id}", summary="One run with its steps, tool calls and approval")
async def get_run(execution_id: UUID, user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> dict:
    row = await service.get_visible(db, user, execution_id)
    steps = (await db.scalars(select(AiAgentExecutionStep).where(AiAgentExecutionStep.execution_id == row.id)
                              .order_by(AiAgentExecutionStep.seq))).all()
    tools = (await db.scalars(select(AiToolExecution).where(AiToolExecution.execution_id == row.id)
                              .order_by(AiToolExecution.created_at))).all()
    approvals = (await db.scalars(select(AiApproval).where(AiApproval.execution_id == row.id)
                                  .order_by(AiApproval.created_at))).all()
    return {"data": {**_execution(row, full=True), "steps": [_step(s) for s in steps],
                     "tools": [{"tool": t.tool, "arguments": t.arguments, "status": t.status, "attempts": t.attempts,
                                "resultSummary": t.result_summary, "errorCode": t.error_code, "durationMs": t.duration_ms}
                               for t in tools],
                     "approvals": [_approval(a) for a in approvals]}}


def _sse(event: str, data: dict, event_id: int | None = None) -> str:
    head = f"id: {event_id}\n" if event_id is not None else ""
    return f"{head}event: {event}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n"


@router.get("/executions/{execution_id}/events", summary="Live stream of a run's steps (server-sent events)")
async def stream_run(execution_id: UUID, request: Request, after: int = Query(0, ge=0),
                     user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> StreamingResponse:
    await service.get_visible(db, user, execution_id)  # permission check before streaming anything
    last_seen = request.headers.get("last-event-id")
    start_after = int(last_seen) if last_seen and last_seen.isdigit() else after

    async def events():
        seq, status, started = start_after, None, time.monotonic()
        yield "retry: 2000\n\n"
        while time.monotonic() - started < STREAM_MAX_SECONDS:
            if await request.is_disconnected():
                return
            async with sessionmaker()() as s:  # a short session per poll; no transaction is held open
                steps = (await s.scalars(select(AiAgentExecutionStep).where(
                    AiAgentExecutionStep.execution_id == execution_id, AiAgentExecutionStep.seq > seq)
                    .order_by(AiAgentExecutionStep.seq))).all()
                row = await s.get(AiAgentExecution, execution_id)
            for st in steps:
                seq = st.seq
                yield _sse("step", _step(st), st.seq)
            if row.status != status:
                status = row.status
                yield _sse("status", {"status": status, "errorMessage": row.error_message})
            if status in service.TERMINAL or status == "awaiting_approval":
                yield _sse("done", {"status": status})
                return
            await asyncio.sleep(STREAM_POLL_SECONDS)
        yield _sse("done", {"status": status, "timedOut": True})

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"})


@router.post("/executions/{execution_id}/cancel", summary="Cancel a queued run or one waiting for approval")
async def cancel_run(execution_id: UUID, user: SessionUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> dict:
    await service.cancel(db, user, execution_id)
    return {"data": {"cancelled": True}}


@router.get("/approvals", summary="Approvals on your runs")
async def list_approvals(status: Literal["pending", "approved", "all"] = "pending", user: SessionUser = Depends(current_user),
                         db: AsyncSession = Depends(get_db)) -> dict:
    await service.housekeeping(db)
    q = (select(AiApproval).join(AiAgentExecution, AiAgentExecution.id == AiApproval.execution_id)
         .where(AiAgentExecution.user_id == user.id).order_by(AiApproval.created_at.desc()).limit(50))
    if status != "all":
        q = q.where(AiApproval.status == status)
    return {"data": [_approval(a) for a in (await db.scalars(q)).all()]}


class DecisionBody(BaseModel):
    decision: Literal["approve", "reject"]
    note: str | None = Field(None, max_length=500)


@router.post("/approvals/{approval_id}/decision", summary="Approve or reject")
async def decide(approval_id: UUID, body: DecisionBody, request: Request, user: SessionUser = Depends(current_user),
                 db: AsyncSession = Depends(get_db)) -> dict:
    out = await service.decide(db, user, approval_id, body.decision == "approve", body.note, ip=_ip(request))
    if out.pop("resume"):
        approval = await db.get(AiApproval, approval_id)
        await _queue(approval.execution_id)
    return {"data": out}


@router.post("/approvals/{approval_id}/complete", summary="Finish an approval your browser carried out")
async def complete(approval_id: UUID, request: Request, user: SessionUser = Depends(current_user),
                   db: AsyncSession = Depends(get_db)) -> dict:
    result = await service.complete(db, user, approval_id, ip=_ip(request))
    approval = await db.get(AiApproval, approval_id)
    await _queue(approval.execution_id)
    return {"data": result}

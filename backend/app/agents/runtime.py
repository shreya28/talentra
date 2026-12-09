"""
The agent runtime (AI-07): one LangGraph shape for every agent.

- Typed state: each agent's state is a Pydantic model derived from `AgentState`.
- Explicit nodes: a run is an ordered list of named nodes; each completed node is stored as an
  `ai_agent_execution_step` row as soon as it finishes, which is what the live stream sends.
- Hard limits: a step cap, a wall-clock deadline and a model-token budget per run.
- Tool calls go through `AgentContext.tool`, which retries with exponential backoff and records an
  `ai_tool_execution` row (arguments are ids and options, never free text about a person).
- Approval gate: a node may request an approval; the run stops as `awaiting_approval` and its state
  is checkpointed. After a person decides, the run resumes at the agent's `after` nodes.
- Language-model calls go through `AgentContext.model`, which keeps every AI-03 guard (development
  mode, the personal-data policy, budgets) and reports why it produced no text, so agents can fall
  back to clearly labelled templates instead of pretending a model wrote something.
"""

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Generic, Literal, TypeVar
from uuid import UUID

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, ConfigDict
from sqlalchemy import insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import llm
from app.ai.privacy import PersonalDataBlocked
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.core.permissions import SessionUser
from app.database.connection import sessionmaker
from app.database.models import AiAgentExecution, AiAgentExecutionStep, AiToolExecution

log = get_logger("talentra.agents")


class AgentHalt(Exception):
    """Stops a run on purpose. `status` is the run's final status (refused or failed)."""

    def __init__(self, code: str, message: str, status: Literal["refused", "failed"] = "refused"):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


class AgentState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    phase: Literal["start", "resume"] = "start"
    halt: bool = False
    report: dict | None = None
    approval: dict | None = None   # what the gate asked a person to approve
    decision: dict | None = None   # what the person decided: {"status", "note", "result"}


S = TypeVar("S", bound=AgentState)


@dataclass
class Step:
    update: dict
    summary: str
    detail: dict | None = None


NodeFn = Callable[[Any, "AgentContext"], Awaitable[Step]]


@dataclass
class _ToolRow:
    tool: str
    arguments: dict
    status: str
    result_summary: str | None
    attempts: int
    error_code: str | None
    duration_ms: int


class AgentContext:
    def __init__(self, *, execution_id: UUID, user: SessionUser, db: AsyncSession, seq: int = 0,
                 tokens_used: int = 0, transport=None):
        s = get_settings()
        self.execution_id, self.user, self.db = execution_id, user, db
        self.seq, self.tokens_used = seq, tokens_used
        self.max_steps, self.max_tokens = s.agent_max_steps, s.agent_max_tokens
        self.deadline = time.monotonic() + s.agent_timeout_seconds
        self.transport = transport  # tests point model calls at a local stand-in server
        self._tools: list[_ToolRow] = []
        self.model_used: str | None = None
        self.input_tokens = self.output_tokens = 0

    # --- limits ----------------------------------------------------------------------------------
    def check_limits(self) -> None:
        if self.seq >= self.max_steps:
            raise AgentHalt("step_limit", f"Stopped: the run reached its limit of {self.max_steps} steps.", "failed")
        if time.monotonic() > self.deadline:
            raise AgentHalt("timeout", "Stopped: the run took longer than its time limit.", "failed")

    # --- nodes -----------------------------------------------------------------------------------
    async def run_node(self, name: str, fn: NodeFn, state: AgentState) -> dict:
        self.check_limits()
        started = time.perf_counter()
        try:
            step = await fn(state, self)
        except AgentHalt as halt:
            await self._record(name, "failed" if halt.status == "failed" else "skipped", halt.message,
                               {"code": halt.code}, started)
            raise
        except Exception as exc:
            await self._record(name, "failed", "This step failed unexpectedly.", {"error": type(exc).__name__}, started)
            raise
        await self._record(name, "succeeded", step.summary, step.detail, started)
        return step.update

    async def _record(self, node: str, status: str, summary: str, detail: dict | None, started: float) -> None:
        """Written in its own transaction so the live stream sees each step as soon as it ends."""
        self.seq += 1
        now = datetime.now(UTC)
        step_id = uuid7()
        async with sessionmaker()() as db:
            await db.execute(insert(AiAgentExecutionStep).values(
                id=step_id, execution_id=self.execution_id, seq=self.seq, node=node, status=status,
                summary=summary[:500], detail=detail, duration_ms=round((time.perf_counter() - started) * 1000), created_at=now))
            for t in self._tools:
                await db.execute(insert(AiToolExecution).values(
                    id=uuid7(), execution_id=self.execution_id, step_id=step_id, tool=t.tool, arguments=t.arguments,
                    status=t.status, result_summary=t.result_summary, attempts=t.attempts, error_code=t.error_code,
                    duration_ms=t.duration_ms, created_at=now))
            await db.execute(update(AiAgentExecution).where(AiAgentExecution.id == self.execution_id).values(
                step_count=self.seq, input_tokens=self.input_tokens, output_tokens=self.output_tokens, updated_at=now))
            await db.commit()
        self._tools = []

    # --- tools -----------------------------------------------------------------------------------
    async def tool(self, name: str, arguments: dict, fn: Callable[[], Awaitable[Any]], *,
                   summarise: Callable[[Any], str] | None = None, retries: int = 2) -> Any:
        """Runs a tool with exponential backoff. Permission refusals and bad input are not retried."""
        started = time.perf_counter()
        attempt = 0
        while True:
            attempt += 1
            self.check_limits()
            try:
                result = await fn()
            except (AgentHalt, ApiError, LookupError, PermissionError, ValueError) as exc:
                self._tools.append(_ToolRow(name, arguments, "failed", None, attempt, getattr(exc, "code", type(exc).__name__),
                                            round((time.perf_counter() - started) * 1000)))
                raise
            except Exception as exc:
                if attempt > retries:
                    self._tools.append(_ToolRow(name, arguments, "failed", None, attempt, type(exc).__name__,
                                                round((time.perf_counter() - started) * 1000)))
                    raise
                await self.db.rollback()
                await asyncio.sleep(min(2.0, 0.25 * 2 ** (attempt - 1)))
                continue
            self._tools.append(_ToolRow(name, arguments, "succeeded", (summarise(result) if summarise else None),
                                        attempt, None, round((time.perf_counter() - started) * 1000)))
            return result

    # --- language model --------------------------------------------------------------------------
    async def model(self, messages: list[llm.ChatMessage], *, purpose: str, personal: bool,
                    output_model: type[BaseModel] | None = None, max_tokens: int = 700) -> tuple[Any, str | None]:
        """Returns (result, None) or (None, reason). Reasons: development_mode, personal_data_blocked,
        budget, unavailable. Never raises for those, so agents can fall back to labelled templates."""
        if self.tokens_used + max_tokens > self.max_tokens:
            return None, "budget"
        try:
            result = await llm.chat(messages, purpose=purpose, user_id=self.user.id, contains_personal_data=personal,
                                    output_model=output_model, max_tokens=max_tokens, temperature=0.2,
                                    execution_id=self.execution_id, transport=self.transport)
        except llm.AiNotConfigured:
            return None, "development_mode"
        except PersonalDataBlocked:
            return None, "personal_data_blocked"
        except ApiError:
            return None, "unavailable"
        self.input_tokens += result.input_tokens
        self.output_tokens += result.output_tokens
        self.tokens_used += result.input_tokens + result.output_tokens
        self.model_used = f"{result.provider}:{result.model}"
        return result, None


WHY_NO_MODEL = {
    "development_mode": "No language model is connected, so this was written from a template.",
    "personal_data_blocked": "Candidate data is not sent to outside AI services, so this was written from a template.",
    "budget": "The run's model budget was used up, so this was written from a template.",
    "unavailable": "The language model was unavailable, so this was written from a template.",
}


@dataclass
class AgentGraph(Generic[S]):
    state_cls: type[S]
    main: list[tuple[str, NodeFn]]
    after: list[tuple[str, NodeFn]] = field(default_factory=list)

    def compile(self):
        g = StateGraph(self.state_cls)

        def wrap(name: str, fn: NodeFn):
            async def node(state, config):
                return await config["configurable"]["ctx"].run_node(name, fn, state)
            return node

        for chain in (self.main, self.after):
            for i, (name, fn) in enumerate(chain):
                g.add_node(name, wrap(name, fn))
                nxt = chain[i + 1][0] if i + 1 < len(chain) else END
                g.add_conditional_edges(name, lambda s, nxt=nxt: END if s.halt else nxt)
        first_after = self.after[0][0] if self.after else None
        g.add_conditional_edges(START, lambda s: first_after if (s.phase == "resume" and first_after) else self.main[0][0])
        return g.compile()


async def run_graph(graph: AgentGraph, state: AgentState, ctx: AgentContext) -> AgentState:
    remaining = max(1.0, ctx.deadline - time.monotonic())
    compiled = graph.compile()
    try:
        result = await asyncio.wait_for(
            compiled.ainvoke(state, config={"configurable": {"ctx": ctx}, "recursion_limit": ctx.max_steps * 2 + 4}),
            timeout=remaining)
    except TimeoutError as exc:
        raise AgentHalt("timeout", "Stopped: the run took longer than its time limit.", "failed") from exc
    return graph.state_cls.model_validate(result if isinstance(result, dict) else dict(result))


def report(title: str, summary: str, sections: list[dict], *, generated_by: str = "data", notes: list[str] | None = None) -> dict:
    """The one output shape every agent returns; the UI renders it without agent-specific code.
    Section kinds: metrics {items:[{label,value}]}, table {columns, rows}, list {items}, text {body}."""
    return {"title": title, "summary": summary, "sections": sections, "generatedBy": generated_by, "notes": notes or []}

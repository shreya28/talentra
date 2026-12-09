"""
Talent sourcing: find searchable, open-to-work candidates who have not applied, build a list and
draft an outreach message. All outreach needs a person's approval. Approved outreach is stored as
a queued outreach batch; delivery is not built yet, so nothing is sent to anyone.
"""

from datetime import UTC, datetime
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy import insert, select

from app.agents.base import AgentSpec, record_decision, workable_job
from app.agents.runtime import WHY_NO_MODEL, AgentContext, AgentGraph, AgentState, Step, report
from app.ai import llm
from app.core.ids import uuid7
from app.core.permissions import SessionUser, has_permission, searchable_candidates, workable_jobs
from app.database.models import CandidateProfile, City, JobRequirement, OutreachBatch, OutreachRecipient
from app.matching.service import suggest_candidates

NL = chr(10)
DRAFT_PROMPT = (
    "Write a short, polite outreach message in professional Indian English inviting a candidate to apply for the "
    "job below. Address the reader as 'Hello,'. Do not invent salary, benefits or facts that are not given. "
    "Make clear they can ignore the message."
)


class Draft(BaseModel):
    subject: str = Field(max_length=150)
    body: str = Field(max_length=1500)


class Input(BaseModel):
    job_id: UUID = Field(alias="jobId")
    size: int = Field(10, ge=1, le=20)
    model_config = {"populate_by_name": True}


class State(AgentState):
    job_id: UUID
    size: int
    job_title: str | None = None
    candidates: list[dict] = []
    draft: dict = {}
    draft_by: str = "template"


async def analyse_job(state: State, ctx: AgentContext) -> Step:
    job = await workable_job(ctx, state.job_id)
    return Step({"job_title": job.title}, f"Analysed the job: {job.title}.")


async def search_candidates(state: State, ctx: AgentContext) -> Step:
    ranked = await ctx.tool("search_candidates", {"jobId": str(state.job_id), "size": state.size},
                            lambda: suggest_candidates(ctx.db, ctx.user, state.job_id, limit=state.size),
                            summarise=lambda r: f"{len(r)} candidates")
    ids = [pid for pid, _ in ranked]
    info = {r.id: r for r in (await ctx.db.execute(
        select(CandidateProfile.id, CandidateProfile.headline, City.name.label("city"))
        .outerjoin(City, City.id == CandidateProfile.city_id).where(CandidateProfile.id.in_(ids)))).all()} if ids else {}
    found = [{"candidateProfileId": str(pid), "headline": info[pid].headline, "city": info[pid].city, "score": r.score}
             for pid, r in ranked]
    empty = None if found else report(f"Outreach plan: {state.job_title}", "No candidates you may contact were found for this job.", [],
                                      notes=["Only open-to-work candidates you may search, who have not applied and whose profiles are indexed, are considered."])
    return Step({"candidates": found, "halt": not found, "report": empty},
                f"Found {len(found)} candidates you may contact." if found else "No searchable candidates were found for this job.")


async def draft_outreach(state: State, ctx: AgentContext) -> Step:
    job = await ctx.db.get(JobRequirement, state.job_id)
    city = await ctx.db.scalar(select(City.name).where(City.id == job.city_id)) if job.city_id else None
    prompt = f"Job: {job.title}{NL}Location: {city or 'Remote'}{NL}About the role: {(job.description or '')[:1200]}"
    result, reason = await ctx.model([llm.ChatMessage("system", DRAFT_PROMPT), llm.ChatMessage("user", prompt)],
                                     purpose="agent.sourcing.draft", personal=False, output_model=Draft, max_tokens=500)
    if result:
        return Step({"draft": result.parsed.model_dump(), "draft_by": "model"}, "Drafted the outreach message.")
    body = (f"Hello,{NL}{NL}We are hiring for a {job.title} role{f' in {city}' if city else ''} and your profile looks like a "
            f"good fit. If you are interested, you can read the full job and apply on Talentra.{NL}{NL}"
            f"If this is not for you, simply ignore this message.")
    return Step({"draft": {"subject": f"Opportunity: {job.title}", "body": body}, "draft_by": "template"},
                f"Drafted the outreach message from a template. {WHY_NO_MODEL[reason]}", {"reason": reason})


async def propose_outreach(state: State, ctx: AgentContext) -> Step:
    sections = [
        {"kind": "table", "title": "Candidates to contact", "columns": ["Candidate", "City", "Match"],
         "rows": [[c["headline"] or "Candidate", c["city"] or "—", c["score"]] for c in state.candidates]},
        {"kind": "text", "title": f"Draft: {state.draft['subject']}", "body": state.draft["body"]},
    ]
    notes = ["Only open-to-work candidates you may search, who have not applied, are included. Names are hidden until contact.",
             "Approved outreach is queued; message delivery is not built yet, so nothing is sent."]
    if state.draft_by == "template":
        notes.append("The message was written from a template.")
    rep = report(f"Outreach plan: {state.job_title}", f"{len(state.candidates)} candidates and a draft message.", sections,
                 generated_by=state.draft_by, notes=notes)
    approval = {"kind": "outreach", "permission": "outreach:send",
                "summary": f"Queue outreach to {len(state.candidates)} candidates for {state.job_title}",
                "payload": {"jobId": str(state.job_id), "subject": state.draft["subject"], "body": state.draft["body"],
                            "candidates": [c["candidateProfileId"] for c in state.candidates]}}
    return Step({"report": rep, "approval": approval, "halt": True}, "Waiting for a person to approve the outreach.")


async def execute(db, approver: SessionUser, payload: dict) -> dict:
    """Queues the outreach after re-checking scope: the approver must work the job, and each
    candidate must still be searchable by the approver (a block or a visibility change since the
    run removes them)."""
    job_id = UUID(payload["jobId"])
    if await db.scalar(select(JobRequirement.id).where(JobRequirement.id == job_id, workable_jobs(approver))) is None:
        raise PermissionError("not_in_scope")
    wanted = [UUID(x) for x in payload["candidates"]]
    allowed = (await db.scalars(select(CandidateProfile.id).where(CandidateProfile.id.in_(wanted), searchable_candidates(approver)))).all()
    if not allowed:
        raise PermissionError("no_candidates_in_scope")
    batch_id = uuid7()
    await db.execute(insert(OutreachBatch).values(
        id=batch_id, sender_id=approver.id, organisation_id=approver.organisation_id, job_requirement_id=job_id,
        subject=payload["subject"], body=payload["body"], status="queued", credits_consumed=0, created_at=datetime.now(UTC)))
    for pid in allowed:
        await db.execute(insert(OutreachRecipient).values(id=uuid7(), outreach_batch_id=batch_id, candidate_profile_id=pid,
                                                          delivery_status="pending"))
    dropped = len(wanted) - len(allowed)
    return {"summary": f"Queued outreach to {len(allowed)} candidates" + (f"; {dropped} were no longer in scope" if dropped else "")
            + ". Delivery is not built yet, so nothing has been sent.", "outreachBatchId": str(batch_id),
            "queued": len(allowed), "dropped": dropped}


SPEC = AgentSpec(
    name="sourcing",
    label="Talent sourcing",
    description="Finds candidates who have not applied, builds a list and drafts outreach for your approval.",
    allowed=lambda u: has_permission(u.role, "candidate:search"),
    input_model=Input,
    graph=AgentGraph(State, [("analyse_job", analyse_job), ("search_candidates", search_candidates),
                             ("draft_outreach", draft_outreach), ("propose_outreach", propose_outreach)],
                     [("record_decision", record_decision)]),
    initial_state=lambda i: State(job_id=i.job_id, size=i.size),
    approval_mode="server",
    execute=execute,
    keywords=("source", "sourcing", "find candidates", "outreach", "talent pool", "headhunt"),
)

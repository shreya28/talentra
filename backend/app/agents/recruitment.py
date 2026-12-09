"""
Recruitment intelligence: analyse a job, refresh and rank its applicants' match scores, explain the
evidence, and propose a shortlist. Nothing moves until a person approves; the approver's own
pipeline performs each move through the existing status endpoint (one implementation of the
application state machine, its history, notifications and audit).
"""

from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy import select

from app.ai import llm
from app.agents.base import AgentSpec, record_decision, workable_job
from app.agents.runtime import WHY_NO_MODEL, AgentContext, AgentGraph, AgentState, Step, report
from app.core.permissions import has_permission, workable_applications
from app.database.models import Application, CandidateMatch, CandidateProfile, UserAccount
from app.matching.service import score_job


NL = chr(10)
OVERVIEW_PROMPT = (
    "You summarise match evidence for a recruiter in three sentences or fewer. Use only the evidence given. "
    "Refer to candidates as C1, C2 and so on. Do not recommend hiring or rejecting anyone; people decide."
)


class Input(BaseModel):
    job_id: UUID = Field(alias="jobId")
    shortlist_size: int = Field(5, ge=1, le=20, alias="shortlistSize")
    min_score: int = Field(60, ge=0, le=100, alias="minScore")
    model_config = {"populate_by_name": True}


class State(AgentState):
    job_id: UUID
    shortlist_size: int
    min_score: int
    job_title: str | None = None
    ranked: list[dict] = []


async def analyse_job(state: State, ctx: AgentContext) -> Step:
    job = await workable_job(ctx, state.job_id)
    return Step({"job_title": job.title}, f"Analysed the job: {job.title}.")


async def refresh_scores(state: State, ctx: AgentContext) -> Step:
    r = await ctx.tool("score_applicants", {"jobId": str(state.job_id)}, lambda: score_job(state.job_id),
                       summarise=lambda r: f"{r['scored']} scored, {r['unchanged']} unchanged")
    return Step({}, f"Match scores are current ({r['scored']} updated, {r['unchanged']} unchanged).")


async def rank_applicants(state: State, ctx: AgentContext) -> Step:
    async def load():
        rows = (await ctx.db.execute(
            select(Application.id, Application.status, CandidateMatch.score, CandidateMatch.components,
                   CandidateProfile.headline, UserAccount.full_name)
            .join(CandidateMatch, (CandidateMatch.job_requirement_id == Application.job_requirement_id)
                  & (CandidateMatch.candidate_profile_id == Application.candidate_profile_id))
            .join(CandidateProfile, CandidateProfile.id == Application.candidate_profile_id)
            .join(UserAccount, UserAccount.id == CandidateProfile.user_id)
            .where(Application.job_requirement_id == state.job_id, workable_applications(ctx.user))
            .order_by(CandidateMatch.score.desc()))).all()
        return rows
    rows = await ctx.tool("rank_applicants", {"jobId": str(state.job_id)}, load, summarise=lambda r: f"{len(r)} applicants")
    ranked = [{"applicationId": str(r.id), "name": r.full_name, "headline": r.headline, "status": r.status, "score": r.score,
               "evidence": [c["summary"] for c in r.components if c["score"] is not None][:3]} for r in rows]
    open_ = sum(1 for r in ranked if r["status"] == "applied")
    return Step({"ranked": ranked}, f"Ranked {len(ranked)} applicants; {open_} are still at Applied.")


async def summarise_evidence(state: State, ctx: AgentContext) -> Step:
    picks = [r for r in state.ranked if r["status"] == "applied" and r["score"] >= state.min_score][: state.shortlist_size]
    # Candidate evidence is personal data, so by default the model call is refused by policy and the
    # report says so. Candidates are labelled C1, C2… in the prompt; names are never sent.
    overview, reason = None, None
    if picks:
        lines = NL.join(f"C{i}: score {p['score']}; " + "; ".join(p["evidence"]) for i, p in enumerate(picks, 1))
        result, reason = await ctx.model(
            [llm.ChatMessage("system", OVERVIEW_PROMPT), llm.ChatMessage("user", f"Job: {state.job_title}{NL}{lines}")],
            purpose="agent.recruitment.overview", personal=True, max_tokens=300)
        overview = result.text.strip() if result else None
    rows = [[p["name"], p["headline"] or "—", p["score"], "; ".join(p["evidence"])] for p in picks]
    others = [[r["name"], r["status"].replace("_", " "), r["score"]] for r in state.ranked if r not in picks][:10]
    sections = [
        {"kind": "metrics", "title": "Applicants", "items": [
            {"label": "Scored", "value": len(state.ranked)},
            {"label": f"At Applied with score ≥ {state.min_score}", "value": sum(1 for r in state.ranked if r["status"] == "applied" and r["score"] >= state.min_score)},
            {"label": "Proposed for shortlist", "value": len(picks)}]},
        {"kind": "table", "title": "Proposed shortlist", "columns": ["Candidate", "Headline", "Match", "Evidence"], "rows": rows},
        {"kind": "table", "title": "Other applicants (top 10)", "columns": ["Candidate", "Stage", "Match"], "rows": others},
    ]
    if overview:
        sections.insert(0, {"kind": "text", "title": "Overview", "body": overview})
    notes = ["Match scores are advisory and never use name, gender, age, photo, religion, caste or institution."]
    if reason:
        notes.append(WHY_NO_MODEL[reason])
    rep = report(f"Shortlist proposal: {state.job_title}",
                 f"{len(picks)} applicants proposed for the shortlist." if picks else
                 f"No applicant at Applied scored {state.min_score} or more, so there is nothing to propose.",
                 sections, generated_by="model" if overview else "data", notes=notes)
    return Step({"report": rep, "ranked": picks, "halt": not picks},
                f"Prepared evidence for {len(picks)} proposed candidates." if picks else "Nothing to propose.")


async def propose_shortlist(state: State, ctx: AgentContext) -> Step:
    approval = {
        "kind": "shortlist", "permission": "application:shortlist",
        "summary": f"Shortlist {len(state.ranked)} applicants for {state.job_title}",
        "payload": {"jobId": str(state.job_id), "applications": [
            {"applicationId": p["applicationId"], "name": p["name"], "score": p["score"]} for p in state.ranked]},
    }
    return Step({"approval": approval, "halt": True}, "Waiting for a person to approve the shortlist.")


SPEC = AgentSpec(
    name="recruitment",
    label="Recruitment intelligence",
    description="Ranks a job's applicants by explained match score and proposes a shortlist for your approval.",
    allowed=lambda u: has_permission(u.role, "application:manage"),
    input_model=Input,
    graph=AgentGraph(State, [("analyse_job", analyse_job), ("refresh_scores", refresh_scores),
                             ("rank_applicants", rank_applicants), ("summarise_evidence", summarise_evidence),
                             ("propose_shortlist", propose_shortlist)],
                     [("record_decision", record_decision)]),
    initial_state=lambda i: State(job_id=i.job_id, shortlist_size=i.shortlist_size, min_score=i.min_score),
    approval_mode="client",
    keywords=("shortlist", "applicant", "rank", "screen", "pipeline", "best candidate"),
)

"""
Interview intelligence: prepare questions from the job's requirements and summarise interviewers'
structured feedback. There are no interview transcripts in Talentra, so nothing is transcribed.
Saving the kit to the interview record needs a person's approval.
"""

from collections import Counter
from datetime import UTC, datetime
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy import select, update

from app.agents.base import AgentSpec, record_decision
from app.agents.runtime import WHY_NO_MODEL, AgentContext, AgentGraph, AgentHalt, AgentState, Step, report
from app.ai import llm
from app.core.permissions import SessionUser, has_permission, workable_applications
from app.database.models import Application, Interview, InterviewFeedback, JobRequirement
from app.matching import facts

NL = chr(10)
QUESTION_PROMPT = (
    "Write interview questions for the job below. Ask about skills and experience only. Never ask about age, "
    "family, marital status, religion, caste, health, gender or where someone is from."
)
RECOMMENDATION_LABEL = {"strong_yes": "Strong yes", "yes": "Yes", "neutral": "Neutral", "no": "No", "strong_no": "Strong no"}


class Questions(BaseModel):
    questions: list[str] = Field(min_length=3, max_length=12)


class Input(BaseModel):
    application_id: UUID = Field(alias="applicationId")
    model_config = {"populate_by_name": True}


class State(AgentState):
    application_id: UUID
    job_id: UUID | None = None
    job_title: str | None = None
    interview_id: UUID | None = None
    questions: list[str] = []
    questions_by: str = "template"
    feedback: dict = {}


async def load_context(state: State, ctx: AgentContext) -> Step:
    async def load():
        app = await ctx.db.scalar(select(Application).where(Application.id == state.application_id, workable_applications(ctx.user)))
        if app is None:
            raise AgentHalt("application_not_found", "That application was not found, or you do not work on it.")
        job = await ctx.db.get(JobRequirement, app.job_requirement_id)
        upcoming = await ctx.db.scalar(select(Interview.id).where(Interview.application_id == app.id, Interview.status == "scheduled")
                                       .order_by(Interview.scheduled_at).limit(1))
        return app, job, upcoming
    app, job, upcoming = await ctx.tool("load_application", {"applicationId": str(state.application_id)}, load,
                                        summarise=lambda r: r[1].title)
    return Step({"job_id": job.id, "job_title": job.title, "interview_id": upcoming},
                f"Loaded the application for {job.title}" + ("; an interview is scheduled." if upcoming else "; no interview is scheduled yet."))


async def generate_questions(state: State, ctx: AgentContext) -> Step:
    job = await facts.load_job(ctx.db, state.job_id)
    description = await ctx.db.scalar(select(JobRequirement.description).where(JobRequirement.id == state.job_id))
    skills = [s.name for s in job.skills]
    # Job details are not personal data, so this may use a connected model.
    prompt = f"Job: {job.title}{NL}Skills: {', '.join(skills)}{NL}Description: {(description or '')[:1500]}"
    result, reason = await ctx.model([llm.ChatMessage("system", QUESTION_PROMPT), llm.ChatMessage("user", prompt)],
                                     purpose="agent.interview.questions", personal=False, output_model=Questions, max_tokens=600)
    if result:
        return Step({"questions": result.parsed.questions, "questions_by": "model"}, f"Wrote {len(result.parsed.questions)} questions.")
    qs = [f"Walk me through a recent piece of work where you used {s}. What was your part, and what was the result?"
          for s in [r.name for r in job.skills if r.mandatory][:4]]
    qs += [f"What would you focus on in your first three months as {job.title}?",
           "Tell me about a problem you could not solve at first. How did you get past it?"]
    return Step({"questions": qs, "questions_by": "template"},
                f"Prepared {len(qs)} questions from the job's listed skills. {WHY_NO_MODEL[reason]}",
                {"reason": reason})


async def summarise_feedback(state: State, ctx: AgentContext) -> Step:
    async def load():
        return (await ctx.db.execute(
            select(InterviewFeedback.rating, InterviewFeedback.recommendation, InterviewFeedback.strengths, InterviewFeedback.concerns)
            .join(Interview, Interview.id == InterviewFeedback.interview_id)
            .where(Interview.application_id == state.application_id).order_by(InterviewFeedback.created_at))).all()
    rows = await ctx.tool("load_feedback", {"applicationId": str(state.application_id)}, load, summarise=lambda r: f"{len(r)} feedback forms")
    if not rows:
        return Step({"feedback": {"count": 0}}, "No interview feedback has been recorded yet.")
    recs = Counter(RECOMMENDATION_LABEL[r.recommendation] for r in rows)
    summary = {
        "count": len(rows), "averageRating": round(sum(r.rating for r in rows) / len(rows), 1),
        "recommendations": dict(recs),
        "strengths": [f"Interviewer {i}: {r.strengths}" for i, r in enumerate(rows, 1) if r.strengths],
        "concerns": [f"Interviewer {i}: {r.concerns}" for i, r in enumerate(rows, 1) if r.concerns],
    }
    return Step({"feedback": summary}, f"Summarised {len(rows)} feedback forms (average rating {summary['averageRating']}).")


async def propose_save(state: State, ctx: AgentContext) -> Step:
    fb = state.feedback
    sections = [{"kind": "list", "title": "Questions", "items": state.questions}]
    if fb.get("count"):
        sections.append({"kind": "metrics", "title": "Feedback so far", "items": [
            {"label": "Forms", "value": fb["count"]}, {"label": "Average rating (1–5)", "value": fb["averageRating"]},
            *[{"label": k, "value": v} for k, v in fb["recommendations"].items()]]})
        if fb["strengths"]:
            sections.append({"kind": "list", "title": "Strengths noted", "items": fb["strengths"]})
        if fb["concerns"]:
            sections.append({"kind": "list", "title": "Concerns noted", "items": fb["concerns"]})
    notes = ["Questions cover skills and experience only."]
    if state.questions_by == "template":
        notes.append("Questions were written from a template based on the job's listed skills.")
    rep = report(f"Interview kit: {state.job_title}", f"{len(state.questions)} questions prepared.", sections,
                 generated_by=state.questions_by, notes=notes)
    if state.interview_id is None:
        return Step({"report": rep, "halt": True}, "No scheduled interview to save the kit to; it is shown here only.")
    approval = {"kind": "interview_preparation", "permission": "interview:manage",
                "summary": f"Save this interview kit to the scheduled interview for {state.job_title}",
                "payload": {"interviewId": str(state.interview_id), "applicationId": str(state.application_id),
                            "questions": state.questions, "questionsBy": state.questions_by, "feedback": state.feedback}}
    return Step({"report": rep, "approval": approval, "halt": True}, "Waiting for a person to approve saving the kit.")


async def execute(db, approver: SessionUser, payload: dict) -> dict:
    """Saves the kit, after re-checking the approver may work this application."""
    app = await db.scalar(select(Application.id).where(Application.id == UUID(payload["applicationId"]), workable_applications(approver)))
    if app is None:
        raise PermissionError("not_in_scope")
    kit = {"questions": payload["questions"], "questionsBy": payload["questionsBy"], "savedAt": datetime.now(UTC).isoformat(),
           "approvedBy": str(approver.id)}
    res = await db.execute(update(Interview).where(Interview.id == UUID(payload["interviewId"]), Interview.application_id == app)
                           .values(preparation=kit, updated_at=datetime.now(UTC)))
    if res.rowcount != 1:
        raise LookupError("interview_missing")
    return {"summary": "Saved the interview kit to the interview record.", "interviewId": payload["interviewId"]}


SPEC = AgentSpec(
    name="interview",
    label="Interview intelligence",
    description="Prepares interview questions from the job and summarises interviewers' feedback; saving needs your approval.",
    allowed=lambda u: has_permission(u.role, "interview:manage"),
    input_model=Input,
    graph=AgentGraph(State, [("load_context", load_context), ("generate_questions", generate_questions),
                             ("summarise_feedback", summarise_feedback), ("propose_save", propose_save)],
                     [("record_decision", record_decision)]),
    initial_state=lambda i: State(application_id=i.application_id),
    approval_mode="server",
    execute=execute,
    keywords=("interview", "questions", "feedback"),
)

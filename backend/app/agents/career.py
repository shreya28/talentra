"""
Career intelligence (candidates, own data only): find open jobs close to the candidate's profile,
score each with the same explainable scorer employers see, and list the skills that would most
improve their matches. Advice only: it never applies or changes anything.
"""

from collections import Counter

import numpy as np
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.agents.base import AgentSpec
from app.agents.runtime import WHY_NO_MODEL, AgentContext, AgentGraph, AgentHalt, AgentState, Step, report
from app.ai import llm
from app.core.permissions import has_permission
from app.database.models import Application, JobRequirement, RagChunk, RagCollection, RagDocument
from app.matching import facts
from app.matching.scorer import score_match
from app.rag.retrieval import _public_job

NL = chr(10)
ADVICE_PROMPT = (
    "You are a career adviser. In four short bullet points, suggest practical next steps for the candidate, "
    "using only the skill gaps and job matches given. Do not invent facts about the candidate."
)


class Input(BaseModel):
    limit: int = Field(5, ge=1, le=10)


class State(AgentState):
    limit: int
    recommendations: list[dict] = []
    gaps: list[dict] = []


async def load_profile(state: State, ctx: AgentContext) -> Step:
    pid = ctx.user.candidate_profile_id
    if pid is None:
        raise AgentHalt("no_profile", "Create your candidate profile first; career advice uses it.")
    cand = (await ctx.tool("load_own_profile", {}, lambda: facts.load_candidates(ctx.db, [pid]),
                           summarise=lambda r: "profile loaded"))[pid]
    return Step({}, f"Read your profile: {len(cand.profile_skills)} skills, {cand.total_experience_months // 12} years of experience.")


async def recommend_jobs(state: State, ctx: AgentContext) -> Step:
    pid = ctx.user.candidate_profile_id

    async def find():
        vectors = (await ctx.db.execute(
            select(RagChunk.embedding).join(RagDocument, RagDocument.id == RagChunk.document_id)
            .join(RagCollection, RagCollection.id == RagDocument.collection_id)
            .where(RagCollection.code == "candidate_profiles", RagChunk.candidate_profile_id == pid))).scalars().all()
        if not vectors:
            raise AgentHalt("not_indexed", "Your profile has not been indexed yet. Try again in a few minutes.")
        mean = np.mean(np.array([np.asarray(v, dtype=np.float32) for v in vectors]), axis=0)
        mean /= np.linalg.norm(mean) or 1.0
        distance = RagChunk.embedding.cosine_distance(mean.tolist())
        applied = select(Application.job_requirement_id).where(Application.candidate_profile_id == pid)
        jr = JobRequirement
        ids = (await ctx.db.execute(
            select(RagChunk.job_requirement_id).join(RagDocument, RagDocument.id == RagChunk.document_id)
            .join(RagCollection, RagCollection.id == RagDocument.collection_id)
            .join(jr, jr.id == RagChunk.job_requirement_id)
            .where(RagCollection.code == "jobs", _public_job(jr), jr.id.not_in(applied))
            .group_by(RagChunk.job_requirement_id).order_by(func.min(distance)).limit(20))).scalars().all()
        cand = (await facts.load_candidates(ctx.db, [pid]))[pid]
        resumes = await facts.chosen_resumes(ctx.db, [pid], {})
        scored = []
        for job_id in ids:
            job = await facts.load_job(ctx.db, job_id)
            if job is None:
                continue
            vec = await facts.job_vector(ctx.db, job_id)
            sem = await facts.semantic_evidence(ctx.db, vec, pid, resumes.get(pid))
            r = score_match(job, cand, semantic=sem, related=await facts.related_skills(job, cand))
            skills = next(c for c in r.components if c["key"] == "skills")
            missing = [e["skill"] for e in skills["evidence"] if e["credit"] == 0 and e["required"]]
            scored.append({"jobId": str(job_id), "title": job.title, "city": job.city_name or "Remote", "score": r.score,
                           "missing": missing, "why": [c["summary"] for c in r.components if c["score"] is not None][:2]})
        return sorted(scored, key=lambda x: -x["score"])

    jobs = await ctx.tool("recommend_jobs", {"limit": state.limit}, find, summarise=lambda r: f"{len(r)} jobs scored")
    top = jobs[: state.limit]
    return Step({"recommendations": top}, f"Scored {len(jobs)} open jobs close to your profile; kept the best {len(top)}.")


async def find_skill_gaps(state: State, ctx: AgentContext) -> Step:
    counts = Counter(s for j in state.recommendations for s in j["missing"])
    gaps = [{"skill": s, "jobs": n} for s, n in counts.most_common(6)]
    return Step({"gaps": gaps}, f"Found {len(gaps)} skills that would raise your matches." if gaps else "No required skill is missing.")


async def advise(state: State, ctx: AgentContext) -> Step:
    facts_text = NL.join([f"Job: {j['title']} ({j['score']}/100), missing: {', '.join(j['missing']) or 'none'}" for j in state.recommendations]
                         + [f"Gap: {g['skill']} in {g['jobs']} jobs" for g in state.gaps])
    result, reason = await ctx.model([llm.ChatMessage("system", ADVICE_PROMPT), llm.ChatMessage("user", facts_text)],
                                     purpose="agent.career.advice", personal=True, max_tokens=300)
    if result:
        advice, by = result.text.strip(), "model"
    else:
        steps = [f"Add evidence of {g['skill']} (asked for by {g['jobs']} of these jobs) to your profile or resume." for g in state.gaps[:3]]
        steps.append("Keep your experience and city current; both feed every match.")
        advice, by = NL.join(f"• {s}" for s in steps), "template"
    sections = [
        {"kind": "table", "title": "Jobs you match", "columns": ["Job", "City", "Match", "Why"],
         "rows": [[j["title"], j["city"], j["score"], "; ".join(j["why"])] for j in state.recommendations]},
        {"kind": "table", "title": "Skills to build", "columns": ["Skill", "Jobs asking for it"],
         "rows": [[g["skill"], g["jobs"]] for g in state.gaps]},
        {"kind": "text", "title": "Suggested next steps", "body": advice},
    ]
    notes = ["Scores use the same explainable model employers see. They never use name, gender, age or institution."]
    if reason:
        notes.append(WHY_NO_MODEL[reason])
    rep = report("Your career matches", f"{len(state.recommendations)} open jobs suit your profile.", sections,
                 generated_by=by, notes=notes)
    return Step({"report": rep, "halt": True}, "Wrote your advice.")


SPEC = AgentSpec(
    name="career",
    label="Career intelligence",
    description="Finds open jobs that suit your profile, explains each match and suggests skills to build.",
    allowed=lambda u: u.role == "candidate" and has_permission(u.role, "candidate:own_profile"),
    input_model=Input,
    graph=AgentGraph(State, [("load_profile", load_profile), ("recommend_jobs", recommend_jobs),
                             ("find_skill_gaps", find_skill_gaps), ("advise", advise)]),
    initial_state=lambda i: State(limit=i.limit),
    keywords=("career", "my profile", "jobs for me", "skill gap", "recommend", "improve"),
)

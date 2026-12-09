"""
Agents (AI-07): the runtime's limits and retries, all six agents on seeded data, permission
refusals, routing, human approvals (server-side and browser-performed), expiry, cancellation,
and the live event stream. Runs are executed inline here: the shared worker uses the dev database.
Language-model calls go to a local stand-in server (httpx.MockTransport); nothing external is called.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import delete, func, or_, select, update

from app.agents import service
from app.agents.runtime import AgentContext, AgentGraph, AgentHalt, AgentState, Step, run_graph
from app.api.v1 import agents as agents_api
from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.security import load_user_principal
from app.database.models import (
    AiAgentExecution,
    AiAgentExecutionStep,
    AiApproval,
    AiToolExecution,
    AiUsageRecord,
    Application,
    AuditLog,
    CandidateMatch,
    CandidateProfile,
    Interview,
    JobRequirement,
    OrganisationMember,
    OutreachBatch,
    OutreachRecipient,
    RagDocument,
    Role,
    UserAccount,
)
from app.rag.indexing import index_source
from tests.conftest import APP_ORIGIN


def auth(token: str) -> dict:
    return {"cookie": f"talentra_session={token}", "origin": APP_ORIGIN}


@pytest.fixture(autouse=True)
async def _cleanup(db):
    started = datetime.now(UTC)
    yield
    ids = select(AiAgentExecution.id).where(AiAgentExecution.created_at >= started)
    batches = select(OutreachBatch.id).where(OutreachBatch.created_at >= started)
    await db.execute(delete(OutreachRecipient).where(OutreachRecipient.outreach_batch_id.in_(batches)))
    await db.execute(delete(OutreachBatch).where(OutreachBatch.created_at >= started))
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.execution_id.in_(ids)))
    await db.execute(delete(AiAgentExecution).where(AiAgentExecution.created_at >= started))
    await db.commit()


@pytest.fixture
async def org(db):
    """The first demo employer, their organisation and its busiest published job."""
    employer_id, org_id = (await db.execute(
        select(UserAccount.id, OrganisationMember.organisation_id).join(Role, Role.id == UserAccount.role_id)
        .join(OrganisationMember, OrganisationMember.user_id == UserAccount.id)
        .where(Role.code == "employer", UserAccount.email.like("%@demo.talentra.test"), OrganisationMember.is_active.is_(True))
        .order_by(UserAccount.email).limit(1))).one()
    job_id = await db.scalar(
        select(Application.job_requirement_id).join(JobRequirement, JobRequirement.id == Application.job_requirement_id)
        .where(JobRequirement.organisation_id == org_id, JobRequirement.deleted_at.is_(None), JobRequirement.status == "published")
        .group_by(Application.job_requirement_id).order_by(func.count().desc()).limit(1))
    # Index the job, a few open-to-work candidates who have not applied, one candidate's own profile
    # and a few other published jobs, so search, suggestions and career advice have real vectors.
    applied = select(Application.candidate_profile_id).where(Application.job_requirement_id == job_id)
    searchable = (await db.scalars(select(CandidateProfile.id).where(
        CandidateProfile.visibility != "private", CandidateProfile.open_to_work.is_(True), CandidateProfile.id.not_in(applied))
        .order_by(CandidateProfile.id).limit(4))).all()
    career_user = await db.scalar(select(UserAccount.id).join(CandidateProfile, CandidateProfile.user_id == UserAccount.id)
                                  .where(UserAccount.status == "active", CandidateProfile.id.in_(searchable)).limit(1))
    jobs = (await db.scalars(select(JobRequirement.id).where(JobRequirement.status == "published", JobRequirement.deleted_at.is_(None),
                                                             JobRequirement.id != job_id).order_by(JobRequirement.id).limit(4))).all()
    for pid in searchable:
        await index_source("profile", pid)
    for jid in (job_id, *jobs):
        await index_source("job", jid)
    yield {"employer": await load_user_principal(db, employer_id), "org": org_id, "job": job_id, "searchable": searchable,
           "career_user": career_user}
    await db.execute(delete(CandidateMatch).where(CandidateMatch.job_requirement_id == job_id))
    await db.execute(delete(RagDocument).where(or_(RagDocument.job_requirement_id.in_((job_id, *jobs)),
                                                   RagDocument.candidate_profile_id.in_(searchable) & RagDocument.resume_id.is_(None))))
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.purpose.in_(("match.skills", "rag.index_profile", "rag.index_job"))))
    await db.commit()


async def run(db, user, agent, data, text=None, transport=None):
    row = await service.start(db, user, agent=agent, text=text, data=data)
    if row.status == "queued":
        await service.run_execution(row.id, transport=transport)
    return await fresh(db, row.id)


async def fresh(db, execution_id):
    db.expire_all()
    return await db.get(AiAgentExecution, execution_id)


async def steps(db, execution_id):
    return (await db.scalars(select(AiAgentExecutionStep).where(AiAgentExecutionStep.execution_id == execution_id)
                             .order_by(AiAgentExecutionStep.seq))).all()


def completion(text: str) -> dict:
    return {"model": "test-model", "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 40, "completion_tokens": 20}}


@pytest.fixture
def model_connected(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "llm_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", SecretStr("sk-test-not-real"))
    monkeypatch.setattr(s, "openai_model", "test-model")
    return s


# --- runtime -------------------------------------------------------------------------------------
class Counter(AgentState):
    n: int = 0


async def bump(state, ctx):
    return Step({"n": state.n + 1}, f"n={state.n + 1}")


async def make_run(db, user):
    now = datetime.now(UTC)
    row = AiAgentExecution(id=uuid7(), agent="workforce", user_id=user.id, status="running", input={}, step_count=0,
                           input_tokens=0, output_tokens=0, created_at=now, updated_at=now)
    db.add(row)
    await db.commit()
    return row.id


async def test_runs_stop_at_the_step_limit(db, org, monkeypatch):
    monkeypatch.setattr(get_settings(), "agent_max_steps", 3)
    eid = await make_run(db, org["employer"])
    graph = AgentGraph(Counter, [(f"step{i}", bump) for i in range(5)])
    with pytest.raises(AgentHalt) as halt:
        await run_graph(graph, Counter(), AgentContext(execution_id=eid, user=org["employer"], db=db))
    assert halt.value.code == "step_limit" and halt.value.status == "failed"
    assert [s.node for s in await steps(db, eid)] == ["step0", "step1", "step2"]


async def test_tools_retry_transient_errors_but_not_refusals(db, org):
    eid = await make_run(db, org["employer"])
    ctx = AgentContext(execution_id=eid, user=org["employer"], db=db)
    calls = []

    async def flaky():
        calls.append(1)
        if len(calls) < 2:
            raise ConnectionError("blip")
        return 7

    assert await ctx.tool("flaky", {"x": 1}, flaky) == 7

    async def refused():
        calls.append(1)
        raise PermissionError("no")

    with pytest.raises(PermissionError):
        await ctx.tool("refused", {}, refused)
    await ctx._record("node", "succeeded", "done", None, 0.0)
    rows = {t.tool: t for t in (await db.scalars(select(AiToolExecution).where(AiToolExecution.execution_id == eid))).all()}
    assert rows["flaky"].attempts == 2 and rows["flaky"].status == "succeeded"
    assert rows["refused"].attempts == 1 and rows["refused"].status == "failed"
    assert len(calls) == 3


async def test_the_token_budget_switches_to_templates(db, org, monkeypatch):
    monkeypatch.setattr(get_settings(), "agent_max_tokens", 100)
    eid = await make_run(db, org["employer"])
    ctx = AgentContext(execution_id=eid, user=org["employer"], db=db)
    assert await ctx.model([], purpose="test", personal=False, max_tokens=700) == (None, "budget")


# --- the six agents ------------------------------------------------------------------------------
async def test_recruitment_ranks_applicants_and_waits_for_approval(db, org):
    ex = await run(db, org["employer"], "recruitment", {"jobId": str(org["job"]), "minScore": 0})
    assert ex.status == "awaiting_approval", ex.error_message
    assert [s.node for s in await steps(db, ex.id)] == ["analyse_job", "refresh_scores", "rank_applicants",
                                                         "summarise_evidence", "propose_shortlist"]
    approval = await db.scalar(select(AiApproval).where(AiApproval.execution_id == ex.id))
    assert approval.kind == "shortlist" and approval.status == "pending" and approval.required_permission == "application:shortlist"
    proposed = {a["applicationId"] for a in approval.payload["applications"]}
    statuses = dict((await db.execute(select(Application.id, Application.status).where(Application.job_requirement_id == org["job"]))).all())
    assert proposed and all(statuses[uuid.UUID(a)] == "applied" for a in proposed)
    assert "No language model is connected, so this was written from a template." in ex.output["notes"]
    # Nothing moved: only a person can approve.
    assert statuses == dict((await db.execute(select(Application.id, Application.status).where(Application.job_requirement_id == org["job"]))).all())


async def test_career_uses_only_the_candidates_own_profile(db, org, user_by_role):
    cand = await load_user_principal(db, org["career_user"])
    ex = await run(db, cand, "career", {"limit": 3})
    assert ex.status == "succeeded", ex.error_message
    jobs = ex.output["sections"][0]
    assert jobs["title"] == "Jobs you match" and 0 < len(jobs["rows"]) <= 3
    assert ex.output["generatedBy"] == "template"
    # A candidate whose profile is not indexed yet is told so instead of getting empty advice.
    other = await db.scalar(select(UserAccount.id).join(CandidateProfile, CandidateProfile.user_id == UserAccount.id)
                            .where(UserAccount.status == "active", CandidateProfile.id.not_in(org["searchable"])).limit(1))
    waiting = await run(db, await load_user_principal(db, other), "career", {})
    assert waiting.status == "refused" and waiting.error_code == "not_indexed"


async def test_workforce_is_scoped_to_the_organisation(db, org, user_by_role):
    ex = await run(db, org["employer"], "workforce", {"days": 365})
    assert ex.status == "succeeded"
    applied = ex.output["sections"][0]["items"][0]["value"]
    expected = await db.scalar(select(func.count()).select_from(Application).join(JobRequirement, JobRequirement.id == Application.job_requirement_id)
                               .where(JobRequirement.organisation_id == org["org"], JobRequirement.deleted_at.is_(None),
                                      Application.applied_at >= datetime.now(UTC) - timedelta(days=365)))
    assert applied == expected
    admin = await load_user_principal(db, (await user_by_role("admin")).id)
    platform = await run(db, admin, "workforce", {"days": 365})
    assert platform.output["title"].endswith("(platform)")
    assert platform.output["sections"][0]["items"][0]["value"] >= applied
    assert "No forecast is shown" in platform.output["sections"][-1]["body"] or "no forecast is shown" in platform.output["sections"][-1]["body"]


async def test_platform_ops_is_read_only_and_admin_only(db, user_by_role):
    admin = await load_user_principal(db, (await user_by_role("super_admin")).id)
    ex = await run(db, admin, "platform_ops", {})
    assert ex.status == "succeeded" and ex.output["title"] == "Platform health"
    employer = await load_user_principal(db, (await user_by_role("employer")).id)
    refused = await run(db, employer, "platform_ops", {})
    assert refused.status == "refused" and refused.error_code == "not_allowed"
    assert await db.scalar(select(func.count()).select_from(AiAgentExecutionStep).where(AiAgentExecutionStep.execution_id == refused.id)) == 0
    denied = await db.scalar(select(AuditLog).where(AuditLog.entity_id == refused.id))
    assert denied.outcome == "denied" and denied.action == "agent.run"


async def test_agents_never_reach_outside_the_users_scope(db, org, user_by_role):
    """A recruiter not assigned to the job is refused by the job check, not by luck."""
    recruiter = await load_user_principal(db, (await user_by_role("recruiter")).id)
    other_job = await db.scalar(select(JobRequirement.id).where(JobRequirement.organisation_id != org["org"],
                                                                JobRequirement.deleted_at.is_(None)).limit(1))
    ex = await run(db, recruiter, "recruitment", {"jobId": str(other_job)})
    assert ex.status == "refused" and ex.error_code == "job_not_found"
    candidate = await load_user_principal(db, (await user_by_role("candidate")).id)
    assert (await run(db, candidate, "sourcing", {"jobId": str(org["job"])})).status == "refused"


async def test_a_suspended_user_cannot_run_queued_work(db, org):
    row = await service.start(db, org["employer"], agent="workforce", text=None, data={})
    await db.execute(update(UserAccount).where(UserAccount.id == org["employer"].id).values(status="suspended"))
    await db.commit()
    try:
        assert await service.run_execution(row.id) == "refused"
    finally:
        await db.execute(update(UserAccount).where(UserAccount.id == org["employer"].id).values(status="active"))
        await db.commit()


# --- routing -------------------------------------------------------------------------------------
async def test_routing_rules_and_refusing_to_guess(db, org):
    assert service.route_by_rules("Who should I shortlist for this job?") == "recruitment"
    assert service.route_by_rules("Show me the hiring funnel") == "workforce"
    assert service.route_by_rules("hello there") is None
    assert await service.route(org["employer"], None, "show the funnel") == ("workforce", "rules")
    with pytest.raises(Exception) as err:
        await service.route(org["employer"], None, "hello there")
    assert "Could not tell" in str(err.value.message)


async def test_routing_uses_the_model_only_when_personal_data_is_allowed(db, org, model_connected, monkeypatch):
    calls = []
    transport = httpx.MockTransport(lambda r: calls.append(1) or httpx.Response(200, json=completion('{"agent": "sourcing"}')))
    # Default policy: free text may name people, so it is not sent; the rules decide.
    assert await service.route(org["employer"], None, "show the funnel", transport) == ("workforce", "rules")
    assert calls == []
    monkeypatch.setattr(model_connected, "ai_allow_personal_data_to_providers", True)
    assert await service.route(org["employer"], None, "find people like Priya", transport) == ("sourcing", "model")
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.purpose == "agent.route"))
    await db.commit()


# --- approvals -----------------------------------------------------------------------------------
async def test_outreach_is_queued_only_after_approval_and_is_never_sent(db, org, model_connected):
    draft = json.dumps({"subject": "UX role in Chennai", "body": "Hello, we are hiring. You may ignore this message."})
    transport = httpx.MockTransport(lambda r: httpx.Response(200, json=completion(draft)))
    ex = await run(db, org["employer"], "sourcing", {"jobId": str(org["job"]), "size": 3}, transport=transport)
    assert ex.status == "awaiting_approval", ex.error_message
    assert ex.output["generatedBy"] == "model" and ex.input_tokens == 40
    usage = await db.scalar(select(AiUsageRecord).where(AiUsageRecord.execution_id == ex.id))
    assert usage.purpose == "agent.sourcing.draft" and usage.contains_personal_data is False
    approval = await db.scalar(select(AiApproval).where(AiApproval.execution_id == ex.id))
    assert await db.scalar(select(func.count()).select_from(OutreachBatch).where(OutreachBatch.job_requirement_id == org["job"],
                                                                                OutreachBatch.created_at >= ex.created_at)) == 0

    out = await service.decide(db, org["employer"], approval.id, True, "Looks fine")
    assert out["status"] == "executed" and out["resume"] is True
    batch = await db.scalar(select(OutreachBatch).where(OutreachBatch.id == uuid.UUID(out["result"]["outreachBatchId"])))
    assert batch.status == "queued" and batch.credits_consumed == 0 and batch.sender_id == org["employer"].id
    recipients = (await db.scalars(select(OutreachRecipient).where(OutreachRecipient.outreach_batch_id == batch.id))).all()
    assert len(recipients) == out["result"]["queued"] and all(r.delivery_status == "pending" for r in recipients)

    with pytest.raises(Exception, match="already been decided"):
        await service.decide(db, org["employer"], approval.id, True, None)
    assert await service.run_execution(ex.id) == "succeeded"
    final = await fresh(db, ex.id)
    assert final.output["sections"][-1]["title"] == "Decision" and "nothing has been sent" in final.output["summary"]
    assert final.state is None
    assert [s.node for s in await steps(db, ex.id)][-1] == "record_decision"


async def test_rejecting_changes_nothing(db, org):
    ex = await run(db, org["employer"], "sourcing", {"jobId": str(org["job"]), "size": 2})
    approval = await db.scalar(select(AiApproval).where(AiApproval.execution_id == ex.id))
    out = await service.decide(db, org["employer"], approval.id, False, "Not now")
    assert out["status"] == "rejected" and out["result"] is None
    assert await service.run_execution(ex.id) == "succeeded"
    final = await fresh(db, ex.id)
    assert final.output["summary"] == "Not approved, so nothing was changed."
    assert await db.scalar(select(func.count()).select_from(OutreachBatch).where(OutreachBatch.created_at >= ex.created_at)) == 0


async def test_only_the_requester_or_a_platform_admin_can_decide(db, org, user_by_role):
    ex = await run(db, org["employer"], "sourcing", {"jobId": str(org["job"]), "size": 2})
    approval = await db.scalar(select(AiApproval).where(AiApproval.execution_id == ex.id))
    other = await load_user_principal(db, (await user_by_role("employer", 1)).id)
    with pytest.raises(Exception, match="not found"):
        await service.decide(db, other, approval.id, True, None)
    candidate = await load_user_principal(db, (await user_by_role("candidate")).id)
    with pytest.raises(Exception, match="not found"):
        await service.decide(db, candidate, approval.id, True, None)


async def test_shortlist_is_carried_out_by_the_pipeline_and_verified(db, org):
    ex = await run(db, org["employer"], "recruitment", {"jobId": str(org["job"]), "minScore": 0, "shortlistSize": 2})
    approval_id = await db.scalar(select(AiApproval.id).where(AiApproval.execution_id == ex.id))
    out = await service.decide(db, org["employer"], approval_id, True, None)
    assert out["status"] == "approved" and out["resume"] is False and out["payload"]["applications"]
    ids = [uuid.UUID(a["applicationId"]) for a in out["payload"]["applications"]]
    # The browser moves the first one through the existing status endpoint; the second fails.
    await db.execute(update(Application).where(Application.id == ids[0]).values(status="shortlisted"))
    await db.commit()
    try:
        result = await service.complete(db, org["employer"], approval_id)
        assert result["shortlisted"] == [str(ids[0])] and result["notMoved"] == [str(i) for i in ids[1:]]
        assert await service.run_execution(ex.id) == "succeeded"
        assert (await fresh(db, ex.id)).output["summary"].startswith(f"Shortlisted 1 of {len(ids)}")
        with pytest.raises(Exception, match="not waiting"):
            await service.complete(db, org["employer"], approval_id)
    finally:
        await db.execute(update(Application).where(Application.id == ids[0]).values(status="applied"))
        await db.commit()


async def test_interview_kit_is_saved_only_after_approval(db):
    row = (await db.execute(
        select(Interview.id, Interview.application_id, Interview.preparation, OrganisationMember.user_id)
        .join(Application, Application.id == Interview.application_id)
        .join(JobRequirement, JobRequirement.id == Application.job_requirement_id)
        .join(OrganisationMember, OrganisationMember.organisation_id == JobRequirement.organisation_id)
        .join(UserAccount, UserAccount.id == OrganisationMember.user_id).join(Role, Role.id == UserAccount.role_id)
        .where(Interview.status == "scheduled", Role.code == "employer", OrganisationMember.is_active.is_(True),
               UserAccount.status == "active").limit(1))).one()
    employer = await load_user_principal(db, row.user_id)
    try:
        ex = await run(db, employer, "interview", {"applicationId": str(row.application_id)})
        assert ex.status == "awaiting_approval", ex.error_message
        assert (await db.get(Interview, row.id)).preparation == row.preparation
        approval_id, payload = (await db.execute(select(AiApproval.id, AiApproval.payload).where(AiApproval.execution_id == ex.id))).one()
        await service.decide(db, employer, approval_id, True, None)
        db.expire_all()
        prep = (await db.get(Interview, row.id)).preparation
        assert prep["questions"] == payload["questions"] and prep["approvedBy"] == str(employer.id)
    finally:
        await db.execute(update(Interview).where(Interview.id == row.id).values(preparation=row.preparation))
        await db.commit()


async def test_expired_approvals_close_the_run(db, org):
    ex = await run(db, org["employer"], "sourcing", {"jobId": str(org["job"]), "size": 2})
    await db.execute(update(AiApproval).where(AiApproval.execution_id == ex.id).values(expires_at=datetime.now(UTC) - timedelta(minutes=1)))
    await db.commit()
    await service.housekeeping(db)
    final = await fresh(db, ex.id)
    assert final.status == "cancelled" and final.error_code == "approval_expired"
    assert (await db.scalar(select(AiApproval).where(AiApproval.execution_id == ex.id))).status == "expired"


# --- API and live stream -------------------------------------------------------------------------
@pytest.fixture
def inline_queue(monkeypatch):
    async def queue(execution_id):
        await service.run_execution(execution_id)
    monkeypatch.setattr(agents_api, "_queue", queue)


async def test_api_lists_only_permitted_agents_and_hides_vendors(client, sign_in, user_by_role):
    cand = await sign_in((await user_by_role("candidate")).id)
    body = (await client.get("/api/v1/agents", headers=auth(cand))).json()["data"]
    assert [a["name"] for a in body["agents"]] == ["career"]
    assert body["languageModel"] in ("connected", "not_connected")
    assert "openai" not in json.dumps(body).lower() and "gemini" not in json.dumps(body).lower()


async def test_api_run_stream_and_cancel(client, db, org, sign_in, inline_queue):
    token = await sign_in(org["employer"].id)
    res = await client.post("/api/v1/agents/executions", headers=auth(token),
                            json={"request": "How is our hiring funnel?", "input": {"days": 90}})
    assert res.status_code == 201
    run_ = res.json()["data"]
    assert run_["agent"] == "workforce" and run_["routedBy"] == "rules"

    events = []
    async with client.stream("GET", f"/api/v1/agents/executions/{run_['id']}/events", headers=auth(token)) as stream:
        assert stream.headers["content-type"].startswith("text/event-stream")
        # no-transform stops the Next.js proxy compressing (and so buffering) the stream.
        assert "no-transform" in stream.headers["cache-control"]
        async for line in stream.aiter_lines():
            if line.startswith("event: "):
                events.append(line[7:])
    assert events.count("step") == 5 and events[-2:] == ["status", "done"]

    detail = (await client.get(f"/api/v1/agents/executions/{run_['id']}", headers=auth(token))).json()["data"]
    assert detail["status"] == "succeeded" and len(detail["steps"]) == 5 and detail["tools"]

    bad = await client.post("/api/v1/agents/executions", headers=auth(token), json={"agent": "recruitment", "input": {}})
    assert bad.status_code == 422 and "jobId" in json.dumps(bad.json())

    sourcing = (await client.post("/api/v1/agents/executions", headers=auth(token),
                                  json={"agent": "sourcing", "input": {"jobId": str(org["job"]), "size": 2}})).json()["data"]
    pending = (await client.get("/api/v1/agents/approvals", headers=auth(token))).json()["data"]
    assert any(a["executionId"] == sourcing["id"] for a in pending)
    assert (await client.post(f"/api/v1/agents/executions/{sourcing['id']}/cancel", headers=auth(token))).status_code == 200
    assert (await fresh(db, uuid.UUID(sourcing["id"]))).status == "cancelled"


async def test_api_hides_other_peoples_runs(client, db, org, sign_in, user_by_role, inline_queue):
    token = await sign_in(org["employer"].id)
    run_ = (await client.post("/api/v1/agents/executions", headers=auth(token), json={"agent": "workforce", "input": {}})).json()["data"]
    other = await sign_in((await user_by_role("employer", 1)).id)
    assert (await client.get(f"/api/v1/agents/executions/{run_['id']}", headers=auth(other))).status_code == 404
    assert (await client.get(f"/api/v1/agents/executions/{run_['id']}/events", headers=auth(other))).status_code == 404
    admin = await sign_in((await user_by_role("super_admin")).id)
    assert (await client.get(f"/api/v1/agents/executions/{run_['id']}", headers=auth(admin))).status_code == 200

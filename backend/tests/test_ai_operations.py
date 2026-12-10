"""
AI-10: provider routing and fallback, configured prices, provider health, and the AI operations API.

No external provider is called: providers are stand-in HTTP handlers (httpx.MockTransport) keyed
by host, so one test can make Gemini fail and OpenAI answer.
"""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from pydantic import BaseModel, SecretStr
from sqlalchemy import delete, select, update

from app.ai import llm, operations
from app.ai.usage import estimate_cost_usd
from app.core.config import get_settings
from app.core.ids import uuid7
from app.database.models import AiProviderConfig, AiProviderHealthCheck, AiUsageRecord, AuditLog
from tests.conftest import APP_ORIGIN

PURPOSE = "test.ai_ops"


def auth(token: str) -> dict:
    return {"cookie": f"talentra_session={token}", "origin": APP_ORIGIN}


def completion(text="OK", model="m"):
    return {"model": model, "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 1000, "completion_tokens": 500}}


@pytest.fixture
async def routing(db, monkeypatch):
    """Keys for all three providers, all routing rows reset to disabled; restored afterwards."""
    s = get_settings()
    for p in llm.PROVIDER_NAMES:
        monkeypatch.setattr(s, f"{p}_api_key", SecretStr(f"{p}-test-key"))
        monkeypatch.setattr(s, f"{p}_model", "")
    monkeypatch.setattr(s, "llm_provider", "none")
    monkeypatch.setattr(s, "llm_max_retries", 0)
    before = {r.provider: (r.is_enabled, r.model, r.priority, r.supports_structured_output, r.input_price_per_mtok_usd,
                           r.output_price_per_mtok_usd) for r in (await db.scalars(select(AiProviderConfig))).all()}
    await db.execute(update(AiProviderConfig).values(is_enabled=False))
    await db.commit()
    llm.clear_routing_cache()
    yield s
    await db.execute(update(AiProviderConfig).values(priority=AiProviderConfig.priority + 100))
    for p, (en, model, prio, structured, pin, pout) in before.items():
        await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == p).values(
            is_enabled=en, model=model, priority=prio, supports_structured_output=structured,
            input_price_per_mtok_usd=pin, output_price_per_mtok_usd=pout))
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.purpose.like("test.%") | AiUsageRecord.purpose.like("admin.health%")))
    await db.execute(delete(AiProviderHealthCheck))
    await db.commit()
    llm.clear_routing_cache()


async def enable(db, provider, model, priority, structured=True):
    await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == provider).values(priority=200 + priority))
    await db.execute(update(AiProviderConfig).where(AiProviderConfig.priority == priority).values(priority=300))
    await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == provider).values(
        is_enabled=True, model=model, priority=priority, supports_structured_output=structured))
    await db.commit()
    llm.clear_routing_cache()


def by_host(**answers):
    """Stand-in providers: host fragment -> status code (200 answers OK)."""
    def handler(request: httpx.Request) -> httpx.Response:
        for host, code in answers.items():
            if host in request.url.host:
                return httpx.Response(code, json=completion(model=json.loads(request.content)["model"]) if code == 200 else {"error": {}})
        return httpx.Response(599)
    return httpx.MockTransport(handler)


# ------------------------------------------------------------------------------------------- routing
async def test_without_enabled_providers_the_environment_default_is_used(routing):
    assert await llm.routes() == []
    routing.llm_provider = "xai"
    assert await llm.routes() == [llm.Route("xai", None)]


async def test_routes_follow_priority_and_capabilities(db, routing):
    await enable(db, "openai", "gpt-test", 1)
    await enable(db, "gemini", "gemini-test", 2, structured=False)
    assert [r.provider for r in await llm.routes()] == ["openai", "gemini"]
    assert [r.provider for r in await llm.routes(structured=True)] == ["openai"]
    routing.openai_api_key = None  # a provider without a key is never routed to
    llm.clear_routing_cache()
    assert [r.provider for r in await llm.routes()] == ["gemini"]
    assert await llm.routes(explicit="openai") == [llm.Route("openai", "gpt-test")]


async def test_failed_provider_falls_back_and_both_calls_are_recorded(db, routing):
    await enable(db, "gemini", "gemini-test", 1)
    await enable(db, "openai", "gpt-test", 2)
    result = await llm.chat([llm.ChatMessage("user", "hi")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                            transport=by_host(googleapis=503, openai=200))
    assert result.provider == "openai" and result.model == "gpt-test"
    rows = (await db.scalars(select(AiUsageRecord).where(AiUsageRecord.purpose == PURPOSE).order_by(AiUsageRecord.created_at))).all()
    assert [(r.provider, r.status, r.fallback_from) for r in rows] == [("gemini", "error", None), ("openai", "success", "gemini")]


async def test_when_every_provider_fails_the_last_error_is_raised(db, routing):
    await enable(db, "gemini", "gemini-test", 1)
    await enable(db, "openai", "gpt-test", 2)
    with pytest.raises(llm.ProviderError) as err:
        await llm.chat([llm.ChatMessage("user", "hi")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                       transport=by_host(googleapis=500, openai=401))
    assert err.value.provider_code == "http_401"


async def test_policy_refusals_are_not_retried_elsewhere(db, routing, monkeypatch):
    monkeypatch.setattr(routing, "ai_allow_personal_data_to_providers", False)
    await enable(db, "gemini", "gemini-test", 1)
    await enable(db, "openai", "gpt-test", 2)
    with pytest.raises(Exception) as err:
        await llm.chat([llm.ChatMessage("user", "hi")], purpose=PURPOSE, user_id=None, contains_personal_data=True,
                       transport=by_host(googleapis=200, openai=200))
    assert "personal" in type(err.value).__name__.lower()
    rows = (await db.scalars(select(AiUsageRecord).where(AiUsageRecord.purpose == PURPOSE))).all()
    assert [(r.provider, r.status) for r in rows] == [("gemini", "blocked")]


async def test_structured_output_skips_providers_that_cannot_return_it(db, routing):
    class Out(BaseModel):
        answer: str

    await enable(db, "gemini", "gemini-test", 1, structured=False)
    await enable(db, "openai", "gpt-test", 2)

    def handler(request: httpx.Request) -> httpx.Response:
        assert "openai" in request.url.host
        return httpx.Response(200, json=completion(text='{"answer": "yes"}'))

    result = await llm.chat([llm.ChatMessage("user", "hi")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                            output_model=Out, transport=httpx.MockTransport(handler))
    assert result.parsed.answer == "yes"


# --------------------------------------------------------------------------------------------- costs
def test_cost_uses_configured_prices_only_for_the_configured_model():
    configured = ("gpt-test", Decimal("2.50"), Decimal("10.00"))
    assert estimate_cost_usd("openai", "gpt-test", 1000, 500, configured) == Decimal("0.007500")
    assert estimate_cost_usd("openai", "other-model", 1000, 500, configured) is None
    assert estimate_cost_usd("openai", "gpt-test", 1000, 500, ("gpt-test", None, Decimal("1"))) is None
    assert estimate_cost_usd("local", "x", 10, 0) == Decimal("0")


async def test_configured_price_is_recorded(db, routing):
    await enable(db, "openai", "gpt-test", 1)
    await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == "openai").values(
        input_price_per_mtok_usd=Decimal("2.50"), output_price_per_mtok_usd=Decimal("10")))
    await db.commit()
    await llm.chat([llm.ChatMessage("user", "hi")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                   transport=by_host(openai=200))
    row = await db.scalar(select(AiUsageRecord).where(AiUsageRecord.purpose == PURPOSE))
    assert row.cost_usd == Decimal("0.007500")


# -------------------------------------------------------------------------------- overview / history
async def test_overview_and_history_reconcile_with_usage_rows(db, routing):
    now = datetime.now(UTC)
    rows = [("success", 100, 20, 400, Decimal("0.01")), ("success", 50, 10, 800, None), ("error", 0, 0, 0, None),
            ("blocked", 0, 0, 0, None)]
    for status, i, o, ms, cost in rows:
        db.add(AiUsageRecord(id=uuid7(), user_id=None, operation="chat", provider="xai", model="grok-test", purpose=PURPOSE,
                             input_tokens=i, output_tokens=o, latency_ms=ms, status=status,
                             error_code=None if status == "success" else "daily_budget" if status == "blocked" else "http_500",
                             cost_usd=cost, contains_personal_data=False, created_at=now - timedelta(minutes=5)))
    await db.commit()
    ov = await operations.overview(db, 1)
    purpose = next(p for p in ov["byPurpose"] if p["purpose"] == PURPOSE)
    assert purpose == {"purpose": PURPOSE, "calls": 4, "tokens": 180, "costUsd": 0.01}
    history = await operations.requests(db, limit=10, offset=0, provider="xai", status=None, operation=None, purpose=PURPOSE)
    assert history["total"] == 4
    assert all(set(r) >= {"requestId", "purpose", "latencyMs"} and "text" not in r and "prompt" not in r for r in history["rows"])
    c = next(r for r in (await operations.costs(db, 1))["rows"] if r["purpose"] == PURPOSE)
    assert (c["calls"], c["costUsd"], c["unpricedCalls"]) == (2, 0.01, 1)
    e = {(r["status"], r["code"]) for r in (await operations.errors(db, 1))["rows"] if r["provider"] == "xai"}
    assert {("error", "http_500"), ("blocked", "daily_budget")} <= e
    day = (await operations.daily(db, 1))["series"][-1]
    assert day["calls"] >= 4


# ------------------------------------------------------------------------------------------- health
async def test_health_check_records_success_and_failure(db, routing):
    await enable(db, "openai", "gpt-test", 1)
    ok = await operations.check_provider(db, "openai", trigger="manual", user_id=None, transport=by_host(openai=200))
    bad = await operations.check_provider(db, "openai", trigger="manual", user_id=None, transport=by_host(openai=401))
    routing.gemini_api_key = None
    missing = await operations.check_provider(db, "gemini", trigger="manual", user_id=None)
    await db.commit()
    assert ok["ok"] and ok["model"] == "gpt-test"
    assert (bad["ok"], bad["errorCode"]) == (False, "http_401")
    assert (missing["ok"], missing["errorCode"]) == (False, "not_configured")
    state = {p["provider"]: p for p in (await operations.providers(db))["providers"]}
    assert state["gemini"]["health"]["state"] == "not_configured"
    assert state["openai"]["health"]["lastCheck"]["errorCode"] == "http_401"
    assert "openai-test-key" not in json.dumps(state)


# ---------------------------------------------------------------------------------------------- API
async def test_api_permissions_and_provider_changes(db, client, sign_in, user_by_role, routing):
    candidate = await sign_in((await user_by_role("candidate")).id)
    assert (await client.get("/api/v1/ai-operations/overview", headers=auth(candidate))).status_code == 403
    admin = await sign_in((await user_by_role("admin")).id)
    assert (await client.get("/api/v1/ai-operations/providers", headers=auth(admin))).status_code == 200
    r = await client.patch("/api/v1/ai-operations/providers/openai", json={"isEnabled": True}, headers=auth(admin))
    assert r.status_code == 403  # routing affects spend: super administrators only

    owner_user = await user_by_role("super_admin")
    owner = await sign_in(owner_user.id)
    r = await client.patch("/api/v1/ai-operations/providers/openai", json={"isEnabled": True}, headers=auth(owner))
    assert r.status_code == 422  # no model chosen yet
    routing.xai_api_key = None
    r = await client.patch("/api/v1/ai-operations/providers/xai", json={"isEnabled": True, "model": "grok-x"}, headers=auth(owner))
    assert r.status_code == 422 and "XAI_API_KEY" in r.json()["error"]["message"]
    r = await client.patch("/api/v1/ai-operations/providers/openai",
                           json={"isEnabled": True, "model": "gpt-test", "priority": 1, "inputPricePerMtokUsd": 2.5},
                           headers=auth(owner))
    assert r.status_code == 200
    body = r.json()["data"]
    assert (body["isEnabled"], body["priority"], body["routable"], body["inputPricePerMtokUsd"]) == (True, 1, True, 2.5)
    priorities = sorted((await db.scalars(select(AiProviderConfig.priority))).all())
    assert priorities == [1, 2, 3]  # the provider that held priority 1 was moved, not duplicated
    assert [r.provider for r in await llm.routes()][0] == "openai"
    r = await client.patch("/api/v1/ai-operations/providers/openai", json={"apiKey": "sk-nope"}, headers=auth(owner))
    assert r.status_code == 422  # keys are never accepted through the API
    logged = await db.scalar(select(AuditLog).where(AuditLog.action == "ai.provider_update", AuditLog.actor_id == owner_user.id)
                             .order_by(AuditLog.created_at.desc()))
    assert logged is not None
    for path in ("overview", "usage", "costs", "latency", "errors", "requests?limit=5"):
        assert (await client.get(f"/api/v1/ai-operations/{path}", headers=auth(admin))).status_code == 200, path

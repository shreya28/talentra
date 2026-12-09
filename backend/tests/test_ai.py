"""
AI infrastructure tests.

Provider-adapter tests talk to a local stand-in HTTP server (httpx.MockTransport) to check what
Talentra sends and how it handles answers, retries and failures; no external provider is called.
Embedding and worker tests use the real local model and the real Celery worker.
"""

import json
from uuid import UUID

import httpx
import pytest
from pydantic import BaseModel, SecretStr
from sqlalchemy import delete, func, select

from app.ai import embeddings, llm
from app.ai.privacy import PersonalDataBlocked, redact_contact_details
from app.core.config import get_settings
from app.core.errors import ApiError
from app.database.models import AiUsageRecord
from tests.conftest import APP_ORIGIN

PURPOSE = "test.ai_suite"


@pytest.fixture(autouse=True)
async def _clean_usage(db):
    yield
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.purpose.like("test.%")))
    await db.commit()


@pytest.fixture
def openai_configured(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "openai_api_key", SecretStr("sk-test-not-real"))
    monkeypatch.setattr(s, "openai_model", "test-model")
    monkeypatch.setattr(s, "llm_max_retries", 2)
    return s


def completion(text: str, prompt_tokens=12, completion_tokens=3) -> dict:
    return {"model": "test-model", "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens}}


async def usage_rows(db, purpose=PURPOSE):
    return (await db.scalars(select(AiUsageRecord).where(AiUsageRecord.purpose == purpose))).all()


# --- development mode ---------------------------------------------------------------------------

def test_development_mode_without_keys(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "llm_provider", "none")
    with pytest.raises(llm.AiNotConfigured) as err:
        llm.build_provider()
    assert err.value.details == {"reason": "ai_not_configured"}
    assert err.value.message.startswith("Development mode")


def test_blank_key_counts_as_not_configured(monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", SecretStr("   "))
    with pytest.raises(llm.AiNotConfigured):
        llm.build_provider("gemini")


def test_key_without_model_asks_for_a_model(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "xai_api_key", SecretStr("xai-test"))
    monkeypatch.setattr(s, "xai_model", "")
    with pytest.raises(llm.AiNotConfigured) as err:
        llm.build_provider("xai")
    assert "XAI_MODEL" in err.value.message


def test_provider_status_never_contains_keys(openai_configured):
    status = llm.provider_status()
    assert "sk-test-not-real" not in json.dumps(status)
    openai = next(p for p in status if p["provider"] == "openai")
    assert openai == {"provider": "openai", "label": "OpenAI", "keyConfigured": True, "model": "test-model",
                      "ready": True, "default": openai_configured.llm_provider == "openai"}


# --- adapter behaviour --------------------------------------------------------------------------

async def test_chat_sends_openai_compatible_request_and_records_usage(db, openai_configured):
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json=completion("OK"))

    result = await llm.chat([llm.ChatMessage("user", "Say OK")], purpose=PURPOSE, user_id=None,
                            contains_personal_data=False, provider="openai", transport=httpx.MockTransport(handler))
    assert result.text == "OK" and result.input_tokens == 12 and result.output_tokens == 3
    assert seen["url"] == "https://api.openai.com/v1/chat/completions"
    assert seen["auth"] == "Bearer sk-test-not-real"
    assert seen["body"]["model"] == "test-model" and seen["body"]["messages"] == [{"role": "user", "content": "Say OK"}]

    [row] = await usage_rows(db)
    assert (row.status, row.provider, row.input_tokens, row.output_tokens, row.cost_usd) == ("success", "openai", 12, 3, None)


@pytest.mark.parametrize("provider,url", [("gemini", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"),
                                          ("xai", "https://api.x.ai/v1/chat/completions")])
async def test_each_provider_uses_its_own_endpoint(monkeypatch, provider, url):
    s = get_settings()
    monkeypatch.setattr(s, f"{provider}_api_key", SecretStr("k-test"))
    monkeypatch.setattr(s, f"{provider}_model", "m-test")
    seen = []
    transport = httpx.MockTransport(lambda r: seen.append(str(r.url)) or httpx.Response(200, json=completion("OK")))
    await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                   provider=provider, transport=transport)
    assert seen == [url]


async def test_retries_rate_limits_then_succeeds(openai_configured):
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) < 3:
            return httpx.Response(429, headers={"retry-after": "0"})
        return httpx.Response(200, json=completion("OK"))

    result = await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                            provider="openai", transport=httpx.MockTransport(handler))
    assert len(calls) == 3 and result.text == "OK"


async def test_bad_key_fails_without_retry_and_records_error(db, openai_configured):
    calls = []
    transport = httpx.MockTransport(lambda r: calls.append(1) or httpx.Response(401, json={"error": "bad key"}))
    with pytest.raises(llm.ProviderError) as err:
        await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                       provider="openai", transport=transport)
    assert len(calls) == 1
    assert "rejected the API key" in err.value.message and "sk-test" not in err.value.message
    [row] = await usage_rows(db)
    assert (row.status, row.error_code) == ("error", "http_401")


class Verdict(BaseModel):
    answer: str
    confidence: float


async def test_structured_output_is_validated_with_one_corrective_retry(db, openai_configured):
    answers = iter(["not json", json.dumps({"answer": "yes", "confidence": 0.8})])
    bodies = []

    def handler(request):
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json=completion(next(answers), prompt_tokens=10, completion_tokens=5))

    result = await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                            provider="openai", output_model=Verdict, transport=httpx.MockTransport(handler))
    assert result.parsed == Verdict(answer="yes", confidence=0.8)
    assert bodies[0]["response_format"]["type"] == "json_schema"
    assert bodies[0]["response_format"]["json_schema"]["schema"]["required"] == ["answer", "confidence"]
    assert len(bodies[1]["messages"]) == 3  # original + bad answer + correction
    [row] = await usage_rows(db)
    assert (row.input_tokens, row.output_tokens) == (20, 10)  # both attempts are counted


async def test_structured_output_that_never_validates_is_an_error(db, openai_configured):
    transport = httpx.MockTransport(lambda r: httpx.Response(200, json=completion('{"answer": 1}')))
    with pytest.raises(llm.ProviderError) as err:
        await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                       provider="openai", output_model=Verdict, transport=transport)
    assert err.value.provider_code == "invalid_structured_output"
    [row] = await usage_rows(db)
    assert row.error_code == "invalid_structured_output"


# --- guards ------------------------------------------------------------------------------------

async def test_personal_data_is_blocked_before_any_request(db, openai_configured, monkeypatch):
    monkeypatch.setattr(get_settings(), "ai_allow_personal_data_to_providers", False)
    calls = []
    transport = httpx.MockTransport(lambda r: calls.append(1) or httpx.Response(200, json=completion("OK")))
    with pytest.raises(PersonalDataBlocked):
        await llm.chat([llm.ChatMessage("user", "resume text")], purpose=PURPOSE, user_id=None,
                       contains_personal_data=True, provider="openai", transport=transport)
    assert calls == []
    [row] = await usage_rows(db)
    assert (row.status, row.error_code, row.contains_personal_data) == ("blocked", "personal_data_policy", True)


async def test_daily_budget_blocks_further_calls(db, openai_configured, monkeypatch, user_by_role):
    user = await user_by_role("employer", 2)
    monkeypatch.setattr(get_settings(), "ai_daily_token_budget_per_user", 20)
    transport = httpx.MockTransport(lambda r: httpx.Response(200, json=completion("OK", 15, 10)))
    await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=user.id, contains_personal_data=False,
                   provider="openai", transport=transport)
    with pytest.raises(llm.AiBudgetExceeded):
        await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=user.id, contains_personal_data=False,
                       provider="openai", transport=transport)
    statuses = sorted(r.status for r in await usage_rows(db))
    assert statuses == ["blocked", "success"]


def test_contact_details_are_redacted():
    text = "Reach me at priya.k@example.test or +91 98765 43210. Joined in 2019, scored 8.5."
    out = redact_contact_details(text)
    assert out == "Reach me at [email] or [phone]. Joined in 2019, scored 8.5."


async def test_cost_is_estimated_only_from_configured_prices(db, openai_configured, monkeypatch):
    monkeypatch.setattr(get_settings(), "ai_model_prices_usd", {"openai:test-model": {"input": 1.0, "output": 2.0}})
    transport = httpx.MockTransport(lambda r: httpx.Response(200, json=completion("OK", 1_000, 500)))
    await llm.chat([llm.ChatMessage("user", "x")], purpose=PURPOSE, user_id=None, contains_personal_data=False,
                   provider="openai", transport=transport)
    [row] = await usage_rows(db)
    assert float(row.cost_usd) == pytest.approx(0.002)  # 1000*1/1e6 + 500*2/1e6


# --- embeddings (real local model) --------------------------------------------------------------

async def test_local_embeddings_are_real_and_meaningful(db):
    texts = ["Python developer building FastAPI services", "Backend engineer writing Python web APIs",
             "Pastry chef specialising in wedding cakes"]
    result = await embeddings.embed_texts(texts, purpose=PURPOSE, user_id=None, contains_personal_data=True)
    assert result.provider == "local" and len(result.vectors) == 3
    assert all(len(v) == get_settings().embedding_dimensions for v in result.vectors)
    related = embeddings.cosine(result.vectors[0], result.vectors[1])
    unrelated = embeddings.cosine(result.vectors[0], result.vectors[2])
    assert related > unrelated + 0.2
    [row] = await usage_rows(db)
    # Local embedding keeps personal data on this machine, so it is allowed and costs nothing.
    assert (row.status, row.provider, float(row.cost_usd)) == ("success", "local", 0.0) and row.input_tokens > 0


async def test_remote_embeddings_respect_the_personal_data_policy(db, monkeypatch):
    monkeypatch.setattr(get_settings(), "ai_allow_personal_data_to_providers", False)
    remote = embeddings.RemoteEmbedder("openai", "sk-test", "emb-test", 384,
                                       transport=httpx.MockTransport(lambda r: pytest.fail("must not be called")))
    with pytest.raises(PersonalDataBlocked):
        await embeddings.embed_texts(["resume"], purpose=PURPOSE, user_id=None, contains_personal_data=True, embedder=remote)
    await remote.aclose()


async def test_wrong_vector_width_is_rejected(db):
    def handler(request):
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1] * 10}], "usage": {"prompt_tokens": 2}})

    remote = embeddings.RemoteEmbedder("openai", "sk-test", "emb-test", 384, transport=httpx.MockTransport(handler))
    with pytest.raises(llm.ProviderError) as err:
        await embeddings.embed_texts(["text"], purpose=PURPOSE, user_id=None, contains_personal_data=False, embedder=remote)
    await remote.aclose()
    assert err.value.provider_code == "embedding_shape"


# --- background worker (real Celery round trip) -------------------------------------------------

def test_worker_round_trip():
    """A real Celery worker (in this process, on the test broker queue) runs real tasks against the test database."""
    from celery.contrib.testing.worker import start_worker

    from app.workers.celery_app import celery
    from app.workers.tasks import embed_texts_task, ping

    assert get_settings().celery_broker_url.endswith("/3"), "tests must use their own broker queue"
    with start_worker(celery, pool="solo", perform_ping_check=False, loglevel="WARNING"):
        reply = ping.delay().get(timeout=30)
        assert reply["database"] == "ok" and reply["migrations"] >= 3
        shape = embed_texts_task.delay(["first sample", "second sample"], "test.worker_embed", False).get(timeout=120)
    assert shape["count"] == 2 and shape["dimensions"] == get_settings().embedding_dimensions


# --- endpoints -----------------------------------------------------------------------------------

def auth(token: str) -> dict:
    return {"cookie": f"talentra_session={token}", "origin": APP_ORIGIN}


async def test_status_hides_vendor_details_from_ordinary_users(client, sign_in, user_by_role):
    token = await sign_in((await user_by_role("candidate")).id)
    data = (await client.get("/api/v1/ai/status", headers=auth(token))).json()["data"]
    assert set(data) == {"mode", "message"}


async def test_status_shows_configuration_to_admins(client, sign_in, user_by_role):
    token = await sign_in((await user_by_role("admin")).id)
    data = (await client.get("/api/v1/ai/status", headers=auth(token))).json()["data"]
    assert {p["provider"] for p in data["providers"]} == {"gemini", "xai", "openai"}
    assert data["embeddings"]["dimensions"] == 384


@pytest.mark.parametrize("method,path", [("GET", "/api/v1/ai/usage"), ("POST", "/api/v1/ai/test-prompt"),
                                         ("POST", "/api/v1/ai/embeddings/test"), ("GET", "/api/v1/ai/providers/openai/models"),
                                         ("GET", "/api/v1/ai/worker")])
async def test_admin_endpoints_refuse_employers(client, sign_in, user_by_role, method, path):
    token = await sign_in((await user_by_role("employer")).id)
    r = await client.request(method, path, headers=auth(token), json={} if method == "POST" else None)
    assert r.status_code == 403


async def test_test_prompt_in_development_mode_says_so(client, sign_in, user_by_role, monkeypatch):
    monkeypatch.setattr(get_settings(), "llm_provider", "none")
    token = await sign_in((await user_by_role("admin")).id)
    r = await client.post("/api/v1/ai/test-prompt", headers=auth(token), json={})
    assert r.status_code == 503
    assert r.json()["error"]["details"] == {"reason": "ai_not_configured"}


async def test_embedding_check_and_usage_report(client, db, sign_in, user_by_role):
    admin = await user_by_role("admin")
    token = await sign_in(admin.id)
    r = await client.post("/api/v1/ai/embeddings/test", headers=auth(token))
    assert r.status_code == 200
    sim = r.json()["data"]["similarity"]
    assert sim["relatedPair"] > sim["unrelatedPair"]

    report = (await client.get("/api/v1/ai/usage", params={"days": 1}, headers=auth(token))).json()["data"]
    local = next(row for row in report if row["provider"] == "local" and row["operation"] == "embedding")
    expected = await db.scalar(select(func.count()).select_from(AiUsageRecord).where(
        AiUsageRecord.provider == "local", AiUsageRecord.operation == "embedding",
        AiUsageRecord.model == local["model"]))
    assert local["calls"] == expected and local["costUsd"] is not None
    await db.execute(delete(AiUsageRecord).where(AiUsageRecord.purpose == "admin.embedding_test",
                                                 AiUsageRecord.user_id == UUID(str(admin.id))))
    await db.commit()


async def test_post_without_origin_is_rejected(client, sign_in, user_by_role):
    token = await sign_in((await user_by_role("admin")).id)
    r = await client.post("/api/v1/ai/embeddings/test", headers={"cookie": f"talentra_session={token}"})
    assert r.status_code == 403 and r.json()["error"]["message"] == "Cross-origin request rejected"


def test_error_messages_never_echo_keys():
    err = llm.ProviderError("openai", "http_401", "OpenAI rejected the API key. Check it in the environment settings.")
    assert isinstance(err, ApiError) and "sk-" not in err.message

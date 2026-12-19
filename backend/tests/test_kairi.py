"""Kairi: grounding, privacy and the chat route. The model is always a stand-in; nothing leaves the machine."""

import json

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import get_settings
from app.core.security import SESSION_COOKIE
from app.kairi import service
from app.kairi.knowledge import PAGES, page_for
from app.kairi.service import KairiTurn, build_messages, split_mood


def cookies(token: str) -> dict:
    return {"cookie": f"{SESSION_COOKIE}={token}", "origin": get_settings().app_url.rstrip("/")}


def stand_in(text: str, seen: list | None = None) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(json.loads(request.content))
        return httpx.Response(200, json={"model": "test-model", "usage": {"prompt_tokens": 40, "completion_tokens": 12},
                                         "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}]})
    return httpx.MockTransport(handler)


@pytest.fixture
def model_connected(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "llm_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", SecretStr("sk-test-not-real"))
    monkeypatch.setattr(s, "openai_model", "test-model")
    return s


def test_mood_tag_is_parsed_and_removed():
    assert split_mood("[excited] Ooh, new jobs!") == ("excited", "Ooh, new jobs!")
    assert split_mood("[mood:empathetic]  That sounds hard.") == ("empathetic", "That sounds hard.")
    assert split_mood("[grumpy] Hi") == ("happy", "Hi")  # unknown moods fall back
    assert split_mood("No tag at all") == ("happy", "No tag at all")


def test_page_lookup_uses_the_longest_route():
    assert page_for("/app")[0].startswith("Overview")
    assert page_for("/app/jobs/some-role")[0] == "Find jobs"
    assert page_for("/app/employer/jobs/new")[0] == "Jobs"
    assert page_for("/elsewhere") is None


def test_every_candidate_nav_page_is_in_the_guide():
    # Mirrors src/components/shell/nav-config.ts for candidates, so Kairi can explain each one.
    for route in ["/app", "/app/jobs", "/app/applications", "/app/saved", "/app/intelligence", "/app/profile",
                  "/app/resumes", "/app/assessments", "/app/privacy", "/app/notifications", "/app/behind-the-magic"]:
        assert route in PAGES


def test_prompt_carries_no_identity_and_masks_contact_details():
    msgs = build_messages([KairiTurn("user", "Mail me at priya@example.com or +91 98765 43210")], path="/app/resumes",
                          page_title=None, mode="expert", role="candidate", context=None)
    system, user = msgs[0].content, msgs[-1].content
    assert "Resumes (/app/resumes)" in system and "EXPERT MODE" in system and "NOT BUILT YET" in system
    assert "not shared with the AI provider" in system
    assert "priya@example.com" not in user and "[email]" in user and "[phone]" in user


def test_only_recent_turns_are_sent():
    turns = [KairiTurn("user" if i % 2 == 0 else "assistant", f"m{i}") for i in range(30)]
    msgs = build_messages(turns, path="/app", page_title=None, mode="companion", role="employer", context=None)
    assert len(msgs) == 1 + service.MAX_TURNS and msgs[-1].content == "m29"


async def test_chat_route_replies_with_an_expression(client, sign_in, user_by_role, model_connected, monkeypatch):
    seen: list = []
    real = service.chat

    async def via_stand_in(*args, **kwargs):
        kwargs["transport"] = stand_in("[celebrating] You did it! Two interviews this week.", seen)
        return await real(*args, **kwargs)

    monkeypatch.setattr(service, "chat", via_stand_in)
    user = await user_by_role("candidate")
    token = await sign_in(user.id)
    r = await client.post("/api/v1/kairi/chat", headers=cookies(token),
                          json={"messages": [{"role": "user", "content": "I got an interview!"}], "path": "/app"})
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data == {"reply": "You did it! Two interviews this week.", "expression": "celebrating", "personalised": False}
    sent = json.dumps(seen[0])
    assert user.email not in sent and user.full_name not in sent  # identity never reaches the provider


async def test_chat_route_needs_sign_in_and_a_user_turn(client, sign_in, user_by_role):
    r = await client.post("/api/v1/kairi/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 401
    token = await sign_in((await user_by_role("candidate")).id)
    r = await client.post("/api/v1/kairi/chat", headers=cookies(token),
                          json={"messages": [{"role": "assistant", "content": "hello"}]})
    assert r.status_code == 422


async def test_chat_route_says_when_no_model_is_connected(client, sign_in, user_by_role, monkeypatch):
    monkeypatch.setattr(get_settings(), "llm_provider", "none")
    token = await sign_in((await user_by_role("candidate")).id)
    r = await client.post("/api/v1/kairi/chat", headers=cookies(token),
                          json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 503
    assert r.json()["error"]["details"]["reason"] == "ai_not_configured"

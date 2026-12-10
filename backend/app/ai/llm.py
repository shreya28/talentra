"""
Language-model access behind one interface.

Gemini, xAI (Grok) and OpenAI all expose OpenAI-compatible chat-completions APIs, so one adapter
serves all three with a different base URL, key and model. With no key configured the platform runs
in development mode: calls raise AiNotConfigured and nothing is fabricated.

Every call (success, error or refusal) is written to ai_usage_record.
"""

import asyncio
import json
import random
import time
from dataclasses import dataclass, field
from typing import Any, Literal, TypeVar
from uuid import UUID

import httpx
from pydantic import BaseModel, ValidationError

from app.ai.privacy import PersonalDataBlocked, personal_data_allowed_externally
from app.ai.usage import UsageEvent, record_usage, tokens_used_today
from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.core.logging import get_logger

log = get_logger("talentra.ai.llm")

ProviderName = Literal["gemini", "xai", "openai"]
PROVIDER_NAMES: tuple[ProviderName, ...] = ("gemini", "xai", "openai")
PROVIDER_LABELS = {"gemini": "Google Gemini", "xai": "xAI Grok", "openai": "OpenAI"}
BASE_URLS: dict[str, str] = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "xai": "https://api.x.ai/v1",
    "openai": "https://api.openai.com/v1",
}
RETRYABLE_STATUS = {408, 409, 429, 500, 502, 503, 504}

T = TypeVar("T", bound=BaseModel)


class AiNotConfigured(ApiError):
    def __init__(self, detail: str) -> None:
        super().__init__("UNAVAILABLE", f"Development mode: no language model is connected. {detail}",
                         {"reason": "ai_not_configured"})


class ProviderError(ApiError):
    def __init__(self, provider: str, code: str, message: str) -> None:
        super().__init__("UNAVAILABLE", message, {"reason": "provider_error", "provider": provider, "providerCode": code})
        self.provider_code = code


class AiBudgetExceeded(ApiError):
    def __init__(self, budget: int) -> None:
        super().__init__("RATE_LIMITED", f"You have reached today's AI usage limit ({budget:,} tokens). It resets at midnight UTC.",
                         {"reason": "ai_budget"})


@dataclass(slots=True)
class ChatMessage:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass(slots=True)
class ChatResult:
    provider: str
    model: str
    text: str
    input_tokens: int
    output_tokens: int
    latency_ms: int
    finish_reason: str | None
    parsed: Any = field(default=None)


def _key(settings: Settings, provider: str) -> str | None:
    secret = getattr(settings, f"{provider}_api_key")
    value = secret.get_secret_value().strip() if secret else ""
    return value or None


def provider_status(settings: Settings | None = None) -> list[dict]:
    """Configuration state per provider. Never includes key material."""
    s = settings or get_settings()
    out = []
    for name in PROVIDER_NAMES:
        has_key = _key(s, name) is not None
        model = getattr(s, f"{name}_model").strip()
        out.append({
            "provider": name,
            "label": PROVIDER_LABELS[name],
            "keyConfigured": has_key,
            "model": model or None,
            "ready": has_key and bool(model),
            "default": s.llm_provider == name,
        })
    return out


class OpenAICompatibleProvider:
    def __init__(self, name: str, api_key: str, model: str, *, base_url: str | None = None,
                 timeout: float = 45.0, max_retries: int = 3, transport: httpx.AsyncBaseTransport | None = None):
        self.name = name
        self.model = model
        self.max_retries = max_retries
        self._client = httpx.AsyncClient(
            base_url=base_url or BASE_URLS[name],
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=httpx.Timeout(timeout, connect=10.0),
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _post(self, path: str, payload: dict) -> dict:
        attempt = 0
        while True:
            attempt += 1
            try:
                r = await self._client.post(path, json=payload)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                if attempt > self.max_retries:
                    raise ProviderError(self.name, type(exc).__name__, f"{PROVIDER_LABELS.get(self.name, self.name)} did not respond.") from exc
                await asyncio.sleep(self._backoff(attempt, None))
                continue
            if r.status_code < 400:
                return r.json()
            if r.status_code in RETRYABLE_STATUS and attempt <= self.max_retries:
                await asyncio.sleep(self._backoff(attempt, r.headers.get("retry-after")))
                continue
            raise ProviderError(self.name, f"http_{r.status_code}", self._error_message(r))

    @staticmethod
    def _backoff(attempt: int, retry_after: str | None) -> float:
        if retry_after:
            try:
                return min(float(retry_after), 10.0)
            except ValueError:
                pass
        return min(0.5 * 2 ** (attempt - 1), 8.0) + random.uniform(0, 0.25)

    def _error_message(self, r: httpx.Response) -> str:
        label = PROVIDER_LABELS.get(self.name, self.name)
        if r.status_code in (401, 403):
            return f"{label} rejected the API key. Check it in the environment settings."
        if r.status_code == 404:
            return f"{label} does not recognise the configured model."
        if r.status_code == 429:
            return f"{label} is rate-limiting requests or the key has run out of quota."
        return f"{label} returned an error (HTTP {r.status_code})."

    async def chat(self, messages: list[ChatMessage], *, temperature: float = 0.2, max_tokens: int = 1024,
                   json_schema: dict | None = None, schema_name: str = "result") -> ChatResult:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_schema is not None:
            payload["response_format"] = {
                "type": "json_schema",
                # strict=False: Pydantic schemas are not always valid "strict" schemas for every provider;
                # the answer is validated here instead.
                "json_schema": {"name": schema_name, "schema": json_schema, "strict": False},
            }
        started = time.perf_counter()
        body = await self._post("/chat/completions", payload)
        latency = int((time.perf_counter() - started) * 1000)
        try:
            choice = body["choices"][0]
            text = choice["message"].get("content") or ""
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError(self.name, "malformed_response", "The AI provider returned an unexpected response.") from exc
        usage = body.get("usage") or {}
        return ChatResult(
            provider=self.name,
            model=body.get("model") or self.model,
            text=text,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
            latency_ms=latency,
            finish_reason=choice.get("finish_reason"),
        )

    async def list_models(self) -> list[str]:
        try:
            r = await self._client.get("/models")
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            raise ProviderError(self.name, type(exc).__name__, f"{PROVIDER_LABELS[self.name]} did not respond.") from exc
        if r.status_code >= 400:
            raise ProviderError(self.name, f"http_{r.status_code}", self._error_message(r))
        ids = [m.get("id", "") for m in r.json().get("data", [])]
        # Gemini prefixes ids with "models/"; the chat API accepts them without it.
        return sorted({i.removeprefix("models/") for i in ids if i})


@dataclass(frozen=True, slots=True)
class Route:
    provider: str
    model: str | None  # None: use the environment's model for that provider


_ROUTING_TTL = 15.0
_routing_cache: dict = {"at": 0.0, "rows": None}


def clear_routing_cache() -> None:
    _routing_cache.update(at=0.0, rows=None)


async def _routing_rows() -> list:
    """Provider routing from ai_provider_config, cached briefly. Keys are never stored there."""
    if _routing_cache["rows"] is not None and time.monotonic() - _routing_cache["at"] < _ROUTING_TTL:
        return _routing_cache["rows"]
    from sqlalchemy import select

    from app.database.connection import sessionmaker
    from app.database.models import AiProviderConfig

    async with sessionmaker()() as db:
        rows = (await db.execute(select(AiProviderConfig).order_by(AiProviderConfig.priority))).scalars().all()
    _routing_cache.update(at=time.monotonic(), rows=list(rows))
    return _routing_cache["rows"]


async def routes(*, structured: bool = False, explicit: str | None = None) -> list[Route]:
    """
    The providers to try, in order. An explicit provider is used alone. Otherwise the enabled
    providers from ai_provider_config whose key is configured, in priority order, skipping those
    that cannot return structured output when it is needed. With no provider enabled there, the
    environment default (LLM_PROVIDER) is used, as before AI-10.
    """
    s = get_settings()
    rows = await _routing_rows()
    if explicit:
        row = next((r for r in rows if r.provider == explicit), None)
        return [Route(explicit, row.model if row and row.model else None)]
    planned = [Route(r.provider, r.model) for r in rows
               if r.is_enabled and r.model and _key(s, r.provider) and (r.supports_structured_output or not structured)]
    if planned:
        return planned
    if s.llm_provider in PROVIDER_NAMES:
        return [Route(s.llm_provider, None)]
    return []


async def is_connected(*, structured: bool = False) -> bool:
    """Whether at least one provider can actually be called (key and model present)."""
    s = get_settings()
    for r in await routes(structured=structured):
        if _key(s, r.provider) and (r.model or getattr(s, f"{r.provider}_model").strip()):
            return True
    return False


def build_provider(name: str | None = None, *, require_model: bool = True, model: str | None = None,
                   transport: httpx.AsyncBaseTransport | None = None) -> OpenAICompatibleProvider:
    s = get_settings()
    chosen = name or s.llm_provider
    if chosen not in PROVIDER_NAMES:
        raise AiNotConfigured("Set LLM_PROVIDER to gemini, xai or openai and add that provider's API key.")
    key = _key(s, chosen)
    if not key:
        raise AiNotConfigured(f"Add {chosen.upper()}_API_KEY to the environment to use {PROVIDER_LABELS[chosen]}.")
    model = (model or getattr(s, f"{chosen}_model")).strip()
    if require_model and not model:
        raise AiNotConfigured(f"Choose a model in {chosen.upper()}_MODEL. GET /api/v1/ai/providers/{chosen}/models lists the models your key can use.")
    return OpenAICompatibleProvider(chosen, key, model, timeout=s.llm_timeout_seconds, max_retries=s.llm_max_retries, transport=transport)


async def chat(
    messages: list[ChatMessage],
    *,
    purpose: str,
    user_id: UUID | None,
    contains_personal_data: bool,
    output_model: type[T] | None = None,
    provider: str | None = None,
    temperature: float = 0.2,
    max_tokens: int = 1024,
    execution_id: UUID | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> ChatResult:
    """
    The one entry point for language-model calls. Enforces, in order: configuration, the
    personal-data policy, the per-user daily budget; then calls, validates structured output
    (one corrective retry), and records usage.
    """
    plan = await routes(structured=output_model is not None, explicit=provider)
    if not plan:
        raise AiNotConfigured("Enable a provider under AI operations, or set LLM_PROVIDER, and add its API key.")
    failed_from: str | None = None
    for i, route in enumerate(plan):
        last = i == len(plan) - 1
        try:
            return await _chat_once(route, messages, purpose=purpose, user_id=user_id,
                                    contains_personal_data=contains_personal_data, output_model=output_model,
                                    temperature=temperature, max_tokens=max_tokens, execution_id=execution_id,
                                    transport=transport, fallback_from=failed_from)
        except (ProviderError, AiNotConfigured) as exc:
            # Capability-aware fallback: the next provider in priority order is tried. Refusals
            # (personal-data policy, budget) are not provider failures and are never retried elsewhere.
            if last:
                raise
            log.warning("provider failed; falling back", extra={"provider": route.provider,
                                                                 "code": getattr(exc, "provider_code", "not_configured")})
            failed_from = route.provider
    raise AssertionError("unreachable")


async def _chat_once(route: Route, messages: list[ChatMessage], *, purpose: str, user_id: UUID | None,
                     contains_personal_data: bool, output_model: type[T] | None, temperature: float, max_tokens: int,
                     execution_id: UUID | None, transport: httpx.AsyncBaseTransport | None,
                     fallback_from: str | None) -> ChatResult:
    s = get_settings()
    client = build_provider(route.provider, model=route.model, transport=transport)
    base = dict(operation="chat", provider=client.name, model=client.model, purpose=purpose, user_id=user_id,
                contains_personal_data=contains_personal_data, execution_id=execution_id, fallback_from=fallback_from)
    try:
        if contains_personal_data and not personal_data_allowed_externally():
            await record_usage(UsageEvent(**base, status="blocked", error_code="personal_data_policy"))
            raise PersonalDataBlocked()
        budget = s.ai_daily_token_budget_per_user
        if user_id and budget and await tokens_used_today(user_id) >= budget:
            await record_usage(UsageEvent(**base, status="blocked", error_code="daily_budget"))
            raise AiBudgetExceeded(budget)

        schema = output_model.model_json_schema() if output_model else None
        convo = list(messages)
        total_in = total_out = total_ms = 0
        for attempt in (1, 2):
            try:
                result = await client.chat(convo, temperature=temperature, max_tokens=max_tokens,
                                           json_schema=schema, schema_name=output_model.__name__ if output_model else "result")
            except ProviderError as exc:
                await record_usage(UsageEvent(**base, status="error", error_code=exc.provider_code[:60],
                                              input_tokens=total_in, output_tokens=total_out, latency_ms=total_ms))
                raise
            total_in += result.input_tokens
            total_out += result.output_tokens
            total_ms += result.latency_ms
            if output_model is None:
                break
            try:
                result.parsed = output_model.model_validate(json.loads(result.text))
                break
            except (json.JSONDecodeError, ValidationError) as exc:
                if attempt == 2:
                    await record_usage(UsageEvent(**base, status="error", error_code="invalid_structured_output",
                                                  input_tokens=total_in, output_tokens=total_out, latency_ms=total_ms))
                    raise ProviderError(client.name, "invalid_structured_output",
                                        "The AI provider's answer did not match the required format.") from exc
                convo += [ChatMessage("assistant", result.text),
                          ChatMessage("user", f"That was not valid JSON for the required schema ({type(exc).__name__}). Reply with JSON only.")]

        result.input_tokens, result.output_tokens, result.latency_ms = total_in, total_out, total_ms
        await record_usage(UsageEvent(**base, status="success", input_tokens=total_in, output_tokens=total_out, latency_ms=total_ms))
        return result
    finally:
        await client.aclose()

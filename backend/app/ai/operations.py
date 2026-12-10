"""
AI operations (AI-10): usage, cost, latency, errors, request history, provider routing and health.

Everything is read from ai_usage_record (every model call is written there, including refusals),
ai_provider_config and ai_provider_health_check. No prompt or answer text is stored or shown.
Vendor and model names are internal: these functions are for platform administrators only.
"""

import time
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import llm
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.ids import uuid7
from app.database.models import AiProviderConfig, AiProviderHealthCheck, AiUsageRecord

HEALTH_WINDOW = timedelta(hours=1)
DEGRADED_ERROR_RATE = 0.2  # passive health: above this share of failed calls in the last hour


def _since(days: int) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


def _f(v) -> float | None:
    return float(v) if v is not None else None


async def _rows(db: AsyncSession, sql: str, **params) -> list[dict]:
    return [dict(r) for r in (await db.execute(text(sql), params)).mappings().all()]


# ------------------------------------------------------------------------------------------ overview
async def overview(db: AsyncSession, days: int) -> dict:
    since = _since(days)
    t = (await _rows(db, """
        SELECT count(*) AS calls,
               count(*) FILTER (WHERE status = 'success') AS succeeded,
               count(*) FILTER (WHERE status = 'error') AS failed,
               count(*) FILTER (WHERE status = 'blocked') AS blocked,
               count(*) FILTER (WHERE status = 'blocked' AND error_code = 'personal_data_policy') AS blocked_personal,
               count(*) FILTER (WHERE status = 'blocked' AND error_code = 'daily_budget') AS blocked_budget,
               count(*) FILTER (WHERE fallback_from IS NOT NULL) AS fallbacks,
               coalesce(sum(input_tokens), 0) AS input_tokens, coalesce(sum(output_tokens), 0) AS output_tokens,
               sum(cost_usd) AS cost_usd,
               count(*) FILTER (WHERE status = 'success' AND cost_usd IS NULL) AS unpriced,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status = 'success' AND operation = 'chat') AS p50,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status = 'success' AND operation = 'chat') AS p95,
               count(DISTINCT user_id) AS users
        FROM ai_usage_record WHERE created_at >= :since""", since=since))[0]
    by_provider = await _rows(db, """
        SELECT provider, operation, count(*) AS calls,
               count(*) FILTER (WHERE status = 'error') AS failed,
               count(*) FILTER (WHERE status = 'blocked') AS blocked,
               coalesce(sum(input_tokens + output_tokens), 0) AS tokens, sum(cost_usd) AS cost_usd,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status = 'success') AS p95
        FROM ai_usage_record WHERE created_at >= :since GROUP BY provider, operation ORDER BY calls DESC""", since=since)
    by_purpose = await _rows(db, """
        SELECT purpose, count(*) AS calls, coalesce(sum(input_tokens + output_tokens), 0) AS tokens, sum(cost_usd) AS cost_usd
        FROM ai_usage_record WHERE created_at >= :since GROUP BY purpose ORDER BY calls DESC LIMIT 15""", since=since)
    return {
        "days": days, "since": since.isoformat(),
        "totals": {
            "calls": t["calls"], "succeeded": t["succeeded"], "failed": t["failed"], "blocked": t["blocked"],
            "blockedPersonalData": t["blocked_personal"], "blockedBudget": t["blocked_budget"], "fallbacks": t["fallbacks"],
            "inputTokens": int(t["input_tokens"]), "outputTokens": int(t["output_tokens"]),
            "costUsd": _f(t["cost_usd"]), "unpricedCalls": t["unpriced"], "users": t["users"],
            "errorRate": round(t["failed"] / (t["succeeded"] + t["failed"]), 4) if t["succeeded"] + t["failed"] else None,
            "chatLatencyMs": {"p50": _f(t["p50"]), "p95": _f(t["p95"])},
        },
        "byProvider": [{"provider": r["provider"], "operation": r["operation"], "calls": r["calls"], "failed": r["failed"],
                        "blocked": r["blocked"], "tokens": int(r["tokens"]), "costUsd": _f(r["cost_usd"]), "p95LatencyMs": _f(r["p95"])}
                       for r in by_provider],
        "byPurpose": [{"purpose": r["purpose"], "calls": r["calls"], "tokens": int(r["tokens"]), "costUsd": _f(r["cost_usd"])}
                      for r in by_purpose],
        "connected": await llm.is_connected(),
        "notes": ["Costs are estimates from configured prices; calls without a configured price are counted as unpriced, never as free.",
                  "Local embedding and reranking models run on this server and cost nothing per call."],
    }


async def daily(db: AsyncSession, days: int) -> dict:
    rows = await _rows(db, """
        WITH d AS (SELECT generate_series((now() AT TIME ZONE 'UTC')::date - (:days - 1), (now() AT TIME ZONE 'UTC')::date, interval '1 day')::date AS day)
        SELECT d.day, count(u.id) AS calls,
               count(u.id) FILTER (WHERE u.status = 'error') AS failed,
               count(u.id) FILTER (WHERE u.status = 'blocked') AS blocked,
               coalesce(sum(u.input_tokens + u.output_tokens), 0) AS tokens, sum(u.cost_usd) AS cost_usd
        FROM d LEFT JOIN ai_usage_record u ON (u.created_at AT TIME ZONE 'UTC')::date = d.day
        GROUP BY d.day ORDER BY d.day""", days=days)
    return {"days": days, "series": [{"day": r["day"].isoformat(), "calls": r["calls"], "failed": r["failed"], "blocked": r["blocked"],
                                      "tokens": int(r["tokens"]), "costUsd": _f(r["cost_usd"])} for r in rows]}


async def costs(db: AsyncSession, days: int) -> dict:
    rows = await _rows(db, """
        SELECT provider, model, purpose, count(*) FILTER (WHERE status = 'success') AS calls,
               coalesce(sum(input_tokens) FILTER (WHERE status = 'success'), 0) AS input_tokens,
               coalesce(sum(output_tokens) FILTER (WHERE status = 'success'), 0) AS output_tokens,
               sum(cost_usd) AS cost_usd, count(*) FILTER (WHERE status = 'success' AND cost_usd IS NULL) AS unpriced
        FROM ai_usage_record WHERE created_at >= :since
        GROUP BY provider, model, purpose HAVING count(*) FILTER (WHERE status = 'success') > 0
        ORDER BY sum(cost_usd) DESC NULLS LAST, calls DESC""", since=_since(days))
    return {"days": days, "rows": [{"provider": r["provider"], "model": r["model"], "purpose": r["purpose"], "calls": r["calls"],
                                    "inputTokens": int(r["input_tokens"]), "outputTokens": int(r["output_tokens"]),
                                    "costUsd": _f(r["cost_usd"]), "unpricedCalls": r["unpriced"]} for r in rows]}


async def latency(db: AsyncSession, days: int) -> dict:
    rows = await _rows(db, """
        SELECT provider, model, operation, count(*) AS calls,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95, max(latency_ms) AS max
        FROM ai_usage_record WHERE created_at >= :since AND status = 'success'
        GROUP BY provider, model, operation ORDER BY calls DESC""", since=_since(days))
    return {"days": days, "rows": [{"provider": r["provider"], "model": r["model"], "operation": r["operation"], "calls": r["calls"],
                                    "p50Ms": _f(r["p50"]), "p95Ms": _f(r["p95"]), "maxMs": r["max"]} for r in rows]}


async def errors(db: AsyncSession, days: int) -> dict:
    rows = await _rows(db, """
        SELECT provider, status::text AS status, coalesce(error_code, 'unknown') AS code, count(*) AS calls, max(created_at) AS last_at
        FROM ai_usage_record WHERE created_at >= :since AND status <> 'success'
        GROUP BY provider, status, error_code ORDER BY calls DESC""", since=_since(days))
    return {"days": days, "rows": [{"provider": r["provider"], "status": r["status"], "code": r["code"], "calls": r["calls"],
                                    "lastAt": r["last_at"].isoformat()} for r in rows]}


async def requests(db: AsyncSession, *, limit: int, offset: int, provider: str | None, status: str | None,
                   operation: str | None, purpose: str | None) -> dict:
    q = select(AiUsageRecord)
    if provider:
        q = q.where(AiUsageRecord.provider == provider)
    if status:
        q = q.where(AiUsageRecord.status == status)
    if operation:
        q = q.where(AiUsageRecord.operation == operation)
    if purpose:
        q = q.where(AiUsageRecord.purpose.startswith(purpose))
    total = await db.scalar(select(func.count()).select_from(q.subquery()))
    rows = (await db.execute(q.order_by(AiUsageRecord.created_at.desc()).limit(limit).offset(offset))).scalars().all()
    return {"total": total, "limit": limit, "offset": offset, "rows": [{
        "id": str(r.id), "operation": r.operation, "provider": r.provider, "model": r.model, "purpose": r.purpose,
        "status": r.status, "errorCode": r.error_code, "inputTokens": r.input_tokens, "outputTokens": r.output_tokens,
        "latencyMs": r.latency_ms, "costUsd": _f(r.cost_usd), "containsPersonalData": r.contains_personal_data,
        "requestId": r.request_id, "executionId": str(r.execution_id) if r.execution_id else None,
        "fallbackFrom": r.fallback_from, "userId": str(r.user_id) if r.user_id else None, "createdAt": r.created_at.isoformat(),
    } for r in rows]}


# ---------------------------------------------------------------------------------- providers/health
def _config_json(r: AiProviderConfig) -> dict:
    s = get_settings()
    key = llm._key(s, r.provider) is not None
    env_model = getattr(s, f"{r.provider}_model").strip() or None
    return {
        "provider": r.provider, "label": llm.PROVIDER_LABELS[r.provider], "isEnabled": r.is_enabled, "model": r.model,
        "priority": r.priority, "supportsStructuredOutput": r.supports_structured_output,
        "inputPricePerMtokUsd": _f(r.input_price_per_mtok_usd), "outputPricePerMtokUsd": _f(r.output_price_per_mtok_usd),
        "keyConfigured": key, "environmentModel": env_model,
        "routable": r.is_enabled and bool(r.model) and key,
        "updatedAt": r.updated_at.isoformat(),
    }


async def providers(db: AsyncSession) -> dict:
    rows = (await db.execute(select(AiProviderConfig).order_by(AiProviderConfig.priority))).scalars().all()
    since = datetime.now(UTC) - HEALTH_WINDOW
    passive = {r["provider"]: r for r in await _rows(db, """
        SELECT provider, count(*) FILTER (WHERE status IN ('success', 'error')) AS calls,
               count(*) FILTER (WHERE status = 'error') AS failed,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status = 'success') AS p95
        FROM ai_usage_record WHERE created_at >= :since AND operation = 'chat' GROUP BY provider""", since=since)}
    last_ok = dict((await db.execute(text(
        "SELECT provider, max(created_at) FROM ai_usage_record WHERE status = 'success' AND operation = 'chat' GROUP BY provider"))).all())
    checks = {}
    for c in (await db.execute(select(AiProviderHealthCheck).order_by(AiProviderHealthCheck.checked_at.desc()).limit(50))).scalars():
        checks.setdefault(c.provider, c)
    s = get_settings()
    out = []
    for r in rows:
        p = passive.get(r.provider)
        calls, failed = (p["calls"], p["failed"]) if p else (0, 0)
        if llm._key(s, r.provider) is None:
            state = "not_configured"
        elif calls == 0:
            state = "no_recent_traffic"
        elif failed / calls > DEGRADED_ERROR_RATE:
            state = "degraded"
        else:
            state = "healthy"
        c = checks.get(r.provider)
        out.append({**_config_json(r), "health": {
            "state": state, "windowMinutes": int(HEALTH_WINDOW.total_seconds() // 60), "calls": calls, "failed": failed,
            "p95LatencyMs": _f(p["p95"]) if p else None,
            "lastSuccessAt": last_ok[r.provider].isoformat() if last_ok.get(r.provider) else None,
            "lastCheck": {"ok": c.ok, "latencyMs": c.latency_ms, "errorCode": c.error_code, "trigger": c.trigger,
                          "checkedAt": c.checked_at.isoformat()} if c else None,
        }})
    return {"providers": out, "environmentDefault": s.llm_provider if s.llm_provider in llm.PROVIDER_NAMES else None,
            "routing": [p["provider"] for p in out if p["routable"]],
            "personalDataToProviders": s.ai_allow_personal_data_to_providers,
            "dailyTokenBudgetPerUser": s.ai_daily_token_budget_per_user}


async def update_provider(db: AsyncSession, provider: str, changes: dict, user_id: UUID) -> AiProviderConfig:
    row = await db.get(AiProviderConfig, provider, with_for_update=True)
    if row is None:
        raise ApiError("NOT_FOUND", "Unknown provider.")
    model = changes.get("model", row.model)
    model = model.strip() if isinstance(model, str) else model
    enabled = changes.get("isEnabled", row.is_enabled)
    if enabled:
        if not model:
            raise ApiError("VALIDATION_FAILED", "Choose a model before enabling this provider.", {"field": "model"})
        if llm._key(get_settings(), provider) is None:
            raise ApiError("VALIDATION_FAILED", f"Add {provider.upper()}_API_KEY to the server environment before enabling this provider.",
                           {"field": "isEnabled"})
    priority = changes.get("priority", row.priority)
    if priority != row.priority:
        # Priorities are unique: swap with whichever provider holds the requested one.
        other = await db.scalar(select(AiProviderConfig).where(AiProviderConfig.priority == priority).with_for_update())
        old = row.priority
        await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == provider).values(priority=1000))  # temporary
        if other is not None:
            await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == other.provider).values(priority=old))
    values = {"is_enabled": enabled, "model": model or None, "priority": priority, "updated_by_id": user_id,
              "updated_at": datetime.now(UTC)}
    for key, col in (("supportsStructuredOutput", "supports_structured_output"),
                     ("inputPricePerMtokUsd", "input_price_per_mtok_usd"), ("outputPricePerMtokUsd", "output_price_per_mtok_usd")):
        if key in changes:
            v = changes[key]
            values[col] = Decimal(str(v)) if isinstance(v, float | int) and not isinstance(v, bool) else v
    await db.execute(update(AiProviderConfig).where(AiProviderConfig.provider == provider).values(**values))
    await db.flush()
    llm.clear_routing_cache()
    return await db.get(AiProviderConfig, provider, populate_existing=True)


async def check_provider(db: AsyncSession, provider: str, *, trigger: str, user_id: UUID | None, transport=None) -> dict:
    """Sends a fixed, data-free prompt to one provider and records the outcome."""
    row = await db.get(AiProviderConfig, provider)
    used_model = (row.model if row else None) or getattr(get_settings(), f"{provider}_model").strip() or None
    started = time.perf_counter()
    ok, code = True, None
    try:
        result = await llm.chat(
            [llm.ChatMessage("system", "You are a connectivity check. Follow the instruction exactly."),
             llm.ChatMessage("user", "Reply with the single word OK.")],
            purpose="admin.health_check", user_id=user_id, contains_personal_data=False, provider=provider,
            max_tokens=16, temperature=0, transport=transport)
        used_model = result.model
    except llm.AiNotConfigured:
        ok, code = False, "not_configured"
    except llm.ProviderError as exc:
        ok, code = False, exc.provider_code[:60]
    latency = int((time.perf_counter() - started) * 1000)
    check = AiProviderHealthCheck(id=uuid7(), provider=provider, model=used_model, ok=ok, latency_ms=latency if ok else None,
                                  error_code=code, trigger=trigger, checked_by_id=user_id, checked_at=datetime.now(UTC))
    db.add(check)
    await db.flush()
    return {"provider": provider, "model": used_model, "ok": ok, "errorCode": code, "latencyMs": latency if ok else None,
            "checkedAt": check.checked_at.isoformat()}

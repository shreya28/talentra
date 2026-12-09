"""Fixed-window rate limiting in Redis, shared by every backend instance."""

import time

from fastapi import Depends, Request
from redis.asyncio import Redis

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.logging import get_logger
from app.core.permissions import SessionUser
from app.core.security import optional_user

log = get_logger("talentra.rate_limit")
_redis: Redis | None = None


def get_redis() -> Redis:
    global _redis
    if _redis is None:
        _redis = Redis.from_url(get_settings().redis_url, socket_timeout=0.5, socket_connect_timeout=0.5)
    return _redis


async def close_redis() -> None:
    global _redis
    if _redis is not None:
        await _redis.aclose()
    _redis = None


async def rate_limit(request: Request, user: SessionUser | None = Depends(optional_user)) -> None:
    limit = get_settings().rate_limit_per_minute
    who = f"u:{user.id}" if user else f"ip:{request.client.host if request.client else 'unknown'}"
    window = int(time.time() // 60)
    key = f"talentra:rl:{who}:{window}"
    try:
        r = get_redis()
        count = await r.incr(key)
        if count == 1:
            await r.expire(key, 61)
    except Exception as exc:  # Redis down: serve the request, but make the gap visible in the logs.
        log.warning("rate limiter unavailable; request allowed", extra={"fields": {"reason": type(exc).__name__}})
        return
    if count > limit:
        retry = 60 - int(time.time() % 60)
        raise ApiError("RATE_LIMITED", "Too many requests. Please wait a moment and try again.", {"retryAfter": retry})

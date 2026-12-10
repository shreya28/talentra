"""Celery application: background processing for parsing, embeddings and pipelines (Redis broker)."""

from celery import Celery
from celery.signals import worker_process_init

from app.core.config import get_settings

_s = get_settings()

celery = Celery("talentra", broker=_s.celery_broker_url, backend=_s.celery_result_backend, include=["app.workers.tasks"])
celery.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_acks_late=True,  # a task lost to a crash is redelivered, so tasks must be idempotent
    worker_prefetch_multiplier=1,
    task_time_limit=15 * 60,
    task_soft_time_limit=14 * 60,
    result_expires=24 * 60 * 60,
    broker_connection_retry_on_startup=True,
    worker_hijack_root_logger=False,
    timezone="UTC",
)

# Periodic work (run by the worker started with -B in development; one scheduler only in production).
celery.conf.beat_schedule = {
    "rag-sync-index": {"task": "talentra.rag.sync_index", "schedule": float(_s.rag_sync_interval_seconds)},
    "match-sync": {"task": "talentra.match.sync", "schedule": float(_s.match_sync_interval_seconds)},
    "pipelines-due": {"task": "talentra.pipelines.run_due", "schedule": float(_s.pipeline_check_interval_seconds)},
}
if _s.ai_health_check_interval_seconds > 0:
    celery.conf.beat_schedule["ai-health"] = {"task": "talentra.ai.health_check",
                                             "schedule": float(_s.ai_health_check_interval_seconds)}


@worker_process_init.connect
def _warm_models(**_) -> None:
    """Each worker process loads the local models once, before its first task."""
    if _s.environment != "test":
        from app.ai.warmup import warm_local_models

        warm_local_models()

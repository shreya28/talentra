"""Celery application: background processing for parsing, embeddings and pipelines (Redis broker)."""

from celery import Celery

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

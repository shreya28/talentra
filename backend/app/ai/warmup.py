"""Loads the local models ahead of the first request, so the first search is not slow."""

import time

from app.core.config import get_settings
from app.core.logging import get_logger

log = get_logger("talentra.ai.warmup")


def warm_local_models() -> None:
    s = get_settings()
    started = time.perf_counter()
    try:
        if s.embedding_provider == "local":
            from app.ai.embeddings import LocalEmbedder

            LocalEmbedder(s.local_embedding_model)._load()
        if s.reranker_provider == "local":
            from app.rag.retrieval import LocalReranker

            LocalReranker(s.local_reranker_model)._score("warm up", ["warm up"])
        log.info("local models loaded", extra={"fields": {"ms": round((time.perf_counter() - started) * 1000)}})
    except Exception:  # warm-up is an optimisation; requests still load models on demand
        log.warning("could not preload local models", exc_info=True)

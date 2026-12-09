"""
Embeddings behind one interface.

Default: a local sentence-transformers model baked into the backend image, so resumes and other
personal documents can be embedded without leaving the machine. OpenAI and Gemini embedding APIs
are available as alternatives. Every provider must return EMBEDDING_DIMENSIONS values, because
that is the fixed width of the pgvector columns.
"""

import asyncio
import math
import threading
import time
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

import httpx

from app.ai.llm import BASE_URLS, PROVIDER_LABELS, AiNotConfigured, ProviderError, _key
from app.ai.privacy import PersonalDataBlocked, personal_data_allowed_externally
from app.ai.usage import UsageEvent, record_usage
from app.core.config import get_settings

MAX_BATCH = 64


@dataclass(slots=True)
class EmbeddingResult:
    provider: str
    model: str
    vectors: list[list[float]]
    input_tokens: int
    latency_ms: int


class Embedder(Protocol):
    provider: str
    model: str
    external: bool

    async def embed(self, texts: list[str]) -> tuple[list[list[float]], int]: ...


class LocalEmbedder:
    provider = "local"
    external = False
    _lock = threading.Lock()
    _models: dict[str, object] = {}

    def __init__(self, model: str):
        self.model = model

    def _load(self):
        with self._lock:
            if self.model not in self._models:
                from sentence_transformers import SentenceTransformer  # heavy import, deferred

                self._models[self.model] = SentenceTransformer(self.model, device="cpu")
            return self._models[self.model]

    def _encode(self, texts: list[str]) -> tuple[list[list[float]], int]:
        st = self._load()
        tokens = sum(len(ids) for ids in st.tokenizer(texts, truncation=True)["input_ids"])
        vectors = st.encode(texts, batch_size=32, normalize_embeddings=True, convert_to_numpy=True)
        return [v.tolist() for v in vectors], tokens

    async def embed(self, texts: list[str]) -> tuple[list[list[float]], int]:
        return await asyncio.to_thread(self._encode, texts)


class RemoteEmbedder:
    external = True

    def __init__(self, provider: str, api_key: str, model: str, dimensions: int,
                 transport: httpx.AsyncBaseTransport | None = None):
        self.provider, self.model, self.dimensions = provider, model, dimensions
        self._client = httpx.AsyncClient(base_url=BASE_URLS[provider], headers={"Authorization": f"Bearer {api_key}"},
                                         timeout=httpx.Timeout(30.0, connect=10.0), transport=transport)

    async def embed(self, texts: list[str]) -> tuple[list[list[float]], int]:
        try:
            r = await self._client.post("/embeddings", json={"model": self.model, "input": texts, "dimensions": self.dimensions})
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            raise ProviderError(self.provider, type(exc).__name__, f"{PROVIDER_LABELS[self.provider]} did not respond.") from exc
        if r.status_code >= 400:
            raise ProviderError(self.provider, f"http_{r.status_code}", f"{PROVIDER_LABELS[self.provider]} embedding request failed (HTTP {r.status_code}).")
        body = r.json()
        data = sorted(body.get("data", []), key=lambda d: d.get("index", 0))
        return [d["embedding"] for d in data], int((body.get("usage") or {}).get("prompt_tokens") or 0)

    async def aclose(self) -> None:
        await self._client.aclose()


def build_embedder(transport: httpx.AsyncBaseTransport | None = None) -> Embedder:
    s = get_settings()
    if s.embedding_provider == "local":
        return LocalEmbedder(s.local_embedding_model)
    key = _key(s, s.embedding_provider)
    model = getattr(s, f"{s.embedding_provider}_embedding_model").strip()
    if not key or not model:
        raise AiNotConfigured(
            f"EMBEDDING_PROVIDER is {s.embedding_provider}, but its API key or "
            f"{s.embedding_provider.upper()}_EMBEDDING_MODEL is not set. Use EMBEDDING_PROVIDER=local to embed on this machine."
        )
    return RemoteEmbedder(s.embedding_provider, key, model, s.embedding_dimensions, transport)


async def embed_texts(texts: list[str], *, purpose: str, user_id: UUID | None, contains_personal_data: bool,
                      execution_id: UUID | None = None, embedder: Embedder | None = None) -> EmbeddingResult:
    """Embeds texts in batches, checks every vector's width, and records usage."""
    if not texts:
        raise ValueError("texts must not be empty")
    s = get_settings()
    emb = embedder or build_embedder()
    base = dict(operation="embedding", provider=emb.provider, model=emb.model, purpose=purpose, user_id=user_id,
                contains_personal_data=contains_personal_data, execution_id=execution_id)
    try:
        if emb.external and contains_personal_data and not personal_data_allowed_externally():
            await record_usage(UsageEvent(**base, status="blocked", error_code="personal_data_policy"))
            raise PersonalDataBlocked()

        vectors: list[list[float]] = []
        tokens = 0
        started = time.perf_counter()
        try:
            for i in range(0, len(texts), MAX_BATCH):
                batch_vectors, batch_tokens = await emb.embed(texts[i:i + MAX_BATCH])
                vectors.extend(batch_vectors)
                tokens += batch_tokens
        except ProviderError as exc:
            await record_usage(UsageEvent(**base, status="error", error_code=exc.provider_code[:60]))
            raise
        latency = int((time.perf_counter() - started) * 1000)

        bad = next((len(v) for v in vectors if len(v) != s.embedding_dimensions), None)
        if len(vectors) != len(texts) or bad is not None or any(not math.isfinite(x) for v in vectors for x in v):
            await record_usage(UsageEvent(**base, status="error", error_code="embedding_shape", input_tokens=tokens, latency_ms=latency))
            raise ProviderError(emb.provider, "embedding_shape",
                                f"The embedding model returned vectors of the wrong size (expected {s.embedding_dimensions}).")

        await record_usage(UsageEvent(**base, status="success", input_tokens=tokens, latency_ms=latency))
        return EmbeddingResult(emb.provider, emb.model, vectors, tokens, latency)
    finally:
        if isinstance(emb, RemoteEmbedder) and embedder is None:
            await emb.aclose()


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0

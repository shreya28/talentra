"""
Retrieval evaluation against a labelled, fictional corpus (app/rag/eval/dataset_v*.json).

The corpus is inserted into the `knowledge` collection inside one transaction, the queries are
run in each retrieval mode, and the transaction is rolled back: no evaluation text is left behind.
Only the scores are stored, in rag_evaluation.

Retrieval runs as an internal evaluator principal restricted to the evaluation documents
(`restrict_documents` can only narrow results), so no real data can appear in an evaluation.

Metrics are document-level: recall@k, precision@k, hit rate, MRR and nDCG@k. When a language model
is connected, the answer set also measures grounding: valid citations, cited documents that are
relevant, and "not found" when the corpus has no answer. In development mode that part is marked
as not run, never estimated.
"""

import json
import math
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID

from sqlalchemy import insert, select, update

from app.ai.embeddings import embed_texts
from app.core.config import get_settings
from app.core.ids import uuid7
from app.core.logging import get_logger
from app.core.permissions import SessionUser
from app.database.connection import sessionmaker
from app.database.models import RagChunk, RagCollection, RagDocument, RagEvaluation
from app.ai import llm
from app.rag.answer import answer_question
from app.rag.chunking import chunk_blocks
from app.rag.document_parser import Block
from app.rag.retrieval import retrieve

log = get_logger("talentra.rag.evaluation")
DATASET = Path(__file__).parent / "eval" / "dataset_v1.json"
MODES = (("vector", "vector", False), ("keyword", "keyword", False), ("hybrid", "hybrid", False),
         ("hybrid_rerank", "hybrid", True))
EVALUATOR = SessionUser(id=UUID(int=0), email="evaluator@internal", full_name="Retrieval evaluator", role="admin",
                        session_id=UUID(int=0), organisation_id=None, candidate_profile_id=None)


def load_dataset(path: Path = DATASET) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _blocks(text: str) -> list[Block]:
    return [Block(line.strip()) for line in text.split("\n") if line.strip()]


def score(ranked: list[str], relevant: set[str], k: int) -> dict:
    top = ranked[:k]
    hits = [1 if d in relevant else 0 for d in top]
    found = sum(hits)
    first = next((i for i, h in enumerate(hits, start=1) if h), None)
    dcg = sum(h / math.log2(i + 1) for i, h in enumerate(hits, start=1))
    ideal = sum(1 / math.log2(i + 1) for i in range(1, min(len(relevant), k) + 1))
    r = len(relevant)
    return {
        "recall": found / r if r else 0.0,
        # Precision over exactly |relevant| results; precision@k is capped at |relevant|/k.
        "rPrecision": sum(1 for d in ranked[:r] if d in relevant) / r if r else 0.0,
        "precision": found / len(top) if top else 0.0,
        "hit": 1.0 if found else 0.0,
        "mrr": 1.0 / first if first else 0.0,
        "ndcg": dcg / ideal if ideal else 0.0,
    }


def _mean(rows: list[dict]) -> dict:
    return {m: round(sum(r[m] for r in rows) / len(rows), 4) for m in rows[0]} if rows else {}


INTERRUPTED_AFTER = timedelta(minutes=30)  # a run takes well under a minute; longer means its worker stopped


async def fail_interrupted(db) -> int:
    """Marks runs whose worker stopped mid-run (restart, crash) as failed, so none stays 'running' forever."""
    res = await db.execute(update(RagEvaluation)
                           .where(RagEvaluation.status == "running",
                                  RagEvaluation.created_at < datetime.now(UTC) - INTERRUPTED_AFTER)
                           .values(status="failed", error_message="interrupted: the worker stopped before the run finished",
                                   finished_at=datetime.now(UTC)))
    return res.rowcount or 0


async def run_evaluation(*, run_by_id: UUID | None = None, k: int = 5, dataset_path: Path = DATASET,
                         transport=None) -> UUID:
    data = load_dataset(dataset_path)
    s = get_settings()
    eval_id = uuid7()
    started = time.perf_counter()
    config = {"k": k, "modes": [m[0] for m in MODES], "embeddingModel": s.local_embedding_model if s.embedding_provider == "local" else s.embedding_provider,
              "reranker": s.local_reranker_model if s.reranker_provider == "local" else "none",
              "documents": len(data["documents"]), "queries": len(data["queries"]), "answers": len(data.get("answers", []))}
    sm = sessionmaker()
    async with sm() as db:
        await fail_interrupted(db)
        await db.execute(insert(RagEvaluation).values(id=eval_id, run_by_id=run_by_id, dataset_version=data["version"],
                                                      status="running", k=k, config=config, created_at=datetime.now(UTC)))
        await db.commit()

    try:
        async with sm() as db:
            try:
                collection_id = await db.scalar(select(RagCollection.id).where(RagCollection.code == "knowledge"))
                key_of: dict[UUID, str] = {}
                chunk_rows = []
                pieces = []
                for doc in data["documents"]:
                    doc_id = uuid7()
                    key_of[doc_id] = doc["key"]
                    now = datetime.now(UTC)
                    await db.execute(insert(RagDocument).values(
                        id=doc_id, collection_id=collection_id, title=f"[evaluation] {doc['title']}", mime_type="text/plain",
                        sha256="0" * 64, status="ready", chunk_count=0, created_at=now, updated_at=now))
                    for c in chunk_blocks(_blocks(doc["text"])):
                        pieces.append(c.embedding_text())
                        chunk_rows.append({"id": uuid7(), "document_id": doc_id, "ordinal": c.ordinal, "section": c.section,
                                           "content": c.content, "content_hash": c.content_hash, "token_count": c.token_count,
                                           "created_at": now})
                vectors = (await embed_texts(pieces, purpose="rag.evaluation", user_id=run_by_id,
                                             contains_personal_data=False)).vectors
                for row, v in zip(chunk_rows, vectors, strict=True):
                    row["embedding"] = v
                await db.execute(insert(RagChunk), chunk_rows)
                doc_ids = list(key_of)

                per_mode: dict[str, list[dict]] = {m[0]: [] for m in MODES}
                per_query = []
                for item in data["queries"]:
                    relevant = set(item["relevant"])
                    entry = {"query": item["q"], "relevant": sorted(relevant), "modes": {}}
                    for name, mode, rerank in MODES:
                        result = await retrieve(db, EVALUATOR, item["q"], k=k * 3, collections=["knowledge"], mode=mode,
                                                rerank=rerank, restrict_documents=doc_ids, usage_user_id=run_by_id)
                        ranked = list(dict.fromkeys(key_of[h.document_id] for h in result.hits))
                        metrics = score(ranked, relevant, k)
                        per_mode[name].append(metrics)
                        entry["modes"][name] = {"top": ranked[:k], **{m: round(v, 4) for m, v in metrics.items()}}
                    per_query.append(entry)

                answers = await _evaluate_answers(db, data.get("answers", []), doc_ids, key_of, k, transport, run_by_id)
            finally:
                await db.rollback()  # the evaluation corpus never persists

        metrics = {"k": k, "retrieval": {name: _mean(rows) for name, rows in per_mode.items()}, "answers": answers}
        async with sm() as db:
            await db.execute(update(RagEvaluation).where(RagEvaluation.id == eval_id).values(
                status="succeeded", metrics=metrics, per_query=per_query, finished_at=datetime.now(UTC),
                duration_ms=round((time.perf_counter() - started) * 1000)))
            await db.commit()
        return eval_id
    except Exception as exc:
        async with sm() as db:
            await db.execute(update(RagEvaluation).where(RagEvaluation.id == eval_id).values(
                status="failed", error_message=f"{type(exc).__name__}: {exc}"[:500], finished_at=datetime.now(UTC),
                duration_ms=round((time.perf_counter() - started) * 1000)))
            await db.commit()
        raise


async def _evaluate_answers(db, items: list[dict], doc_ids: list[UUID], key_of: dict, k: int, transport,
                            run_by_id: UUID | None) -> dict:
    if not items:
        return {"status": "not_run", "reason": "no answer questions in the dataset"}
    if not any(p["default"] and p["ready"] for p in llm.provider_status()):
        return {"status": "not_run", "reason": "development mode: no language model is connected"}
    rows = []
    for item in items:
        result = await retrieve(db, EVALUATOR, item["q"], k=k, collections=["knowledge"], restrict_documents=doc_ids,
                                usage_user_id=run_by_id)
        out = await answer_question(item["q"], result.hits, user_id=run_by_id, transport=transport)
        cited = {key_of[UUID(c["documentId"])] for c in out.get("citations", [])}
        relevant = set(item.get("relevant", []))
        rows.append({
            "question": item["q"], "status": out["status"],
            "groundedOk": out["status"] in ("answered", "not_found"),
            "citationPrecision": (len(cited & relevant) / len(cited)) if cited else None,
            "correctNotFound": (out["status"] == "not_found") if item.get("expectNotFound") else None,
        })
    precisions = [r["citationPrecision"] for r in rows if r["citationPrecision"] is not None]
    not_found = [r["correctNotFound"] for r in rows if r["correctNotFound"] is not None]
    return {
        "status": "run",
        "groundedRate": round(sum(r["groundedOk"] for r in rows) / len(rows), 4),
        "citationPrecision": round(sum(precisions) / len(precisions), 4) if precisions else None,
        "notFoundAccuracy": round(sum(not_found) / len(not_found), 4) if not_found else None,
        "items": rows,
    }

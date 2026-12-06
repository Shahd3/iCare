"""Step 3b/4 of the RAG pipeline: find the chunks that best match a question.

Try it from the api/ folder (after `python -m rag.embeddings`):
    python -m rag.search "can I take metformin with food?"
    python -m rag.search "what should I avoid while on warfarin?" -k 3

This is the "R" in RAG, with no LLM involved yet. Always debug retrieval on
its own first: if the right chunk doesn't come back here, no prompt can fix
the answer later.

A search runs in three stages:
    1. Filter    which drugs does the question name? Only their chunks compete.
    2. Rank twice
                 * by meaning: embeddings + cosine similarity ("dense" search)
                 * by words:   BM25 keyword scoring ("sparse" search)
    3. Fuse      merge the two rankings with Reciprocal Rank Fusion.

Why two rankings? They fail differently. Embeddings understand that "after a
meal" is close to "with food", but blur exact terms. BM25 knows nothing about
meaning, but rewards a chunk that literally contains "grapefruit" or "salt
substitutes". Hybrid search keeps what each is good at.
"""

from __future__ import annotations

import argparse
import re
from dataclasses import dataclass

import numpy as np
from rank_bm25 import BM25Okapi

from rag.chunking import Chunk, load_chunks
from rag.drugs import detect_drugs
from rag.embeddings import EMBEDDINGS_PATH, embed

RRF_K = 60       # standard constant from the RRF paper; dampens the weight of top ranks
FUSION_POOL = 50  # how deep into each ranking the fusion looks


@dataclass
class SearchResult:
    chunk: Chunk
    score: float  # cosine similarity: 1 = same meaning, ~0 = unrelated


def tokenize(text: str) -> list[str]:
    """Lower-case words and numbers: the "terms" BM25 counts."""
    return re.findall(r"[a-z0-9]+", text.lower())


def top_k(query_vector: np.ndarray, matrix: np.ndarray, k: int) -> list[tuple[int, float]]:
    """Indices and scores of the k rows of `matrix` most similar to the query.

    Both sides are normalized (length 1), so `matrix @ query_vector` gives the
    cosine similarity of the question with every chunk at once: ~2,000 dot
    products in one fast NumPy operation. This brute-force search is exact and
    fine up to ~100k chunks; beyond that, vector databases (FAISS, Chroma,
    pgvector) use approximate indexes to avoid comparing against every row.
    """
    scores = matrix @ query_vector
    k = min(k, len(scores))
    best = np.argsort(-scores)[:k]
    return [(int(i), float(scores[i])) for i in best]


def reciprocal_rank_fusion(rankings: list[list[int]], k: int = RRF_K) -> list[int]:
    """Merges several rankings (lists of ids, best first) into one.

    Each list gives an item 1 / (k + rank) points; items are sorted by total.
    It uses only *positions*, never raw scores, which is the point: a cosine of
    0.6 and a BM25 score of 14.2 are on different scales and can't be added,
    but "2nd in one list, 5th in the other" can be compared fairly. An item
    ranked well by both lists beats one ranked first by only one of them.
    """
    points: dict[int, float] = {}
    for ranking in rankings:
        for rank, item in enumerate(ranking, start=1):
            points[item] = points.get(item, 0.0) + 1.0 / (k + rank)
    return sorted(points, key=points.get, reverse=True)


class Retriever:
    """Holds the chunks, their vectors and a keyword index in memory."""

    def __init__(self) -> None:
        self.chunks = load_chunks()
        if not EMBEDDINGS_PATH.exists():
            raise FileNotFoundError(f"{EMBEDDINGS_PATH} not found: run `python -m rag.embeddings` first")
        self.matrix = np.load(EMBEDDINGS_PATH)
        if len(self.matrix) != len(self.chunks):
            raise RuntimeError(
                f"{len(self.chunks)} chunks but {len(self.matrix)} vectors: the index is stale, "
                "re-run `python -m rag.embeddings`"
            )
        self.chunk_drugs = np.array([c.drug for c in self.chunks])
        # BM25 indexes the same text we embed, so both rankings see the same thing.
        self.bm25 = BM25Okapi([tokenize(c.with_context()) for c in self.chunks])

    def search(
        self,
        question: str,
        k: int = 5,
        filter_by_drug: bool = True,
        hybrid: bool = True,
    ) -> list[SearchResult]:
        """The k chunks most relevant to the question.

        filter_by_drug: when the question names drugs we know, search only
                        their chunks. With no drug named, everything is searched.
        hybrid:         combine embedding and BM25 rankings (else embeddings only).
        """
        # 1. Filter: which rows compete? (metadata filtering)
        candidates = np.arange(len(self.chunks))
        drugs = detect_drugs(question) if filter_by_drug else []
        if drugs:
            candidates = np.flatnonzero(np.isin(self.chunk_drugs, drugs))

        # 2a. Rank by meaning. Positions are inside `candidates`, mapped back below.
        cosine = self.matrix[candidates] @ embed([question])[0]
        dense = list(np.argsort(-cosine))

        if hybrid:
            # 2b. Rank by words.
            keyword = self.bm25.get_scores(tokenize(question))[candidates]
            sparse = list(np.argsort(-keyword))
            # 3. Fuse.
            order = reciprocal_rank_fusion([dense[:FUSION_POOL], sparse[:FUSION_POOL]])
        else:
            order = dense

        return [SearchResult(self.chunks[candidates[i]], float(cosine[i])) for i in order[:k]]


def main() -> None:
    parser = argparse.ArgumentParser(description="Search the medication knowledge base.")
    parser.add_argument("question")
    parser.add_argument("-k", type=int, default=5, help="number of results")
    args = parser.parse_args()

    for rank, r in enumerate(Retriever().search(args.question, args.k), 1):
        print(f"{rank}. [{r.score:.3f}] {r.chunk.id}")
        print(f"   {r.chunk.text[:220]}...\n")


if __name__ == "__main__":
    main()

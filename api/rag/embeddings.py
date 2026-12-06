"""Step 3a of the RAG pipeline: turn every chunk into a vector (an embedding).

Run from the api/ folder (after `python -m rag.chunking`):
    python -m rag.embeddings

What is an embedding?
    A list of numbers (here 384 of them) that represents what a text *means*.
    The model was trained so that texts with similar meaning get vectors
    pointing in similar directions:

        "Take with meals"               -> [0.12, -0.03, 0.40, ...]
        "Administer after eating"       -> [0.11, -0.01, 0.38, ...]   close
        "Store at room temperature"     -> [-0.30, 0.22, 0.05, ...]   far

    So searching becomes geometry: embed the question, then find the chunk
    vectors pointing the most in the same direction (cosine similarity).

Why this model (all-MiniLM-L6-v2)?
    Small (~90 MB), fast on a laptop CPU, free, runs locally (no data leaves
    the machine), and a standard baseline for learning. Its limit: it reads
    at most 256 tokens per text, so longer text is silently cut off. The
    build step below counts how often that happens to our chunks.
"""

from __future__ import annotations

import hashlib
import time
from functools import lru_cache

import numpy as np

from rag.chunking import DATA_DIR, load_chunks

MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
EMBEDDINGS_PATH = DATA_DIR / "embeddings.npy"
CACHE_PATH = DATA_DIR / "embedding_cache.npz"  # text hash -> vector, so rebuilds only embed what changed


@lru_cache(maxsize=1)
def load_model():
    """Loads the embedding model once (downloaded on first use, then cached)."""
    from sentence_transformers import SentenceTransformer  # slow import; only when needed

    return SentenceTransformer(MODEL_NAME)


def embed(texts: list[str], show_progress: bool = False) -> np.ndarray:
    """Embeds texts into a (len(texts), 384) float32 matrix.

    normalize_embeddings=True scales every vector to length 1. Then the
    cosine similarity of two vectors is just their dot product, which makes
    searching a single matrix multiplication.
    """
    return load_model().encode(
        texts,
        batch_size=64,
        normalize_embeddings=True,
        convert_to_numpy=True,
        show_progress_bar=show_progress,
    ).astype(np.float32)


def count_truncated(texts: list[str]) -> int:
    """How many texts are longer than the model can read (they get cut off)."""
    model = load_model()
    limit = model.max_seq_length
    return sum(len(model.tokenizer(t)["input_ids"]) > limit for t in texts)


def _key(text: str) -> str:
    return hashlib.sha1(f"{MODEL_NAME}\n{text}".encode("utf-8")).hexdigest()


def _load_cache() -> dict[str, np.ndarray]:
    if not CACHE_PATH.exists():
        return {}
    with np.load(CACHE_PATH) as data:
        return dict(zip(data["keys"], data["vectors"]))


def _embed_with_cache(texts: list[str]) -> tuple[np.ndarray, int]:
    """Embeds only texts not seen before; returns (vectors, number newly embedded).

    The cache key is a hash of the model name + the exact text, so a changed
    chunk (or a different model) is never served a stale vector.
    """
    cache = _load_cache()
    keys = [_key(t) for t in texts]
    todo = sorted({i for i, k in enumerate(keys) if k not in cache})
    if todo:
        for i, vector in zip(todo, embed([texts[i] for i in todo], show_progress=True)):
            cache[keys[i]] = vector
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        np.savez(CACHE_PATH, keys=np.array(list(cache)), vectors=np.stack(list(cache.values())))
    return np.stack([cache[k] for k in keys]).astype(np.float32), len(todo)


def build_index() -> None:
    chunks = load_chunks()
    # Embed the text *with* its "Drug (Brand), Section:" header: see Chunk.with_context()
    texts = [c.with_context() for c in chunks]

    started = time.perf_counter()
    vectors, new = _embed_with_cache(texts)
    seconds = time.perf_counter() - started
    print(f"embedded {new} new chunks, reused {len(texts) - new} from the cache")

    # Row i of the matrix belongs to line i of chunks.jsonl. Nothing else
    # links them, so the two files must always be rebuilt together.
    np.save(EMBEDDINGS_PATH, vectors)

    truncated = count_truncated(texts)
    print(f"\n{len(chunks)} chunks -> {vectors.shape} matrix in {seconds:.1f}s -> {EMBEDDINGS_PATH}")
    print(f"{truncated} chunks ({truncated / len(chunks):.0%}) are longer than "
          f"{load_model().max_seq_length} tokens; their ends are not searchable")


if __name__ == "__main__":
    build_index()

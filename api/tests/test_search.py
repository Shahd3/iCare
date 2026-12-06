"""Checks for the ranking math in rag/search.py (no model download needed)."""

import numpy as np

from rag.search import top_k


def _unit(v):
    v = np.asarray(v, dtype=np.float32)
    return v / np.linalg.norm(v)


MATRIX = np.stack([
    _unit([1, 0, 0]),    # 0: same direction as the query
    _unit([0, 1, 0]),    # 1: unrelated (90 degrees away)
    _unit([1, 1, 0]),    # 2: halfway
    _unit([-1, 0, 0]),   # 3: opposite
])


def test_top_k_ranks_by_cosine_similarity():
    results = top_k(_unit([1, 0, 0]), MATRIX, k=4)
    assert [i for i, _ in results] == [0, 2, 1, 3]


def test_top_k_scores_are_cosines():
    scores = dict(top_k(_unit([1, 0, 0]), MATRIX, k=4))
    assert np.isclose(scores[0], 1.0)
    assert np.isclose(scores[2], np.cos(np.pi / 4))  # 45 degrees -> ~0.707
    assert np.isclose(scores[1], 0.0)
    assert np.isclose(scores[3], -1.0)


def test_top_k_with_k_larger_than_matrix():
    assert len(top_k(_unit([1, 0, 0]), MATRIX, k=50)) == 4


# --- hybrid search helpers ---------------------------------------------------

from rag.search import reciprocal_rank_fusion, tokenize


def test_rrf_rewards_agreement_between_rankings():
    # "b" is 2nd in both lists; "a" is 1st in one list but 10th in the other.
    # 2/(60+2) = 0.0323 beats 1/(60+1) + 1/(60+10) = 0.0307.
    # (With only 3 items, 1st+3rd would narrowly beat 2nd+2nd: RRF is flat near the top.)
    others = [str(i) for i in range(7)]
    fused = reciprocal_rank_fusion([["a", "b", *others, "c"], ["c", "b", *others, "a"]])
    assert fused[0] == "b"


def test_rrf_keeps_items_found_by_only_one_ranking():
    assert set(reciprocal_rank_fusion([["a"], ["b"]])) == {"a", "b"}


def test_tokenize():
    assert tokenize("Take 500 mg, with MEALS.") == ["take", "500", "mg", "with", "meals"]

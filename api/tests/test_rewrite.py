"""Checks for rag/rewrite.py (query rewriting), with the fake Groq from conftest.py."""

import rag.rewrite as rw
from tests.conftest import FakeGroqResponse

HISTORY = [
    {"role": "user", "content": "What is Glucophage for?"},
    {"role": "assistant", "content": "It lowers blood sugar in type 2 diabetes."},
]


def test_rewrite_only_when_it_can_help():
    assert not rw.needs_rewrite("Can I take metformin at night?", None)  # standalone English
    assert rw.needs_rewrite("Can I take it at night?", HISTORY)  # follow-up
    assert rw.needs_rewrite("هل آخذ الميتفورمين مع الطعام؟", None)  # Arabic


def test_history_is_trimmed_and_labelled():
    long = [{"role": "user", "content": f"q{i} " + "x" * 1000} for i in range(10)]
    lines = rw.format_history(long).splitlines()
    assert len(lines) == rw.MAX_HISTORY_MESSAGES and lines[0].startswith("User: q4 ")
    assert all(len(line) <= len("User: ") + rw.MAX_MESSAGE_CHARS for line in lines)
    assert rw.format_history(HISTORY).splitlines()[1].startswith("Assistant: It lowers")


def test_standalone_english_question_makes_no_llm_call(groq):
    assert rw.search_query_for("Can I take metformin at night?") == "Can I take metformin at night?"
    assert groq["calls"] == []


def test_follow_up_is_rewritten_on_the_small_model_with_the_history(groq):
    groq["rewrites"] = ["Can I take metformin (Glucophage) at night?"]
    assert rw.search_query_for("Can I take it at night?", HISTORY) == "Can I take metformin (Glucophage) at night?"
    model, schema_name, messages = groq["calls"][0]
    assert model == "tiny" and schema_name == "standalone_question"
    assert "User: What is Glucophage for?" in messages[1]["content"]
    assert messages[1]["content"].endswith("Latest message: Can I take it at night?")


def test_a_failed_rewrite_searches_with_the_original_question(groq):
    groq["rewrites"] = [FakeGroqResponse(401)]
    assert rw.search_query_for("Can I take it at night?", HISTORY) == "Can I take it at night?"


def test_an_empty_rewrite_keeps_the_question(groq):
    groq["rewrites"] = ["   "]
    assert rw.rewrite_question("Can I take it at night?", HISTORY) == "Can I take it at night?"

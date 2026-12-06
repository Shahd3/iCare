"""Checks for rag/generate.py, with a fake retriever and a fake Groq (no key or network)."""

import dataclasses
import json

import pytest

import rag.generate as gen
from rag.chunking import Chunk
from rag.search import SearchResult


def _result(drug="metformin", section="Dosage and administration", text="Take with meals.", score=0.7):
    chunk = Chunk(f"{drug}/x/0", drug, ["Glucophage"], "dosage_and_administration", section, text)
    return SearchResult(chunk, score)


class FakeRetriever:
    def __init__(self, results):
        self.results = results

    def search(self, question, k=5):
        return self.results[:k]


class FakeResponse:
    def __init__(self, status=200, reply=None, headers=None):
        self.status_code = status
        self.ok = status < 400
        self.headers = headers or {}
        self.text = ""
        self._reply = reply

    def json(self):
        if not self.ok:
            return {"error": {"message": "nope"}}
        return {"choices": [{"message": {"content": json.dumps(self._reply)}}]}


@pytest.fixture
def groq(monkeypatch):
    """Replaces the HTTP call; tests queue responses and inspect the calls."""
    monkeypatch.setattr(gen, "settings", dataclasses.replace(
        gen.settings, groq_api_key="test-key", groq_model="big", groq_fallback_model="small"))
    monkeypatch.setattr(gen.time, "sleep", lambda s: None)
    state = {"responses": [], "calls": []}

    def fake_post(model, messages):
        state["calls"].append((model, messages))
        return state["responses"].pop(0)

    monkeypatch.setattr(gen, "_post", fake_post)
    return state


# --- prompt ------------------------------------------------------------------

def test_sources_are_numbered_with_drug_and_section():
    text = gen.format_sources([_result(), _result(drug="warfarin", section="Drug interactions")])
    assert text.startswith("[1] Metformin (Glucophage), Dosage and administration\nTake with meals.")
    assert "[2] Warfarin (Glucophage), Drug interactions" in text


def test_messages_hold_rules_then_sources_and_question():
    system, user = gen.build_messages("Can I take it with food?", [_result()])
    assert system["role"] == "system" and "ONLY the numbered sources" in system["content"]
    assert user["role"] == "user"
    assert user["content"].index("[1]") < user["content"].index("Question: Can I take it with food?")


# --- the RAG loop ------------------------------------------------------------

def test_grounded_answer_keeps_only_cited_sources(groq):
    results = [_result(text="Take with meals."), _result(text="Store at room temperature.")]
    groq["responses"] = [FakeResponse(reply={"answerable": True, "answer": " Take it with meals. ", "source_ids": [1]})]

    a = gen.answer("Can I take metformin with food?", FakeRetriever(results))

    assert a.answerable and a.text == "Take it with meals."
    assert [r.chunk.text for r in a.sources] == ["Take with meals."]
    assert a.model == "big" and a.disclaimer == gen.DISCLAIMER


def test_answer_without_valid_citation_is_not_trusted(groq):
    groq["responses"] = [FakeResponse(reply={"answerable": True, "answer": "Yes.", "source_ids": [7]})]
    a = gen.answer("Can I take metformin with food?", FakeRetriever([_result()]))
    assert not a.answerable and a.sources == []


def test_unknown_drug_with_weak_match_skips_the_llm(groq):
    a = gen.answer("Can I take Zorbitex at night?", FakeRetriever([_result(score=0.41)]))
    assert a.text == gen.NOT_FOUND and not a.answerable
    assert groq["calls"] == []  # no tokens spent


def test_rate_limit_retries_then_falls_back_to_second_model(groq):
    ok = FakeResponse(reply={"answerable": True, "answer": "Ok.", "source_ids": [1]})
    groq["responses"] = [FakeResponse(429)] * gen.MAX_ATTEMPTS + [ok]

    a = gen.answer("metformin with food?", FakeRetriever([_result()]))

    assert [m for m, _ in groq["calls"]] == ["big"] * gen.MAX_ATTEMPTS + ["small"]
    assert a.model == "small"


def test_api_error_raises(groq):
    groq["responses"] = [FakeResponse(401)]
    with pytest.raises(gen.LLMError, match="401"):
        gen.answer("metformin with food?", FakeRetriever([_result()]))


def test_missing_key_is_a_clear_error(monkeypatch):
    monkeypatch.setattr(gen, "settings", dataclasses.replace(gen.settings, groq_api_key=""))
    with pytest.raises(gen.LLMError, match="GROQ_API_KEY"):
        gen.call_llm([])


def test_not_found_reply_matches_the_question_language(groq):
    a = gen.answer("هل يمكنني تناول زوربيتكس في الليل؟", FakeRetriever([_result(score=0.3)]))
    assert a.text == gen.NOT_FOUND_AR

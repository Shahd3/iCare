"""Checks for rag/llm.py, the Groq client (with the fake Groq from conftest.py)."""

import dataclasses

import pytest

import rag.llm as llm
from tests.conftest import FakeGroqResponse

SCHEMA = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"]}


def test_returns_the_parsed_reply_and_the_model(groq):
    groq["answers"] = [FakeGroqResponse(reply={"ok": True})]
    assert llm.call_llm([], "test", SCHEMA) == ({"ok": True}, "big")


def test_rate_limit_retries_then_falls_back_to_the_next_model(groq):
    groq["answers"] = [FakeGroqResponse(429)] * llm.MAX_ATTEMPTS + [FakeGroqResponse(reply={"ok": True})]
    _, model = llm.call_llm([], "test", SCHEMA)
    assert [m for m, _, _ in groq["calls"]] == ["big"] * llm.MAX_ATTEMPTS + ["small"]
    assert model == "small"


def test_every_model_rate_limited_is_an_error(groq):
    groq["answers"] = [FakeGroqResponse(429)] * (2 * llm.MAX_ATTEMPTS)
    with pytest.raises(llm.LLMError, match="rate-limited"):
        llm.call_llm([], "test", SCHEMA)


def test_models_can_be_chosen_and_repeats_are_skipped(groq):
    groq["answers"] = [FakeGroqResponse(429)] * llm.MAX_ATTEMPTS + [FakeGroqResponse(reply={"ok": True})]
    llm.call_llm([], "test", SCHEMA, models=["tiny", "tiny", "", "big"])
    assert [m for m, _, _ in groq["calls"]] == ["tiny"] * llm.MAX_ATTEMPTS + ["big"]


def test_api_error_raises(groq):
    groq["answers"] = [FakeGroqResponse(401)]
    with pytest.raises(llm.LLMError, match="401"):
        llm.call_llm([], "test", SCHEMA)


def test_missing_key_is_a_clear_error(monkeypatch):
    monkeypatch.setattr(llm, "settings", dataclasses.replace(llm.settings, groq_api_key=""))
    with pytest.raises(llm.LLMError, match="GROQ_API_KEY"):
        llm.call_llm([], "test", SCHEMA)

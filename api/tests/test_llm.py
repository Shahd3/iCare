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


def test_reply_that_breaks_the_schema_is_retried(groq):
    bad = FakeGroqResponse(400, code="json_validate_failed")
    groq["answers"] = [bad, FakeGroqResponse(reply={"ok": True})]
    assert llm.call_llm([], "test", SCHEMA) == ({"ok": True}, "big")


def test_reasoning_can_be_turned_off(groq, monkeypatch):
    seen = []
    monkeypatch.setattr(llm, "_post", lambda *args: seen.append(args[-1]) or FakeGroqResponse(reply={"ok": True}))
    llm.call_llm([], "test", SCHEMA, reasoning_effort="none")
    assert seen == ["none"]


def test_api_error_raises(groq):
    groq["answers"] = [FakeGroqResponse(401)]
    with pytest.raises(llm.LLMError, match="401"):
        llm.call_llm([], "test", SCHEMA)


def test_missing_key_is_a_clear_error(monkeypatch):
    monkeypatch.setattr(llm, "settings", dataclasses.replace(llm.settings, groq_api_key=""))
    with pytest.raises(llm.LLMError, match="GROQ_API_KEY"):
        llm.call_llm([], "test", SCHEMA)


def test_model_that_keeps_breaking_the_schema_hands_over_to_the_next(groq):
    bad = FakeGroqResponse(400, code="json_validate_failed")
    groq["answers"] = [bad] * llm.MAX_ATTEMPTS + [FakeGroqResponse(reply={"ok": True})]
    assert llm.call_llm([], "test", SCHEMA) == ({"ok": True}, "small")


def test_last_model_breaking_the_schema_is_an_error(groq):
    groq["answers"] = [FakeGroqResponse(400, code="json_validate_failed")] * llm.MAX_ATTEMPTS
    with pytest.raises(llm.LLMError, match="400"):
        llm.call_llm([], "test", SCHEMA, models=["big"])


def test_thinking_off_becomes_low_for_gpt_oss(monkeypatch):
    sent = {}
    monkeypatch.setattr(llm.requests, "post", lambda url, json, **kw: sent.update(json))
    llm._post("openai/gpt-oss-20b", [], "test", SCHEMA, 100, reasoning_effort="none")
    assert sent["reasoning_effort"] == "low" and sent["include_reasoning"] is False
    llm._post("qwen/qwen3.8-27b", [], "test", SCHEMA, 100, reasoning_effort="none")
    assert sent["reasoning_effort"] == "none"

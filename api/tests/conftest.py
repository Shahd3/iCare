import pytest
from fastapi.testclient import TestClient

from server import create_app


@pytest.fixture
def client():
    return TestClient(create_app())


class FakeResponse:
    """Stands in for requests.Response."""

    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.ok = status_code < 400

    def json(self):
        return self._payload

    def raise_for_status(self):
        import requests

        if not self.ok:
            raise requests.HTTPError(f"{self.status_code}")


# --- a fake Groq, for the RAG tests (no key, no network) ----------------------

class FakeGroqResponse:
    """A Groq chat-completions reply whose message content is `reply` as JSON."""

    def __init__(self, status=200, reply=None, headers=None, code=None):
        self.status_code = status
        self.ok = status < 400
        self.headers = headers or {}
        self.text = ""
        self._reply = reply
        self._code = code

    def json(self):
        import json

        if not self.ok:
            return {"error": {"message": "nope", "code": self._code}}
        return {"choices": [{"message": {"content": json.dumps(self._reply)}}]}


@pytest.fixture
def groq(monkeypatch):
    """Replaces the HTTP call in rag/llm.py.

    Tests queue replies: state["answers"] for answer calls (FakeGroqResponse),
    state["rewrites"] for rewrite calls (a string, or a FakeGroqResponse for an
    error). With no rewrite queued, the rewriter returns the message unchanged.
    Every call is recorded in state["calls"] as (model, schema_name, messages).
    """
    import dataclasses

    import rag.llm as llm
    import rag.rewrite as rewrite

    fake_settings = dataclasses.replace(
        llm.settings, groq_api_key="test-key", groq_model="big",
        groq_fallback_model="small", groq_rewrite_model="tiny")
    monkeypatch.setattr(llm, "settings", fake_settings)
    monkeypatch.setattr(rewrite, "settings", fake_settings)
    monkeypatch.setattr(llm.time, "sleep", lambda s: None)
    state = {"answers": [], "rewrites": [], "calls": []}

    def fake_post(model, messages, schema_name, schema, max_tokens, reasoning_effort="low"):
        state["calls"].append((model, schema_name, messages))
        if schema_name == "standalone_question":
            if not state["rewrites"]:
                latest = messages[-1]["content"].rsplit("Latest message: ", 1)[-1]
                return FakeGroqResponse(reply={"standalone_question": latest})
            queued = state["rewrites"].pop(0)
            if isinstance(queued, FakeGroqResponse):
                return queued
            return FakeGroqResponse(reply={"standalone_question": queued})
        return state["answers"].pop(0)

    monkeypatch.setattr(llm, "_post", fake_post)
    return state

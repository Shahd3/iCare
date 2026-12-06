"""Checks for POST /chat, with the RAG pipeline replaced by fakes."""

import pytest

import routers.rag_routes as routes
from rag.chunking import Chunk
from rag.generate import DISCLAIMER, Answer, LLMError
from rag.search import SearchResult


@pytest.fixture
def fake_pipeline(monkeypatch):
    calls = []
    monkeypatch.setattr(routes, "get_retriever", lambda: "retriever")

    def fake_answer(question, retriever):
        calls.append(question)
        chunk = Chunk("metformin/dosage_and_administration/0", "metformin", ["Glucophage"],
                      "dosage_and_administration", "Dosage and administration", "Take with meals.")
        return Answer("Take it with meals.", True, [SearchResult(chunk, 0.7)], "openai/gpt-oss-120b")

    monkeypatch.setattr(routes, "answer", fake_answer)
    return calls


def test_chat_returns_answer_sources_and_disclaimer(client, fake_pipeline):
    body = client.post("/chat", json={"question": "  Can I take Glucophage with food?  "}).json()
    assert fake_pipeline == ["Can I take Glucophage with food?"]  # trimmed
    assert body["answer"] == "Take it with meals." and body["answerable"] is True
    assert body["sources"] == [{
        "id": "metformin/dosage_and_administration/0", "drug": "metformin", "brand_names": ["Glucophage"],
        "section": "Dosage and administration", "text": "Take with meals.",
    }]
    assert body["disclaimer"] == DISCLAIMER


@pytest.mark.parametrize("question", ["", "   ", "x" * (routes.MAX_QUESTION_CHARS + 1)])
def test_chat_rejects_empty_or_huge_questions(client, fake_pipeline, question):
    assert client.post("/chat", json={"question": question}).status_code == 422
    assert fake_pipeline == []


def test_chat_reports_a_busy_model_as_503(client, monkeypatch):
    monkeypatch.setattr(routes, "get_retriever", lambda: "retriever")

    def busy(question, retriever):
        raise LLMError("All models are rate-limited")

    monkeypatch.setattr(routes, "answer", busy)
    r = client.post("/chat", json={"question": "metformin?"})
    assert r.status_code == 503 and "try again" in r.json()["detail"]


def test_chat_reports_a_missing_index_as_503(client, monkeypatch):
    def missing():
        raise FileNotFoundError("chunks.jsonl not found")

    monkeypatch.setattr(routes, "get_retriever", missing)
    r = client.post("/chat", json={"question": "metformin?"})
    assert r.status_code == 503 and "isn't set up" in r.json()["detail"]


def test_sources_from_the_same_section_are_shown_once():
    def res(i, section="dosage_and_administration", title="Dosage and administration"):
        return SearchResult(Chunk(f"metformin/{section}/{i}", "metformin", [], section, title, f"part {i}"), 0.7)

    merged = routes.merge_sources([res(0), res(3, "warnings", "Warnings"), res(1)])
    assert [(s.section, s.text) for s in merged] == [
        ("Dosage and administration", "part 0\n\n…\n\npart 1"),
        ("Warnings", "part 3"),
    ]

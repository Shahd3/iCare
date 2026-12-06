"""POST /chat: the medication assistant behind the "Ask iCare" screen.

A thin HTTP layer over rag.generate.answer(): it validates the question,
keeps one Retriever (embedding model + index) in memory for every request,
and turns pipeline failures into messages the app can show.
"""

from __future__ import annotations

import logging
import threading
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from rag.generate import LLMError, answer
from rag.search import Retriever

log = logging.getLogger(__name__)
router = APIRouter()

MAX_QUESTION_CHARS = 500
# Earlier messages the app may send. Answers are longer than questions; the
# rewriter only reads the last few (rag/rewrite.py), this just caps the request.
MAX_HISTORY_TURNS = 20
MAX_HISTORY_CHARS = 4000

_retriever: Retriever | None = None
_lock = threading.Lock()


def get_retriever() -> Retriever:
    """Loads the index and embedding model once (~10 s), then reuses them.

    The lock makes simultaneous first requests wait for one load instead of
    each loading its own copy.
    """
    global _retriever
    if _retriever is None:
        with _lock:
            if _retriever is None:
                retriever = Retriever()
                retriever.search("warm up")  # loads the embedding model too
                _retriever = retriever
    return _retriever


class Turn(BaseModel):
    """One earlier chat message. Only user and assistant turns: a client can't
    slip in a "system" message with instructions of its own."""

    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=MAX_HISTORY_CHARS)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=MAX_QUESTION_CHARS)
    # Earlier messages, oldest first, so follow-ups like "can I take it at
    # night?" work. The server keeps no chat state: the app sends it each time.
    history: list[Turn] = Field(default_factory=list, max_length=MAX_HISTORY_TURNS)


class Source(BaseModel):
    id: str
    drug: str
    brand_names: list[str]
    section: str
    text: str


class ChatResponse(BaseModel):
    answer: str
    answerable: bool
    sources: list[Source]
    disclaimer: str
    model: str | None
    search_query: str | None  # what was searched: the rewritten question, for debugging
    emergency: str | None = None  # fixed emergency notice; the app shows it above the answer


@router.post("/chat", response_model=ChatResponse)
def chat(req: ChatRequest):
    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail="Please type a question.")

    try:
        retriever = get_retriever()
    except (FileNotFoundError, RuntimeError) as e:
        log.error("medication library not ready: %s", e)
        raise HTTPException(
            status_code=503,
            detail="The medication library isn't set up on the server yet.",
        ) from None

    try:
        history = [t.model_dump() for t in req.history]
        result = answer(question, retriever, history)
    except LLMError as e:
        log.warning("LLM unavailable: %s", e)
        raise HTTPException(
            status_code=503,
            detail="iCare's assistant is busy right now. Please try again in a minute.",
        ) from None

    return ChatResponse(
        answer=result.text,
        answerable=result.answerable,
        sources=merge_sources(result.sources),
        disclaimer=result.disclaimer,
        model=result.model,
        search_query=result.search_query,
        emergency=result.emergency,
    )


def merge_sources(results) -> list[Source]:
    """One entry per drug + label section, in citation order.

    An answer can cite two chunks of the same section (e.g. both halves of
    "Patient information"); the user should see that section once, with the
    cited text from both.
    """
    merged: dict[tuple[str, str], Source] = {}
    for r in results:
        c = r.chunk
        key = (c.drug, c.section)
        if key in merged:
            merged[key].text += "\n\n…\n\n" + c.text
        else:
            merged[key] = Source(id=c.id, drug=c.drug, brand_names=c.brand_names, section=c.section_title, text=c.text)
    return list(merged.values())

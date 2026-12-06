"""Checks for rag/generate.py, with a fake retriever and the fake Groq from conftest.py."""

import rag.generate as gen
from rag.chunking import Chunk
from rag.search import SearchResult
from tests.conftest import FakeGroqResponse

HISTORY = [
    {"role": "user", "content": "What is Glucophage for?"},
    {"role": "assistant", "content": "It lowers blood sugar in type 2 diabetes."},
]


def _result(drug="metformin", section="Dosage and administration",
            text="Take with meals. Starting dose: 500 mg twice a day.", score=0.7):
    chunk = Chunk(f"{drug}/x/0", drug, ["Glucophage"], "dosage_and_administration", section, text)
    return SearchResult(chunk, score)


def _reply(answer="Take it with meals.", evidence=((1, "Take with meals."),), answerable=True):
    """A model reply quoting `evidence` as (source number, quote) pairs."""
    quotes = [{"source_id": i, "quote": q} for i, q in evidence]
    return FakeGroqResponse(reply={"answerable": answerable, "evidence": quotes, "answer": answer})


class FakeRetriever:
    def __init__(self, results):
        self.results = results
        self.queries = []

    def search(self, question, k=5):
        self.queries.append(question)
        return self.results[:k]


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
    assert "In context" not in user["content"]


def test_messages_explain_a_rewritten_follow_up():
    _, user = gen.build_messages("And at night?", [_result()], "Can I take metformin at night?")
    assert "Question: And at night?\n(In context, this means: Can I take metformin at night?)" in user["content"]


# --- the RAG loop ------------------------------------------------------------

def test_grounded_answer_keeps_only_cited_sources(groq):
    results = [_result(text="Take with meals."), _result(text="Store at room temperature.")]
    groq["answers"] = [_reply(answer=" Take it with meals. ")]

    a = gen.answer("Can I take metformin with food?", FakeRetriever(results))

    assert a.answerable and a.text == "Take it with meals."
    assert [r.chunk.text for r in a.sources] == ["Take with meals."]
    assert a.model == "big" and a.disclaimer == gen.DISCLAIMER
    assert [schema for _, schema, _ in groq["calls"]] == ["medication_answer"]  # no rewrite needed


def test_answer_without_valid_citation_is_not_trusted(groq):
    groq["answers"] = [_reply(answer="Yes.", evidence=[(7, "Take with meals.")])]
    a = gen.answer("Can I take metformin with food?", FakeRetriever([_result()]))
    assert not a.answerable and a.sources == []


def test_unknown_drug_with_weak_match_skips_the_llm(groq):
    a = gen.answer("Can I take Zorbitex at night?", FakeRetriever([_result(score=0.41)]))
    assert a.text == gen.NOT_FOUND and not a.answerable
    assert groq["calls"] == []  # no tokens spent


def test_not_found_reply_matches_the_question_language(groq):
    a = gen.answer("هل يمكنني تناول زوربيتكس في الليل؟", FakeRetriever([_result(score=0.3)]))
    assert a.text == gen.NOT_FOUND_AR


def test_quote_check_accepts_real_quotes_only():
    source = "Take metformin with meals. Do not crush or chew the extended-release tablets."
    assert gen.quote_is_in("take metformin  with meals.", source)  # case and spacing don't matter
    assert gen.quote_is_in("Take metformin with meals ... do not crush or chew", source)  # parts of it
    assert not gen.quote_is_in("Take metformin with food.", source)  # paraphrase
    assert not gen.quote_is_in("with meals", source)  # too short to prove anything


def test_source_counts_only_when_its_quote_is_in_it(groq):
    results = [_result(text="Take with meals."), _result(text="Store at room temperature.")]
    # The model claims source 2 for a sentence that is only in source 1.
    groq["answers"] = [_reply(evidence=[(2, "Take with meals and water.")])]
    a = gen.answer("Can I take metformin with food?", FakeRetriever(results))
    assert a.sources == [] and not a.answerable


# --- conversation (step 7) ---------------------------------------------------

def test_follow_up_searches_with_the_rewritten_question(groq):
    retriever = FakeRetriever([_result()])
    groq["rewrites"] = ["Can I take metformin at night?"]
    groq["answers"] = [_reply()]

    a = gen.answer("Can I take it at night?", retriever, history=HISTORY)

    assert retriever.queries == ["Can I take metformin at night?"]
    assert a.search_query == "Can I take metformin at night?" and a.answerable
    # The answer step sees the user's words plus what they meant.
    answer_messages = groq["calls"][-1][2]
    assert "Question: Can I take it at night?" in answer_messages[1]["content"]
    assert "Can I take metformin at night?" in answer_messages[1]["content"]


def test_drug_found_by_the_rewrite_passes_the_gate(groq):
    # "it" names no drug and the match is weak, but the rewrite names metformin.
    groq["rewrites"] = ["Can I take metformin at night?"]
    groq["answers"] = [_reply()]
    a = gen.answer("Can I take it at night?", FakeRetriever([_result(score=0.3)]), history=HISTORY)
    assert a.answerable


def test_arabic_question_is_searched_in_english(groq):
    retriever = FakeRetriever([_result()])
    groq["rewrites"] = ["Can I take metformin with food?"]
    groq["answers"] = [_reply(answer="نعم، مع الوجبات.")]

    gen.answer("هل يمكنني تناول الميتفورمين مع الطعام؟", retriever)

    assert retriever.queries == ["Can I take metformin with food?"]

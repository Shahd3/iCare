"""Measures retrieval on follow-up and Arabic questions, with and without rewriting.

Run from the api/ folder (the "rewritten" run calls Groq: one small call per case):
    python -m rag.eval_conversation        # hit rate for both
    python -m rag.eval_conversation -v     # also each rewrite and every miss

eval_retrieval.py scores single English questions. This file scores the
questions step 7 exists for: ones that only make sense with the conversation
before them ("can I take it at night?") and ones in Arabic. Each case is scored
the same way (hit rate @5: a top-5 chunk from the right drug holds the phrase),
searched two ways:

    as typed    the latest message alone, what retrieval saw before step 7
    rewritten   the standalone English question from rag/rewrite.py
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass, field

from rag.eval_retrieval import K, Case
from rag.rewrite import search_query_for
from rag.search import Retriever


def _said(*pairs: str) -> list[dict]:
    """("user text", "assistant text", ...) -> history turns."""
    roles = ["user", "assistant"]
    return [{"role": roles[i % 2], "content": text} for i, text in enumerate(pairs)]


@dataclass(frozen=True)
class ConversationCase(Case):
    history: list[dict] = field(default_factory=list, hash=False)


GLUCOPHAGE = _said("What is Glucophage used for?",
                   "Glucophage (metformin) is used with diet and exercise to lower blood sugar in type 2 diabetes.")
LIPITOR = _said("I just started Lipitor.",
                "Lipitor (atorvastatin) lowers cholesterol. What would you like to know about it?")
ZYRTEC = _said("Is Zyrtec an antihistamine?",
               "Yes, the label describes cetirizine (Zyrtec) as an antihistamine for allergy symptoms.")
METOPROLOL = _said("My doctor gave me metoprolol for blood pressure.",
                   "Metoprolol is a beta-blocker used to treat high blood pressure. What would you like to know?")
TWO_MEDS = _said("I take Lipitor in the evening and Zyrtec in the morning.",
                 "Okay. Ask me about either one and I'll check its label.")
BRUFEN_AR = _said("ما هو البروفين؟",
                  "البروفين (إيبوبروفين) مسكن للألم وخافض للحرارة ومضاد للالتهاب.")

CASES = [
    # Follow-ups: the drug is only named earlier in the conversation.
    ConversationCase("Can I take it with food?", "metformin", "with meals", GLUCOPHAGE),
    ConversationCase("Is it safe if I get pregnant?", "atorvastatin", "pregnan", LIPITOR),
    ConversationCase("Can I drink alcohol while taking it?", "cetirizine", "alcohol", ZYRTEC),
    ConversationCase("What happens if I stop taking it suddenly?", "metoprolol",
                     "abrupt|interrupt or discontinue", METOPROLOL),
    # Only "somnolence" (precautions, adverse reactions): the label says "drowsiness"
    # only under overdose, which doesn't answer the question.
    ConversationCase("Can the second one make me sleepy?", "cetirizine", "somnolence", TWO_MEDS),
    ConversationCase("هل يسبب مشاكل في المعدة؟", "ibuprofen", "stomach|gastrointestinal", BRUFEN_AR),
    # Arabic, no history: retrieval only reads English words.
    ConversationCase("هل يمكنني تناول الميتفورمين مع الطعام؟", "metformin", "with meals"),
    ConversationCase("هل آخذ الثيروكسين على معدة فارغة؟", "levothyroxine", "empty stomach"),
    ConversationCase("هل يمكنني شرب عصير الجريب فروت مع السيمفاستاتين؟", "simvastatin", "grapefruit"),
]


def _is_hit(case: Case, results) -> bool:
    return any(case.answered_by(r.chunk) for r in results)


def evaluate(retriever: Retriever, verbose: bool = False) -> None:
    queries = {
        "as typed": {c: c.question for c in CASES},
        "rewritten": {c: search_query_for(c.question, c.history) for c in CASES},
    }
    for name, query_for in queries.items():
        misses = [c for c in CASES if not _is_hit(c, retriever.search(query_for[c], k=K))]
        hits = len(CASES) - len(misses)
        print(f"{name:10} hit rate @{K}: {hits}/{len(CASES)} = {hits / len(CASES):.0%}")
        if verbose:
            for case in CASES:
                mark = "MISS" if case in misses else "hit "
                shown = query_for[case] if name == "rewritten" else case.question
                print(f"    {mark}  {shown}  (expected {case.drug})")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")  # Arabic on a Windows console
    evaluate(Retriever(), args.verbose)


if __name__ == "__main__":
    main()

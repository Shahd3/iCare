"""Measures how often retrieval finds the chunk that answers a question.

Run from the api/ folder:
    python -m rag.eval_retrieval          # summary per configuration
    python -m rag.eval_retrieval -v       # also list every miss

Why an eval before any fix?
    Looking at a few queries by eye is how we found the problems, but it can't
    tell us whether a fix helped overall or just moved the failure somewhere
    else. A fixed question set with a number at the end can.

How a question is scored ("hit rate @ k"):
    Each case names the drug it is about and a phrase that the answering text
    contains. It is a HIT when any of the top-k chunks is from that drug and
    contains the phrase. Matching on a phrase rather than on chunk ids keeps
    the eval valid when we re-chunk (ids change, the label text doesn't).

    A case whose phrase is nowhere in that drug's chunks is a DATA GAP: no
    search can find it, so it's reported apart instead of counted as a miss.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass

from rag.search import Retriever

K = 5


@dataclass(frozen=True)
class Case:
    question: str
    drug: str    # the label that should answer; "a|b" when either label answers it
    phrase: str  # lower-case text the answering chunk contains; "a|b" = either wording

    @property
    def drugs(self) -> set[str]:
        return set(self.drug.split("|"))

    def answered_by(self, chunk) -> bool:
        text = " ".join(chunk.text.lower().split())
        return chunk.drug in self.drugs and any(p in text for p in self.phrase.split("|"))


CASES = [
    # food and timing: the questions iCare users ask most
    Case("Can I take metformin with food?", "metformin", "with meals"),
    Case("Can I take Glucophage after a meal?", "metformin", "with meals"),
    Case("Should I take atorvastatin at night?", "atorvastatin", "any time of the day"),
    Case("What time of day should I take Crestor?", "rosuvastatin", "any time of day"),
    Case("Should levothyroxine be taken on an empty stomach?", "levothyroxine", "empty stomach"),
    Case("Can I take Synthroid with breakfast?", "levothyroxine", "before breakfast"),
    Case("Should I take omeprazole before or after eating?", "omeprazole", "before meals"),
    Case("Can I take amoxicillin with food?", "amoxicillin", "start of a meal"),
    Case("Should prednisone be taken with food?", "prednisone", "with food"),
    Case("How should I take alendronate?", "alendronate", "upright"),
    Case("How many Panadol can I take in a day?", "acetaminophen", "24 hours"),
    # food, drink and drug interactions
    Case("Can I drink grapefruit juice with simvastatin?", "simvastatin", "grapefruit"),
    Case("Can I take doxycycline with milk?", "doxycycline", "milk"),
    Case("Can I take Cipro with dairy products?", "ciprofloxacin", "dairy"),
    Case("What should I avoid while taking warfarin?", "warfarin", "vitamin k"),
    Case("Can I take ibuprofen and aspirin together?", "ibuprofen", "aspirin"),
    # Both labels warn about this pair: either one is a correct source.
    Case("Can I take Plavix with omeprazole?", "clopidogrel|omeprazole", "clopidogrel"),
    Case("Can I use salt substitutes with lisinopril?", "lisinopril", "salt substitute"),
    Case("Is it OK to drink alcohol on Zyrtec?", "cetirizine", "alcohol"),
    Case("Can I drink alcohol while taking gabapentin?", "gabapentin", "alcohol"),
    Case("Can I drink alcohol on Lexapro?", "escitalopram", "alcohol"),
    Case("Can I drink alcohol with Panadol?", "acetaminophen", "alcohol"),
    # safety
    Case("Is Lipitor safe during pregnancy?", "atorvastatin", "pregnan"),
    # Labels word the same warning differently, so accept each correct wording.
    Case("Can Singulair affect my mood?", "montelukast", "neuropsychiatric|depression"),
    Case("Can I stop taking metoprolol suddenly?", "metoprolol", "abrupt|not interrupt or discontinue"),
    Case("Can Brufen hurt my stomach?", "ibuprofen", "stomach"),
    Case("What if I miss a dose of levothyroxine?", "levothyroxine", "miss"),
]

# Each configuration is a set of keyword arguments for Retriever.search().
# New retrieval features get a row here so their effect shows up as a number.
CONFIGS = {
    "embeddings only": {"filter_by_drug": False, "hybrid": False},
    "embeddings + drug filter": {"filter_by_drug": True, "hybrid": False},
    "hybrid + drug filter": {"filter_by_drug": True, "hybrid": True},
}


def _is_hit(case: Case, results) -> bool:
    return any(case.answered_by(r.chunk) for r in results)


def evaluate(retriever: Retriever, config: dict, verbose: bool = False) -> None:
    answerable = [
        c for c in CASES
        if any(c.answered_by(ch) for ch in retriever.chunks)
    ]
    gaps = [c for c in CASES if c not in answerable]

    hits, misses = 0, []
    for case in answerable:
        results = retriever.search(case.question, k=K, **config)
        if _is_hit(case, results):
            hits += 1
        else:
            misses.append((case, results))

    print(f"  hit rate @{K}: {hits}/{len(answerable)} = {hits / len(answerable):.0%}"
          f"   ({len(gaps)} data gaps)")
    if verbose:
        for case, results in misses:
            got = ", ".join(sorted({r.chunk.drug for r in results}))
            print(f"    MISS  {case.question}  (expected {case.drug}; got {got})")
        for case in gaps:
            print(f"    GAP   {case.question}  (\"{case.phrase}\" is not in the {case.drug} label)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()

    retriever = Retriever()
    for name, config in CONFIGS.items():
        print(name)
        evaluate(retriever, config, args.verbose)


if __name__ == "__main__":
    main()

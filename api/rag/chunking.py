"""Step 2 of the RAG pipeline: split drug labels into small, searchable chunks.

Run from the api/ folder (after `python -m rag.fetch_labels`):
    python -m rag.chunking

Check your work:
    python -m pytest tests/test_chunking.py -v

Why chunk at all?
    A label is ~100k characters. We can't hand all of it to the model for
    every question, and a single embedding of a whole label would blur
    "take with meals" together with 40 other topics. Small, focused chunks
    let retrieval find *the* paragraph that answers the question.

What makes a good chunk?
    1. It is about one thing (one section of one drug).
    2. It makes sense on its own: someone reading only this chunk can tell
       which drug and which topic it is about (that's what metadata is for).
    3. It is small enough for the embedding model. The model we'll use in
       step 3 reads at most ~256 tokens (about 1,000 characters of English);
       anything longer is silently cut off and never searched.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent / "data"
LABELS_DIR = DATA_DIR / "labels"
CHUNKS_PATH = DATA_DIR / "chunks.jsonl"

MIN_CHARS = 20  # shorter sections are headings, not information


@dataclass
class Chunk:
    id: str                 # unique and stable, e.g. "metformin/dosage_and_administration/0"
    drug: str               # the generic name we searched for, e.g. "metformin"
    brand_names: list[str]  # from label["openfda"]["brand_name"], e.g. ["Glucophage"]
    section: str            # the openFDA field, e.g. "dosage_and_administration"
    section_title: str      # human-readable, e.g. "Dosage and administration"
    text: str               # the cleaned text of this piece

    def with_context(self) -> str:
        """The chunk text prefixed with which drug and section it comes from.

        "Take with meals." alone doesn't say which drug it's about, so the
        question "can I take metformin with food?" has nothing to match
        "metformin" against. This is what we will embed in step 3. `text`
        stays clean so we can show it to the user as a source.
        """
        brands = f" ({', '.join(self.brand_names[:2])})" if self.brand_names else ""
        return f"{self.drug.capitalize()}{brands}, {self.section_title}: {self.text}"


# ---------------------------------------------------------------------------
# Provided: text cleaning (boilerplate, but read it: these are the quirks we
# saw in the raw data)
# ---------------------------------------------------------------------------

# "( 2.1 )" or "(5.3, 7)": cross-references to other label sections. They mean
# nothing to a user and only add noise to embeddings.
_CROSS_REF = re.compile(r"\(\s*\d+(?:\.\d+)*(?:\s*,\s*\d+(?:\.\d+)*)*\s*\)")
# "2 DOSAGE & ADMINISTRATION Adult dosage...": a numbered, upper-case heading
# repeated at the start of the section. We already know the section's title.
_LEADING_HEADING = re.compile(r"^\s*(?:\d+(?:\.\d+)*\s+)?(?:(?:[A-Z][A-Z&/-]+|&)\s+)+")


def clean_text(parts: list[str]) -> str:
    """Turns an openFDA section (a list of strings) into one clean string."""
    text = " ".join(p.strip() for p in parts if p and p.strip())
    text = text.replace("�", "•")  # broken bullet characters in the source
    text = _LEADING_HEADING.sub("", text, count=1)
    text = _CROSS_REF.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


# ---------------------------------------------------------------------------
# Decision 1: which sections go into the knowledge base
# ---------------------------------------------------------------------------
#
# openFDA field name -> human-readable title (the title is shown to users as
# the source, and goes into the embedded text). Every other field is ignored.
#
# Left out on purpose:
#   clinical_pharmacology   contains pharmacokinetics almost word for word, plus
#                           mechanism/pharmacodynamics jargon patients don't ask about
#   pharmacokinetics        has an "Effect of food" paragraph, but mostly data tables
#                           that name the drug over and over and crowd out the patient
#                           sections, which give the same advice in plain words.
#                           Measured (rag.eval_retrieval): dropping it took hit rate
#                           @5 from 72% to 76%.
#   clinical_studies, nonclinical_toxicology, animal_pharmacology...
#                           trial statistics and animal data: noise for our questions
#   description, how_supplied, package_label_*, spl_product_data_elements,
#   inactive_ingredient     chemistry, product codes, packaging
#   purpose, questions      a few words ("Pain reliever") / a phone number
#
SECTIONS: dict[str, str] = {
    # What is it, how to take it: answers "at night?", "with food?", "how often?"
    "indications_and_usage": "Uses",
    "dosage_and_administration": "Dosage and administration",
    # Written for patients, in plain language: the best source for our users
    "spl_medguide": "Medication guide",
    "spl_patient_package_insert": "Patient information",
    "information_for_patients": "Patient counseling information",
    "spl_unclassified_section": "Additional information",
    # Safety (prescription labels; older ones use warnings/precautions)
    "boxed_warning": "Boxed warning",
    "contraindications": "Who should not take it",
    "warnings_and_cautions": "Warnings and precautions",
    "warnings": "Warnings",
    "precautions": "Precautions",
    # Safety (OTC "Drug Facts" boxes)
    "do_not_use": "Do not use",
    "ask_doctor": "Ask a doctor before use",
    "ask_doctor_or_pharmacist": "Ask a doctor or pharmacist before use",
    "when_using": "When using this product",
    "stop_use": "Stop use and ask a doctor",
    # "Can I take it with X?"
    "drug_interactions": "Drug interactions",
    # "What side effects...", "what if I take too much?"
    "adverse_reactions": "Side effects",
    "overdosage": "Overdose",
    # Specific people
    "pregnancy": "Pregnancy",
    "nursing_mothers": "Breastfeeding",
    "pregnancy_or_breast_feeding": "Pregnancy and breastfeeding",
    "pediatric_use": "Use in children",
    "geriatric_use": "Use in older adults",
    "storage_and_handling": "Storage",
}


# ---------------------------------------------------------------------------
# Decision 2: split long text into overlapping pieces
# ---------------------------------------------------------------------------

def split_text(text: str, max_chars: int = 1000, overlap: int = 150) -> list[str]:
    """Splits text into pieces of at most `max_chars` characters.

      * Text shorter than `max_chars` comes back as a single piece.
      * A piece ends at the last sentence end (". ") in its window, so
        sentences aren't cut, unless one sentence is longer than max_chars.
      * The next piece starts up to `overlap` characters before the previous
        one ended (at a sentence start if there is one there), so a fact
        sitting on a boundary appears whole in at least one piece.
    """
    text = text.strip()
    if len(text) <= max_chars:
        return [text] if text else []

    pieces: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + max_chars, len(text))

        if end < len(text):
            # Prefer ending at a sentence boundary. `> start + overlap` makes
            # sure the piece is longer than the overlap, so we always advance.
            dot = text.rfind(". ", start, end)
            if dot > start + overlap:
                end = dot + 1  # keep the "."

        piece = text[start:end].strip()
        if piece:
            pieces.append(piece)
        if end >= len(text):
            break

        # Step back `overlap` characters for the next start, then move forward
        # to the beginning of a sentence inside that overlap if there is one.
        next_start = max(end - overlap, start + 1)  # +1: never go backwards or stall
        sentence_start = text.find(". ", next_start, end)
        if sentence_start != -1 and sentence_start + 2 < end:
            next_start = sentence_start + 2
        start = next_start

    return pieces


# ---------------------------------------------------------------------------
# Decision 3: turn one label into chunks, skipping duplicated sections
# ---------------------------------------------------------------------------

def separate_copied_sections(texts: dict[str, str]) -> dict[str, str]:
    """Gives text that appears in two sections to the smaller, more specific one.

    Many OTC "Drug Facts" labels repeat their "Do not use", "Ask a doctor" and
    "Stop use" fields inside `warnings`, and openFDA delivers that text with
    its line breaks and bullets gone. Kept whole, `warnings` became one run-on
    block in which "Do not use with any other drug containing acetaminophen"
    sat right after "liver damage may occur if adult has 3 or more alcoholic
    drinks every day", and the answer model sometimes merged the two into
    "should not use with alcohol" (rag.eval_answers, about 1 run in 4).

    So when a section's whole text is inside a bigger section, we keep the
    small section (its title says exactly what the text is) and cut the text
    out of the big one. When only the start matches (a near copy), the small
    one is dropped as before: indexing the same words twice would only make
    them show up twice in search results.
    """
    texts = dict(texts)
    for field in sorted(texts, key=lambda f: len(texts[f])):  # smallest first
        text = texts[field]
        bigger = [f for f, t in texts.items() if f != field and len(t) > len(text)]
        holders = [f for f in bigger if text in texts[f]]
        if holders:
            for f in holders:
                texts[f] = re.sub(r"\s+", " ", texts[f].replace(text, " ", 1)).strip()
        elif any(text[:200] in texts[f] for f in bigger):
            del texts[field]
    return {f: t for f, t in texts.items() if len(t) >= MIN_CHARS}


def label_to_chunks(drug: str, label: dict) -> list[Chunk]:
    """Builds the chunks for one drug label."""
    brand_names = label.get("openfda", {}).get("brand_name", [])

    # 1. clean every section we want, dropping empty ones and bare headings
    #    such as "Rx only" or "Drug Facts" (they carry no answer, but could
    #    still be retrieved and take a slot from a useful chunk)
    texts = {field: clean_text(label.get(field) or []) for field in SECTIONS}
    texts = {field: t for field, t in texts.items() if len(t) >= MIN_CHARS}

    # 2. text found in two sections stays only in the more specific one
    texts = separate_copied_sections(texts)

    # 3. split, and attach the metadata to every piece
    chunks: list[Chunk] = []
    for field, text in texts.items():
        for i, piece in enumerate(split_text(text)):
            chunks.append(Chunk(
                id=f"{drug}/{field}/{i}",
                drug=drug,
                brand_names=brand_names,
                section=field,
                section_title=SECTIONS[field],
                text=piece,
            ))
    return chunks


def load_chunks(path: Path = CHUNKS_PATH) -> list[Chunk]:
    """Reads the chunks saved by main(), in file order."""
    if not path.exists():
        raise FileNotFoundError(f"{path} not found: run `python -m rag.chunking` first")
    with path.open(encoding="utf-8") as f:
        return [Chunk(**json.loads(line)) for line in f if line.strip()]


# ---------------------------------------------------------------------------
# Run over all labels, save, and print stats to judge the choices above
# ---------------------------------------------------------------------------

def main() -> None:
    chunks: list[Chunk] = []
    for path in sorted(LABELS_DIR.glob("*.json")):
        label = json.loads(path.read_text(encoding="utf-8"))
        chunks.extend(label_to_chunks(path.stem, label))

    with CHUNKS_PATH.open("w", encoding="utf-8") as f:
        for c in chunks:
            f.write(json.dumps(asdict(c), ensure_ascii=False) + "\n")

    sizes = sorted(len(c.text) for c in chunks)
    print(f"{len(chunks)} chunks from {len(list(LABELS_DIR.glob('*.json')))} labels -> {CHUNKS_PATH}")
    print(f"chars per chunk: min {sizes[0]}, median {sizes[len(sizes) // 2]}, max {sizes[-1]}")
    print("\nchunks per section:")
    for section, n in Counter(c.section for c in chunks).most_common():
        print(f"  {section:35} {n}")
    sample = next((c for c in chunks if c.drug == "metformin"), chunks[0])
    print(f"\nsample chunk {sample.id}:\n  {sample.text[:400]}")


if __name__ == "__main__":
    main()

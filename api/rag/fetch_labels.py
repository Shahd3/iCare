"""Step 1 of the RAG pipeline: build the raw knowledge base.

Downloads one official openFDA drug label per medication in SEED_DRUGS and
saves it, unchanged, as api/rag/data/labels/<drug>.json.

Run from the api/ folder:
    python -m rag.fetch_labels

Why save raw JSON instead of cleaning it here?
    Fetching is slow and depends on the network; chunking is something we will
    change many times while experimenting. Keeping the raw data on disk means
    every chunking experiment re-runs in a second, offline, on the same input.
"""

from __future__ import annotations

import json
import logging
import re
import time
from pathlib import Path

import requests

from rag.chunking import SECTIONS
from settings import settings

log = logging.getLogger(__name__)

DATA_DIR = Path(__file__).resolve().parent / "data" / "labels"

# Common medications, chosen to cover the questions iCare users ask:
# food effects (metformin, alendronate, levothyroxine), timing (statins,
# diuretics), interactions (warfarin, clopidogrel), OTC painkillers, antibiotics.
# Generic (international) names, since openFDA indexes US generic names.
SEED_DRUGS = [
    # pain / fever
    "acetaminophen", "ibuprofen", "naproxen", "aspirin",
    # antibiotics
    "amoxicillin", "azithromycin", "ciprofloxacin", "doxycycline",
    # diabetes
    "metformin",
    # cholesterol
    "atorvastatin", "simvastatin", "rosuvastatin",
    # blood pressure / heart
    "lisinopril", "amlodipine", "losartan", "metoprolol",
    "hydrochlorothiazide", "furosemide",
    # blood thinners
    "warfarin", "clopidogrel",
    # stomach
    "omeprazole", "pantoprazole",
    # thyroid / bones
    "levothyroxine", "alendronate",
    # mood / nerves
    "sertraline", "escitalopram", "fluoxetine", "gabapentin",
    # allergy / asthma
    "cetirizine", "loratadine", "montelukast",
    # steroids
    "prednisone",
]

# openFDA has many labels per drug (one per manufacturer). 100 is the API's
# maximum per request; with only 20 we missed every adult acetaminophen label.
CANDIDATES_PER_DRUG = 100

# Words in a brand name that mean "not the plain adult product". Children's
# products have different doses; "cold and flu" products are combinations even
# when openFDA lists acetaminophen as their only generic name.
_UNSUITABLE_BRAND_WORDS = re.compile(
    r"\b(child|children|childrens|infant|infants|junior|kids?|pediatric|baby|"
    r"cold|flu|sinus|cough|night|nighttime|pm|sleep)\b",
    re.IGNORECASE,
)


def _text_size(label: dict) -> int:
    """Total characters across all text sections of a label."""
    return sum(len(" ".join(v)) for v in label.values() if isinstance(v, list) and v and isinstance(v[0], str))


def _is_single_ingredient(label: dict, drug: str) -> bool:
    """True when the product's only active substance is `drug`.

    A search for "metformin" also matches combination products; their labels
    would mix two drugs' instructions, which would confuse retrieval later.

    We first tried spotting combinations in the generic name ("A AND B",
    "A, B", "A-B") and kept finding new spellings ("ACETAMINOPHEN ASPIRIN
    CAFFEINE"). openFDA's structured `substance_name` field lists each active
    substance separately, so it's checked instead: prefer structured data to
    parsing text whenever the source offers it.
    """
    substances = label.get("openfda", {}).get("substance_name", [])
    return len(substances) == 1 and drug in substances[0].lower()


def _is_suitable(label: dict, drug: str) -> bool:
    """Single ingredient, taken by mouth, and the regular adult product."""
    openfda = label.get("openfda", {})
    brands = " ".join(openfda.get("brand_name", []))
    return (
        _is_single_ingredient(label, drug)
        # iCare reminds people about medicines they take themselves: tablets,
        # capsules, liquids. An injection label has different instructions.
        and "ORAL" in openfda.get("route", [])
        and not _UNSUITABLE_BRAND_WORDS.search(brands)
    )


def _indexed_text_size(label: dict) -> int:
    """Characters in the sections the knowledge base actually uses (chunking.SECTIONS)."""
    return sum(len(" ".join(label.get(field) or [])) for field in SECTIONS)


def pick_best_label(results: list[dict], drug: str) -> dict | None:
    """Of all manufacturers' labels, keep the suitable one with the most useful text.

    "Useful" = text in the sections we index. We first ranked by *all* text,
    and for amoxicillin that picked a label padded with tables and trial data
    whose dosage section never says "take at the start of a meal", even though
    46 of 55 amoxicillin labels do. Judge a source by the parts you will use.
    """
    suitable = [r for r in results if _is_suitable(r, drug)]
    return max(suitable, key=_indexed_text_size) if suitable else None


def fetch_label(drug: str) -> dict | None:
    try:
        r = requests.get(
            settings.openfda_url,
            params={"search": f'openfda.generic_name:"{drug}"', "limit": CANDIDATES_PER_DRUG},
            headers={"User-Agent": settings.user_agent},
            timeout=settings.http_timeout_s,
        )
    except requests.RequestException as e:
        log.warning("%s: openFDA unreachable: %s", drug, e)
        return None
    if r.status_code == 404:  # openFDA's way of saying "no matches"
        return None
    r.raise_for_status()
    return pick_best_label(r.json().get("results") or [], drug)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    missing = []
    for drug in SEED_DRUGS:
        label = fetch_label(drug)
        if label is None:
            missing.append(drug)
            log.info("  %-20s NOT FOUND", drug)
            continue
        (DATA_DIR / f"{drug}.json").write_text(json.dumps(label, indent=2), encoding="utf-8")
        brand = ", ".join(label.get("openfda", {}).get("brand_name", [])[:2]) or "-"
        log.info("  %-20s %7d chars  (%s)", drug, _text_size(label), brand)
        time.sleep(0.3)  # openFDA allows ~240 requests/min without an API key; be polite

    log.info("\nSaved %d labels to %s", len(SEED_DRUGS) - len(missing), DATA_DIR)
    if missing:
        log.info("Missing: %s", ", ".join(missing))


if __name__ == "__main__":
    main()

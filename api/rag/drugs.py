"""Finds which medications a question is about, by generic or brand name.

Why not leave this to embeddings?
    An embedding model learns meaning from ordinary text, where "Glucophage"
    is rare. It has no reliable idea that Glucophage *is* metformin, so the
    question lands near random drugs. A plain lookup table is exact, cheap and
    easy to check: the right tool for names.

Once we know the drug, the retriever searches only that drug's chunks
("metadata filtering"), so another drug's label can never answer the question.
"""

from __future__ import annotations

import re
from functools import lru_cache

from rag.fetch_labels import SEED_DRUGS

# Other names -> our generic name. Brands common in the UAE/Gulf come first in
# each group, then US/international ones. Combination products (e.g. Augmentin =
# amoxicillin + clavulanate) are left out on purpose: mapping them to a single
# ingredient would answer about the wrong product.
ALIASES: dict[str, str] = {
    # acetaminophen
    "paracetamol": "acetaminophen", "panadol": "acetaminophen", "adol": "acetaminophen",
    "fevadol": "acetaminophen", "tylenol": "acetaminophen", "calpol": "acetaminophen",
    # ibuprofen
    "brufen": "ibuprofen", "nurofen": "ibuprofen", "advil": "ibuprofen", "motrin": "ibuprofen",
    # naproxen
    "naprosyn": "naproxen", "aleve": "naproxen",
    # aspirin
    "aspocid": "aspirin", "aspirin protect": "aspirin", "bayer aspirin": "aspirin",
    # antibiotics
    "amoxil": "amoxicillin", "zithromax": "azithromycin", "azomax": "azithromycin",
    "cipro": "ciprofloxacin", "ciprobay": "ciprofloxacin", "vibramycin": "doxycycline",
    # diabetes
    "glucophage": "metformin",
    # statins
    "lipitor": "atorvastatin", "zocor": "simvastatin", "crestor": "rosuvastatin",
    # blood pressure / heart
    "zestril": "lisinopril", "prinivil": "lisinopril", "norvasc": "amlodipine",
    "cozaar": "losartan", "lopressor": "metoprolol", "toprol": "metoprolol", "betaloc": "metoprolol",
    "hctz": "hydrochlorothiazide", "lasix": "furosemide", "frusemide": "furosemide",
    # blood thinners
    "coumadin": "warfarin", "marevan": "warfarin", "plavix": "clopidogrel",
    # stomach
    "losec": "omeprazole", "prilosec": "omeprazole", "risek": "omeprazole",
    "controloc": "pantoprazole", "protonix": "pantoprazole",
    # thyroid / bones
    "eltroxin": "levothyroxine", "euthyrox": "levothyroxine", "synthroid": "levothyroxine",
    "fosamax": "alendronate",
    # mood / nerves
    "lustral": "sertraline", "zoloft": "sertraline", "cipralex": "escitalopram",
    "lexapro": "escitalopram", "prozac": "fluoxetine", "neurontin": "gabapentin",
    # allergy / asthma
    "zyrtec": "cetirizine", "clarityne": "loratadine", "claritin": "loratadine",
    "singulair": "montelukast",
}


# Arabic names (generic and Gulf brands), written without hamza: the text is
# normalized the same way before matching, so أدول, إدول and ادول all match.
ARABIC_ALIASES: dict[str, str] = {
    "باراسيتامول": "acetaminophen", "بنادول": "acetaminophen", "ادول": "acetaminophen",
    "فيفادول": "acetaminophen", "تايلينول": "acetaminophen",
    "ايبوبروفين": "ibuprofen", "بروفين": "ibuprofen", "نوروفين": "ibuprofen", "ادفيل": "ibuprofen",
    "نابروكسين": "naproxen",
    "اسبرين": "aspirin", "اسبوسيد": "aspirin",
    "اموكسيسيلين": "amoxicillin", "ازيثرومايسين": "azithromycin", "ازيثروميسين": "azithromycin",
    "سيبروفلوكساسين": "ciprofloxacin", "دوكسيسيكلين": "doxycycline",
    "ميتفورمين": "metformin", "جلوكوفاج": "metformin", "غلوكوفاج": "metformin",
    "اتورفاستاتين": "atorvastatin", "ليبيتور": "atorvastatin",
    "سيمفاستاتين": "simvastatin", "زوكور": "simvastatin",
    "روزوفاستاتين": "rosuvastatin", "كريستور": "rosuvastatin",
    "ليسينوبريل": "lisinopril", "املوديبين": "amlodipine", "نورفاسك": "amlodipine",
    "لوسارتان": "losartan", "كوزار": "losartan", "ميتوبرولول": "metoprolol",
    "هيدروكلوروثيازيد": "hydrochlorothiazide", "فوروسيميد": "furosemide", "لازكس": "furosemide",
    "وارفارين": "warfarin", "ماريفان": "warfarin", "كلوبيدوجريل": "clopidogrel", "بلافكس": "clopidogrel",
    "اوميبرازول": "omeprazole", "لوسيك": "omeprazole", "ريسك": "omeprazole",
    "بانتوبرازول": "pantoprazole", "كونترولوك": "pantoprazole",
    "ليفوثيروكسين": "levothyroxine", "التروكسين": "levothyroxine", "يوثيروكس": "levothyroxine",
    "اليندرونات": "alendronate", "فوساماكس": "alendronate",
    "سيرترالين": "sertraline", "لوسترال": "sertraline",
    "اسيتالوبرام": "escitalopram", "سيبرالكس": "escitalopram",
    "فلوكستين": "fluoxetine", "فلوكسيتين": "fluoxetine", "بروزاك": "fluoxetine",
    "جابابنتين": "gabapentin", "غابابنتين": "gabapentin", "نيورونتين": "gabapentin",
    "سيتريزين": "cetirizine", "زيرتك": "cetirizine", "لوراتادين": "loratadine", "كلاريتين": "loratadine",
    "مونتيلوكاست": "montelukast", "سينجولير": "montelukast", "بريدنيزون": "prednisone",
}

# Arabic attaches "the" (ال) and some prepositions to the word itself:
# "الميتفورمين", "بالبنادول", "والبنادول", "للاسبرين".
_ARABIC_PREFIXES = ("", "ال", "بال", "وال", "لل", "و", "ب")


def normalize_arabic(text: str) -> str:
    """Unifies spellings that differ only in hamza or a final ya: أ/إ/آ -> ا, ى -> ي."""
    return re.sub("[أإآ]", "ا", text).replace("ى", "ي")


@lru_cache(maxsize=1)
def _names() -> dict[str, str]:
    """Every spelling we recognise -> generic name."""
    names = {d: d for d in SEED_DRUGS} | ALIASES
    for arabic, generic in ARABIC_ALIASES.items():
        for prefix in _ARABIC_PREFIXES:
            names[normalize_arabic(prefix + arabic)] = generic
    return names


@lru_cache(maxsize=1)
def _pattern() -> re.Pattern:
    # Longest first, so "aspirin protect" wins over "aspirin" and "البنادول" over "بنادول".
    alternatives = "|".join(re.escape(n) for n in sorted(_names(), key=len, reverse=True))
    # \b = word boundary: "adol" must not match inside "fevadol". Python's \b
    # understands Arabic letters too.
    return re.compile(rf"\b({alternatives})\b", re.IGNORECASE)


def detect_drugs(text: str) -> list[str]:
    """Generic names of the drugs mentioned in `text`, in order, without repeats.

    >>> detect_drugs("Can I take Panadol with Brufen?")
    ['acetaminophen', 'ibuprofen']
    """
    found: list[str] = []
    for match in _pattern().finditer(normalize_arabic(text or "")):
        generic = _names()[match.group(1).lower()]
        if generic not in found:
            found.append(generic)
    return found

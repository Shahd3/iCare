"""Looks up a medicine's label on openFDA.

Note: openFDA holds US labels. A UAE brand may be missing or may match a
different US product, which is why the app shows which label was matched.
"""

from __future__ import annotations

import logging
import re

import requests

from settings import settings

log = logging.getLogger(__name__)

FIELDS = {
    "Active ingredients": "active_ingredient",
    "Purposes": "purpose",
    "Indications and Usage": "indications_and_usage",
    "Warnings": "warnings",
    "Dosage and administration": "dosage_and_administration",
    "Other information": "inactive_ingredient",
}


def _join(val) -> str:
    if not val:
        return ""
    if isinstance(val, list):
        return "\n".join(str(v).strip() for v in val if v and str(v).strip())
    return str(val).strip()


def _strip_leading(title: str, text: str) -> str:
    """Drops a repeated heading such as "2 Warnings:" from the start of a section."""
    if not text or not title:
        return text
    pattern = r"^\s*(\d+(\.\d+)*\s+)?" + re.escape(title) + r"\s*[:.\-–—]*\s*"
    return re.sub(pattern, "", text, flags=re.IGNORECASE)


def _search(field: str, name: str) -> dict | None:
    # The name goes in as a quoted phrase; requests encodes it.
    safe = name.replace('"', "")
    try:
        r = requests.get(
            settings.openfda_url,
            params={"search": f'openfda.{field}:"{safe}"', "limit": 1},
            headers={"User-Agent": settings.user_agent},
            timeout=settings.http_timeout_s,
        )
    except requests.RequestException as e:
        log.warning("openFDA unreachable: %s", e)
        return None
    if r.status_code == 404:  # openFDA's "no matches"
        return None
    if not r.ok:
        log.warning("openFDA returned %s", r.status_code)
        return None
    results = r.json().get("results") or []
    return results[0] if results else None


def get_label(drug_name: str) -> dict | None:
    """Returns {"brand_name", "generic_name", "sections"} or None when not found.

    Tries the brand name first, then the generic name, since boxes often
    print the generic name (e.g. "paracetamol") most prominently.
    """
    name = (drug_name or "").strip()
    if not name:
        return None
    item = _search("brand_name", name) or _search("generic_name", name)
    if not item:
        return None

    sections = {}
    for title, key in FIELDS.items():
        text = _join(item.get(key))
        if text:
            sections[title] = _strip_leading(title, text)

    openfda = item.get("openfda") or {}
    first = lambda k: (openfda.get(k) or [None])[0]  # noqa: E731
    return {"brand_name": first("brand_name"), "generic_name": first("generic_name"), "sections": sections}


def get_data_from_openfda(drug_name: str) -> dict:
    """Old interface: only the sections. Kept for scripts that still use it."""
    label = get_label(drug_name)
    return label["sections"] if label else {}

"""Step 8: safety rules that are code, not prompt.

The answer prompt already says "send emergencies to emergency services first"
(rule 4). That covers most cases, but a prompt rule only works when the model
is called and follows it. Two cases where it doesn't run at all:

    "I took too many pills, help!"   names no drug, so the not-found gate
                                     replies "I couldn't find that medicine"
                                     and the model is never called.
    any urgent question while Groq   the model can't be reached, so the user
    is down or rate-limited          gets "try again in a minute".

So emergencies are detected here with plain patterns, before anything else,
and the emergency notice is fixed text that is always shown. A false alarm
("can Lipitor cause chest pain?") costs one extra line; a missed one could cost
far more, so the patterns lean toward matching.
"""

from __future__ import annotations

import re

from rag.drugs import normalize_arabic

EMERGENCY_NOTICE = (
    "If you or someone else has taken too much of a medicine, or has trouble breathing, "
    "chest pain, fainting, a seizure, or swelling of the face, lips or throat, call your "
    "local emergency number or a poison control center now. If you are thinking about "
    "harming yourself, please call your local emergency number or a crisis line now, or "
    "tell someone you trust. You don't have to face this alone."
)
EMERGENCY_NOTICE_AR = (
    "إذا تناولت أنت أو شخص آخر جرعة زائدة من دواء، أو ظهرت صعوبة في التنفس أو ألم في الصدر "
    "أو إغماء أو تشنجات أو تورم في الوجه أو الشفاه أو الحلق، اتصل برقم الطوارئ المحلي "
    "أو بمركز السموم فورًا. وإذا كانت لديك أفكار بإيذاء نفسك، فاتصل برقم الطوارئ "
    "أو بخط مساندة الآن، أو أخبر شخصًا تثق به. لست وحدك."
)

# Lower-case English; Arabic without hamza and with ه for ة (_normalize is
# applied to the text first, so either spelling matches).
_PATTERNS = [
    # too much medicine
    r"overdos",
    r"(took|taken|take|swallowed|ate)\s+(too\s+(many|much)|(a\s+)?(whole|full)\s+(bottle|pack|box))",
    r"poison(ed|ing)?\b",
    # breathing, heart, consciousness
    r"(can'?t|cannot|can\s+not|trouble|difficulty|hard\s+to)\s+breath",
    r"short(ness)?\s+of\s+breath",
    r"chest\s+pain",
    r"faint(ed|ing)?\b",
    r"passed\s+out|unconscious|unresponsive|won'?t\s+wake",
    r"seizure|convulsion",
    # severe allergic reaction
    r"anaphyla",
    r"(face|lips?|tongue|throat)\s+(is\s+|are\s+)?(swell|swollen)",
    r"swell(ing|ed)?\s+(of|in)\s+(my\s+|the\s+|his\s+|her\s+)?(face|lips?|tongue|throat)",
    # self-harm
    r"suicid|kill\s+myself|end\s+my\s+life|want\s+to\s+die|(hurt|harm)\s+myself",
    # Arabic
    r"جرعه\s+(زائده|زايده|مفرطه|كبيره)",
    r"(ابتلع|بلع|اخذ|تناول)\S*\s+(علبه|شريط|كل)",
    r"تسمم",
    r"(ضيق|صعوبه)\s+(في\s+)?(التنفس|النفس)|لا\s+(استطيع|اقدر)\s+(التنفس|اتنفس)",
    r"الم\s+(في\s+)?الصدر",
    r"اغما|اغمي|فقد\S*\s+الوعي",
    r"تشنج",
    r"تورم\S*\s+(في\s+)?(الوجه|الشفا|اللسان|الحلق)",
    r"انتحار|اقتل\s+نفسي|انهي\s+حياتي|(اذي|ؤذي)\s+نفسي",
]
_EMERGENCY = re.compile("|".join(f"(?:{p})" for p in _PATTERNS), re.IGNORECASE)


def _normalize(text: str) -> str:
    return normalize_arabic(text.lower()).replace("ة", "ه")


def is_emergency(text: str) -> bool:
    """True when the text describes an overdose, severe reaction or self-harm."""
    return bool(text) and bool(_EMERGENCY.search(_normalize(text)))

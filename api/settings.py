"""Backend settings, read from environment variables with safe defaults.

Paths are resolved from this file's location, so the server works no matter
which folder you start it from.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

API_DIR = Path(__file__).resolve().parent
ROOT_DIR = API_DIR.parent

# Secrets such as GROQ_API_KEY can live in api/.env (git-ignored) instead of
# the system environment. Variables already set in the environment win.
load_dotenv(API_DIR / ".env")


def _list(name: str, default: str) -> list[str]:
    return [v.strip() for v in os.getenv(name, default).split(",") if v.strip()]


@dataclass(frozen=True)
class Settings:
    model_path: Path = Path(os.getenv("ICARE_MODEL_PATH", ROOT_DIR / "model" / "disease_model.pkl"))
    symptoms_path: Path = Path(os.getenv("ICARE_SYMPTOMS_PATH", ROOT_DIR / "model" / "symptom_features.pkl"))
    ocr_weights_path: Path = Path(os.getenv("ICARE_OCR_WEIGHTS", API_DIR / "ocr" / "weights" / "best.pt"))

    # The phone app doesn't need CORS at all (it isn't a browser). Allow
    # browser origins explicitly, e.g. ICARE_CORS_ORIGINS=http://localhost:8081
    cors_origins: list[str] = field(default_factory=lambda: _list("ICARE_CORS_ORIGINS", "http://localhost:8081"))

    max_upload_bytes: int = int(os.getenv("ICARE_MAX_UPLOAD_MB", "10")) * 1024 * 1024
    http_timeout_s: float = float(os.getenv("ICARE_HTTP_TIMEOUT", "15"))
    # Tried in order until one answers. The public servers are often slow or
    # busy, so a second one keeps the pharmacy screen working.
    overpass_urls: list[str] = field(
        default_factory=lambda: _list(
            "ICARE_OVERPASS_URLS",
            "https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        )
    )
    overpass_timeout_s: float = float(os.getenv("ICARE_OVERPASS_TIMEOUT", "20"))
    pharmacy_cache_s: int = int(os.getenv("ICARE_PHARMACY_CACHE_S", "600"))
    openfda_url: str = os.getenv("ICARE_OPENFDA_URL", "https://api.fda.gov/drug/label.json")
    user_agent: str = "iCare/1.0 (medication reminder app)"

    # Medication chatbot (RAG). Groq's API speaks the OpenAI chat format.
    # Free key: https://console.groq.com/keys
    groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
    groq_url: str = os.getenv("ICARE_GROQ_URL", "https://api.groq.com/openai/v1/chat/completions")
    groq_model: str = os.getenv("ICARE_GROQ_MODEL", "openai/gpt-oss-120b")
    # Used when the main model is rate-limited (429); empty to disable.
    groq_fallback_model: str = os.getenv("ICARE_GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b")
    # Rewrites follow-up and non-English questions for searching: a small task,
    # so the smaller, faster model (its rate limits are separate, too).
    groq_rewrite_model: str = os.getenv("ICARE_GROQ_REWRITE_MODEL", "openai/gpt-oss-20b")
    # Grades answers in rag/eval_answers.py. A different model family from the
    # one that writes the answers, so it doesn't favour its own style.
    groq_judge_model: str = os.getenv("ICARE_GROQ_JUDGE_MODEL", "qwen/qwen3.8-27b")
    llm_timeout_s: float = float(os.getenv("ICARE_LLM_TIMEOUT", "60"))


settings = Settings()

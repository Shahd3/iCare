"""Symptom checker behind the "Pilly" chat screen.

This is the model planned to be replaced by a retrieval-grounded assistant;
it is kept working, with honest wording, until then.
"""

from __future__ import annotations

import warnings
from functools import lru_cache
from typing import Any, Dict, List

import joblib
import numpy as np
from fastapi import APIRouter
from pydantic import BaseModel, Field

from settings import settings

router = APIRouter()

LOW_CONFIDENCE = 0.45

# The model was trained on a pandas DataFrame and is queried with a plain
# array in the same column order; the name check it warns about is moot.
warnings.filterwarnings("ignore", message="X does not have valid feature names")


@lru_cache(maxsize=1)
def load_model():
    """Loads the classifier and its symptom vocabulary once."""
    missing = [p for p in (settings.model_path, settings.symptoms_path) if not p.exists()]
    if missing:
        raise RuntimeError("Missing model files: " + ", ".join(str(p) for p in missing))
    model = joblib.load(settings.model_path)
    symptoms: List[str] = list(joblib.load(settings.symptoms_path))
    return model, symptoms, {s.lower(): i for i, s in enumerate(symptoms)}


def pretty_label(token: str) -> str:
    """"skin_rash" -> "Skin Rash"."""
    return " ".join(w.capitalize() for w in (token or "").strip().lower().replace("_", " ").split())


@router.get("/symptoms")
def list_symptoms():
    _, symptoms, _ = load_model()
    items = sorted(({"token": s, "label": pretty_label(s)} for s in symptoms), key=lambda x: x["label"])
    return {"symptoms": items}


class PredictRequest(BaseModel):
    symptoms: List[str] = Field(..., max_length=40)


class PredictResponse(BaseModel):
    top: List[Dict[str, Any]]
    low_confidence: bool
    message: str


@router.post("/predict", response_model=PredictResponse)
def predict(req: PredictRequest):
    model, symptoms, index = load_model()
    x = np.zeros((1, len(symptoms)), dtype=int)
    matched = False
    for s in {(s or "").strip().lower() for s in req.symptoms}:
        i = index.get(s)
        if i is not None:
            x[0, i] = 1
            matched = True

    if not matched:
        return PredictResponse(
            top=[],
            low_confidence=True,
            message="No known symptoms were recognized. Please choose from the list.",
        )

    proba = model.predict_proba(x)[0]
    ranked = sorted(zip(model.classes_, proba), key=lambda t: t[1], reverse=True)[:3]
    top = [{"label": str(c), "prob": float(p)} for c, p in ranked]

    low = top[0]["prob"] < LOW_CONFIDENCE
    message = (
        "I’m not confident in this result. Consider consulting a clinician."
        if low
        else "This is not a diagnosis. For urgent symptoms, seek medical care."
    )
    return PredictResponse(top=top, low_confidence=low, message=message)

from __future__ import annotations

import re

import cv2
import numpy as np
from fastapi import APIRouter, File, HTTPException, UploadFile

from ocr import detect_and_read, get_data_opendfda
from settings import settings

router = APIRouter()

GENERIC_DROP = {"extra", "maximum", "strength", "tablets", "tablet", "capsule", "capsules", "caplets", "mg", "ml", "iu"}


def first_strong_token(s: str) -> str:
    """The first word that looks like a name: "Panadol Extra 500mg" -> "Panadol"."""
    toks = re.sub(r"[^A-Za-z0-9]+", " ", s or "").split()
    toks = [t for t in toks if t.lower() not in GENERIC_DROP]
    for t in toks:
        if t[0].isalpha():
            return t
    return toks[0] if toks else ""


def decode_image(data: bytes) -> np.ndarray:
    if not data:
        raise HTTPException(status_code=422, detail="The upload was empty.")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="The photo is too large.")
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=422, detail="That file isn't an image we can read.")
    return img


# A plain `def`: FastAPI runs it in a worker thread, so a slow scan doesn't
# block every other request the way it did inside `async def`.
@router.post("/brand-info")
def extract_brand_and_info(file: UploadFile = File(...)):
    img = decode_image(file.file.read(settings.max_upload_bytes + 1))

    det = detect_and_read.read_brand_from_image(img)
    brand_raw = (det.get("brand") or "").strip()
    token = first_strong_token(brand_raw)
    label = get_data_opendfda.get_label(token) if token else None

    return {
        "brand_raw": brand_raw,
        "brand_token": token,
        "bbox": det.get("bbox"),
        "detector_conf": float(det.get("conf") or 0.0),
        # brand_name / generic_name say WHICH product was matched, so the
        # app can ask the user to check it against their box.
        "label": label,
    }

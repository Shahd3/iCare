"""Finds the brand name on a medicine box: YOLO locates it, EasyOCR reads it.

Both models are large and slow to load, so they are loaded once, on the first
scan, instead of when the server starts. That also lets the rest of the API
(and the tests) run on machines without torch installed.
"""

from __future__ import annotations

import threading
from functools import lru_cache

import cv2
import numpy as np

from settings import settings

_predict_lock = threading.Lock()


@lru_cache(maxsize=1)
def _models():
    from ultralytics import YOLO  # heavy imports, deferred on purpose
    import easyocr

    return YOLO(str(settings.ocr_weights_path)), easyocr.Reader(["en"], gpu=False)


def read_brand_from_image(img: np.ndarray) -> dict:
    """Returns {"brand", "conf", "bbox"}; brand is "" when nothing was found."""
    if img is None or img.size == 0:
        return {"brand": "", "conf": 0.0, "bbox": None, "note": "empty image"}

    detector, reader = _models()
    # The models aren't documented as thread-safe; FastAPI runs sync
    # routes in a thread pool, so take turns.
    with _predict_lock:
        res = detector.predict(source=img, imgsz=960, conf=0.25, verbose=False)
        if not res or len(res[0].boxes) == 0:
            return {"brand": "", "conf": 0.0, "bbox": None, "note": "no brand found"}

        boxes = res[0].boxes
        i = int(boxes.conf.argmax().item())
        x1, y1, x2, y2 = boxes.xyxy[i].cpu().numpy().astype(int)
        conf = float(boxes.conf[i].item())

        h, w = img.shape[:2]
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(w - 1, x2), min(h - 1, y2)
        crop = img[y1:y2, x1:x2]
        if crop.size == 0:
            return {"brand": "", "conf": conf, "bbox": None, "note": "empty crop"}

        gray = cv2.medianBlur(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), 3)
        text = " ".join(reader.readtext(gray, detail=0)).strip()

    return {"brand": text, "conf": conf, "bbox": [int(x1), int(y1), int(x2), int(y2)]}


if __name__ == "__main__":
    import json
    import sys

    print(json.dumps(read_brand_from_image(cv2.imread(sys.argv[1])), ensure_ascii=False, indent=2))

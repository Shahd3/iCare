import cv2
import numpy as np
import pytest

from ocr import detect_and_read, get_data_opendfda
from routers.ocr_routes import first_strong_token
from tests.conftest import FakeResponse


def jpeg_bytes():
    ok, buf = cv2.imencode(".jpg", np.full((40, 60, 3), 255, np.uint8))
    assert ok
    return buf.tobytes()


@pytest.fixture
def fake_detector(monkeypatch):
    """Replaces YOLO + EasyOCR so tests don't need torch."""
    calls = []

    def fake(img):
        calls.append(img.shape)
        return {"brand": "Panadol Extra 500mg", "conf": 0.91, "bbox": [1, 2, 3, 4]}

    monkeypatch.setattr(detect_and_read, "read_brand_from_image", fake)
    return calls


@pytest.mark.parametrize(
    "raw, token",
    [
        ("Panadol Extra 500mg", "Panadol"),
        ("EXTRA STRENGTH Tylenol", "Tylenol"),
        ("500 mg tablets", "500"),
        ("", ""),
    ],
)
def test_first_strong_token(raw, token):
    assert first_strong_token(raw) == token


def test_scan_returns_brand_and_matched_label(client, fake_detector, monkeypatch):
    monkeypatch.setattr(
        get_data_opendfda,
        "get_label",
        lambda name: {"brand_name": "PANADOL", "generic_name": "ACETAMINOPHEN", "sections": {"Warnings": "x"}},
    )
    r = client.post("/ocr/brand-info", files={"file": ("scan.jpg", jpeg_bytes(), "image/jpeg")})
    assert r.status_code == 200
    body = r.json()
    assert body["brand_token"] == "Panadol"
    assert body["detector_conf"] == pytest.approx(0.91)
    assert body["label"]["brand_name"] == "PANADOL"
    assert fake_detector == [(40, 60, 3)]  # decoded in memory, no temp file


def test_scan_with_no_label_match(client, fake_detector, monkeypatch):
    monkeypatch.setattr(get_data_opendfda, "get_label", lambda name: None)
    body = client.post("/ocr/brand-info", files={"file": ("scan.jpg", jpeg_bytes(), "image/jpeg")}).json()
    assert body["label"] is None


def test_non_image_upload_is_a_clear_422(client, fake_detector):
    r = client.post("/ocr/brand-info", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 422
    assert "isn't an image" in r.json()["detail"]
    assert fake_detector == []


def test_empty_upload_is_rejected(client, fake_detector):
    assert client.post("/ocr/brand-info", files={"file": ("a.jpg", b"", "image/jpeg")}).status_code == 422


def test_oversized_upload_is_rejected(client, fake_detector, monkeypatch):
    import dataclasses

    from routers import ocr_routes

    monkeypatch.setattr(ocr_routes, "settings", dataclasses.replace(ocr_routes.settings, max_upload_bytes=10))
    r = client.post("/ocr/brand-info", files={"file": ("a.jpg", jpeg_bytes(), "image/jpeg")})
    assert r.status_code == 413
    assert fake_detector == []


# --- openFDA lookup ---------------------------------------------------------

LABEL = {
    "openfda": {"brand_name": ["Tylenol"], "generic_name": ["ACETAMINOPHEN"]},
    "warnings": ["Warnings: Liver warning."],
    "purpose": ["Pain reliever"],
}


def test_get_label_parses_sections_and_names(monkeypatch):
    seen = []

    def fake_get(url, params, **kw):
        seen.append(params["search"])
        return FakeResponse(200, {"results": [LABEL]})

    monkeypatch.setattr(get_data_opendfda.requests, "get", fake_get)
    label = get_data_opendfda.get_label("Tylenol")
    assert label["brand_name"] == "Tylenol"
    assert label["generic_name"] == "ACETAMINOPHEN"
    assert label["sections"]["Warnings"] == "Liver warning."
    assert seen == ['openfda.brand_name:"Tylenol"']


def test_get_label_falls_back_to_generic_name(monkeypatch):
    searches = []

    def fake_get(url, params, **kw):
        searches.append(params["search"])
        if "brand_name" in params["search"]:
            return FakeResponse(404, {"error": "No matches found!"})
        return FakeResponse(200, {"results": [LABEL]})

    monkeypatch.setattr(get_data_opendfda.requests, "get", fake_get)
    assert get_data_opendfda.get_label("paracetamol")["generic_name"] == "ACETAMINOPHEN"
    assert len(searches) == 2


def test_get_label_survives_network_errors(monkeypatch):
    import requests

    def boom(*a, **kw):
        raise requests.ConnectionError("offline")

    monkeypatch.setattr(get_data_opendfda.requests, "get", boom)
    assert get_data_opendfda.get_label("Tylenol") is None


def test_quotes_in_names_cannot_break_the_query(monkeypatch):
    seen = []
    monkeypatch.setattr(
        get_data_opendfda.requests, "get", lambda url, params, **kw: seen.append(params["search"]) or FakeResponse(404)
    )
    get_data_opendfda.get_label('Ty"lenol')
    assert seen[0] == 'openfda.brand_name:"Tylenol"'

import pytest
import requests

from pharmacy import PharmRec
from tests.conftest import FakeResponse

HERE = (24.3459, 54.5394)

ELEMENTS = [
    # A pharmacy mapped as a point, with full details.
    {
        "type": "node",
        "lat": 24.3470,
        "lon": 54.5394,
        "tags": {
            "name": "Life Pharmacy",
            "addr:housenumber": "12",
            "addr:street": "Al Falah St",
            "addr:city": "Abu Dhabi",
            "opening_hours": "24/7",
            "phone": "+971 2 000 0000",
        },
    },
    # A pharmacy mapped as a building: only a center, no details.
    {"type": "way", "center": {"lat": 24.3600, "lon": 54.5394}, "tags": {"name": "Aster Pharmacy"}},
    # Unnamed: skipped.
    {"type": "node", "lat": 24.3460, "lon": 54.5394, "tags": {}},
]


def test_distance_is_roughly_right():
    # One degree of latitude is about 111 km.
    assert PharmRec.calculate_distance(24.0, 54.0, 25.0, 54.0) == pytest.approx(111.2, abs=0.2)


def test_parse_keeps_buildings_and_sorts_by_distance():
    out = PharmRec.parse_elements(ELEMENTS, *HERE)
    assert [p["name"] for p in out] == ["Life Pharmacy", "Aster Pharmacy"]
    assert out[0]["distance_km"] < out[1]["distance_km"]


def test_missing_details_stay_missing_instead_of_being_invented():
    aster = PharmRec.parse_elements(ELEMENTS, *HERE)[1]
    assert aster["address"] is None
    assert aster["opening_hours"] is None
    assert aster["phone"] is None


def test_address_is_assembled_from_parts():
    life = PharmRec.parse_elements(ELEMENTS, *HERE)[0]
    assert life["address"] == "12 Al Falah St, Abu Dhabi"
    assert life["maps_url"].endswith("query=24.347,54.5394")


def test_at_most_eight_results():
    many = [{"lat": 24.3 + i / 1000, "lon": 54.5, "tags": {"name": f"P{i}"}} for i in range(20)]
    assert len(PharmRec.parse_elements(many, *HERE)) == 8


def test_endpoint_returns_pharmacies(client, monkeypatch):
    monkeypatch.setattr(PharmRec.requests, "post", lambda *a, **kw: FakeResponse(200, {"elements": ELEMENTS}))
    r = client.get("/pharmacy/nearby", params={"lat": HERE[0], "lon": HERE[1]})
    assert r.status_code == 200
    assert len(r.json()["pharmacies"]) == 2


def test_map_outage_is_an_error_not_an_empty_list(client, monkeypatch):
    def boom(*a, **kw):
        raise requests.ConnectionError("down")

    monkeypatch.setattr(PharmRec.requests, "post", boom)
    r = client.get("/pharmacy/nearby", params={"lat": HERE[0], "lon": HERE[1]})
    assert r.status_code == 502
    assert "unavailable" in r.json()["detail"]


@pytest.mark.parametrize(
    "params",
    [
        {"lat": 91, "lon": 54},
        {"lat": 24, "lon": 181},
        {"lat": 24, "lon": 54, "radius": 50000},
        {"lat": "abc", "lon": 54},
    ],
)
def test_bad_coordinates_are_rejected(client, params):
    assert client.get("/pharmacy/nearby", params=params).status_code == 422


@pytest.fixture(autouse=True)
def empty_cache(monkeypatch):
    monkeypatch.setattr(PharmRec, "_sleep", lambda s: None)
    PharmRec._cache.clear()
    yield
    PharmRec._cache.clear()


def test_falls_back_to_the_next_map_server(client, monkeypatch):
    tried = []

    def post(url, **kw):
        tried.append(url)
        if len(tried) == 1:
            raise requests.ReadTimeout("slow")
        return FakeResponse(200, {"elements": ELEMENTS})

    monkeypatch.setattr(PharmRec.requests, "post", post)
    r = client.get("/pharmacy/nearby", params={"lat": HERE[0], "lon": HERE[1]})
    assert r.status_code == 200
    assert len(tried) == 2 and tried[0] != tried[1]


def test_repeat_lookups_nearby_are_served_from_cache(client, monkeypatch):
    calls = []
    monkeypatch.setattr(
        PharmRec.requests, "post", lambda *a, **kw: calls.append(1) or FakeResponse(200, {"elements": ELEMENTS})
    )
    client.get("/pharmacy/nearby", params={"lat": HERE[0], "lon": HERE[1]})
    # A few metres away: same cache cell, but distances use the new position.
    r = client.get("/pharmacy/nearby", params={"lat": HERE[0] + 0.0001, "lon": HERE[1]})
    assert len(calls) == 1
    assert r.json()["pharmacies"][0]["name"] == "Life Pharmacy"


def test_busy_servers_get_one_quick_second_chance(client, monkeypatch):
    tried = []

    def post(url, **kw):
        tried.append(url)
        if len(tried) <= 2:  # both servers busy on the first round
            return FakeResponse(504)
        return FakeResponse(200, {"elements": ELEMENTS})

    monkeypatch.setattr(PharmRec.requests, "post", post)
    r = client.get("/pharmacy/nearby", params={"lat": HERE[0], "lon": HERE[1]})
    assert r.status_code == 200
    assert len(tried) == 3


def test_slow_failures_are_not_retried(client, monkeypatch):
    ticks = iter([0.0, 30.0])  # start, then 30 s later after the first round
    monkeypatch.setattr(PharmRec, "_now", lambda: next(ticks, 30.0))
    tried = []

    def post(url, **kw):
        tried.append(url)
        raise requests.ReadTimeout("slow")

    monkeypatch.setattr(PharmRec.requests, "post", post)
    assert client.get("/pharmacy/nearby", params={"lat": HERE[0], "lon": HERE[1]}).status_code == 502
    assert len(tried) == 2

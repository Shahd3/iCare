"""Nearby pharmacies from OpenStreetMap (Overpass API).

Fields OpenStreetMap doesn't have come back as None. We never fill in a
guess: a made-up address or opening hours is worse than "not listed".
"""

from __future__ import annotations

import logging
import math
import time
from typing import Dict, List, Optional

import requests

from settings import settings

log = logging.getLogger(__name__)


class PharmacyLookupError(RuntimeError):
    """The map service couldn't be reached or answered with an error."""


def calculate_distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in km (haversine)."""
    r = 6371
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat, dlon = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def generate_google_maps_link(lat: float, lon: float) -> str:
    return f"https://www.google.com/maps/search/?api=1&query={lat},{lon}"


def _address(tags: dict) -> Optional[str]:
    if tags.get("addr:full"):
        return tags["addr:full"]
    street = " ".join(p for p in (tags.get("addr:housenumber"), tags.get("addr:street")) if p)
    parts = [p for p in (street, tags.get("addr:city")) if p]
    return ", ".join(parts) or None


def parse_elements(elements: List[dict], lat: float, lon: float, limit: int = 8) -> List[Dict]:
    pharmacies = []
    for el in elements:
        tags = el.get("tags") or {}
        # Nodes carry lat/lon; buildings (ways) only have a center with `out center`.
        center = el.get("center") or {}
        plat = el.get("lat", center.get("lat"))
        plon = el.get("lon", center.get("lon"))
        name = tags.get("name:en") or tags.get("name") or tags.get("operator")
        if plat is None or plon is None or not name:
            continue
        pharmacies.append(
            {
                "name": name,
                "address": _address(tags),
                "opening_hours": tags.get("opening_hours"),
                "phone": tags.get("phone") or tags.get("contact:phone"),
                "latitude": plat,
                "longitude": plon,
                "distance_km": round(calculate_distance(lat, lon, plat, plon), 2),
                "maps_url": generate_google_maps_link(plat, plon),
            }
        )
    pharmacies.sort(key=lambda p: p["distance_km"])
    return pharmacies[:limit]


def get_nearby_pharmacies(lat: float, lon: float, radius: int = 3000) -> List[Dict]:
    """Raises PharmacyLookupError when the map service fails, so the app can
    say "couldn't load" instead of wrongly saying "no pharmacies nearby"."""
    # ~100 m grid: moving across the room shouldn't trigger a new lookup.
    key = (round(lat, 3), round(lon, 3), int(radius))
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < settings.pharmacy_cache_s:
        return parse_elements(hit[1], lat, lon)

    elements = _fetch_elements(
        f"""
        [out:json][timeout:25];
        nwr[amenity=pharmacy](around:{int(radius)},{float(lat)},{float(lon)});
        out center;
        """
    )
    _cache[key] = (time.monotonic(), elements)
    if len(_cache) > 500:  # keep memory bounded
        _cache.pop(next(iter(_cache)))
    return parse_elements(elements, lat, lon)


_cache: Dict[tuple, tuple] = {}


QUICK_RETRY_WITHIN_S = 15

# Indirection so tests can control time without touching the global module.
_now = time.monotonic
_sleep = time.sleep


def _fetch_elements(query: str) -> List[dict]:
    """Asks each Overpass server in turn; the first good answer wins.

    Public servers often answer "busy" (502/504) for a moment. If every
    server said no quickly, go round once more after a short pause; if they
    were slow, don't, so the app's own timeout isn't overrun.
    """
    started = _now()
    last_error: Exception | None = None
    for attempt in range(2):
        if attempt:
            if _now() - started > QUICK_RETRY_WITHIN_S:
                break
            _sleep(1.5)
        for url in settings.overpass_urls:
            try:
                response = requests.post(
                    url,
                    data={"data": query},
                    headers={"User-Agent": settings.user_agent},
                    timeout=settings.overpass_timeout_s,
                )
                response.raise_for_status()
                return response.json().get("elements", [])
            except (requests.RequestException, ValueError) as e:
                log.warning("Overpass server %s failed: %s", url, e)
                last_error = e
    raise PharmacyLookupError("The map service is unavailable right now.") from last_error

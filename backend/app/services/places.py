"""Google Places API (New) client. The API key lives only here, on the server."""

import logging
import time
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.schemas import PHOTO_NAME_RE, Vibe

log = logging.getLogger(__name__)

PLACES_BASE = "https://places.googleapis.com/v1"
SEARCH_FIELD_MASK = ",".join(
    f"places.{f}"
    for f in (
        "id",
        "displayName",
        "formattedAddress",
        "addressComponents",
        "location",
        "rating",
        "userRatingCount",
        "types",
        "editorialSummary",
        "photos",
    )
)

CATEGORY_QUERY = {
    Vibe.FOOD: "best ramen izakaya local restaurant",
    Vibe.CAFES: "specialty coffee cafe matcha dessert",
    Vibe.NATURE: "scenic park botanical garden nature walk",
    Vibe.TEMPLES: "historic shrine temple",
    Vibe.SHOPPING: "shotengai shopping street vintage market",
    Vibe.SCENIC: "observation deck scenic viewpoint",
}
DEFAULT_QUERY = "top rated attractions sightseeing food"


class PlacesError(Exception):
    """Upstream failure. The message is safe to log, never shown to users verbatim."""


@dataclass
class PlaceCandidate:
    place_id: str
    name: str
    city: str
    rating: float | None
    review_count: int
    lat: float | None
    lng: float | None
    description: str
    types: list[str]
    photo_names: list[str] = field(default_factory=list)


def infer_vibe(types: list[str], requested: Vibe | str) -> Vibe:
    if requested != "ALL":
        return Vibe(requested)
    t = " ".join(types).lower()
    if any(k in t for k in ("cafe", "bakery", "coffee")):
        return Vibe.CAFES
    if any(k in t for k in ("restaurant", "food", "ramen")):
        return Vibe.FOOD
    if any(k in t for k in ("park", "garden", "natural")):
        return Vibe.NATURE
    if any(k in t for k in ("shrine", "temple", "worship")):
        return Vibe.TEMPLES
    if any(k in t for k in ("store", "shopping", "mall")):
        return Vibe.SHOPPING
    return Vibe.SCENIC


def _in_prefecture(place: dict[str, Any], prefecture: str) -> bool:
    pref = prefecture.lower()
    for comp in place.get("addressComponents") or []:
        if (
            "administrative_area_level_1" in (comp.get("types") or [])
            and pref in (comp.get("longText") or "").lower()
        ):
            return True
    return pref in (place.get("formattedAddress") or "").lower()


def _extract_city(place: dict[str, Any], fallback: str, prefecture: str) -> str:
    locality = sublocality = ""
    for comp in place.get("addressComponents") or []:
        types = comp.get("types") or []
        text = comp.get("longText") or comp.get("shortText") or ""
        if not locality and ("locality" in types or "administrative_area_level_2" in types):
            locality = text
        if not sublocality and ("sublocality_level_1" in types or "ward" in types):
            sublocality = text
    chosen = sublocality or locality or fallback or prefecture
    if chosen.lower() == prefecture.lower() and fallback and fallback.lower() != prefecture.lower():
        return fallback
    return chosen


def _rank_key(p: dict[str, Any]) -> tuple:
    rating = p.get("rating") if isinstance(p.get("rating"), (int, float)) else 0.0
    return (rating >= 4.5, rating, p.get("userRatingCount") or 0)


class PlacesClient:
    def __init__(self, api_key: str, http: httpx.AsyncClient) -> None:
        self._key = api_key
        self._http = http
        self._photo_cache: dict[tuple[str, int], tuple[float, str]] = {}

    @property
    def configured(self) -> bool:
        return bool(self._key)

    async def search(
        self, *, area: str, prefecture: str, category: Vibe | str, max_results: int
    ) -> list[PlaceCandidate]:
        query = f"{CATEGORY_QUERY.get(category, DEFAULT_QUERY)} in {area}, {prefecture}, Japan"
        try:
            resp = await self._http.post(
                f"{PLACES_BASE}/places:searchText",
                headers={"X-Goog-Api-Key": self._key, "X-Goog-FieldMask": SEARCH_FIELD_MASK},
                json={
                    "textQuery": query,
                    "languageCode": "en",
                    "regionCode": "JP",
                    "maxResultCount": max_results,
                },
            )
        except httpx.HTTPError as exc:
            raise PlacesError(f"network error: {exc!r}") from exc
        if resp.status_code != 200:
            raise PlacesError(f"searchText status {resp.status_code}: {resp.text[:300]}")

        places = [p for p in resp.json().get("places") or [] if _in_prefecture(p, prefecture)]
        places.sort(key=_rank_key, reverse=True)

        out: list[PlaceCandidate] = []
        for p in places:
            name = ((p.get("displayName") or {}).get("text") or "").strip()
            if not name:
                continue
            loc = p.get("location") or {}
            rating = p.get("rating")
            out.append(
                PlaceCandidate(
                    place_id=p.get("id") or "",
                    name=name[:120],
                    city=_extract_city(p, area, prefecture)[:120],
                    rating=round(float(rating), 1) if isinstance(rating, (int, float)) else None,
                    review_count=int(p.get("userRatingCount") or 0),
                    lat=loc.get("latitude"),
                    lng=loc.get("longitude"),
                    description=(
                        (p.get("editorialSummary") or {}).get("text")
                        or p.get("formattedAddress")
                        or f"{area}, {prefecture}"
                    )[:600],
                    types=p.get("types") or [],
                    photo_names=[
                        ph["name"]
                        for ph in (p.get("photos") or [])[:8]
                        if isinstance(ph.get("name"), str) and PHOTO_NAME_RE.match(ph["name"])
                    ],
                )
            )
        return out

    async def resolve_photo(self, photo_name: str, max_width: int, ttl_seconds: int = 1800) -> str:
        """Return a key-less googleusercontent URL for a photo (skipHttpRedirect=true)."""
        if not PHOTO_NAME_RE.match(photo_name):
            raise ValueError("bad photo name")
        cache_key = (photo_name, max_width)
        cached = self._photo_cache.get(cache_key)
        if cached and cached[0] > time.monotonic():
            return cached[1]
        try:
            resp = await self._http.get(
                f"{PLACES_BASE}/{photo_name}/media",
                params={"maxWidthPx": max_width, "skipHttpRedirect": "true"},
                headers={"X-Goog-Api-Key": self._key},
            )
        except httpx.HTTPError as exc:
            raise PlacesError(f"network error: {exc!r}") from exc
        if resp.status_code != 200:
            raise PlacesError(f"photo media status {resp.status_code}: {resp.text[:300]}")
        uri = resp.json().get("photoUri")
        if not uri or not uri.startswith("https://"):
            raise PlacesError("photo media returned no photoUri")
        if len(self._photo_cache) > 5000:
            self._photo_cache.clear()
        self._photo_cache[cache_key] = (time.monotonic() + ttl_seconds, uri)
        return uri

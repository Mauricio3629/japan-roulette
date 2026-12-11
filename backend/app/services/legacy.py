"""Converts data saved by the old single-file app (its Firestore blob) to the new format."""

import json
import logging
import re
from typing import Any

from pydantic import ValidationError

from app.domain.japan import prefecture_names
from app.schemas import PHOTO_NAME_RE, Spot, Vibe

log = logging.getLogger(__name__)

# Old photo URLs embedded the API key:  .../v1/places/X/photos/Y/media?maxWidthPx=900&key=AIza...
_LEGACY_PHOTO_URL = re.compile(r"/v1/(places/[A-Za-z0-9_-]+/photos/[A-Za-z0-9_-]+)/media")
_VIBES = {v.value for v in Vibe}


def photo_names_from_legacy(spot: dict[str, Any]) -> list[str]:
    urls = spot.get("photoUrls") if isinstance(spot.get("photoUrls"), list) else []
    if not urls and isinstance(spot.get("photoUrl"), str):
        urls = [spot["photoUrl"]]
    names: list[str] = []
    for url in urls:
        m = _LEGACY_PHOTO_URL.search(url) if isinstance(url, str) else None
        if m and PHOTO_NAME_RE.match(m.group(1)) and m.group(1) not in names:
            names.append(m.group(1))
    return names[:8]


def convert_legacy_spot(raw: Any, *, favorite: bool = False, visited: bool = False) -> dict[str, Any] | None:
    """Validate one legacy spot. Returns a dict ready for the repository, or None if unusable."""
    if not isinstance(raw, dict):
        return None
    if raw.get("prefecture") not in prefecture_names() or raw.get("vibe") not in _VIBES:
        return None
    place_id = raw.get("placeId") if isinstance(raw.get("placeId"), str) else ""
    try:
        spot = Spot(
            id="tmp",
            name=str(raw.get("name", ""))[:120],
            city=str(raw.get("city") or raw["prefecture"])[:120],
            prefecture=raw["prefecture"],
            vibe=raw["vibe"],
            description=str(raw.get("description") or "")[:600],
            lat=raw.get("lat") if isinstance(raw.get("lat"), (int, float)) else None,
            lng=raw.get("lng") if isinstance(raw.get("lng"), (int, float)) else None,
            place_id=place_id[:300],
            rating=raw.get("rating") if isinstance(raw.get("rating"), (int, float)) else None,
            review_count=raw.get("reviewCount") if isinstance(raw.get("reviewCount"), int) else 0,
            photo_names=photo_names_from_legacy(raw),
            favorite=favorite,
            visited=visited,
            source="import",
        )
    except ValidationError:
        log.debug("Skipping invalid legacy spot", exc_info=True)
        return None
    return spot.model_dump(exclude={"id", "created_at", "updated_at"})


def spots_from_legacy_document(doc: dict[str, Any]) -> list[Any]:
    if isinstance(doc.get("spotsJson"), str):
        try:
            parsed = json.loads(doc["spotsJson"])
            return parsed if isinstance(parsed, list) else []
        except json.JSONDecodeError:
            return []
    return doc.get("spots") if isinstance(doc.get("spots"), list) else []

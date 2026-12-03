"""Static Japan geography shared with the frontend (shared/japan-data.json)."""

import json
import os
import random
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

_DEFAULT_DATA_PATH = Path(__file__).resolve().parents[3] / "shared" / "japan-data.json"


@lru_cache
def _data() -> dict[str, Any]:
    path = Path(os.environ.get("JAPAN_DATA_PATH", _DEFAULT_DATA_PATH))
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


@lru_cache
def prefecture_names() -> frozenset[str]:
    return frozenset(p["name"] for p in _data()["prefectures"])


def prefecture_center(name: str) -> tuple[float, float]:
    for p in _data()["prefectures"]:
        if p["name"] == name:
            return p["lat"], p["lng"]
    raise KeyError(name)


def _normalize_city_key(raw: str) -> str:
    key = re.sub(r"\(.*?\)", "", raw.lower())
    key = re.sub(r"[-_\s]+", "", key)
    key = re.sub(r"(ward|city|town|village|prefecture|shi|ku|machi|cho|son)$", "", key)
    return key.strip()


def detect_prefecture(city: str | None) -> str | None:
    """Best-effort city/ward -> prefecture lookup (same algorithm as the legacy client)."""
    if not city:
        return None
    table: dict[str, str] = _data()["cityToPrefecture"]
    trimmed = city.strip()
    lower = trimmed.lower()
    for candidate in (trimmed, lower):
        if candidate in table:
            return table[candidate]
    paren = re.search(r"\(([^)]+)\)", trimmed)
    if paren and paren.group(1).strip().lower() in table:
        return table[paren.group(1).strip().lower()]
    norm = _normalize_city_key(trimmed)
    if norm and norm in table:
        return table[norm]
    for token in re.split(r"[\s,\-/()]+", lower):
        token = re.sub(r"(ku|shi)$", "", token)
        if len(token) >= 3 and token in table:
            return table[token]
    return None


def random_subareas(prefecture: str, count: int, rng: random.Random | None = None) -> list[str]:
    rng = rng or random.Random()  # noqa: S311 - picking sightseeing areas, not crypto
    pool = [
        area
        for area in _data()["prefectureSubareas"].get(prefecture, [])
        if detect_prefecture(area) in (None, prefecture)
    ]
    if not pool:
        return [prefecture]
    rng.shuffle(pool)
    return pool[: min(count, len(pool))]

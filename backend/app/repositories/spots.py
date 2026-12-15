"""Persistence. Firestore layout:

    users/{uid}                         -> user settings document
    users/{uid}/spots/{spotId}          -> one document per spot (no more 1 MiB single blob)

Favorites/visited live on the spot itself and are updated field-by-field, so two devices
toggling different spots never overwrite each other.
"""

import secrets
from datetime import UTC, datetime
from typing import Any, Protocol


def new_spot_id() -> str:
    return "spot_" + secrets.token_urlsafe(12).replace("-", "a").replace("_", "b")


def _now() -> datetime:
    return datetime.now(UTC)


class SpotRepository(Protocol):
    async def list_spots(self, uid: str) -> list[dict[str, Any]]: ...
    async def count_spots(self, uid: str) -> int: ...
    async def existing_keys(self, uid: str) -> set[str]: ...
    async def create_spots(self, uid: str, spots: list[dict[str, Any]]) -> list[dict[str, Any]]: ...
    async def update_spot(self, uid: str, spot_id: str, changes: dict[str, Any]) -> dict[str, Any] | None: ...
    async def delete_spot(self, uid: str, spot_id: str) -> bool: ...
    async def delete_spots(self, uid: str, spot_ids: list[str]) -> list[str]: ...
    async def get_settings(self, uid: str) -> dict[str, Any]: ...
    async def put_settings(self, uid: str, data: dict[str, Any]) -> None: ...
    async def get_legacy_document(self, uid: str, app_id: str) -> dict[str, Any] | None: ...


def dedup_keys(spot: dict[str, Any]) -> set[str]:
    keys = {f"{spot['name'].lower()}|{spot['prefecture'].lower()}"}
    if spot.get("place_id"):
        keys.add(spot["place_id"])
    return keys


class InMemorySpotRepository:
    """Used by tests and for running the API locally without Firestore."""

    def __init__(self) -> None:
        self.spots: dict[str, dict[str, dict[str, Any]]] = {}
        self.settings: dict[str, dict[str, Any]] = {}
        self.legacy: dict[tuple[str, str], dict[str, Any]] = {}

    async def list_spots(self, uid: str) -> list[dict[str, Any]]:
        items = list(self.spots.get(uid, {}).values())
        return sorted(items, key=lambda s: s["created_at"], reverse=True)

    async def count_spots(self, uid: str) -> int:
        return len(self.spots.get(uid, {}))

    async def existing_keys(self, uid: str) -> set[str]:
        keys: set[str] = set()
        for s in self.spots.get(uid, {}).values():
            keys |= dedup_keys(s)
        return keys

    async def create_spots(self, uid: str, spots: list[dict[str, Any]]) -> list[dict[str, Any]]:
        bucket = self.spots.setdefault(uid, {})
        out = []
        for s in spots:
            now = _now()
            doc = {**s, "id": s.get("id") or new_spot_id(), "created_at": now, "updated_at": now}
            bucket[doc["id"]] = doc
            out.append(doc)
        return out

    async def update_spot(self, uid: str, spot_id: str, changes: dict[str, Any]) -> dict[str, Any] | None:
        doc = self.spots.get(uid, {}).get(spot_id)
        if doc is None:
            return None
        doc.update(changes, updated_at=_now())
        return doc

    async def delete_spots(self, uid: str, spot_ids: list[str]) -> list[str]:
        bucket = self.spots.get(uid, {})
        deleted: list[str] = []
        for spot_id in spot_ids:
            if bucket.pop(spot_id, None) is not None:
                deleted.append(spot_id)
        return deleted

    async def delete_spot(self, uid: str, spot_id: str) -> bool:
        return self.spots.get(uid, {}).pop(spot_id, None) is not None

    async def get_settings(self, uid: str) -> dict[str, Any]:
        return dict(self.settings.get(uid, {}))

    async def put_settings(self, uid: str, data: dict[str, Any]) -> None:
        self.settings[uid] = dict(data)

    async def get_legacy_document(self, uid: str, app_id: str) -> dict[str, Any] | None:
        return self.legacy.get((uid, app_id))


class FirestoreSpotRepository:
    def __init__(self, client: Any) -> None:  # google.cloud.firestore.AsyncClient
        self._db = client

    def _spots(self, uid: str):
        return self._db.collection("users").document(uid).collection("spots")

    async def list_spots(self, uid: str) -> list[dict[str, Any]]:
        from google.cloud.firestore import Query

        query = self._spots(uid).order_by("created_at", direction=Query.DESCENDING)
        return [{**d.to_dict(), "id": d.id} async for d in query.stream()]

    async def count_spots(self, uid: str) -> int:
        result = await self._spots(uid).count().get()
        return int(result[0][0].value)

    async def existing_keys(self, uid: str) -> set[str]:
        keys: set[str] = set()
        async for d in self._spots(uid).select(["name", "prefecture", "place_id"]).stream():
            data = d.to_dict()
            if data.get("name") and data.get("prefecture"):
                keys |= dedup_keys(data)
        return keys

    async def create_spots(self, uid: str, spots: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        # Firestore batches cap at 500 writes.
        for start in range(0, len(spots), 450):
            batch = self._db.batch()
            for s in spots[start : start + 450]:
                now = _now()
                doc = {**s, "id": s.get("id") or new_spot_id(), "created_at": now, "updated_at": now}
                batch.set(self._spots(uid).document(doc["id"]), {k: v for k, v in doc.items() if k != "id"})
                out.append(doc)
            await batch.commit()
        return out

    async def delete_spots(self, uid: str, spot_ids: list[str]) -> list[str]:
        refs = {spot_id: self._spots(uid).document(spot_id) for spot_id in spot_ids}

        existing: list[str] = []
        async for snap in self._db.get_all(list(refs.values())):
            if snap.exists:
                existing.append(snap.id)
        if not existing:
            return []
        batch = self._db.batch()
        for spot_id in existing:
            batch.delete(refs[spot_id])
        await batch.commit()
        return existing

    async def update_spot(self, uid: str, spot_id: str, changes: dict[str, Any]) -> dict[str, Any] | None:
        ref = self._spots(uid).document(spot_id)
        snap = await ref.get()
        if not snap.exists:
            return None
        await ref.update({**changes, "updated_at": _now()})
        return {**snap.to_dict(), **changes, "id": spot_id}

    async def delete_spot(self, uid: str, spot_id: str) -> bool:
        ref = self._spots(uid).document(spot_id)
        if not (await ref.get()).exists:
            return False
        await ref.delete()
        return True

    async def get_settings(self, uid: str) -> dict[str, Any]:
        snap = await self._db.collection("users").document(uid).get()
        return (snap.to_dict() or {}).get("settings", {}) if snap.exists else {}

    async def put_settings(self, uid: str, data: dict[str, Any]) -> None:
        await (
            self._db.collection("users")
            .document(uid)
            .set({"settings": data, "updated_at": _now()}, merge=True)
        )

    async def get_legacy_document(self, uid: str, app_id: str) -> dict[str, Any] | None:
        ref = (
            self._db.collection("artifacts")
            .document(app_id)
            .collection("users")
            .document(uid)
            .collection("profile")
            .document("travelData")
        )
        snap = await ref.get()
        return snap.to_dict() if snap.exists else None

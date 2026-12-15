import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.config import Settings, get_settings
from app.deps import Places, Repo
from app.domain.japan import prefecture_center, random_subareas
from app.repositories.spots import dedup_keys
from app.schemas import (
    BulkDeleteRequest,
    BulkDeleteResponse,
    DiscoverRequest,
    DiscoverResponse,
    ManualSpotCreate,
    MigrationResponse,
    Spot,
    SpotUpdate,
)
from app.security import AuthUser, CurrentUser, rate_limit
from app.services.legacy import convert_legacy_spot, spots_from_legacy_document
from app.services.places import PlacesError, infer_vibe

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/spots", tags=["spots"])

PlacesUser = Annotated[CurrentUser, Depends(rate_limit("places"))]
WriteUser = Annotated[CurrentUser, Depends(rate_limit("writes"))]
SettingsDep = Annotated[Settings, Depends(get_settings)]


async def _ensure_capacity(repo: Repo, uid: str, adding: int, settings: Settings) -> int:
    current = await repo.count_spots(uid)
    room = settings.max_spots_per_user - current
    if room <= 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "Spot limit reached, delete some first")
    return min(room, adding)


@router.get("", response_model=list[Spot], response_model_by_alias=True)
async def list_spots(user: AuthUser, repo: Repo) -> list[dict]:
    return await repo.list_spots(user.uid)


@router.post("", response_model=Spot, status_code=status.HTTP_201_CREATED)
async def create_manual_spot(
    body: ManualSpotCreate, user: WriteUser, repo: Repo, settings: SettingsDep
) -> dict:
    await _ensure_capacity(repo, user.uid, 1, settings)
    data = body.model_dump()
    if data["lat"] is None or data["lng"] is None:
        data["lat"], data["lng"] = prefecture_center(body.prefecture)
    created = await repo.create_spots(user.uid, [{**data, "source": "manual", "place_id": ""}])
    return created[0]


@router.post("/discover", response_model=DiscoverResponse)
async def discover_spots(
    body: DiscoverRequest, user: PlacesUser, repo: Repo, places: Places, settings: SettingsDep
) -> DiscoverResponse:
    if not places.configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Place search is not configured")

    wanted = await _ensure_capacity(repo, user.uid, body.count, settings)
    random_mode = not body.area
    areas = random_subareas(body.prefecture, min(4, max(3, body.count))) if random_mode else [body.area]

    buckets = []
    for area in areas:  # sequential: keeps us gentle on quota and simplifies error handling
        try:
            buckets.append(
                await places.search(
                    area=area,
                    prefecture=body.prefecture,
                    category=body.category,
                    max_results=10 if random_mode else 20,
                )
            )
        except PlacesError:
            log.exception("Places search failed for %s / %s", area, body.prefecture)
            if not random_mode:
                raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Place search failed, try again") from None

    # Round-robin across areas so random-prefecture results are actually mixed.
    merged = [b[i] for i in range(max((len(b) for b in buckets), default=0)) for b in buckets if i < len(b)]

    seen = await repo.existing_keys(user.uid)
    to_create = []
    for c in merged:
        if len(to_create) >= wanted:
            break
        doc = {
            "place_id": c.place_id,
            "name": c.name,
            "city": c.city if random_mode else body.area,
            "prefecture": body.prefecture,
            "vibe": infer_vibe(c.types, body.category).value,
            "rating": c.rating,
            "review_count": c.review_count,
            "lat": c.lat,
            "lng": c.lng,
            "description": c.description,
            "photo_names": c.photo_names,
            "note": "",
            "favorite": False,
            "visited": False,
            "excluded": False,
            "source": "places",
        }
        if doc["lat"] is None or doc["lng"] is None:
            doc["lat"], doc["lng"] = prefecture_center(body.prefecture)
        keys = dedup_keys(doc)
        if keys & seen:
            continue
        seen |= keys
        to_create.append(doc)

    created = await repo.create_spots(user.uid, to_create) if to_create else []
    return DiscoverResponse(
        added=[Spot.model_validate(s) for s in created],
        searched_areas=areas,
        exhausted=len(created) < body.count,
    )


@router.patch("/{spot_id}", response_model=Spot)
async def update_spot(spot_id: str, body: SpotUpdate, user: WriteUser, repo: Repo) -> dict:
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Nothing to update")
    if "note" in changes and user.is_anonymous:
        # Guest sessions are throwaway (one device); notes are an account feature.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Create an account to add personal notes")
    updated = await repo.update_spot(user.uid, spot_id, changes)
    if updated is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Spot not found")
    return updated


@router.delete("/{spot_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_spot(spot_id: str, user: WriteUser, repo: Repo) -> Response:
    if not await repo.delete_spot(user.uid, spot_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Spot not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/bulk-delete", response_model=BulkDeleteResponse)
async def bulk_delete_spots(body: BulkDeleteRequest, user: WriteUser, repo: Repo) -> BulkDeleteResponse:
    deleted = await repo.delete_spots(user.uid, body.ids)
    deleted_set = set(deleted)
    not_found = [spot_id for spot_id in body.ids if spot_id not in deleted_set]
    log.info("Bulk delete: requested=%d deleted=%d not_found=%d", len(body.ids), len(deleted), len(not_found))
    return BulkDeleteResponse(deleted=len(deleted), not_found=not_found)


async def _copy_legacy_spots(
    repo: Repo, uid: str, raw_spots: list, fav: dict, vis: dict, settings: Settings
) -> tuple[int, int]:
    seen = await repo.existing_keys(uid)
    room = settings.max_spots_per_user - await repo.count_spots(uid)
    to_create, skipped = [], 0
    for raw in raw_spots:
        legacy_id = raw.get("id") if isinstance(raw, dict) else None
        doc = convert_legacy_spot(raw, favorite=bool(fav.get(legacy_id)), visited=bool(vis.get(legacy_id)))
        if doc is None or len(to_create) >= room or (dedup_keys(doc) & seen):
            skipped += 1
            continue
        seen |= dedup_keys(doc)
        to_create.append(doc)
    if to_create:
        await repo.create_spots(uid, to_create)
    return len(to_create), skipped


@router.post("/migrate-legacy", response_model=MigrationResponse)
async def migrate_legacy(user: WriteUser, repo: Repo, settings: SettingsDep) -> MigrationResponse:
    """One-shot copy from the old artifacts/{appId}/users/{uid}/profile/travelData blob."""
    doc = await repo.get_legacy_document(user.uid, settings.legacy_app_id)
    if not doc:
        return MigrationResponse(found=False, imported=0, skipped=0)
    fav = doc.get("favoriteIds") if isinstance(doc.get("favoriteIds"), dict) else {}
    vis = doc.get("visitedIds") if isinstance(doc.get("visitedIds"), dict) else {}
    imported, skipped = await _copy_legacy_spots(
        repo, user.uid, spots_from_legacy_document(doc), fav, vis, settings
    )
    return MigrationResponse(found=True, imported=imported, skipped=skipped)

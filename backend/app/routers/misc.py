import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.deps import Places, Repo
from app.schemas import PHOTO_NAME_RE, PhotoResolveResponse, UserSettings
from app.security import AuthUser, CurrentUser, rate_limit
from app.services.places import PlacesError

log = logging.getLogger(__name__)
router = APIRouter(tags=["misc"])

WriteUser = Annotated[CurrentUser, Depends(rate_limit("writes"))]


# Cloud Run's front end reserves some paths ending in "z" (like /healthz) and answers them
# itself with a 404, so production health checks use /health. /healthz stays for local use.
@router.get("/health", include_in_schema=False)
@router.get("/healthz", include_in_schema=False)
async def healthz() -> dict:
    return {"status": "ok"}


@router.get("/api/me/settings", response_model=UserSettings)
async def get_user_settings(user: AuthUser, repo: Repo) -> UserSettings:
    raw = await repo.get_settings(user.uid)
    try:
        return UserSettings.model_validate(raw)
    except Exception:
        log.warning("Stored settings for %s failed validation; returning defaults", user.uid)
        return UserSettings()


@router.put("/api/me/settings", response_model=UserSettings)
async def put_user_settings(body: UserSettings, user: WriteUser, repo: Repo) -> UserSettings:
    await repo.put_settings(user.uid, body.model_dump(by_alias=False))
    return body


@router.get("/api/photos/resolve", response_model=PhotoResolveResponse)
async def resolve_photo(
    user: WriteUser,
    places: Places,
    name: Annotated[str, Query(max_length=1400)],
    width: Annotated[int, Query(ge=100, le=1600)] = 900,
) -> PhotoResolveResponse:
    """Swap a Places photo name for a temporary key-less image URL."""
    if not PHOTO_NAME_RE.match(name):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid photo name")
    if not places.configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Photos are not configured")
    try:
        uri = await places.resolve_photo(name, width)
    except PlacesError:
        log.exception("Photo resolve failed")
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Could not load photo") from None
    return PhotoResolveResponse(photo_uri=uri)

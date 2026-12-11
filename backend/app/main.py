import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.repositories.spots import FirestoreSpotRepository, InMemorySpotRepository, SpotRepository
from app.routers import misc, spots
from app.services.places import PlacesClient

log = logging.getLogger("japan_roulette")


def _init_firebase(settings: Settings) -> None:
    """Token verification needs the Firebase app even when storage is in memory."""
    if settings.environment == "test":
        return
    if not settings.firebase_project_id:
        log.error("FIREBASE_PROJECT_ID is not set: every authenticated request will be rejected")
        return
    import firebase_admin

    if not firebase_admin._apps:
        firebase_admin.initialize_app(options={"projectId": settings.firebase_project_id})


def _build_repo(settings: Settings) -> SpotRepository:
    if settings.environment == "test" or settings.storage_backend == "memory":
        log.warning("STORAGE_BACKEND=memory: data is NOT persisted and is lost on restart")
        return InMemorySpotRepository()
    if not settings.firebase_project_id:
        raise RuntimeError("Set FIREBASE_PROJECT_ID, or STORAGE_BACKEND=memory for a quick local run")
    from firebase_admin import firestore_async

    return FirestoreSpotRepository(firestore_async.client())


def create_app(
    settings: Settings | None = None,
    repo: SpotRepository | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        http = http_client or httpx.AsyncClient(timeout=settings.places_timeout_seconds)
        _init_firebase(settings)
        app.state.repo = repo or _build_repo(settings)
        app.state.places = PlacesClient(settings.gmaps_api_key.get_secret_value(), http)
        if not settings.gmaps_api_key.get_secret_value():
            log.warning("GMAPS_API_KEY is empty: place search and photos are disabled")
        yield
        if http_client is None:
            await http.aclose()

    app = FastAPI(
        title="Japan Day-Trip Roulette API",
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=False,  # we use bearer tokens, not cookies
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Firebase-AppCheck"],
        max_age=600,
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Cache-Control", "no-store")
        if settings.is_production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
        return response

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        log.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})

    app.include_router(misc.router)
    app.include_router(spots.router)
    return app


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = create_app()

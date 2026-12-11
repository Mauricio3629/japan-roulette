import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import Settings, get_settings
from app.firebase_tokens import InvalidIdToken
from app.main import create_app
from app.repositories.spots import InMemorySpotRepository
from app.security import get_token_verifier, limiter


class FakeVerifier:
    """Tokens look like 'user:<uid>' or 'anon:<uid>'. Anything else is rejected."""

    def verify_id_token(self, token: str) -> dict:
        kind, _, uid = token.partition(":")
        if kind not in ("user", "anon") or not uid:
            raise InvalidIdToken("bad token")
        provider = "anonymous" if kind == "anon" else "password"
        return {
            "uid": uid,
            "email": f"{uid}@example.com" if kind == "user" else None,
            "firebase": {"sign_in_provider": provider},
        }

    def verify_app_check(self, token: str) -> dict:
        if token != "good-appcheck":
            raise ValueError("bad app check")
        return {}


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,  # never read the developer's real .env in tests
        environment="test",
        # Pinned explicitly so exported env vars on a dev machine can't change test behaviour.
        enforce_app_check=False,
        allow_anonymous_users=True,
        check_token_revocation=True,
        gmaps_api_key=SecretStr("test-key"),
        allowed_origins=["http://localhost:5173"],
        rate_limit_places_per_minute=5,
        rate_limit_places_per_minute_anonymous=2,
        max_spots_per_user=50,
    )


@pytest.fixture
def repo() -> InMemorySpotRepository:
    return InMemorySpotRepository()


@pytest.fixture
def client(settings, repo):
    limiter.reset()
    app = create_app(settings=settings, repo=repo, http_client=httpx.AsyncClient())
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_token_verifier] = lambda: FakeVerifier()
    with TestClient(app) as c:
        yield c


def auth(uid: str = "alice", anon: bool = False) -> dict:
    return {"Authorization": f"Bearer {'anon' if anon else 'user'}:{uid}"}

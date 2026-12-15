"""Authentication (Firebase ID tokens + optional App Check) and per-user rate limiting."""

import logging
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Annotated, Protocol

from fastapi import Depends, Header, HTTPException, status
from fastapi.concurrency import run_in_threadpool

from app.config import Settings, get_settings
from app.firebase_tokens import FirebaseCertCache, InvalidIdToken, verify_firebase_id_token

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class CurrentUser:
    uid: str
    email: str | None
    is_anonymous: bool


class TokenVerifier(Protocol):
    def verify_id_token(self, token: str) -> dict: ...
    def verify_app_check(self, token: str) -> dict: ...


class FirebaseTokenVerifier:
    """Production verifier. Tests swap in a fake through the get_token_verifier dependency."""

    def __init__(self, project_id: str, check_revoked: bool, certs: FirebaseCertCache) -> None:
        self._project_id = project_id
        self._check_revoked = check_revoked
        self._certs = certs

    def verify_id_token(self, token: str) -> dict:
        claims = verify_firebase_id_token(token, self._project_id, self._certs)
        if self._check_revoked:
            # Needs Google Cloud credentials (present on Cloud Run).
            from firebase_admin import auth

            auth.verify_id_token(token, check_revoked=True)
        return claims

    def verify_app_check(self, token: str) -> dict:
        from firebase_admin import app_check

        return app_check.verify_token(token)


_certs = FirebaseCertCache()


def get_token_verifier(settings: Annotated[Settings, Depends(get_settings)]) -> TokenVerifier:
    return FirebaseTokenVerifier(settings.firebase_project_id, settings.check_token_revocation, _certs)


_UNAUTHORIZED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Invalid or missing credentials",
    headers={"WWW-Authenticate": "Bearer"},
)


async def get_current_user(
    settings: Annotated[Settings, Depends(get_settings)],
    verifier: Annotated[TokenVerifier, Depends(get_token_verifier)],
    authorization: Annotated[str | None, Header()] = None,
    x_firebase_appcheck: Annotated[str | None, Header()] = None,
) -> CurrentUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _UNAUTHORIZED
    token = authorization.split(" ", 1)[1].strip()

    try:
        claims = await run_in_threadpool(verifier.verify_id_token, token)
    except InvalidIdToken as exc:
        # Expected (expired, forged, wrong project...): one line, no stack trace, never the token.
        log.info("Rejected ID token: %s", exc)
        raise _UNAUTHORIZED from None
    except Exception:  # e.g. revocation check failures: unusual, worth a full trace
        log.warning("ID token verification error", exc_info=True)
        raise _UNAUTHORIZED from None

    if settings.enforce_app_check:
        if not x_firebase_appcheck:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "App Check token required")
        try:
            await run_in_threadpool(verifier.verify_app_check, x_firebase_appcheck)
        except Exception:
            log.info("Rejected App Check token", exc_info=True)
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid App Check token") from None

    provider = (claims.get("firebase") or {}).get("sign_in_provider")
    is_anonymous = provider == "anonymous"
    if is_anonymous and not settings.allow_anonymous_users:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Create an account to use this feature")

    return CurrentUser(uid=claims["uid"], email=claims.get("email"), is_anonymous=is_anonymous)


AuthUser = Annotated[CurrentUser, Depends(get_current_user)]


# --------------------------------------------------------------------------- rate limiting


class SlidingWindowRateLimiter:
    """In-memory, per-instance limiter.

    Good enough for a single Cloud Run instance; the hard backstop is the daily quota
    configured on the Google Cloud key. Swap for Redis/Firestore counters if you scale out.
    """

    def __init__(self, window_seconds: float = 60.0) -> None:
        self._window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int) -> float | None:
        """Register a hit. Returns None if allowed, else seconds until a slot frees up."""
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] >= self._window:
                q.popleft()
            if len(q) >= limit:
                return self._window - (now - q[0])
            q.append(now)
            return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = SlidingWindowRateLimiter()


def rate_limit(bucket: str):
    """Dependency factory: `Depends(rate_limit("places"))`."""

    async def _dep(user: AuthUser, settings: Annotated[Settings, Depends(get_settings)]) -> CurrentUser:
        if bucket == "places":
            limit = (
                settings.rate_limit_places_per_minute_anonymous
                if user.is_anonymous
                else settings.rate_limit_places_per_minute
            )
        else:
            limit = settings.rate_limit_writes_per_minute
        retry_after = limiter.hit(f"{bucket}:{user.uid}", limit)
        if retry_after is not None:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Too many requests, slow down a bit",
                headers={"Retry-After": str(int(retry_after) + 1)},
            )
        return user

    return _dep

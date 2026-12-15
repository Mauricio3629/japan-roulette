"""Firebase ID token verification without Google Cloud credentials.

Verifying a Firebase ID token only needs Google's *public* signing certificates, so it works
on a laptop with nothing configured. (firebase_admin.auth.verify_id_token insists on
credentials even when it doesn't use them.) Docs:
https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library
"""

import logging
import re
import threading
import time

import httpx
import jwt
from cryptography.x509 import load_pem_x509_certificate

CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_MAX_AGE_RE = re.compile(r"max-age=(\d+)")
# Unknown key IDs can be sent by anyone, so they may trigger at most one re-download per minute.
MIN_REFRESH_INTERVAL = 60.0

log = logging.getLogger(__name__)


class InvalidIdToken(Exception):
    pass


class FirebaseCertCache:
    """Caches Google's public certs for as long as their Cache-Control header allows."""

    def __init__(
        self,
        url: str = CERTS_URL,
        http: httpx.Client | None = None,
        clock=time.monotonic,
    ) -> None:
        self._url = url
        self._http = http or httpx.Client(timeout=5)
        self._clock = clock
        self._keys: dict[str, object] = {}
        self._expires = 0.0
        self._last_refresh = float("-inf")
        self._lock = threading.Lock()

    def key_for(self, kid: str):
        with self._lock:
            now = self._clock()
            expired = now >= self._expires
            # Google rotates keys, so an unknown kid *may* be legit: re-check, but rate-limited
            # so a flood of forged tokens can't turn us into a cert-downloading machine.
            unknown_and_allowed = kid not in self._keys and now - self._last_refresh >= MIN_REFRESH_INTERVAL
            if expired or unknown_and_allowed:
                self._refresh(now, keep_old=not expired)
            key = self._keys.get(kid)
        if key is None:
            raise InvalidIdToken("unknown signing key")
        return key

    def _refresh(self, now: float, keep_old: bool) -> None:
        self._last_refresh = now
        try:
            resp = self._http.get(self._url)
            resp.raise_for_status()
            keys = {
                kid: load_pem_x509_certificate(pem.encode()).public_key() for kid, pem in resp.json().items()
            }
        except Exception as exc:
            if keep_old and self._keys:
                log.warning("Could not refresh Firebase certs (%s); keeping cached keys", type(exc).__name__)
                return
            raise InvalidIdToken("could not fetch signing keys") from exc
        self._keys = keys
        match = _MAX_AGE_RE.search(resp.headers.get("cache-control", ""))
        self._expires = now + (int(match.group(1)) if match else 3600)


def verify_firebase_id_token(token: str, project_id: str, certs: FirebaseCertCache) -> dict:
    """Checks signature, algorithm, audience, issuer, expiry and subject. Returns claims + 'uid'."""
    if not project_id:
        raise InvalidIdToken("FIREBASE_PROJECT_ID is not configured")
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise InvalidIdToken("malformed token") from exc
    if header.get("alg") != "RS256" or not header.get("kid"):
        raise InvalidIdToken("unexpected token header")
    try:
        claims = jwt.decode(
            token,
            key=certs.key_for(header["kid"]),
            algorithms=["RS256"],
            audience=project_id,
            issuer=f"https://securetoken.google.com/{project_id}",
            leeway=10,
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except jwt.PyJWTError as exc:
        raise InvalidIdToken(str(exc)) from exc
    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub or len(sub) > 128:
        raise InvalidIdToken("bad subject")
    if claims.get("auth_time", 0) > time.time() + 10:
        raise InvalidIdToken("auth_time in the future")
    return {**claims, "uid": sub}

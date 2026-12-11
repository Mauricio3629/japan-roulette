"""Real RS256 tokens signed with a throwaway key, verified the way production does it."""

import datetime as dt
import time

import httpx
import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from app.firebase_tokens import FirebaseCertCache, InvalidIdToken, verify_firebase_id_token

PROJECT = "demo-project"


def _keypair():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test")])
    now = dt.datetime.now(dt.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(now - dt.timedelta(days=1))
        .not_valid_after(now + dt.timedelta(days=1))
        .sign(key, hashes.SHA256())
    )
    pem_key = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    return pem_key, cert.public_bytes(serialization.Encoding.PEM).decode()


SIGNING_KEY, CERT_PEM = _keypair()
OTHER_KEY, _ = _keypair()


@pytest.fixture
def certs():
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(200, json={"kid1": CERT_PEM}, headers={"cache-control": "public, max-age=600"})

    cache = FirebaseCertCache(
        url="https://certs.test", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    cache.calls = calls
    return cache


def token(key=SIGNING_KEY, kid="kid1", **overrides) -> str:
    now = int(time.time())
    claims = {
        "iss": f"https://securetoken.google.com/{PROJECT}",
        "aud": PROJECT,
        "sub": "user-123",
        "iat": now,
        "exp": now + 3600,
        "auth_time": now,
        "firebase": {"sign_in_provider": "password"},
    } | overrides
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": kid})


def test_valid_token_and_cert_caching(certs):
    claims = verify_firebase_id_token(token(), PROJECT, certs)
    assert claims["uid"] == "user-123"
    verify_firebase_id_token(token(), PROJECT, certs)
    assert certs.calls["n"] == 1  # second call served from cache


@pytest.mark.parametrize(
    "bad",
    [
        {"key": OTHER_KEY},  # forged signature
        {"kid": "unknown"},
        {"aud": "someone-elses-project"},
        {"iss": "https://securetoken.google.com/someone-elses-project"},
        {"exp": int(time.time()) - 3600},  # expired
        {"sub": ""},
        {"sub": None},  # missing
    ],
)
def test_rejects_bad_tokens(certs, bad):
    with pytest.raises(InvalidIdToken):
        verify_firebase_id_token(token(**bad), PROJECT, certs)


def test_rejects_alg_none_and_garbage(certs):
    unsigned = jwt.encode({"sub": "x", "aud": PROJECT}, None, algorithm="none")
    for t in [unsigned, "not.a.jwt", ""]:
        with pytest.raises(InvalidIdToken):
            verify_firebase_id_token(t, PROJECT, certs)


def test_requires_project_id(certs):
    with pytest.raises(InvalidIdToken):
        verify_firebase_id_token(token(), "", certs)


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _counting_cache(clock, fail: dict | None = None):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if fail and fail.get("on"):
            return httpx.Response(503)
        return httpx.Response(200, json={"kid1": CERT_PEM}, headers={"cache-control": "max-age=600"})

    cache = FirebaseCertCache(
        url="https://certs.test", http=httpx.Client(transport=httpx.MockTransport(handler)), clock=clock
    )
    return cache, calls


def test_forged_kids_cannot_flood_cert_downloads():
    clock = FakeClock()
    cache, calls = _counting_cache(clock)
    verify_firebase_id_token(token(), PROJECT, cache)  # first fetch
    for i in range(50):
        with pytest.raises(InvalidIdToken):
            verify_firebase_id_token(token(kid=f"forged-{i}"), PROJECT, cache)
    assert calls["n"] == 1  # certs were just downloaded: no re-check at all
    clock.now += 61
    for i in range(50):
        with pytest.raises(InvalidIdToken):
            verify_firebase_id_token(token(kid=f"late-{i}"), PROJECT, cache)
    assert calls["n"] == 2  # at most one re-check per minute, however many forged tokens arrive


def test_expired_cache_always_refreshes():
    clock = FakeClock()
    cache, calls = _counting_cache(clock)
    verify_firebase_id_token(token(), PROJECT, cache)
    clock.now += 601  # past max-age
    verify_firebase_id_token(token(), PROJECT, cache)
    assert calls["n"] == 2


def test_refresh_failure_keeps_valid_cached_keys():
    clock = FakeClock()
    fail = {"on": False}
    cache, _ = _counting_cache(clock, fail)
    verify_firebase_id_token(token(), PROJECT, cache)
    fail["on"] = True
    clock.now += 61
    with pytest.raises(InvalidIdToken):  # unknown kid -> refresh fails, but no crash
        verify_firebase_id_token(token(kid="new"), PROJECT, cache)
    assert verify_firebase_id_token(token(), PROJECT, cache)["uid"] == "user-123"  # old key still works

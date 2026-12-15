import re

import httpx
import respx

from app.schemas import PHOTO_NAME_RE
from app.services.legacy import photo_names_from_legacy
from tests.conftest import auth

SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"


def place(pid: str, name: str, rating: float, pref: str = "Tokyo", ward: str = "Shibuya") -> dict:
    return {
        "id": pid,
        "displayName": {"text": name},
        "formattedAddress": f"1-1 {ward}, {pref}, Japan",
        "addressComponents": [
            {"longText": ward, "types": ["sublocality_level_1"]},
            {"longText": pref, "types": ["administrative_area_level_1"]},
        ],
        "location": {"latitude": 35.66, "longitude": 139.70},
        "rating": rating,
        "userRatingCount": 100,
        "types": ["restaurant"],
        "photos": [{"name": f"places/{pid}/photos/PH{pid}"}],
    }


# --------------------------------------------------------------------------- auth


def test_requires_bearer_token(client):
    assert client.get("/api/spots").status_code == 401
    assert client.get("/api/spots", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_health_is_public_and_has_security_headers(client):
    r = client.get("/health")
    assert r.status_code == 200 and client.get("/healthz").status_code == 200
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"


def test_app_check_enforced_when_enabled(client, settings):
    settings.enforce_app_check = True
    assert client.get("/api/spots", headers=auth()).status_code == 401
    ok = {**auth(), "X-Firebase-AppCheck": "good-appcheck"}
    assert client.get("/api/spots", headers=ok).status_code == 200


def test_anonymous_can_be_blocked(client, settings):
    settings.allow_anonymous_users = False
    assert client.get("/api/spots", headers=auth(anon=True)).status_code == 403


# --------------------------------------------------------------------------- manual spots / isolation


def test_manual_spot_crud_and_user_isolation(client):
    body = {"name": "Fuglen Tokyo", "city": "Shibuya-ku", "prefecture": "Tokyo", "vibe": "Cafes & Sweets"}
    r = client.post("/api/spots", json=body, headers=auth("alice"))
    assert r.status_code == 201, r.text
    spot = r.json()
    assert spot["source"] == "manual" and spot["lat"] and "photoNames" in spot

    # Bob cannot see or touch Alice's spot
    assert client.get("/api/spots", headers=auth("bob")).json() == []
    assert (
        client.patch(f"/api/spots/{spot['id']}", json={"visited": True}, headers=auth("bob")).status_code
        == 404
    )
    assert client.delete(f"/api/spots/{spot['id']}", headers=auth("bob")).status_code == 404

    r = client.patch(f"/api/spots/{spot['id']}", json={"favorite": True}, headers=auth("alice"))
    assert r.json()["favorite"] is True and r.json()["visited"] is False
    assert client.delete(f"/api/spots/{spot['id']}", headers=auth("alice")).status_code == 204
    assert client.get("/api/spots", headers=auth("alice")).json() == []


def test_rejects_city_prefecture_mismatch_and_unknown_fields(client):
    bad_pair = {"name": "X", "city": "Kamakura", "prefecture": "Tokyo", "vibe": "Scenic & Views"}
    r = client.post("/api/spots", json=bad_pair, headers=auth())
    assert r.status_code == 422 and "Kanagawa" in r.text

    sneaky = {"name": "X", "city": "Shibuya", "prefecture": "Tokyo", "vibe": "Scenic & Views", "rating": 5}
    assert client.post("/api/spots", json=sneaky, headers=auth()).status_code == 422

    assert (
        client.post(
            "/api/spots",
            json={"name": "X", "city": "Y", "prefecture": "Atlantis", "vibe": "Scenic & Views"},
            headers=auth(),
        ).status_code
        == 422
    )


def test_spot_limit(client, settings):
    settings.max_spots_per_user = 1
    body = {"name": "A", "city": "Shibuya", "prefecture": "Tokyo", "vibe": "Scenic & Views"}
    assert client.post("/api/spots", json=body, headers=auth()).status_code == 201
    assert client.post("/api/spots", json={**body, "name": "B"}, headers=auth()).status_code == 409


# --------------------------------------------------------------------------- discover (Places proxy)


@respx.mock
def test_discover_ranks_filters_dedups_and_never_leaks_key(client):
    route = respx.post(SEARCH_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "places": [
                    place("p1", "Okay Ramen", 4.2),
                    place("p2", "Great Ramen", 4.8),
                    place("p3", "Osaka Imposter", 4.9, pref="Osaka"),
                ]
            },
        )
    )
    body = {"prefecture": "Tokyo", "area": "Shibuya-ku", "category": "Food & Ramen", "count": 5}
    r = client.post("/api/spots/discover", json=body, headers=auth())
    assert r.status_code == 200, r.text
    data = r.json()
    assert [s["name"] for s in data["added"]] == ["Great Ramen", "Okay Ramen"]  # 4.5+ first, Osaka dropped
    assert data["exhausted"] is True
    assert "test-key" not in r.text and "key=" not in r.text
    assert data["added"][0]["photoNames"] == ["places/p2/photos/PHp2"]

    sent = route.calls.last.request
    assert sent.headers["X-Goog-Api-Key"] == "test-key"
    assert b"Shibuya-ku, Tokyo, Japan" in sent.content

    # Second identical search adds nothing new
    again = client.post("/api/spots/discover", json=body, headers=auth()).json()
    assert again["added"] == []


@respx.mock
def test_discover_upstream_error_is_generic(client):
    respx.post(SEARCH_URL).mock(return_value=httpx.Response(403, text="API key invalid: AIzaSECRET"))
    r = client.post("/api/spots/discover", json={"prefecture": "Tokyo", "area": "Shibuya"}, headers=auth())
    assert r.status_code == 502
    assert "AIza" not in r.text


@respx.mock
def test_discover_random_prefecture_mode(client):
    respx.post(SEARCH_URL).mock(
        return_value=httpx.Response(
            200, json={"places": [place("k1", "Temple", 4.7, pref="Kyoto", ward="Higashiyama")]}
        )
    )
    r = client.post("/api/spots/discover", json={"prefecture": "Kyoto", "count": 3}, headers=auth())
    assert r.status_code == 200
    assert 3 <= len(r.json()["searchedAreas"]) <= 4
    assert r.json()["added"][0]["city"] == "Higashiyama"


def test_discover_rate_limited_per_user(client):
    with respx.mock:
        respx.post(SEARCH_URL).mock(return_value=httpx.Response(200, json={"places": []}))
        body = {"prefecture": "Tokyo", "area": "Shibuya"}
        codes = [
            client.post("/api/spots/discover", json=body, headers=auth(anon=True, uid="g")).status_code
            for _ in range(3)
        ]
        assert codes == [200, 200, 429]
        # another user is unaffected
        assert client.post("/api/spots/discover", json=body, headers=auth("other")).status_code == 200


# --------------------------------------------------------------------------- photos


@respx.mock
def test_photo_resolve_returns_keyless_uri(client):
    respx.get(re.compile(r"https://places\.googleapis\.com/v1/places/p1/photos/X/media.*")).mock(
        return_value=httpx.Response(200, json={"photoUri": "https://lh3.googleusercontent.com/abc"})
    )
    r = client.get("/api/photos/resolve", params={"name": "places/p1/photos/X"}, headers=auth())
    assert r.status_code == 200 and r.json() == {"photoUri": "https://lh3.googleusercontent.com/abc"}


def test_photo_resolve_rejects_path_tricks(client):
    for name in ["../../v1/places:searchText", "places/p1/photos/X?key=1", "https://evil.com/x"]:
        assert client.get("/api/photos/resolve", params={"name": name}, headers=auth()).status_code == 422


# --------------------------------------------------------------------------- import & legacy migration


LEGACY_SPOT = {
    "id": "spot_1",
    "placeId": "ChIJabc",
    "name": "Senso-ji",
    "city": "Taito-ku",
    "prefecture": "Tokyo",
    "vibe": "Temples & Shrines",
    "rating": 4.6,
    "photoUrls": [
        "https://places.googleapis.com/v1/places/ChIJabc/photos/AAA/media?maxWidthPx=900&key=AIzaLEAK"
    ],
}


def test_photo_names_strip_leaked_keys():
    names = photo_names_from_legacy(LEGACY_SPOT)
    assert names == ["places/ChIJabc/photos/AAA"] and PHOTO_NAME_RE.match(names[0])


def test_import_endpoint_is_gone(client):
    assert client.post("/api/spots/import", json={"spots": []}, headers=auth()).status_code in (404, 405)


def test_migrate_legacy_skips_garbage_dedups_and_strips_keys(client, repo):
    import json

    repo.legacy[("alice", "japan-daytrip-roulette")] = {
        "spotsJson": json.dumps(
            [LEGACY_SPOT, LEGACY_SPOT, {"name": "<script>", "prefecture": "Mars"}, "junk"]
        ),
        "favoriteIds": {"spot_1": True},
        "visitedIds": {},
    }
    r = client.post("/api/spots/migrate-legacy", headers=auth("alice"))
    assert r.json() == {"found": True, "imported": 1, "skipped": 3}
    spots = client.get("/api/spots", headers=auth("alice")).json()
    assert spots[0]["favorite"] is True and "AIza" not in str(spots)


def test_migrate_legacy_blob(client, repo):
    import json

    repo.legacy[("alice", "japan-daytrip-roulette")] = {
        "spotsJson": json.dumps([LEGACY_SPOT]),
        "visitedIds": {"spot_1": True},
        "favoriteIds": {},
    }
    r = client.post("/api/spots/migrate-legacy", headers=auth("alice"))
    assert r.json() == {"found": True, "imported": 1, "skipped": 0}
    assert client.get("/api/spots", headers=auth("alice")).json()[0]["visited"] is True
    assert client.post("/api/spots/migrate-legacy", headers=auth("bob")).json()["found"] is False


# --------------------------------------------------------------------------- settings


def test_settings_roundtrip_and_validation(client):
    assert client.get("/api/me/settings", headers=auth()).json()["activeStationId"] == "tokyo-station"
    body = {
        "customStations": [
            {"id": "st1", "name": "Nakameguro", "prefecture": "Tokyo", "lat": 35.64, "lng": 139.69}
        ],
        "activeStationId": "st1",
        "recentAreas": [{"city": "Kamakura", "prefecture": "Kanagawa"}],
        "recentWinnerIds": [],
    }
    assert client.put("/api/me/settings", json=body, headers=auth()).status_code == 200
    assert client.get("/api/me/settings", headers=auth()).json()["customStations"][0]["name"] == "Nakameguro"
    too_many = {**body, "recentAreas": [body["recentAreas"][0]] * 5}
    assert client.put("/api/me/settings", json=too_many, headers=auth()).status_code == 422


def test_token_revocation_flag_reaches_verifier():
    from app.config import Settings
    from app.security import get_token_verifier

    assert get_token_verifier(Settings(_env_file=None, check_token_revocation=False))._check_revoked is False
    assert get_token_verifier(Settings(_env_file=None))._check_revoked is True


# --------------------------------------------------------------------------- personal notes


def _manual_spot(client, uid: str, anon: bool = False) -> dict:
    body = {"name": "Senso-ji", "city": "Taito-ku", "prefecture": "Tokyo", "vibe": "Temples & Shrines"}
    r = client.post("/api/spots", json=body, headers=auth(uid, anon=anon))
    assert r.status_code == 201, r.text
    return r.json()


def test_registered_user_can_add_edit_and_clear_note(client):
    spot = _manual_spot(client, "alice")
    assert spot["note"] == ""
    note = "Go early (7am) before the crowds. Try the ningyo-yaki on Nakamise."
    r = client.patch(f"/api/spots/{spot['id']}", json={"note": f"  {note}  "}, headers=auth("alice"))
    assert r.status_code == 200 and r.json()["note"] == note  # trimmed
    assert client.get("/api/spots", headers=auth("alice")).json()[0]["note"] == note
    # editing the note leaves favorite/visited alone
    client.patch(f"/api/spots/{spot['id']}", json={"favorite": True}, headers=auth("alice"))
    assert client.get("/api/spots", headers=auth("alice")).json()[0]["note"] == note
    # "" clears it
    r = client.patch(f"/api/spots/{spot['id']}", json={"note": ""}, headers=auth("alice"))
    assert r.json()["note"] == ""


def test_guests_cannot_write_notes_but_can_still_toggle(client):
    spot = _manual_spot(client, "guest1", anon=True)
    r = client.patch(f"/api/spots/{spot['id']}", json={"note": "hello"}, headers=auth("guest1", anon=True))
    assert r.status_code == 403 and "account" in r.json()["detail"]
    r = client.patch(f"/api/spots/{spot['id']}", json={"visited": True}, headers=auth("guest1", anon=True))
    assert r.status_code == 200


def test_note_limits_and_isolation(client):
    spot = _manual_spot(client, "alice")
    too_long = client.patch(f"/api/spots/{spot['id']}", json={"note": "x" * 1001}, headers=auth("alice"))
    assert too_long.status_code == 422
    # Bob can't write a note on Alice's spot
    assert (
        client.patch(f"/api/spots/{spot['id']}", json={"note": "hi"}, headers=auth("bob")).status_code == 404
    )
    # Google's description is not user-editable any more
    r = client.patch(f"/api/spots/{spot['id']}", json={"description": "hacked"}, headers=auth("alice"))
    assert r.status_code == 422


def test_bulk_delete_removes_several_and_reports_missing(client):
    a = _manual_spot(client, "alice")
    b = _manual_spot(client, "alice")
    keep = _manual_spot(client, "alice")

    r = client.post(
        "/api/spots/bulk-delete",
        json={"ids": [a["id"], b["id"], "ghost"]},
        headers=auth("alice"),
    )
    assert r.status_code == 200, r.text
    assert r.json() == {"deleted": 2, "notFound": ["ghost"]}

    remaining = [s["id"] for s in client.get("/api/spots", headers=auth("alice")).json()]
    assert remaining == [keep["id"]]


def test_bulk_delete_cannot_touch_other_users_spots(client):
    a = _manual_spot(client, "alice")
    b = _manual_spot(client, "bob")

    r = client.post(
        "/api/spots/bulk-delete",
        json={"ids": [a["id"], b["id"]]},
        headers=auth("alice"),
    )
    assert r.status_code == 200
    assert r.json() == {"deleted": 1, "notFound": [b["id"]]}
    bob_ids = [s["id"] for s in client.get("/api/spots", headers=auth("bob")).json()]
    assert bob_ids == [b["id"]]


def test_bulk_delete_counts_duplicates_once(client):
    a = _manual_spot(client, "alice")

    r = client.post(
        "/api/spots/bulk-delete",
        json={"ids": [a["id"], a["id"], a["id"]]},
        headers=auth("alice"),
    )
    assert r.status_code == 200
    assert r.json() == {"deleted": 1, "notFound": []}


def test_bulk_delete_validates_input(client):
    r = client.post("/api/spots/bulk-delete", json={"ids": []}, headers=auth("alice"))
    assert r.status_code == 422
    r = client.post("/api/spots/bulk-delete", json={"ids": ["x"] * 201}, headers=auth("alice"))
    assert r.status_code == 422
    r = client.post("/api/spots/bulk-delete", json={"ids": ["../hack"]}, headers=auth("alice"))
    assert r.status_code == 422


def test_bulk_delete_requires_auth(client):
    r = client.post("/api/spots/bulk-delete", json={"ids": ["x"]})
    assert r.status_code == 401


def test_new_spots_are_not_excluded(client):
    spot = _manual_spot(client, "alice")
    assert spot["excluded"] is False


def test_can_exclude_and_include_again(client):
    spot = _manual_spot(client, "alice")
    url = f"/api/spots/{spot['id']}"

    r = client.patch(url, json={"excluded": True}, headers=auth("alice"))
    assert r.status_code == 200, r.text
    assert client.get("/api/spots", headers=auth("alice")).json()[0]["excluded"] is True

    r = client.patch(url, json={"excluded": False}, headers=auth("alice"))
    assert r.status_code == 200, r.text
    assert client.get("/api/spots", headers=auth("alice")).json()[0]["excluded"] is False


def test_guests_can_mark_not_for_me(client):
    spot = _manual_spot(client, "guest1", anon=True)
    r = client.patch(
        f"/api/spots/{spot['id']}",
        json={"excluded": True},
        headers=auth("guest1", anon=True),
    )
    assert r.status_code == 200, r.text
    assert r.json()["excluded"] is True


def test_toggling_favorite_keeps_excluded(client):
    spot = _manual_spot(client, "alice")
    url = f"/api/spots/{spot['id']}"

    # Arrange: the spot is "Not for me" and visited
    r = client.patch(url, json={"excluded": True, "visited": True}, headers=auth("alice"))
    assert r.status_code == 200, r.text
    assert r.json()["excluded"] is True
    assert r.json()["visited"] is True

    # Act: change ONLY favorite
    r = client.patch(url, json={"favorite": True}, headers=auth("alice"))

    # Assert: what I asked for changed, and nothing else did
    assert r.status_code == 200, r.text
    assert r.json()["favorite"] is True
    assert r.json()["excluded"] is True
    assert r.json()["visited"] is True

# Japan Day-Trip Roulette — API (FastAPI)

The backend for the React app. Its main job is to keep the Google Maps key **on the server**:
it checks who is calling, validates every request, and sends requests on to Google Places (New).

```
React (Firebase Auth) ──Bearer ID token──► FastAPI (Cloud Run) ──► Places API (New)
                                              │
                                              └──► Firestore: users/{uid}/spots/{spotId}
```

## What changed from the single-file app

| Before (`index.html`) | Now |
|---|---|
| Maps key hardcoded in the JS and written into every photo URL | Key lives only in Secret Manager. The client gets `photoNames`, and `GET /api/photos/resolve` returns an image URL **without the key** |
| All spots stored as one JSON string in a single doc (1 MiB limit, last write wins) | One document per spot. Favorite/visited are updated field by field |
| Imported backups went in with no validation | Pydantic validates everything: 47 prefectures, city↔prefecture, lengths, coordinates, max 1,000 spots |
| No limits | Per-user rate limit (anonymous users get a stricter one), optional App Check |
| Raw Firebase/Google errors shown to the user | Generic messages. Details only go to the logs |

## Endpoints

All of them require `Authorization: Bearer <Firebase ID token>`, plus `X-Firebase-AppCheck` if `ENFORCE_APP_CHECK=true`.

| Method | Path | Description |
|---|---|---|
| GET | `/api/spots` | List the user's spots |
| POST | `/api/spots` | Create a manual spot |
| POST | `/api/spots/discover` | Search Places, rank (4.5★+ first), dedup, and save |
| PATCH | `/api/spots/{id}` | `favorite`, `visited`, `description` |
| DELETE | `/api/spots/{id}` | Delete |
| POST | `/api/spots/import` | Import a JSON backup from the old app |
| POST | `/api/spots/migrate-legacy` | Copy data from `artifacts/{appId}/users/{uid}/profile/travelData` |
| GET/PUT | `/api/me/settings` | Custom stations, active station, recent areas |
| GET | `/api/photos/resolve?name=places/…/photos/…` | Temporary image URL without the key |

Interactive docs at `http://localhost:8000/docs` (turned off in production).

## Local development

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # leave FIREBASE_PROJECT_ID empty for in-memory storage
uvicorn app.main:app --reload
pytest -q
```

To use real Firestore locally: `gcloud auth application-default login` and set `FIREBASE_PROJECT_ID`.

## Google Cloud security (do this before deploying)

1. **Rotate the old key** (`AIzaSyB3Df…`). It is in the repo history, so treat it as compromised.
2. Create **two** keys:
   - *Server* (`GMAPS_API_KEY`): API restriction = Places API (New) only. Store it in Secret Manager.
   - The browser no longer needs a Maps key.
3. Set a **daily quota** for Places API and a **budget alert** in Billing.
4. Deploy `firestore.rules` from the repo root: `firebase deploy --only firestore:rules`.
5. (Recommended) Turn on **App Check** with reCAPTCHA Enterprise / Play Integrity, then set `ENFORCE_APP_CHECK=true`.

## Deploy (Cloud Run)

```bash
# from the repo root
gcloud run deploy japan-roulette-api \
  --source . --region asia-northeast1 \
  --set-env-vars ENVIRONMENT=production,FIREBASE_PROJECT_ID=mi-first-project-de472,ALLOWED_ORIGINS=https://<your-domain> \
  --set-secrets GMAPS_API_KEY=gmaps-server-key:latest \
  --max-instances 3
```

`--max-instances 3` also caps costs. The rate limiter is in memory per instance, and the daily quota on the key is the real backstop.

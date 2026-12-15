# Japan Day-Trip Roulette 🎰🗾

Pick your next day trip in Japan at random: save top-rated spots by prefecture and city, filter them by vibe, time, and fare, and spin the roulette, which won't repeat a spot until it has shown them all.

| Folder | What it is |
|---|---|
| `frontend/` | React + Vite + TypeScript web app (`src/core` is ready to reuse in a mobile app) |
| `backend/` | FastAPI API: auth, validation, Google Places proxy, Firestore |
| `shared/` | Japan data (47 prefectures, stations, cities) used by both sides |
| `index.html` | The original single-file version (legacy, still used on `main`) |

See `backend/README.md` and `frontend/README.md` for how to run each one.

```
React (Firebase Auth) ──► Firebase Hosting ──/api/**──► FastAPI on Cloud Run ──► Places API (New)
                                                             └──► Firestore users/{uid}/spots/{id}
```

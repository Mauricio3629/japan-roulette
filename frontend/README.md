# Japan Day-Trip Roulette — Web (React + Vite + TypeScript)

```
src/
  core/        Plain TypeScript with no DOM or React → reusable as-is in the mobile app (Expo)
    api.ts       typed client for the FastAPI backend
    roulette.ts  filters + zero-repeat pick
    geo.ts       time/fare estimates, Maps links
    japan.ts     prefectures, stations, city→prefecture validation (../shared/japan-data.json)
  lib/         Web-specific integrations (Firebase Auth/App Check)
  hooks/       React Query: optimistic updates, cache, debounced settings
  components/  UI pieces (modals, photos, toasts)
  views/       Roulette · My List · Prefectures
```

## Local development

```bash
# terminal 1 — API (see backend/README.md)
cd backend && uvicorn app.main:app --reload

# terminal 2 — web
cd frontend
npm install            # if npm 10 fails with "edgesOut": npx npm@11 install
cp .env.example .env.local   # fill in the Firebase values (public by design)
npm run dev            # http://localhost:5173, /api is proxied to :8000
```

`npm test` runs the core tests (vitest). `npm run build` typechecks and builds into `dist/`.

## Security notes

- The browser **no longer has any Google Maps key**. Search and photos go through the backend.
- Images come from `*.googleusercontent.com` URLs (no key), resolved on demand.
- Firebase errors are translated into generic messages (no account enumeration).
- Production headers (CSP, HSTS, etc.) live in `/firebase.json`.
- GPS stays on the device: it is never sent to the server.

## Deploy

`firebase deploy --only hosting` from the repo root, after `npm run build`. Hosting rewrites
`/api/**` to the Cloud Run service, so the web and API share an origin (no CORS in production).

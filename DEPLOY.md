# Deploy: Cloud Run (API) + Firebase Hosting (web)

Result: the app at **https://mi-first-project-de472.web.app**, with `/api/**` forwarded to
Cloud Run on the same domain (no CORS). The custom domain comes later (see the end).

```
phone ──► Firebase Hosting (frontend/dist) ──/api/**──► Cloud Run: japan-roulette-api ──► Places API
                                                              └──► Firestore (Admin SDK)
```

## Part A: project owner (one time, ~10 min)

1. **Blaze plan**: Firebase Console → bottom-left *Spark* → **Upgrade**. Cloud Run needs it.
   Then *Google Cloud → Billing → Budgets & alerts*: create a small budget (e.g. US$10) with email alerts.
2. **Give the deployer access**: *Google Cloud Console → IAM & Admin → IAM → Grant access*.
   The simplest choice is **Owner**. With least privilege instead, grant these three roles:
   **Editor**, **Project IAM Admin**, **Secret Manager Admin**.
3. **Check existing Firestore rules**: *Firestore → Rules*. Copy them and send them to the deployer.
   `firebase deploy --only firestore:rules` **replaces all rules** in the project, so if other apps
   use this project their rules must be merged into `firestore.rules` first.

## Part B: deployer (Git Bash on Windows)

### 1. Tools (once)

```bash
winget install Google.CloudSDK        # in PowerShell; then reopen Git Bash
npm install -g firebase-tools
gcloud auth login
gcloud config set project mi-first-project-de472
firebase login
```

### 2. Project setup (once)

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com firestore.googleapis.com

gcloud artifacts repositories create japan-roulette \
  --repository-format=docker --location=us-central1

# The Places key goes to Secret Manager. `read -s` keeps it out of your shell history.
read -rs GMAPS_KEY      # paste the key, press Enter (nothing is shown)
printf %s "$GMAPS_KEY" | gcloud secrets create gmaps-server-key --replication-policy=automatic --data-file=-
unset GMAPS_KEY

# Permissions for the default service account (it runs both Cloud Build and Cloud Run).
NUM=$(gcloud projects describe mi-first-project-de472 --format='value(projectNumber)')
SA="$NUM-compute@developer.gserviceaccount.com"
for ROLE in roles/cloudbuild.builds.builder roles/datastore.user roles/firebaseauth.viewer roles/logging.logWriter; do
  gcloud projects add-iam-policy-binding mi-first-project-de472 --member="serviceAccount:$SA" --role="$ROLE" --condition=None
done
gcloud secrets add-iam-policy-binding gmaps-server-key --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor
```

### 3. Backend → Cloud Run (every release)

```bash
# from the repo root
gcloud builds submit --config backend/cloudbuild.yaml .

gcloud run deploy japan-roulette-api \
  --image us-central1-docker.pkg.dev/mi-first-project-de472/japan-roulette/api:latest \
  --region us-central1 --allow-unauthenticated --max-instances 3 --memory 512Mi \
  --set-env-vars "^@^ENVIRONMENT=production@FIREBASE_PROJECT_ID=mi-first-project-de472@STORAGE_BACKEND=firestore@CHECK_TOKEN_REVOCATION=true@ALLOWED_ORIGINS=https://mi-first-project-de472.web.app,https://mi-first-project-de472.firebaseapp.com" \
  --set-secrets GMAPS_API_KEY=gmaps-server-key:latest
```

- `^@^` tells gcloud to separate variables with `@`, because `ALLOWED_ORIGINS` contains commas.
- `--allow-unauthenticated` lets the public reach the service. The API does its own auth, with
  Firebase tokens on every `/api` route.
- `--max-instances 3` also caps the bill.

Check it: `curl "$(gcloud run services describe japan-roulette-api --region us-central1 --format='value(status.url)')/health"`
should print `{"status":"ok"}`.

### 4. Frontend → Firebase Hosting (every release)

```bash
cd frontend && npm ci && npm run build && cd ..
firebase deploy --only hosting
```

`frontend/.env.production` is committed. It only holds the public Firebase web config.

### 5. Firestore rules (after Part A step 3)

```bash
firebase deploy --only firestore:rules
```

## Custom domain (later)

`www.japan-roulette-app.com` is served by GitHub Pages today, from `index.html` on `main`. To move it:
**Firebase Console → Hosting → Add custom domain**, add the DNS records it shows at the domain
registrar, then remove the custom domain in *GitHub → Settings → Pages*. Certificates can take
a few hours. Until then the old link keeps showing the old app.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `builds submit` → permission denied on bucket/registry | Re-run the service account loop in step 2 |
| Cloud Run logs: `Permission denied on secret` | Re-run the `secrets add-iam-policy-binding` line |
| App: "Could not load your list", logs show `403 ... Firestore` | Missing `roles/datastore.user` on the service account |
| `/healthz` returns Google's own 404 page | Cloud Run reserves paths ending in `z`: use `/health` |
| Every request is 401 in production | `FIREBASE_PROJECT_ID` env var missing/wrong |
| Cloud Run logs `firebaseauth` permission errors | Missing `roles/firebaseauth.viewer` (needed for revocation checks) |

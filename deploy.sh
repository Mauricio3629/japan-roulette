#!/usr/bin/env bash
set -euo pipefail

PROJECT="mi-first-project-de472"
REGION="us-central1"
SERVICE="japan-roulette-api"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/japan-roulette/api:latest"

# Always run from the repo root, wherever the script is called from
cd "$(dirname "$0")"

# --- Safety checks ---
branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" != "development" ]; then
  echo "❌ You are on '$branch'. Deploys only go out from 'development'."
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "❌ You have uncommitted changes. Please commit or stash them before deploying."
  exit 1
fi

# --- Sync ---
echo "⬇️  Pulling latest development..."
git pull --ff-only

# --- Backend tests ---
echo "🧪 Backend tests..."
PY="backend/.venv/Scripts/python.exe"          # Windows
[ -x "$PY" ] || PY="backend/.venv/bin/python"  # Mac / Linux
( ( cd backend && "../$PY" -m pytest tests -q )) 
# --- Frontend tests + build ---
echo "🧪 Frontend tests and build..."
( cd frontend && npm ci && npm test && npm run build ) 

echo "✅ Local checks passed"

# --- Last chance before touching production ---
read -r -p "🚨 Deploy to PRODUCTION? (y/N) " answer
if [ "$answer" != "y" ]; then
  echo "Cancelled. Nothing was deployed."
  exit 0
fi

# --- Backend → Cloud Run ---
echo "🏗️  Building backend image..."
gcloud builds submit --project "$PROJECT" --config backend/cloudbuild.yaml .

echo "🚀 Deploying backend..."
gcloud run deploy "$SERVICE" --project "$PROJECT" \
  --image "$IMAGE" \
  --region "$REGION" --allow-unauthenticated --max-instances 3 --memory 512Mi \
  --set-env-vars "^@^ENVIRONMENT=production@FIREBASE_PROJECT_ID=${PROJECT}@STORAGE_BACKEND=firestore@CHECK_TOKEN_REVOCATION=true@ALLOWED_ORIGINS=https://${PROJECT}.web.app,https://${PROJECT}.firebaseapp.com" \
  --set-secrets GMAPS_API_KEY=gmaps-server-key:latest

echo "🩺 Health check..."
URL="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='value(status.url)')"
curl -fsS "$URL/health"
echo

# --- Frontend → Firebase Hosting (only after the backend is healthy) ---
echo "🚀 Deploying frontend..."
firebase deploy --only hosting --project "$PROJECT"

echo "🎉 Deployed! Backend and frontend are live."
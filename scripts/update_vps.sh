#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MY MiTRAA Live Quiz — Hostinger KVM VPS Safe Update & Redeploy Script
# Pulls latest changes from GitHub, rebuilds changed Docker containers without
# wiping PostgreSQL/Redis volumes, and verifies /api/health.
#
# Usage:
#   ./scripts/update_vps.sh                     # Co-located mode (port 8080)
#   ./scripts/update_vps.sh --prod              # Standalone TLS mode (80/443)
#   ./scripts/update_vps.sh --backup --prune    # Encrypted DB backup + image prune
#   BACKUP_PASSPHRASE="..." ./scripts/update_vps.sh --backup
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

BRANCH="${BRANCH:-main}"
USE_PROD=false
RUN_BACKUP=false
RUN_PRUNE=false

for arg in "$@"; do
  case "${arg}" in
    --prod) USE_PROD=true ;;
    --backup) RUN_BACKUP=true ;;
    --prune) RUN_PRUNE=true ;;
    --help|-h)
      sed -n '4,14p' "$0"
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument '${arg}'. Use --help for usage." >&2
      exit 1
      ;;
  esac
done

if [ ! -f ".env" ]; then
  echo "ERROR: .env not found in ${REPO_ROOT}. Create it from .env.example first." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is not installed or not in PATH." >&2
  exit 1
fi

# Warn and abort if local tracked files were edited directly on the server
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "ERROR: Uncommitted local modifications detected in tracked files:" >&2
  git status --short --untracked-files=no >&2
  echo "Commit/stash or discard them first (e.g. 'git checkout -- <file>'), then re-run." >&2
  exit 1
fi

# 1. Optional pre-deploy encrypted database backup
if [ "${RUN_BACKUP}" = true ] || [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  echo "[1/4] Creating pre-deploy encrypted PostgreSQL backup..."
  ./scripts/backup.sh
else
  echo "[1/4] Skipping DB backup (pass --backup with BACKUP_PASSPHRASE to enable)."
fi

# 2. Fetch and fast-forward pull from GitHub
echo "[2/4] Pulling latest commits from origin/${BRANCH}..."
git fetch origin "${BRANCH}"
git pull --ff-only origin "${BRANCH}"

# 3. Rebuild and restart containers (preserves pg_data, redis_data, api_uploads)
echo "[3/4] Rebuilding and restarting Docker Compose stack..."
if [ "${USE_PROD}" = true ]; then
  docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
  HEALTH_URL="${HEALTH_URL:-https://127.0.0.1/api/health}"
  CURL_FLAGS="-fsSk"
else
  docker compose up -d --build
  HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/api/health}"
  CURL_FLAGS="-fsS"
fi

if [ "${RUN_PRUNE}" = true ]; then
  echo "Pruning unused dangling Docker images..."
  docker image prune -f
fi

# 4. Verify container health
echo "[4/4] Waiting for API health check at ${HEALTH_URL}..."
for i in $(seq 1 15); do
  if curl ${CURL_FLAGS} "${HEALTH_URL}" >/dev/null 2>&1; then
    echo "SUCCESS: $(curl ${CURL_FLAGS} "${HEALTH_URL}")"
    docker compose ps
    exit 0
  fi
  sleep 2
done

echo "ERROR: Health check failed after 30s. Recent API logs:" >&2
docker compose logs --tail=40 api >&2 || true
exit 1

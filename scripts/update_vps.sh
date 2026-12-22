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
  echo "[1/5] Creating pre-deploy encrypted PostgreSQL backup..."
  ./scripts/backup.sh
else
  echo "[1/5] Skipping DB backup (pass --backup with BACKUP_PASSPHRASE to enable)."
fi

# 2. Fetch and fast-forward pull from GitHub
echo "[2/5] Pulling latest commits from origin/${BRANCH}..."
git fetch origin "${BRANCH}"
git pull --ff-only origin "${BRANCH}"

# 3. Apply any pending SQL migrations as PostgreSQL superuser (avoids table-owner errors)
echo "[3/5] Applying pending database migrations as postgres..."
docker compose up -d postgres
PG_USER="${POSTGRES_USER:-$(grep -E '^POSTGRES_USER=' .env | head -n1 | cut -d= -f2- | tr -d '\r"')}"
PG_DB="${POSTGRES_DB:-$(grep -E '^POSTGRES_DB=' .env | head -n1 | cut -d= -f2- | tr -d '\r"')}"
PG_USER="${PG_USER:-postgres}"
PG_DB="${PG_DB:-mitraa_quiz}"

for i in $(seq 1 15); do
  if docker compose exec -T postgres pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d "${PG_DB}" \
  -c "CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(64) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());" >/dev/null

for f in db/migrations/*.sql; do
  [ -e "$f" ] || continue
  version="$(basename "$f")"
  already=$(docker compose exec -T postgres psql -tAc "SELECT 1 FROM schema_migrations WHERE version='${version}';" -U "${PG_USER}" -d "${PG_DB}" | tr -d '[:space:]')
  if [ "${already}" != "1" ]; then
    echo "Applying migration ${version}..."
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d "${PG_DB}" -f "/docker-entrypoint-initdb.d/migrations/${version}"
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d "${PG_DB}" \
      -c "INSERT INTO schema_migrations (version) VALUES ('${version}') ON CONFLICT DO NOTHING;"
  fi
done

docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d "${PG_DB}" \
  -c "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mitraa_quiz_app; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mitraa_quiz_app;" >/dev/null

# 4. Rebuild and restart containers, then refresh isolated Docker nginx upstream DNS
echo "[4/5] Rebuilding and restarting Docker Compose stack..."
if [ "${USE_PROD}" = true ]; then
  docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
  HEALTH_URL="${HEALTH_URL:-https://127.0.0.1/api/health}"
  CURL_FLAGS="-fsSk"
else
  docker compose up -d --build
  HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/api/health}"
  CURL_FLAGS="-fsS"
fi

echo "Restarting isolated Docker nginx container to refresh API upstream IP..."
docker compose restart nginx

if [ "${RUN_PRUNE}" = true ]; then
  echo "Pruning unused dangling Docker images..."
  docker image prune -f
fi

# 5. Verify container health
echo "[5/5] Waiting for API health check at ${HEALTH_URL}..."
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

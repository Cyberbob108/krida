#!/usr/bin/env bash
set -euo pipefail

# Encrypted PostgreSQL backup script for MY MiTRAA Live Quiz
# Requires: BACKUP_PASSPHRASE env var and running postgres container or pg_dump

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/mitraa_quiz_${TIMESTAMP}.sql.gz.enc"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: BACKUP_PASSPHRASE environment variable must be set." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

if command -v docker >/dev/null 2>&1 && docker compose ps -q postgres >/dev/null 2>&1; then
  docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-mitraa_quiz}" --no-owner --no-privileges \
    | gzip \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "${OUT_FILE}"
else
  pg_dump "${DATABASE_URL:?DATABASE_URL required}" --no-owner --no-privileges \
    | gzip \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "${OUT_FILE}"
fi

chmod 600 "${OUT_FILE}"
echo "Encrypted backup written to ${OUT_FILE}"

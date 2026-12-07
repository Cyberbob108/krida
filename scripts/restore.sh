#!/usr/bin/env bash
set -euo pipefail

# Restore encrypted PostgreSQL backup for MY MiTRAA Live Quiz
# Usage: BACKUP_PASSPHRASE=... ./scripts/restore.sh ./backups/mitraa_quiz_YYYYMMDDTHHMMSSZ.sql.gz.enc

BACKUP_FILE="${1:?Usage: restore.sh <encrypted-backup-file>}"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: BACKUP_PASSPHRASE environment variable must be set." >&2
  exit 1
fi

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "ERROR: Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

if command -v docker >/dev/null 2>&1 && docker compose ps -q postgres >/dev/null 2>&1; then
  openssl enc -d -aes-256-cbc -pbkdf2 -in "${BACKUP_FILE}" -pass env:BACKUP_PASSPHRASE \
    | gunzip \
    | docker compose exec -T postgres psql -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-mitraa_quiz}"
else
  openssl enc -d -aes-256-cbc -pbkdf2 -in "${BACKUP_FILE}" -pass env:BACKUP_PASSPHRASE \
    | gunzip \
    | psql "${DATABASE_URL:?DATABASE_URL required}"
fi

echo "Restore completed from ${BACKUP_FILE}"

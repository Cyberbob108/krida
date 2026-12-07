# Backup & Recovery Guide

## 1. Encrypted Backups
Database backups use `pg_dump` compressed with `gzip` and encrypted with AES-256-CBC + PBKDF2 (`openssl enc`).

```bash
export BACKUP_PASSPHRASE="your-strong-offline-passphrase"
./scripts/backup.sh
```

Backups are written to `./backups/mitraa_quiz_<UTC_TIMESTAMP>.sql.gz.enc` with `0600` permissions.

## 2. Recommended Schedule
- **Before every live event**: Run `./scripts/backup.sh` after creating quizzes.
- **After every live event**: Run `./scripts/backup.sh` and export CSV/JSON results from the Host Dashboard.
- **Automated nightly cron** (production host):
  ```cron
  0 2 * * * cd /opt/mitraa-quiz && BACKUP_PASSPHRASE_FILE=/run/secrets/backup_pass ./scripts/backup.sh
  ```

## 3. Verification & Restore
Test backups regularly in a staging environment:
```bash
export BACKUP_PASSPHRASE="your-strong-offline-passphrase"
./scripts/restore.sh ./backups/mitraa_quiz_20261207T120000Z.sql.gz.enc
```
Note: Redis stores ephemeral live session state and does not require disaster-recovery restore; persistent quiz definitions, participants, answers, and `final_rankings` live in PostgreSQL.

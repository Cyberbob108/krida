#!/bin/sh
set -eu

APP_PASSWORD="${APP_DB_PASSWORD:-CHANGE_ME_STRONG_DB_PASSWORD}"
APP_PASSWORD_SQL="$(printf '%s' "$APP_PASSWORD" | sed "s/'/''/g")"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'mitraa_quiz_app') THEN
      CREATE ROLE mitraa_quiz_app LOGIN PASSWORD '${APP_PASSWORD_SQL}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    ELSE
      ALTER ROLE mitraa_quiz_app WITH PASSWORD '${APP_PASSWORD_SQL}';
    END IF;
  END
  \$\$;

  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  GRANT USAGE ON SCHEMA public TO mitraa_quiz_app;
EOSQL

for f in /docker-entrypoint-initdb.d/migrations/*.sql; do
  [ -e "$f" ] || continue
  version="$(basename "$f")"
  echo "Applying migration $version as superuser..."
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$f"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -c "INSERT INTO schema_migrations (version) VALUES ('${version}') ON CONFLICT DO NOTHING;"
done

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mitraa_quiz_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mitraa_quiz_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mitraa_quiz_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO mitraa_quiz_app;
EOSQL

-- Least-privilege PostgreSQL role setup for production deployment.
-- Run as database superuser during initial provisioning; app runtime connects as mitraa_quiz_app.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'mitraa_quiz_app') THEN
    CREATE ROLE mitraa_quiz_app LOGIN PASSWORD 'CHANGE_ME_STRONG_DB_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO mitraa_quiz_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mitraa_quiz_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO mitraa_quiz_app;

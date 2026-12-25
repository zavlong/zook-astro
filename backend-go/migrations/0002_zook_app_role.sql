-- ============================================================================
-- 0002_zook_app_role.sql
-- Idempotent least-privilege runtime role `zook_app` (NOBYPASSRLS) and
-- schema/table/sequence/default privilege grants.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zook_app') THEN
    CREATE ROLE zook_app LOGIN PASSWORD 'zookastro_app'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
  ELSE
    ALTER ROLE zook_app WITH LOGIN PASSWORD 'zookastro_app'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
  END IF;
END $$;

COMMENT ON ROLE zook_app IS
  'Least-privilege Zook Astro runtime role (NOBYPASSRLS). All queries execute inside transaction-local RLS context via WithTenantContext().';

-- Grant database connect dynamically for the current database name.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO zook_app', current_database());
END $$;

-- Schema, table, sequence, function & default privilege grants.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO zook_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zook_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zook_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO zook_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO zook_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO zook_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO zook_app;

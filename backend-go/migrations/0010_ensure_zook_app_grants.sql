-- ============================================================================
-- 0010_ensure_zook_app_grants.sql
-- Idempotent, password-free runtime role grants for `zook_app` (NOBYPASSRLS).
--
-- Why this exists:
--   `0002_zook_app_role.sql` is skipped in staging/production so it never resets
--   the runtime role password to the local dev default. That also skipped the
--   base table grants for `users`, `orgs`, `org_members`, and `guest_shares`,
--   plus sequence/function/default privileges. This migration safely applies
--   those grants in every environment without CREATE ROLE, ALTER ROLE,
--   PASSWORD, or GRANT CONNECT (safe for non-superuser migration owners).
-- ============================================================================

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO zook_app;

-- Base tenant/auth tables created in 0001_init_multi_tenant_rls.sql.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  users,
  orgs,
  org_members,
  guest_shares
TO zook_app;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zook_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO zook_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO zook_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO zook_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO zook_app;

-- Re-assert append-only invariant on immutable audit log table.
REVOKE UPDATE, DELETE, TRUNCATE ON admin_audit_logs FROM zook_app;
GRANT SELECT, INSERT ON admin_audit_logs TO zook_app;

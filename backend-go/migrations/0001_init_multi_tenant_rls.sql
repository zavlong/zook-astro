-- ============================================================================
-- 0001_init_multi_tenant_rls.sql
-- Zook Astro — Multi-Tenant Schema, Transaction-Local RLS Helpers & Default-Deny
--
-- Security Invariants:
--   1. Runtime queries execute as least-privilege role `zook_app` (NOBYPASSRLS).
--   2. Every tenant table enforces ENABLE + FORCE ROW LEVEL SECURITY.
--   3. Policies are strictly default-deny: unset/malformed GUCs return NULL or
--      false via app_current_user_id(), app_current_org_id(), app_is_admin().
--   4. Zero `USING (true)` or `WITH CHECK (true)` policies.
--   5. Context is bound via transaction-local `set_config(..., true)`.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Ensure least-privilege runtime role exists prior to policy creation.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zook_app') THEN
    CREATE ROLE zook_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
  END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO zook_app;

-- ============================================================================
-- Transaction-Local RLS Context Helper Functions (Fail-Closed)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.try_parse_uuid(val TEXT)
RETURNS UUID
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT CASE
    WHEN val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN val::uuid
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.app_current_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT public.try_parse_uuid(NULLIF(current_setting('app.current_user_id', true), ''));
$$;

CREATE OR REPLACE FUNCTION public.app_current_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT public.try_parse_uuid(NULLIF(current_setting('app.current_org_id', true), ''));
$$;

CREATE OR REPLACE FUNCTION public.app_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(current_setting('app.is_admin', true) = 'true', false);
$$;

REVOKE ALL ON FUNCTION public.try_parse_uuid(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_current_org_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.try_parse_uuid(TEXT) TO zook_app;
GRANT EXECUTE ON FUNCTION public.app_current_user_id() TO zook_app;
GRANT EXECUTE ON FUNCTION public.app_current_org_id() TO zook_app;
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO zook_app;

-- ============================================================================
-- Table 1: users
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email        TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url   TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'active'
               CONSTRAINT users_status_check CHECK (status IN ('active', 'suspended')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email_lower
  ON users (LOWER(email));

-- ============================================================================
-- Table 2: orgs (Workspaces / Multiplayer Galaxy Lobbies / Alliances)
-- ============================================================================
CREATE TABLE IF NOT EXISTS orgs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          TEXT NOT NULL UNIQUE
                CONSTRAINT orgs_slug_format_check CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,62}$'),
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'workspace'
                CONSTRAINT orgs_kind_check CHECK (kind IN ('workspace', 'lobby', 'alliance')),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  invite_code   TEXT NOT NULL UNIQUE,
  max_members   INTEGER NOT NULL DEFAULT 32
                CONSTRAINT orgs_max_members_positive CHECK (max_members >= 1),
  status        TEXT NOT NULL DEFAULT 'active'
                CONSTRAINT orgs_status_check CHECK (status IN ('active', 'suspended', 'archived')),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orgs_owner_user_id
  ON orgs (owner_user_id);

CREATE INDEX IF NOT EXISTS idx_orgs_invite_code
  ON orgs (invite_code);

-- ============================================================================
-- Table 3: org_members (Org / Lobby Scope RBAC)
-- ============================================================================
CREATE TABLE IF NOT EXISTS org_members (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'player'
             CONSTRAINT org_members_role_check CHECK (role IN ('owner', 'officer', 'player', 'spectator')),
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_members_user_id
  ON org_members (user_id);

CREATE INDEX IF NOT EXISTS idx_org_members_org_role
  ON org_members (org_id, role);

-- ============================================================================
-- Table 4: guest_shares (Signed Read-Only Share Tokens)
-- ============================================================================
CREATE TABLE IF NOT EXISTS guest_shares (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id             UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  token_hash         TEXT NOT NULL UNIQUE,
  resource_type      TEXT NOT NULL
                     CONSTRAINT guest_shares_resource_type_non_empty CHECK (length(trim(resource_type)) > 0),
  resource_id        TEXT NOT NULL
                     CONSTRAINT guest_shares_resource_id_non_empty CHECK (length(trim(resource_id)) > 0),
  label              TEXT NOT NULL DEFAULT '',
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_shares_org_id
  ON guest_shares (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_guest_shares_token_hash
  ON guest_shares (token_hash);

-- ============================================================================
-- Helper: Non-recursive org membership check for RLS policies
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.org_members om
    WHERE om.org_id = p_org_id
      AND om.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_org_member(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_org_member(UUID, UUID) TO zook_app;

-- ============================================================================
-- Mandatory Default-Deny FORCE ROW LEVEL SECURITY
-- ============================================================================

-- 1. users
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_self_or_admin_isolation ON users;
CREATE POLICY users_self_or_admin_isolation ON users
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    id = public.app_current_user_id()
    OR public.app_is_admin()
  )
  WITH CHECK (
    id = public.app_current_user_id()
    OR public.app_is_admin()
  );

-- 2. orgs
ALTER TABLE orgs ENABLE ROW LEVEL SECURITY;
ALTER TABLE orgs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orgs_tenant_isolation ON orgs;
CREATE POLICY orgs_tenant_isolation ON orgs
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR id = public.app_current_org_id()
    OR public.is_org_member(id, public.app_current_user_id())
    OR (
      NULLIF(current_setting('app.org_lookup_invite_code', true), '') IS NOT NULL
      AND invite_code = NULLIF(current_setting('app.org_lookup_invite_code', true), '')
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR id = public.app_current_org_id()
  );

-- 3. org_members
ALTER TABLE org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_members FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_members_tenant_isolation ON org_members;
CREATE POLICY org_members_tenant_isolation ON org_members
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR org_id = public.app_current_org_id()
    OR public.is_org_member(org_id, public.app_current_user_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR org_id = public.app_current_org_id()
    OR user_id = public.app_current_user_id()
  );

-- 4. guest_shares
ALTER TABLE guest_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_shares FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS guest_shares_tenant_or_token_isolation ON guest_shares;
CREATE POLICY guest_shares_tenant_or_token_isolation ON guest_shares
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR org_id = public.app_current_org_id()
    OR public.is_org_member(org_id, public.app_current_user_id())
    OR (
      NULLIF(current_setting('app.share_lookup_token_hash', true), '') IS NOT NULL
      AND token_hash = NULLIF(current_setting('app.share_lookup_token_hash', true), '')
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR org_id = public.app_current_org_id()
    OR public.is_org_member(org_id, public.app_current_user_id())
  );

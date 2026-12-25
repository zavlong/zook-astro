-- ============================================================================
-- 0008_stargen_overrides.sql
-- Zook Astro — Phase 3: StarGen Authoritative System Overrides (Seed + Delta)
--
-- Security Invariants:
--   1. `stargen_system_overrides` enforces ENABLE + FORCE ROW LEVEL SECURITY
--      under the least-privilege `zook_app` role.
--   2. Zero `USING (true)` or `WITH CHECK (true)` policies.
--   3. Tenant read/write isolation (owner, org member, or platform admin),
--      plus read-only SELECT for rows explicitly flagged `is_public = true`.
--   4. Optimistic concurrency via positive `version` column.
-- ============================================================================

CREATE TABLE IF NOT EXISTS stargen_system_overrides (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id         UUID REFERENCES orgs(id) ON DELETE SET NULL,
  galaxy_id      TEXT NOT NULL DEFAULT '',
  system_key     TEXT NOT NULL
                 CONSTRAINT stargen_overrides_system_key_non_empty CHECK (length(trim(system_key)) > 0),
  seed           BIGINT NOT NULL,
  params_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  override_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  version        INT NOT NULL DEFAULT 1
                 CONSTRAINT stargen_overrides_version_positive CHECK (version >= 1),
  is_public      BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, system_key)
);

CREATE INDEX IF NOT EXISTS idx_stargen_overrides_owner_updated
  ON stargen_system_overrides (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_stargen_overrides_org_updated
  ON stargen_system_overrides (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stargen_overrides_galaxy_key
  ON stargen_system_overrides (galaxy_id, system_key)
  WHERE galaxy_id <> '';

CREATE INDEX IF NOT EXISTS idx_stargen_overrides_public_updated
  ON stargen_system_overrides (updated_at DESC)
  WHERE is_public = true;

-- ============================================================================
-- Mandatory Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================
ALTER TABLE stargen_system_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE stargen_system_overrides FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stargen_overrides_select ON stargen_system_overrides;
CREATE POLICY stargen_overrides_select ON stargen_system_overrides
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (
      org_id IS NOT NULL
      AND (
        org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
    OR is_public = true
  );

DROP POLICY IF EXISTS stargen_overrides_insert ON stargen_system_overrides;
CREATE POLICY stargen_overrides_insert ON stargen_system_overrides
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR (
      owner_user_id = public.app_current_user_id()
      AND (
        org_id IS NULL
        OR org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
  );

DROP POLICY IF EXISTS stargen_overrides_update ON stargen_system_overrides;
CREATE POLICY stargen_overrides_update ON stargen_system_overrides
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (
      org_id IS NOT NULL
      AND (
        org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (
      org_id IS NOT NULL
      AND (
        org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
  );

DROP POLICY IF EXISTS stargen_overrides_delete ON stargen_system_overrides;
CREATE POLICY stargen_overrides_delete ON stargen_system_overrides
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- Explicit CRUD grants for the least-privilege runtime role.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  stargen_system_overrides
TO zook_app;

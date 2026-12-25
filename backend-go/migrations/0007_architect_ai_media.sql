-- ============================================================================
-- 0007_architect_ai_media.sql
-- Zook Astro — Phase 2: Architect Cloud Projects & Vault-Backed AI Media Cache
--
-- Security Invariants:
--   1. Both `architect_projects` and `ai_media_cache` enforce ENABLE + FORCE
--      ROW LEVEL SECURITY under the least-privilege `zook_app` role.
--   2. Zero `USING (true)` or `WITH CHECK (true)` policies.
--   3. `architect_projects` permits tenant read/write (owner, org member, or
--      platform admin) plus read-only SELECT for rows explicitly flagged
--      `is_public = true`.
--   4. `ai_media_cache` is strictly tenant-isolated (owner, org member, or
--      platform admin). Zero provider API keys are ever persisted here.
-- ============================================================================

-- ============================================================================
-- 1. Architect Cloud Projects (4-Tier Custom System Trees & Hyperlane Graphs)
-- ============================================================================
CREATE TABLE IF NOT EXISTS architect_projects (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id              UUID REFERENCES orgs(id) ON DELETE SET NULL,
  name                TEXT NOT NULL
                      CONSTRAINT architect_projects_name_non_empty CHECK (length(trim(name)) > 0),
  description         TEXT NOT NULL DEFAULT '',
  galaxy_nodes_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
  hyperlanes_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
  systems_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
  scaling_config_json JSONB NOT NULL DEFAULT '{"scale":50,"exponent":0.667,"offset":0}'::jsonb,
  is_public           BOOLEAN NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_architect_projects_owner_updated
  ON architect_projects (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_architect_projects_org_updated
  ON architect_projects (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_architect_projects_public_updated
  ON architect_projects (updated_at DESC)
  WHERE is_public = true;

-- ============================================================================
-- 2. Server-Side AI Media Cache (Quota-Saving Deterministic Prompt Cache)
-- ============================================================================
CREATE TABLE IF NOT EXISTS ai_media_cache (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cache_key      TEXT NOT NULL UNIQUE
                 CONSTRAINT ai_media_cache_key_non_empty CHECK (length(trim(cache_key)) > 0),
  owner_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id         UUID REFERENCES orgs(id) ON DELETE SET NULL,
  model          TEXT NOT NULL
                 CONSTRAINT ai_media_cache_model_non_empty CHECK (length(trim(model)) > 0),
  provider       TEXT NOT NULL
                 CONSTRAINT ai_media_cache_provider_non_empty CHECK (length(trim(provider)) > 0),
  prompt         TEXT NOT NULL,
  aspect_ratio   TEXT NOT NULL DEFAULT '1:1',
  mime_type      TEXT NOT NULL DEFAULT 'image/jpeg',
  image_data_url TEXT NOT NULL,
  duration_ms    INT NOT NULL DEFAULT 0
                 CONSTRAINT ai_media_cache_duration_non_negative CHECK (duration_ms >= 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_media_cache_owner_created
  ON ai_media_cache (owner_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_media_cache_org_created
  ON ai_media_cache (org_id, created_at DESC)
  WHERE org_id IS NOT NULL;

-- ============================================================================
-- 3. Mandatory Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================

-- 3a. architect_projects
ALTER TABLE architect_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE architect_projects FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS architect_projects_select ON architect_projects;
CREATE POLICY architect_projects_select ON architect_projects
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

DROP POLICY IF EXISTS architect_projects_insert ON architect_projects;
CREATE POLICY architect_projects_insert ON architect_projects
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

DROP POLICY IF EXISTS architect_projects_update ON architect_projects;
CREATE POLICY architect_projects_update ON architect_projects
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

DROP POLICY IF EXISTS architect_projects_delete ON architect_projects;
CREATE POLICY architect_projects_delete ON architect_projects
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- 3b. ai_media_cache
ALTER TABLE ai_media_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_media_cache FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_media_cache_tenant_isolation ON ai_media_cache;
CREATE POLICY ai_media_cache_tenant_isolation ON ai_media_cache
  AS PERMISSIVE
  FOR ALL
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
    OR (
      owner_user_id = public.app_current_user_id()
      AND (
        org_id IS NULL
        OR org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
  );

-- Explicit CRUD grants for the least-privilege runtime role.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  architect_projects,
  ai_media_cache
TO zook_app;

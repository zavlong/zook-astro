-- ============================================================================
-- 0009_surface_discoveries.sql
-- Zook Astro — Phase 3: Surface Survey Bookmarks, Colony Cityscapes &
-- Xenobiology Discoveries
--
-- Security Invariants:
--   1. All 3 tables (`surface_survey_bookmarks`, `surface_colony_cityscapes`,
--      `xenobiology_discoveries`) enforce ENABLE + FORCE ROW LEVEL SECURITY
--      under the least-privilege `zook_app` role.
--   2. Zero `USING (true)` or `WITH CHECK (true)` policies.
--   3. `surface_survey_bookmarks` and `surface_colony_cityscapes` enforce
--      strict tenant isolation (owner, org member, or platform admin).
--   4. `xenobiology_discoveries` permits tenant read/write plus read-only
--      SELECT for community discoveries explicitly flagged `is_public = true`.
-- ============================================================================

-- ============================================================================
-- 1. Surface Survey Bookmarks (Pinned Planetary Lat/Lon Coordinates)
-- ============================================================================
CREATE TABLE IF NOT EXISTS surface_survey_bookmarks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  galaxy_id     TEXT NOT NULL DEFAULT '',
  planet_key    TEXT NOT NULL
                CONSTRAINT surface_survey_bookmarks_planet_key_non_empty CHECK (length(trim(planet_key)) > 0),
  lat           DOUBLE PRECISION NOT NULL
                CONSTRAINT surface_survey_bookmarks_lat_bounds CHECK (lat >= -90 AND lat <= 90),
  lon           DOUBLE PRECISION NOT NULL
                CONSTRAINT surface_survey_bookmarks_lon_bounds CHECK (lon >= -180 AND lon <= 180),
  label         TEXT NOT NULL
                CONSTRAINT surface_survey_bookmarks_label_non_empty CHECK (length(trim(label)) > 0),
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_surface_survey_bookmarks_owner_updated
  ON surface_survey_bookmarks (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_surface_survey_bookmarks_org_updated
  ON surface_survey_bookmarks (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surface_survey_bookmarks_planet
  ON surface_survey_bookmarks (galaxy_id, planet_key);

-- ============================================================================
-- 2. Surface Colony Cityscapes (Planetary Settlements & Metrics)
-- ============================================================================
CREATE TABLE IF NOT EXISTS surface_colony_cityscapes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  galaxy_id     TEXT NOT NULL DEFAULT '',
  planet_key    TEXT NOT NULL
                CONSTRAINT surface_colony_cityscapes_planet_key_non_empty CHECK (length(trim(planet_key)) > 0),
  city_name     TEXT NOT NULL
                CONSTRAINT surface_colony_cityscapes_city_name_non_empty CHECK (length(trim(city_name)) > 0),
  designation   TEXT NOT NULL DEFAULT '',
  coords_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  metrics_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_surface_colony_cityscapes_owner_updated
  ON surface_colony_cityscapes (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_surface_colony_cityscapes_org_updated
  ON surface_colony_cityscapes (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surface_colony_cityscapes_planet
  ON surface_colony_cityscapes (galaxy_id, planet_key);

-- ============================================================================
-- 3. Xenobiology Discoveries (Shared / Catalogued Flora & Fungi Log)
-- ============================================================================
CREATE TABLE IF NOT EXISTS xenobiology_discoveries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  galaxy_id     TEXT NOT NULL DEFAULT '',
  planet_key    TEXT NOT NULL
                CONSTRAINT xenobiology_discoveries_planet_key_non_empty CHECK (length(trim(planet_key)) > 0),
  species_key   TEXT NOT NULL
                CONSTRAINT xenobiology_discoveries_species_key_non_empty CHECK (length(trim(species_key)) > 0),
  kingdom       TEXT NOT NULL
                CONSTRAINT xenobiology_discoveries_kingdom_valid CHECK (kingdom IN ('Flora', 'Fungi')),
  binomial_name TEXT NOT NULL
                CONSTRAINT xenobiology_discoveries_binomial_non_empty CHECK (length(trim(binomial_name)) > 0),
  common_name   TEXT NOT NULL
                CONSTRAINT xenobiology_discoveries_common_non_empty CHECK (length(trim(common_name)) > 0),
  species_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public     BOOLEAN NOT NULL DEFAULT false,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_xenobiology_discoveries_owner_time
  ON xenobiology_discoveries (owner_user_id, discovered_at DESC);

CREATE INDEX IF NOT EXISTS idx_xenobiology_discoveries_org_time
  ON xenobiology_discoveries (org_id, discovered_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_xenobiology_discoveries_public_time
  ON xenobiology_discoveries (discovered_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_xenobiology_discoveries_planet
  ON xenobiology_discoveries (galaxy_id, planet_key);

-- ============================================================================
-- 4. Mandatory Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================

-- 4a. surface_survey_bookmarks
ALTER TABLE surface_survey_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE surface_survey_bookmarks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS surface_survey_bookmarks_tenant_isolation ON surface_survey_bookmarks;
CREATE POLICY surface_survey_bookmarks_tenant_isolation ON surface_survey_bookmarks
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

-- 4b. surface_colony_cityscapes
ALTER TABLE surface_colony_cityscapes ENABLE ROW LEVEL SECURITY;
ALTER TABLE surface_colony_cityscapes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS surface_colony_cityscapes_tenant_isolation ON surface_colony_cityscapes;
CREATE POLICY surface_colony_cityscapes_tenant_isolation ON surface_colony_cityscapes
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

-- 4c. xenobiology_discoveries
ALTER TABLE xenobiology_discoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE xenobiology_discoveries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS xenobiology_discoveries_select ON xenobiology_discoveries;
CREATE POLICY xenobiology_discoveries_select ON xenobiology_discoveries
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

DROP POLICY IF EXISTS xenobiology_discoveries_insert ON xenobiology_discoveries;
CREATE POLICY xenobiology_discoveries_insert ON xenobiology_discoveries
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

DROP POLICY IF EXISTS xenobiology_discoveries_update ON xenobiology_discoveries;
CREATE POLICY xenobiology_discoveries_update ON xenobiology_discoveries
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

DROP POLICY IF EXISTS xenobiology_discoveries_delete ON xenobiology_discoveries;
CREATE POLICY xenobiology_discoveries_delete ON xenobiology_discoveries
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- Explicit CRUD grants for the least-privilege runtime role.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  surface_survey_bookmarks,
  surface_colony_cityscapes,
  xenobiology_discoveries
TO zook_app;

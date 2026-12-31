-- ============================================================================
-- 0011_campaign_saves_and_designations.sql
-- Zook Astro — Phase 1A: Unified Campaign Saves, Checkpoints, Resume State,
-- Station Designations, and Galaxy-Scoped StarGen Overrides.
--
-- Security & Schema Invariants:
--   1. Every new table enforces ENABLE + FORCE ROW LEVEL SECURITY under
--      least-privilege runtime role `zook_app` with zero permissive policies.
--   2. UUID vs TEXT galaxy_id safety: `campaign_checkpoints.galaxy_id` is UUID
--      referencing `galaxies(id) ON DELETE CASCADE`. Helpers bridging TEXT
--      `galaxy_id` tables compare `g.id::text = p_galaxy_id` (never casting
--      arbitrary TEXT to UUID).
--   3. Seed + Delta storage only: `campaign_checkpoints.snapshot_json` stores
--      compact manifests referencing seeds, configs, and sparse delta keys.
-- ============================================================================

-- ============================================================================
-- 1. Expand empire_planet_claims designation CHECK constraint
-- ============================================================================
ALTER TABLE empire_planet_claims
  DROP CONSTRAINT IF EXISTS empire_planet_claims_designation_check;

ALTER TABLE empire_planet_claims
  ADD CONSTRAINT empire_planet_claims_designation_check
  CHECK (designation IN (
    'Capital',
    'Colony',
    'Mining',
    'Mining Outpost',
    'Research',
    'Research Station',
    'Fortress',
    'Ecumenopolis',
    'Industrial Hub',
    'Agri-World',
    'Tourism Station',
    'Trade Station',
    'Energy Station'
  ));

-- ============================================================================
-- 2. Extend galaxies with unified campaign stage, multiplayer & clock columns
-- ============================================================================
ALTER TABLE galaxies
  ADD COLUMN IF NOT EXISTS campaign_stage TEXT NOT NULL DEFAULT 'space'
    CONSTRAINT galaxies_campaign_stage_check
    CHECK (campaign_stage IN ('observatory', 'space', 'cell'));

ALTER TABLE galaxies
  ADD COLUMN IF NOT EXISTS is_multiplayer BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE galaxies
  ADD COLUMN IF NOT EXISTS current_stardate INTEGER NOT NULL DEFAULT 2200
    CONSTRAINT galaxies_current_stardate_non_neg
    CHECK (current_stardate >= 0);

ALTER TABLE galaxies
  ADD COLUMN IF NOT EXISTS turn_config_json JSONB NOT NULL
    DEFAULT '{"mode":"manual","intervalSeconds":0,"autoAdvanceAllReady":false}'::jsonb;

ALTER TABLE galaxies
  ADD COLUMN IF NOT EXISTS last_played_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_galaxies_owner_last_played
  ON galaxies (owner_user_id, last_played_at DESC);

-- ============================================================================
-- 3. Extend galaxy_members with per-user resume state & turn readiness
-- ============================================================================
ALTER TABLE galaxy_members
  ADD COLUMN IF NOT EXISTS last_scale TEXT NOT NULL DEFAULT 'galaxy'
    CONSTRAINT galaxy_members_last_scale_check
    CHECK (last_scale IN ('home', 'galaxy', 'sector', 'system', 'surface', 'cell'));

ALTER TABLE galaxy_members
  ADD COLUMN IF NOT EXISTS last_sector_coord TEXT NOT NULL DEFAULT '';

ALTER TABLE galaxy_members
  ADD COLUMN IF NOT EXISTS last_system_key TEXT NOT NULL DEFAULT '';

ALTER TABLE galaxy_members
  ADD COLUMN IF NOT EXISTS last_planet_key TEXT NOT NULL DEFAULT '';

ALTER TABLE galaxy_members
  ADD COLUMN IF NOT EXISTS last_surface_pose_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE galaxy_members
  ADD COLUMN IF NOT EXISTS ready_for_turn BOOLEAN NOT NULL DEFAULT false;

-- ============================================================================
-- 4. Create campaign_checkpoints (named Seed + Delta rollback snapshots)
-- ============================================================================
CREATE TABLE IF NOT EXISTS campaign_checkpoints (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id          UUID NOT NULL REFERENCES galaxies(id) ON DELETE CASCADE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  label              TEXT NOT NULL
                     CONSTRAINT campaign_checkpoints_label_non_empty CHECK (length(trim(label)) > 0),
  stardate           INTEGER NOT NULL DEFAULT 2200
                     CONSTRAINT campaign_checkpoints_stardate_non_neg CHECK (stardate >= 0),
  snapshot_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campaign_checkpoints_galaxy_created
  ON campaign_checkpoints (galaxy_id, created_at DESC);

ALTER TABLE campaign_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_checkpoints FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS campaign_checkpoints_select ON campaign_checkpoints;
CREATE POLICY campaign_checkpoints_select ON campaign_checkpoints
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
    OR public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
  );

DROP POLICY IF EXISTS campaign_checkpoints_insert ON campaign_checkpoints;
CREATE POLICY campaign_checkpoints_insert ON campaign_checkpoints
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS campaign_checkpoints_update ON campaign_checkpoints;
CREATE POLICY campaign_checkpoints_update ON campaign_checkpoints
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS campaign_checkpoints_delete ON campaign_checkpoints;
CREATE POLICY campaign_checkpoints_delete ON campaign_checkpoints
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON campaign_checkpoints TO zook_app;

-- ============================================================================
-- 5. Safe SECURITY DEFINER helpers for member activity & UUID-TEXT galaxy RLS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.touch_galaxy_last_played(p_galaxy_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_galaxy_id IS NULL THEN
    RETURN;
  END IF;
  IF public.app_is_admin()
     OR public.is_galaxy_owner(p_galaxy_id, public.app_current_user_id())
     OR public.is_galaxy_member(p_galaxy_id, public.app_current_user_id()) THEN
    UPDATE public.galaxies
    SET last_played_at = now()
    WHERE id = p_galaxy_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_galaxy_member_text(p_galaxy_id TEXT, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(trim(p_galaxy_id), '') IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.galaxies g
      WHERE g.id::text = p_galaxy_id
        AND (
          g.owner_user_id = p_user_id
          OR EXISTS (
            SELECT 1
            FROM public.galaxy_members gm
            WHERE gm.galaxy_id = g.id
              AND gm.user_id = p_user_id
          )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_read_galaxy_text(p_galaxy_id TEXT, p_user_id UUID, p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(trim(p_galaxy_id), '') IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.galaxies g
      WHERE g.id::text = p_galaxy_id
        AND (
          g.owner_user_id = p_user_id
          OR (g.org_id IS NOT NULL AND (g.org_id = p_org_id OR public.is_org_member(g.org_id, p_user_id)))
          OR EXISTS (
            SELECT 1
            FROM public.galaxy_members gm
            WHERE gm.galaxy_id = g.id
              AND gm.user_id = p_user_id
          )
          OR (g.is_public = true AND p_user_id IS NOT NULL)
        )
    );
$$;

REVOKE ALL ON FUNCTION public.touch_galaxy_last_played(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_galaxy_member_text(TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_galaxy_text(TEXT, UUID, UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.touch_galaxy_last_played(UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.is_galaxy_member_text(TEXT, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.can_read_galaxy_text(TEXT, UUID, UUID) TO zook_app;

-- ============================================================================
-- 6. Galaxy-scoped uniqueness & collaborative RLS on stargen_system_overrides
-- ============================================================================
ALTER TABLE stargen_system_overrides
  DROP CONSTRAINT IF EXISTS stargen_system_overrides_owner_user_id_system_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS ux_stargen_overrides_owner_standalone
  ON stargen_system_overrides (owner_user_id, system_key)
  WHERE galaxy_id = '';

CREATE UNIQUE INDEX IF NOT EXISTS ux_stargen_overrides_galaxy_system
  ON stargen_system_overrides (galaxy_id, system_key)
  WHERE galaxy_id <> '';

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
    OR (
      galaxy_id <> ''
      AND public.can_read_galaxy_text(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
    )
    OR is_public = true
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
    OR (
      galaxy_id <> ''
      AND public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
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
    OR (
      galaxy_id <> ''
      AND public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
    )
  );

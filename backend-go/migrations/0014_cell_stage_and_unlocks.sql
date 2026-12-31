-- ============================================================================
-- 0014_cell_stage_and_unlocks.sql
-- Zook Astro — Phase 1D: Explorer Unlocks (Xenobiology <-> Cell Designer),
-- Cell Stage Saves, Loadout Remix Counter & FORCE-RLS Safe Remix Increment.
--
-- Security & Schema Invariants:
--   1. Every new table enforces ENABLE + FORCE ROW LEVEL SECURITY under
--      least-privilege runtime role `zook_app` with zero permissive policies.
--   2. Public reads on `cell_stage_saves` are restricted to authenticated
--      callers (`public.app_current_user_id() IS NOT NULL`) where
--      `is_public = true`.
--   3. Cross-tenant loadout remix increments execute via tightly scoped
--      SECURITY DEFINER helper `increment_loadout_remix_count` checking
--      `is_public = true` (or owner/admin) without relaxing `celldesigner_loadouts`
--      write RLS.
-- ============================================================================

-- ============================================================================
-- 1. explorer_unlocks (Account-Wide Solvents, Organelles, Traits, Pigments, Frames)
-- ============================================================================
CREATE TABLE IF NOT EXISTS explorer_unlocks (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unlock_type           TEXT NOT NULL
                        CONSTRAINT explorer_unlocks_type_check
                        CHECK (unlock_type IN ('solvent','organelle','biochem_trait','pigment','frame')),
  unlock_key            TEXT NOT NULL
                        CONSTRAINT explorer_unlocks_key_non_empty CHECK (length(trim(unlock_key)) > 0),
  source_codex_entry_id UUID REFERENCES codex_entries(id) ON DELETE SET NULL,
  unlocked_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, unlock_type, unlock_key)
);

CREATE INDEX IF NOT EXISTS idx_explorer_unlocks_user_time
  ON explorer_unlocks (user_id, unlocked_at DESC);

ALTER TABLE explorer_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE explorer_unlocks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS explorer_unlocks_select ON explorer_unlocks;
CREATE POLICY explorer_unlocks_select ON explorer_unlocks
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_unlocks_insert ON explorer_unlocks;
CREATE POLICY explorer_unlocks_insert ON explorer_unlocks
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_unlocks_update ON explorer_unlocks;
CREATE POLICY explorer_unlocks_update ON explorer_unlocks
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

DROP POLICY IF EXISTS explorer_unlocks_delete ON explorer_unlocks;
CREATE POLICY explorer_unlocks_delete ON explorer_unlocks
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- ============================================================================
-- 2. cell_stage_saves (Planet-Seeded Cell Stage Game Mode Persistence)
-- ============================================================================
CREATE TABLE IF NOT EXISTS cell_stage_saves (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id               UUID REFERENCES orgs(id) ON DELETE SET NULL,
  name                 TEXT NOT NULL
                       CONSTRAINT cell_stage_saves_name_non_empty CHECK (length(trim(name)) > 0),
  origin_galaxy_id     TEXT NOT NULL DEFAULT '',
  origin_planet_key    TEXT NOT NULL DEFAULT '',
  planet_env_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
  loadout_id           UUID REFERENCES celldesigner_loadouts(id) ON DELETE SET NULL,
  generation           INTEGER NOT NULL DEFAULT 1
                       CONSTRAINT cell_stage_saves_generation_positive CHECK (generation >= 1),
  fitness_score        DOUBLE PRECISION NOT NULL DEFAULT 0,
  evolution_state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public            BOOLEAN NOT NULL DEFAULT false,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cell_stage_saves_owner
  ON cell_stage_saves (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_cell_stage_saves_public
  ON cell_stage_saves (is_public, updated_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_cell_stage_saves_org
  ON cell_stage_saves (org_id)
  WHERE org_id IS NOT NULL;

ALTER TABLE cell_stage_saves ENABLE ROW LEVEL SECURITY;
ALTER TABLE cell_stage_saves FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cell_stage_saves_select ON cell_stage_saves;
CREATE POLICY cell_stage_saves_select ON cell_stage_saves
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
      is_public = true
      AND public.app_current_user_id() IS NOT NULL
    )
  );

DROP POLICY IF EXISTS cell_stage_saves_insert ON cell_stage_saves;
CREATE POLICY cell_stage_saves_insert ON cell_stage_saves
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS cell_stage_saves_update ON cell_stage_saves;
CREATE POLICY cell_stage_saves_update ON cell_stage_saves
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS cell_stage_saves_delete ON cell_stage_saves;
CREATE POLICY cell_stage_saves_delete ON cell_stage_saves
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- ============================================================================
-- 3. Loadout Remix Counter & FORCE-RLS Safe Increment Helper
-- ============================================================================
ALTER TABLE celldesigner_loadouts
  ADD COLUMN IF NOT EXISTS remix_count INTEGER NOT NULL DEFAULT 0
  CHECK (remix_count >= 0);

CREATE OR REPLACE FUNCTION public.increment_loadout_remix_count(p_loadout_id UUID)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.celldesigner_loadouts
  SET remix_count = remix_count + 1
  WHERE id = p_loadout_id
    AND (
      is_public = true
      OR owner_user_id = public.app_current_user_id()
      OR public.app_is_admin()
    )
  RETURNING remix_count;
$$;

REVOKE ALL ON FUNCTION public.increment_loadout_remix_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_loadout_remix_count(UUID) TO zook_app;

-- ============================================================================
-- 4. Least-Privilege Runtime Role Grants (zook_app)
-- ============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  explorer_unlocks,
  cell_stage_saves
TO zook_app;

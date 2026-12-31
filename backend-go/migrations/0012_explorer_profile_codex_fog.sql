-- ============================================================================
-- 0012_explorer_profile_codex_fog.sql
-- Zook Astro — Phase 1B: Account-Wide Explorer Profiles, Achievements,
-- Global Discovery Codex, Per-Galaxy Exploration Progress & Prospecting,
-- Atomic First-Discoverer Attribution, and Safe Leaderboard Projections.
--
-- Security & Schema Invariants:
--   1. Every new table enforces ENABLE + FORCE ROW LEVEL SECURITY under
--      least-privilege runtime role `zook_app` with zero permissive policies.
--   2. UUID vs TEXT galaxy_id safety: `galaxy_exploration_progress.galaxy_id`
--      and `galaxy_first_discoveries.galaxy_id` are UUID referencing
--      `galaxies(id) ON DELETE CASCADE`. Helpers comparing TEXT galaxy IDs
--      always compare `g.id::text = p_galaxy_id`.
--   3. `users` RLS is NEVER relaxed. Safe public display projections
--      (`user_display_name`, `list_explorer_leaderboard`) run as tightly
--      scoped SECURITY DEFINER helpers exposing strictly non-PII fields
--      (NEVER email).
-- ============================================================================

-- ============================================================================
-- 1. explorer_profiles (Account-Wide XP, Rank, Title & Aggregate Stats)
-- ============================================================================
CREATE TABLE IF NOT EXISTS explorer_profiles (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  xp_total      BIGINT NOT NULL DEFAULT 0
                CONSTRAINT explorer_profiles_xp_non_neg CHECK (xp_total >= 0),
  explorer_rank INTEGER NOT NULL DEFAULT 1
                CONSTRAINT explorer_profiles_rank_positive CHECK (explorer_rank >= 1),
  rank_title    TEXT NOT NULL DEFAULT 'Cadet'
                CONSTRAINT explorer_profiles_title_non_empty CHECK (length(trim(rank_title)) > 0),
  stats_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_explorer_profiles_leaderboard
  ON explorer_profiles (xp_total DESC, explorer_rank DESC, updated_at ASC);

ALTER TABLE explorer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE explorer_profiles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS explorer_profiles_select ON explorer_profiles;
CREATE POLICY explorer_profiles_select ON explorer_profiles
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_profiles_insert ON explorer_profiles;
CREATE POLICY explorer_profiles_insert ON explorer_profiles
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_profiles_update ON explorer_profiles;
CREATE POLICY explorer_profiles_update ON explorer_profiles
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_profiles_delete ON explorer_profiles;
CREATE POLICY explorer_profiles_delete ON explorer_profiles
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- ============================================================================
-- 2. explorer_achievements (Account-Wide Immutable Badge Unlocks)
-- ============================================================================
CREATE TABLE IF NOT EXISTS explorer_achievements (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_key TEXT NOT NULL
                  CONSTRAINT explorer_achievements_key_non_empty CHECK (length(trim(achievement_key)) > 0),
  galaxy_id       TEXT NOT NULL DEFAULT '',
  metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  unlocked_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, achievement_key)
);

CREATE INDEX IF NOT EXISTS idx_explorer_achievements_user_unlocked
  ON explorer_achievements (user_id, unlocked_at DESC);

ALTER TABLE explorer_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE explorer_achievements FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS explorer_achievements_select ON explorer_achievements;
CREATE POLICY explorer_achievements_select ON explorer_achievements
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_achievements_insert ON explorer_achievements;
CREATE POLICY explorer_achievements_insert ON explorer_achievements
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS explorer_achievements_update ON explorer_achievements;
CREATE POLICY explorer_achievements_update ON explorer_achievements
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

DROP POLICY IF EXISTS explorer_achievements_delete ON explorer_achievements;
CREATE POLICY explorer_achievements_delete ON explorer_achievements
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

-- ============================================================================
-- 3. codex_entries (Account-Wide Global Discovery Codex + Custom Cell Designs)
-- ============================================================================
CREATE TABLE IF NOT EXISTS codex_entries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_type          TEXT NOT NULL
                      CONSTRAINT codex_entries_type_check
                      CHECK (entry_type IN ('system','planet','biome','landmark','flora','fungi','cell_design','molecule')),
  entry_key           TEXT NOT NULL
                      CONSTRAINT codex_entries_key_non_empty CHECK (length(trim(entry_key)) > 0),
  origin_galaxy_id    TEXT NOT NULL DEFAULT '',
  title               TEXT NOT NULL
                      CONSTRAINT codex_entries_title_non_empty CHECK (length(trim(title)) > 0),
  subtitle            TEXT NOT NULL DEFAULT '',
  rarity              TEXT NOT NULL DEFAULT 'common'
                      CONSTRAINT codex_entries_rarity_check
                      CHECK (rarity IN ('common','uncommon','rare','exotic','legendary')),
  is_first_discoverer BOOLEAN NOT NULL DEFAULT false,
  summary_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public           BOOLEAN NOT NULL DEFAULT false,
  discovered_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, entry_type, entry_key)
);

CREATE INDEX IF NOT EXISTS idx_codex_entries_owner_type_time
  ON codex_entries (owner_user_id, entry_type, discovered_at DESC);

CREATE INDEX IF NOT EXISTS idx_codex_entries_public_time
  ON codex_entries (discovered_at DESC)
  WHERE is_public = true;

ALTER TABLE codex_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE codex_entries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS codex_entries_select ON codex_entries;
CREATE POLICY codex_entries_select ON codex_entries
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR is_public = true
  );

DROP POLICY IF EXISTS codex_entries_insert ON codex_entries;
CREATE POLICY codex_entries_insert ON codex_entries
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS codex_entries_update ON codex_entries;
CREATE POLICY codex_entries_update ON codex_entries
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

DROP POLICY IF EXISTS codex_entries_delete ON codex_entries;
CREATE POLICY codex_entries_delete ON codex_entries
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- ============================================================================
-- 4. galaxy_exploration_progress (Per-Galaxy Fog-of-War & Surface Prospecting)
-- ============================================================================
CREATE TABLE IF NOT EXISTS galaxy_exploration_progress (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id                  UUID NOT NULL REFERENCES galaxies(id) ON DELETE CASCADE,
  user_id                    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  empire_id                  UUID REFERENCES empires(id) ON DELETE SET NULL,
  scope_type                 TEXT NOT NULL
                             CONSTRAINT galaxy_exploration_progress_scope_type_check
                             CHECK (scope_type IN ('sector','system','planet')),
  scope_key                  TEXT NOT NULL
                             CONSTRAINT galaxy_exploration_progress_scope_key_non_empty CHECK (length(trim(scope_key)) > 0),
  sector_coord               TEXT NOT NULL DEFAULT '',
  survey_tier                TEXT NOT NULL DEFAULT 'visited'
                             CONSTRAINT galaxy_exploration_progress_survey_tier_check
                             CHECK (survey_tier IN ('visited','scanned','surveyed','prospected')),
  prospected_features_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
  first_discovered_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  first_discovered_at        TIMESTAMPTZ,
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (galaxy_id, user_id, scope_type, scope_key)
);

CREATE INDEX IF NOT EXISTS idx_galaxy_exploration_progress_galaxy_user
  ON galaxy_exploration_progress (galaxy_id, user_id, scope_type);

CREATE INDEX IF NOT EXISTS idx_galaxy_exploration_progress_galaxy_scope
  ON galaxy_exploration_progress (galaxy_id, scope_type, scope_key);

ALTER TABLE galaxy_exploration_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE galaxy_exploration_progress FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS galaxy_exploration_progress_select ON galaxy_exploration_progress;
CREATE POLICY galaxy_exploration_progress_select ON galaxy_exploration_progress
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS galaxy_exploration_progress_insert ON galaxy_exploration_progress;
CREATE POLICY galaxy_exploration_progress_insert ON galaxy_exploration_progress
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR (
      user_id = public.app_current_user_id()
      AND public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
    )
  );

DROP POLICY IF EXISTS galaxy_exploration_progress_update ON galaxy_exploration_progress;
CREATE POLICY galaxy_exploration_progress_update ON galaxy_exploration_progress
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS galaxy_exploration_progress_delete ON galaxy_exploration_progress;
CREATE POLICY galaxy_exploration_progress_delete ON galaxy_exploration_progress
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
  );

-- ============================================================================
-- 5. galaxy_first_discoveries (Atomic First-Discoverer Attribution Ledger)
-- ============================================================================
CREATE TABLE IF NOT EXISTS galaxy_first_discoveries (
  galaxy_id     UUID NOT NULL REFERENCES galaxies(id) ON DELETE CASCADE,
  scope_type    TEXT NOT NULL
                CONSTRAINT galaxy_first_discoveries_scope_type_check
                CHECK (scope_type IN ('sector','system','planet','landmark','flora','fungi')),
  scope_key     TEXT NOT NULL
                CONSTRAINT galaxy_first_discoveries_scope_key_non_empty CHECK (length(trim(scope_key)) > 0),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (galaxy_id, scope_type, scope_key)
);

CREATE INDEX IF NOT EXISTS idx_galaxy_first_discoveries_user_time
  ON galaxy_first_discoveries (user_id, discovered_at DESC);

ALTER TABLE galaxy_first_discoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE galaxy_first_discoveries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS galaxy_first_discoveries_select ON galaxy_first_discoveries;
CREATE POLICY galaxy_first_discoveries_select ON galaxy_first_discoveries
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
    OR public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
  );

DROP POLICY IF EXISTS galaxy_first_discoveries_insert ON galaxy_first_discoveries;
CREATE POLICY galaxy_first_discoveries_insert ON galaxy_first_discoveries
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR (
      user_id = public.app_current_user_id()
      AND public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
    )
  );

DROP POLICY IF EXISTS galaxy_first_discoveries_update ON galaxy_first_discoveries;
CREATE POLICY galaxy_first_discoveries_update ON galaxy_first_discoveries
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

DROP POLICY IF EXISTS galaxy_first_discoveries_delete ON galaxy_first_discoveries;
CREATE POLICY galaxy_first_discoveries_delete ON galaxy_first_discoveries
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
  );

-- Explicit CRUD grants for least-privilege runtime role zook_app.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  explorer_profiles,
  explorer_achievements,
  codex_entries,
  galaxy_exploration_progress,
  galaxy_first_discoveries
TO zook_app;

-- ============================================================================
-- 6. FORCE-RLS Safe Public Projection Helpers (STRICTLY NO EMAIL / PII)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.user_display_name(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT COALESCE(NULLIF(trim(u.display_name), ''), 'Explorer')
     FROM public.users u
     WHERE u.id = p_user_id),
    ''
  );
$$;

CREATE OR REPLACE FUNCTION public.list_explorer_leaderboard(p_limit INT DEFAULT 50)
RETURNS TABLE (
  user_id           UUID,
  display_name      TEXT,
  avatar_url        TEXT,
  explorer_rank     INT,
  rank_title        TEXT,
  xp_total          BIGINT,
  first_discoveries INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    ep.user_id,
    COALESCE(NULLIF(trim(u.display_name), ''), 'Explorer') AS display_name,
    u.avatar_url,
    ep.explorer_rank,
    ep.rank_title,
    ep.xp_total,
    COALESCE((ep.stats_json->>'firstDiscoveries')::int, 0) AS first_discoveries
  FROM public.explorer_profiles ep
  INNER JOIN public.users u ON u.id = ep.user_id
  WHERE u.status = 'active'
  ORDER BY ep.xp_total DESC, ep.explorer_rank DESC, ep.updated_at ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
$$;

CREATE OR REPLACE FUNCTION public.is_galaxy_fog_enabled(p_galaxy_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT COALESCE((g.ruleset_json->>'fogOfWar')::boolean, false)
     FROM public.galaxies g
     WHERE g.id::text = p_galaxy_id
     LIMIT 1),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.user_display_name(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_explorer_leaderboard(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_galaxy_fog_enabled(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.user_display_name(UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.list_explorer_leaderboard(INT) TO zook_app;
GRANT EXECUTE ON FUNCTION public.is_galaxy_fog_enabled(TEXT) TO zook_app;

-- ============================================================================
-- 0013_empire_economy_turns_intel.sql
-- Zook Astro — Phase 1C: Authoritative Empire Treasuries, Colony Economy Ledger,
-- Stardate Turn History, and Competitive Fog Diplomacy Intel Treaties.
--
-- Security & Schema Invariants:
--   1. Every new table enforces ENABLE + FORCE ROW LEVEL SECURITY under
--      least-privilege runtime role `zook_app` with zero permissive policies.
--   2. UUID vs TEXT galaxy_id safety:
--        - `galaxy_turn_history.galaxy_id` is UUID referencing `galaxies(id) ON DELETE CASCADE`.
--        - `empire_treasuries.galaxy_id` and `empire_colony_ledger.galaxy_id` are TEXT
--          matching `empires.galaxy_id`.
--   3. Zero `USING (true)` or `WITH CHECK (true)` policies.
-- ============================================================================

-- ============================================================================
-- 1. Extend empire_diplomacy with Competitive Fog Intel Treaty Flags
-- ============================================================================
ALTER TABLE empire_diplomacy
  ADD COLUMN IF NOT EXISTS share_star_charts BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE empire_diplomacy
  ADD COLUMN IF NOT EXISTS share_sensors BOOLEAN NOT NULL DEFAULT false;

-- ============================================================================
-- 2. Empire Treasuries (Authoritative 6-Resource Stockpile per Empire)
-- ============================================================================
CREATE TABLE IF NOT EXISTS empire_treasuries (
  empire_id          UUID PRIMARY KEY REFERENCES empires(id) ON DELETE CASCADE,
  galaxy_id          TEXT NOT NULL
                     CONSTRAINT empire_treasuries_galaxy_non_empty CHECK (length(trim(galaxy_id)) > 0),
  energy             NUMERIC(18,2) NOT NULL DEFAULT 100.00,
  minerals           NUMERIC(18,2) NOT NULL DEFAULT 100.00,
  food               NUMERIC(18,2) NOT NULL DEFAULT 50.00,
  alloys             NUMERIC(18,2) NOT NULL DEFAULT 25.00,
  consumer_goods     NUMERIC(18,2) NOT NULL DEFAULT 25.00,
  research           NUMERIC(18,2) NOT NULL DEFAULT 0.00,
  tech_level         NUMERIC(6,2) NOT NULL DEFAULT 1.00
                     CONSTRAINT empire_treasuries_tech_level_range CHECK (tech_level >= 1.00 AND tech_level <= 10.00),
  score_total        NUMERIC(18,2) NOT NULL DEFAULT 0.00,
  last_tick_stardate INTEGER NOT NULL DEFAULT 2200
                     CONSTRAINT empire_treasuries_stardate_non_neg CHECK (last_tick_stardate >= 0),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_empire_treasuries_galaxy_score
  ON empire_treasuries (galaxy_id, score_total DESC);

ALTER TABLE empire_treasuries ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_treasuries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_treasuries_select ON empire_treasuries;
CREATE POLICY empire_treasuries_select ON empire_treasuries
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND (
        public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
        OR (
          public.app_current_galaxy_id() IS NOT NULL
          AND galaxy_id = public.app_current_galaxy_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS empire_treasuries_write ON empire_treasuries;
CREATE POLICY empire_treasuries_write ON empire_treasuries
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
    )
  );

-- ============================================================================
-- 3. Empire Colony Ledger (Authoritative Server-Side Colony/Station Cache)
-- ============================================================================
CREATE TABLE IF NOT EXISTS empire_colony_ledger (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id              TEXT NOT NULL
                         CONSTRAINT empire_colony_ledger_galaxy_non_empty CHECK (length(trim(galaxy_id)) > 0),
  empire_id              UUID NOT NULL REFERENCES empires(id) ON DELETE CASCADE,
  system_id              TEXT NOT NULL
                         CONSTRAINT empire_colony_ledger_system_non_empty CHECK (length(trim(system_id)) > 0),
  planet_key             TEXT NOT NULL
                         CONSTRAINT empire_colony_ledger_planet_non_empty CHECK (length(trim(planet_key)) > 0),
  role                   TEXT NOT NULL
                         CONSTRAINT empire_colony_ledger_role_check
                         CHECK (role IN (
                           'large_colony',
                           'small_colony',
                           'agri_world',
                           'industrial_hub',
                           'mining_station',
                           'research_station',
                           'energy_station',
                           'tourism_station',
                           'trade_station'
                         )),
  habitability           DOUBLE PRECISION NOT NULL
                         CONSTRAINT empire_colony_ledger_hab_range CHECK (habitability >= 0.0 AND habitability <= 1.0),
  population_billions    DOUBLE PRECISION NOT NULL
                         CONSTRAINT empire_colony_ledger_pop_non_neg CHECK (population_billions >= 0.0),
  prospecting_bonus_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  cached_economy_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (galaxy_id, planet_key)
);

CREATE INDEX IF NOT EXISTS idx_empire_colony_ledger_empire
  ON empire_colony_ledger (empire_id);

CREATE INDEX IF NOT EXISTS idx_empire_colony_ledger_galaxy_empire
  ON empire_colony_ledger (galaxy_id, empire_id);

CREATE INDEX IF NOT EXISTS idx_empire_colony_ledger_galaxy_system
  ON empire_colony_ledger (galaxy_id, system_id);

ALTER TABLE empire_colony_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_colony_ledger FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_colony_ledger_select ON empire_colony_ledger;
CREATE POLICY empire_colony_ledger_select ON empire_colony_ledger
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND (
        public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
        OR (
          public.app_current_galaxy_id() IS NOT NULL
          AND galaxy_id = public.app_current_galaxy_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS empire_colony_ledger_write ON empire_colony_ledger;
CREATE POLICY empire_colony_ledger_write ON empire_colony_ledger
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.is_galaxy_member_text(galaxy_id, public.app_current_user_id())
    )
  );

-- ============================================================================
-- 4. Galaxy Turn History (Stardate Tick Audit & Multiplayer Score Timeline)
-- ============================================================================
CREATE TABLE IF NOT EXISTS galaxy_turn_history (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id           UUID NOT NULL REFERENCES galaxies(id) ON DELETE CASCADE,
  stardate            INTEGER NOT NULL
                      CONSTRAINT galaxy_turn_history_stardate_non_neg CHECK (stardate >= 0),
  advanced_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  trigger_kind        TEXT NOT NULL DEFAULT 'manual'
                      CONSTRAINT galaxy_turn_history_trigger_kind_check
                      CHECK (trigger_kind IN ('manual', 'all_ready', 'scheduled')),
  scores_json         JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (galaxy_id, stardate)
);

CREATE INDEX IF NOT EXISTS idx_galaxy_turn_history_galaxy_stardate
  ON galaxy_turn_history (galaxy_id, stardate DESC);

ALTER TABLE galaxy_turn_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE galaxy_turn_history FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS galaxy_turn_history_select ON galaxy_turn_history;
CREATE POLICY galaxy_turn_history_select ON galaxy_turn_history
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
    OR public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
  );

DROP POLICY IF EXISTS galaxy_turn_history_insert ON galaxy_turn_history;
CREATE POLICY galaxy_turn_history_insert ON galaxy_turn_history
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS galaxy_turn_history_update ON galaxy_turn_history;
CREATE POLICY galaxy_turn_history_update ON galaxy_turn_history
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

DROP POLICY IF EXISTS galaxy_turn_history_delete ON galaxy_turn_history;
CREATE POLICY galaxy_turn_history_delete ON galaxy_turn_history
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

-- ============================================================================
-- 5. Least-Privilege Runtime Role Grants (zook_app)
-- ============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  empire_treasuries,
  empire_colony_ledger,
  galaxy_turn_history
TO zook_app;

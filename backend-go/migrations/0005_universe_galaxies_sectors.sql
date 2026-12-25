-- ============================================================================
-- 0005_universe_galaxies_sectors.sql
-- Zook Astro — Universe Galaxies, Multiplayer Lobbies, Canonical Sector Configs,
-- Sparse Sector Deltas, and 3D Sector Presets ("Seed + Delta" Model)
--
-- Storage Invariant:
--   NEVER store procedurally generated stars, hexes, or voxels as database rows.
--   Persist only canonical seeds/configs, quantizer maps, lobby membership,
--   and sparse user/multiplayer overrides (`sector_deltas`).
--
-- Security Invariants:
--   1. Every table enforces ENABLE + FORCE ROW LEVEL SECURITY.
--   2. Zero permissive always-true policies; all policies scope via
--      app_current_user_id(), app_current_org_id(), app_is_admin(),
--      membership helpers, or explicit invite-code GUC lookup.
--   3. Least-privilege runtime role `zook_app` receives explicit CRUD grants.
-- ============================================================================

-- ============================================================================
-- 1. galaxies (Canonical Galaxy Seed, Config & Multiplayer Lobby Host State)
-- ============================================================================
CREATE TABLE IF NOT EXISTS galaxies (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id             UUID REFERENCES orgs(id) ON DELETE SET NULL,
  name               TEXT NOT NULL
                     CONSTRAINT galaxies_name_non_empty CHECK (length(trim(name)) > 0),
  seed               BIGINT NOT NULL,
  mode               TEXT NOT NULL DEFAULT 'sectors'
                     CONSTRAINT galaxies_mode_check CHECK (mode IN ('sectors', 'compact')),
  config_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
  quantizer_map_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public          BOOLEAN NOT NULL DEFAULT false,
  visibility         TEXT NOT NULL DEFAULT 'private'
                     CONSTRAINT galaxies_visibility_check CHECK (visibility IN ('private', 'org', 'lobby', 'public')),
  invite_code        TEXT NOT NULL UNIQUE,
  max_players        INTEGER NOT NULL DEFAULT 16
                     CONSTRAINT galaxies_max_players_positive CHECK (max_players >= 1 AND max_players <= 256),
  ruleset_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_galaxies_owner_updated
  ON galaxies (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_galaxies_org_updated
  ON galaxies (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_galaxies_public_updated
  ON galaxies (updated_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_galaxies_invite_code
  ON galaxies (invite_code);

-- ============================================================================
-- 2. galaxy_members (Multiplayer Lobby Membership & Roles)
-- ============================================================================
CREATE TABLE IF NOT EXISTS galaxy_members (
  galaxy_id    UUID NOT NULL REFERENCES galaxies(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'player'
               CONSTRAINT galaxy_members_role_check CHECK (role IN ('owner', 'officer', 'player', 'spectator')),
  empire_id    UUID,
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (galaxy_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_galaxy_members_user_id
  ON galaxy_members (user_id, joined_at DESC);

CREATE INDEX IF NOT EXISTS idx_galaxy_members_galaxy_role
  ON galaxy_members (galaxy_id, role);

-- ============================================================================
-- 3. sector_configs (Canonical SectorHexConfig per Galaxy Coord or Standalone)
-- ============================================================================
CREATE TABLE IF NOT EXISTS sector_configs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id     UUID REFERENCES galaxies(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  coord         TEXT NOT NULL DEFAULT '',
  seed          BIGINT NOT NULL,
  config_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_name   TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_sector_configs_galaxy_coord
  ON sector_configs (galaxy_id, coord)
  WHERE galaxy_id IS NOT NULL AND coord <> '';

CREATE INDEX IF NOT EXISTS idx_sector_configs_owner_updated
  ON sector_configs (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sector_configs_galaxy_coord
  ON sector_configs (galaxy_id, coord)
  WHERE galaxy_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sector_configs_org_updated
  ON sector_configs (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

-- ============================================================================
-- 4. sector_deltas (Sparse User / Multiplayer Sector Overrides + Optimistic Version)
-- ============================================================================
CREATE TABLE IF NOT EXISTS sector_deltas (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sector_id    UUID NOT NULL REFERENCES sector_configs(id) ON DELETE CASCADE,
  galaxy_id    UUID REFERENCES galaxies(id) ON DELETE CASCADE,
  delta_type   TEXT NOT NULL
               CONSTRAINT sector_deltas_type_check CHECK (delta_type IN (
                 'system_add',
                 'system_edit',
                 'system_delete',
                 'hyperlane_add',
                 'hyperlane_delete',
                 'wormhole_edit',
                 'nebula_edit',
                 'sector_rename'
               )),
  target_key   TEXT NOT NULL
               CONSTRAINT sector_deltas_target_key_non_empty CHECK (length(trim(target_key)) > 0),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  version      INTEGER NOT NULL DEFAULT 1
               CONSTRAINT sector_deltas_version_positive CHECK (version >= 1),
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_sector_deltas_sector_type_target
  ON sector_deltas (sector_id, delta_type, target_key);

CREATE INDEX IF NOT EXISTS idx_sector_deltas_sector_updated
  ON sector_deltas (sector_id, updated_at ASC);

CREATE INDEX IF NOT EXISTS idx_sector_deltas_galaxy_updated
  ON sector_deltas (galaxy_id, updated_at DESC)
  WHERE galaxy_id IS NOT NULL;

-- ============================================================================
-- 5. sector_3d_presets (Saved SectorView3D / SectorConfiguration Presets)
-- ============================================================================
CREATE TABLE IF NOT EXISTS sector_3d_presets (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  name          TEXT NOT NULL
                CONSTRAINT sector_3d_presets_name_non_empty CHECK (length(trim(name)) > 0),
  config_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sector_3d_presets_owner_updated
  ON sector_3d_presets (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sector_3d_presets_org_updated
  ON sector_3d_presets (org_id, updated_at DESC)
  WHERE org_id IS NOT NULL;

-- ============================================================================
-- 6. Non-Recursive SECURITY DEFINER Helpers for Galaxy & Sector RLS Policies
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_galaxy_member(p_galaxy_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_galaxy_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.galaxy_members gm
      WHERE gm.galaxy_id = p_galaxy_id
        AND gm.user_id = p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION public.is_galaxy_owner(p_galaxy_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_galaxy_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.galaxies g
      WHERE g.id = p_galaxy_id
        AND g.owner_user_id = p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION public.is_galaxy_officer_or_owner(p_galaxy_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_galaxy_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1
        FROM public.galaxies g
        WHERE g.id = p_galaxy_id
          AND g.owner_user_id = p_user_id
      )
      OR EXISTS (
        SELECT 1
        FROM public.galaxy_members gm
        WHERE gm.galaxy_id = p_galaxy_id
          AND gm.user_id = p_user_id
          AND gm.role IN ('owner', 'officer')
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_read_galaxy(p_galaxy_id UUID, p_user_id UUID, p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_galaxy_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.galaxies g
      WHERE g.id = p_galaxy_id
        AND (
          g.owner_user_id = p_user_id
          OR (g.org_id IS NOT NULL AND (g.org_id = p_org_id OR public.is_org_member(g.org_id, p_user_id)))
          OR public.is_galaxy_member(g.id, p_user_id)
          OR (g.is_public = true AND p_user_id IS NOT NULL)
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_read_sector(p_sector_id UUID, p_user_id UUID, p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_sector_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.sector_configs sc
      WHERE sc.id = p_sector_id
        AND (
          sc.owner_user_id = p_user_id
          OR (sc.org_id IS NOT NULL AND (sc.org_id = p_org_id OR public.is_org_member(sc.org_id, p_user_id)))
          OR (sc.galaxy_id IS NOT NULL AND public.can_read_galaxy(sc.galaxy_id, p_user_id, p_org_id))
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_write_sector(p_sector_id UUID, p_user_id UUID, p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_sector_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.sector_configs sc
      WHERE sc.id = p_sector_id
        AND (
          sc.owner_user_id = p_user_id
          OR (sc.org_id IS NOT NULL AND (sc.org_id = p_org_id OR public.is_org_member(sc.org_id, p_user_id)))
          OR (sc.galaxy_id IS NOT NULL AND (
            public.is_galaxy_owner(sc.galaxy_id, p_user_id)
            OR public.is_galaxy_member(sc.galaxy_id, p_user_id)
          ))
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.matches_galaxy_invite_code(p_galaxy_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_galaxy_id IS NOT NULL
    AND NULLIF(current_setting('app.galaxy_lookup_invite_code', true), '') IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.galaxies g
      WHERE g.id = p_galaxy_id
        AND g.invite_code = NULLIF(current_setting('app.galaxy_lookup_invite_code', true), '')
    );
$$;

REVOKE ALL ON FUNCTION public.is_galaxy_member(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_galaxy_owner(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_galaxy_officer_or_owner(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_galaxy(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_sector(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_write_sector(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.matches_galaxy_invite_code(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_galaxy_member(UUID, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.is_galaxy_owner(UUID, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.is_galaxy_officer_or_owner(UUID, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.can_read_galaxy(UUID, UUID, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.can_read_sector(UUID, UUID, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.can_write_sector(UUID, UUID, UUID) TO zook_app;
GRANT EXECUTE ON FUNCTION public.matches_galaxy_invite_code(UUID) TO zook_app;

-- ============================================================================
-- 7. Mandatory Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================

-- 7a. galaxies
ALTER TABLE galaxies ENABLE ROW LEVEL SECURITY;
ALTER TABLE galaxies FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS galaxies_select ON galaxies;
CREATE POLICY galaxies_select ON galaxies
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND (org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id())))
    OR public.is_galaxy_member(id, public.app_current_user_id())
    OR (is_public = true AND public.app_current_user_id() IS NOT NULL)
    OR (is_public = true AND current_setting('app.public_catalog_read', true) = 'true')
    OR (
      NULLIF(current_setting('app.galaxy_lookup_invite_code', true), '') IS NOT NULL
      AND invite_code = NULLIF(current_setting('app.galaxy_lookup_invite_code', true), '')
    )
  );

DROP POLICY IF EXISTS galaxies_insert ON galaxies;
CREATE POLICY galaxies_insert ON galaxies
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR (
      owner_user_id = public.app_current_user_id()
      AND (org_id IS NULL OR org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id()))
    )
  );

DROP POLICY IF EXISTS galaxies_update ON galaxies;
CREATE POLICY galaxies_update ON galaxies
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR public.is_galaxy_officer_or_owner(id, public.app_current_user_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR public.is_galaxy_officer_or_owner(id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS galaxies_delete ON galaxies;
CREATE POLICY galaxies_delete ON galaxies
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- 7b. galaxy_members
ALTER TABLE galaxy_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE galaxy_members FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS galaxy_members_select ON galaxy_members;
CREATE POLICY galaxy_members_select ON galaxy_members
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
    OR public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
    OR public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id())
    OR public.matches_galaxy_invite_code(galaxy_id)
  );

DROP POLICY IF EXISTS galaxy_members_insert ON galaxy_members;
CREATE POLICY galaxy_members_insert ON galaxy_members
  AS PERMISSIVE
  FOR INSERT
  TO zook_app
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS galaxy_members_update ON galaxy_members;
CREATE POLICY galaxy_members_update ON galaxy_members
  AS PERMISSIVE
  FOR UPDATE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

DROP POLICY IF EXISTS galaxy_members_delete ON galaxy_members;
CREATE POLICY galaxy_members_delete ON galaxy_members
  AS PERMISSIVE
  FOR DELETE
  TO zook_app
  USING (
    public.app_is_admin()
    OR user_id = public.app_current_user_id()
    OR public.is_galaxy_officer_or_owner(galaxy_id, public.app_current_user_id())
  );

-- 7c. sector_configs
ALTER TABLE sector_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sector_configs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sector_configs_select ON sector_configs;
CREATE POLICY sector_configs_select ON sector_configs
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND (org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id())))
    OR (galaxy_id IS NOT NULL AND public.can_read_galaxy(galaxy_id, public.app_current_user_id(), public.app_current_org_id()))
  );

DROP POLICY IF EXISTS sector_configs_write ON sector_configs;
CREATE POLICY sector_configs_write ON sector_configs
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND (org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id())))
    OR (galaxy_id IS NOT NULL AND (
      public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
      OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
    ))
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND (org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id())))
    OR (galaxy_id IS NOT NULL AND (
      public.is_galaxy_owner(galaxy_id, public.app_current_user_id())
      OR public.is_galaxy_member(galaxy_id, public.app_current_user_id())
    ))
  );

-- 7d. sector_deltas
ALTER TABLE sector_deltas ENABLE ROW LEVEL SECURITY;
ALTER TABLE sector_deltas FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sector_deltas_select ON sector_deltas;
CREATE POLICY sector_deltas_select ON sector_deltas
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.can_read_sector(sector_id, public.app_current_user_id(), public.app_current_org_id())
  );

DROP POLICY IF EXISTS sector_deltas_write ON sector_deltas;
CREATE POLICY sector_deltas_write ON sector_deltas
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.can_write_sector(sector_id, public.app_current_user_id(), public.app_current_org_id())
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.can_write_sector(sector_id, public.app_current_user_id(), public.app_current_org_id())
  );

-- 7e. sector_3d_presets
ALTER TABLE sector_3d_presets ENABLE ROW LEVEL SECURITY;
ALTER TABLE sector_3d_presets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sector_3d_presets_isolation ON sector_3d_presets;
CREATE POLICY sector_3d_presets_isolation ON sector_3d_presets
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND (org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id())))
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND (org_id = public.app_current_org_id() OR public.is_org_member(org_id, public.app_current_user_id())))
  );

-- ============================================================================
-- 8. Explicit Grants to Least-Privilege Runtime Role `zook_app`
-- ============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  galaxies,
  galaxy_members,
  sector_configs,
  sector_deltas,
  sector_3d_presets
TO zook_app;

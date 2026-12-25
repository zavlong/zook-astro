-- ============================================================================
-- 0006_empires_celldesigner.sql
-- Zook Astro — Phase 2 Vertical Modules: Empires (Multiplayer Claims,
-- Alliances, Diplomacy) & CellDesigner (Cloud 3D Molecules & Loadouts).
--
-- Security Invariants:
--   1. Every table enforces ENABLE + FORCE ROW LEVEL SECURITY.
--   2. Zero `USING (true)` or `WITH CHECK (true)` policies.
--   3. All policies fail closed via transaction-local GUCs:
--      app_current_user_id(), app_current_org_id(), app_is_admin(),
--      app.current_galaxy_id, and app.public_catalog_read.
--   4. Atomic multiplayer territory uniqueness on:
--        - empire_system_claims (galaxy_id, system_id)
--        - empire_planet_claims (galaxy_id, planet_key)
-- ============================================================================

-- ============================================================================
-- 1. Empires
-- ============================================================================
CREATE TABLE IF NOT EXISTS empires (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id            TEXT NOT NULL
                       CONSTRAINT empires_galaxy_id_non_empty CHECK (length(trim(galaxy_id)) > 0),
  org_id               UUID REFERENCES orgs(id) ON DELETE SET NULL,
  owner_user_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  name                 TEXT NOT NULL
                       CONSTRAINT empires_name_non_empty CHECK (length(trim(name)) > 0),
  color_hex            TEXT NOT NULL DEFAULT '#10b981',
  phenotype_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  government_type      TEXT NOT NULL DEFAULT 'democracy',
  ethics_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
  homeworld_system_id  TEXT NOT NULL DEFAULT '',
  homeworld_name       TEXT NOT NULL DEFAULT '',
  homeworld_coord      TEXT NOT NULL DEFAULT '',
  homeworld_planet_key TEXT NOT NULL DEFAULT '',
  is_ai                BOOLEAN NOT NULL DEFAULT false,
  version              INTEGER NOT NULL DEFAULT 1
                       CONSTRAINT empires_version_positive CHECK (version >= 1),
  metadata_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_empires_galaxy_created
  ON empires (galaxy_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_empires_owner_user_id
  ON empires (owner_user_id)
  WHERE owner_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_empires_org_id
  ON empires (org_id)
  WHERE org_id IS NOT NULL;

-- ============================================================================
-- 2. Empire System Claims (Atomic Uniqueness per Galaxy + System)
-- ============================================================================
CREATE TABLE IF NOT EXISTS empire_system_claims (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id          TEXT NOT NULL
                     CONSTRAINT empire_system_claims_galaxy_non_empty CHECK (length(trim(galaxy_id)) > 0),
  empire_id          UUID NOT NULL REFERENCES empires(id) ON DELETE CASCADE,
  system_id          TEXT NOT NULL
                     CONSTRAINT empire_system_claims_system_non_empty CHECK (length(trim(system_id)) > 0),
  sector_coord       TEXT NOT NULL DEFAULT '',
  claimed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  version            INTEGER NOT NULL DEFAULT 1
                     CONSTRAINT empire_system_claims_version_positive CHECK (version >= 1),
  claimed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (galaxy_id, system_id)
);

CREATE INDEX IF NOT EXISTS idx_empire_system_claims_empire
  ON empire_system_claims (empire_id);

CREATE INDEX IF NOT EXISTS idx_empire_system_claims_galaxy_empire
  ON empire_system_claims (galaxy_id, empire_id);

-- ============================================================================
-- 3. Empire Planet Claims (Atomic Uniqueness per Galaxy + Planet Key)
-- ============================================================================
CREATE TABLE IF NOT EXISTS empire_planet_claims (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id          TEXT NOT NULL
                     CONSTRAINT empire_planet_claims_galaxy_non_empty CHECK (length(trim(galaxy_id)) > 0),
  empire_id          UUID NOT NULL REFERENCES empires(id) ON DELETE CASCADE,
  system_id          TEXT NOT NULL DEFAULT '',
  planet_key         TEXT NOT NULL
                     CONSTRAINT empire_planet_claims_planet_non_empty CHECK (length(trim(planet_key)) > 0),
  designation        TEXT NOT NULL DEFAULT 'Colony'
                     CONSTRAINT empire_planet_claims_designation_check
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
                       'Agri-World'
                     )),
  version            INTEGER NOT NULL DEFAULT 1
                     CONSTRAINT empire_planet_claims_version_positive CHECK (version >= 1),
  claimed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  claimed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (galaxy_id, planet_key)
);

CREATE INDEX IF NOT EXISTS idx_empire_planet_claims_empire
  ON empire_planet_claims (empire_id);

CREATE INDEX IF NOT EXISTS idx_empire_planet_claims_galaxy_system
  ON empire_planet_claims (galaxy_id, system_id);

-- ============================================================================
-- 4. Empire Alliances & Members (Multiplayer Governance)
-- ============================================================================
CREATE TABLE IF NOT EXISTS empire_alliances (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id        TEXT NOT NULL
                   CONSTRAINT empire_alliances_galaxy_non_empty CHECK (length(trim(galaxy_id)) > 0),
  org_id           UUID REFERENCES orgs(id) ON DELETE SET NULL,
  tag              TEXT NOT NULL
                   CONSTRAINT empire_alliances_tag_len CHECK (length(trim(tag)) BETWEEN 2 AND 8),
  name             TEXT NOT NULL
                   CONSTRAINT empire_alliances_name_non_empty CHECK (length(trim(name)) > 0),
  leader_empire_id UUID NOT NULL REFERENCES empires(id) ON DELETE RESTRICT,
  banner_color     TEXT NOT NULL DEFAULT '#3b82f6',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (galaxy_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_empire_alliances_galaxy
  ON empire_alliances (galaxy_id, created_at ASC);

CREATE TABLE IF NOT EXISTS empire_alliance_members (
  alliance_id UUID NOT NULL REFERENCES empire_alliances(id) ON DELETE CASCADE,
  empire_id   UUID NOT NULL REFERENCES empires(id) ON DELETE CASCADE,
  rank        TEXT NOT NULL DEFAULT 'member'
              CONSTRAINT empire_alliance_members_rank_check
              CHECK (rank IN ('leader', 'officer', 'member')),
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (alliance_id, empire_id)
);

CREATE INDEX IF NOT EXISTS idx_empire_alliance_members_empire
  ON empire_alliance_members (empire_id);

-- ============================================================================
-- 5. Empire Bilateral Diplomacy Treaties
-- ============================================================================
CREATE TABLE IF NOT EXISTS empire_diplomacy (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  galaxy_id             TEXT NOT NULL
                        CONSTRAINT empire_diplomacy_galaxy_non_empty CHECK (length(trim(galaxy_id)) > 0),
  empire_a_id           UUID NOT NULL REFERENCES empires(id) ON DELETE CASCADE,
  empire_b_id           UUID NOT NULL REFERENCES empires(id) ON DELETE CASCADE,
  status                TEXT NOT NULL DEFAULT 'neutral'
                        CONSTRAINT empire_diplomacy_status_check
                        CHECK (status IN ('neutral', 'nap', 'defensive_pact', 'federation', 'war', 'rival')),
  proposed_by_empire_id UUID REFERENCES empires(id) ON DELETE SET NULL,
  proposal_status       TEXT NOT NULL DEFAULT 'active'
                        CONSTRAINT empire_diplomacy_proposal_status_check
                        CHECK (proposal_status IN ('pending', 'active', 'rejected')),
  proposed_status       TEXT NOT NULL DEFAULT '',
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT empire_diplomacy_distinct CHECK (empire_a_id <> empire_b_id),
  UNIQUE (galaxy_id, empire_a_id, empire_b_id)
);

CREATE INDEX IF NOT EXISTS idx_empire_diplomacy_galaxy
  ON empire_diplomacy (galaxy_id, updated_at DESC);

-- ============================================================================
-- 6. CellDesigner Cloud Molecules & Loadouts
-- ============================================================================
CREATE TABLE IF NOT EXISTS celldesigner_molecules (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id        UUID REFERENCES orgs(id) ON DELETE SET NULL,
  name          TEXT NOT NULL
                CONSTRAINT celldesigner_molecules_name_non_empty CHECK (length(trim(name)) > 0),
  role          TEXT NOT NULL DEFAULT 'nucleobase'
                CONSTRAINT celldesigner_molecules_role_check
                CHECK (role IN ('backbone', 'sugar', 'nucleobase', 'amino_acid', 'signaling')),
  formula       TEXT NOT NULL DEFAULT '',
  atoms_json    JSONB NOT NULL DEFAULT '[]'::jsonb,
  bonds_json    JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public     BOOLEAN NOT NULL DEFAULT false,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_celldesigner_molecules_owner
  ON celldesigner_molecules (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_celldesigner_molecules_public
  ON celldesigner_molecules (is_public, updated_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_celldesigner_molecules_org
  ON celldesigner_molecules (org_id)
  WHERE org_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS celldesigner_loadouts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id          UUID REFERENCES orgs(id) ON DELETE SET NULL,
  name            TEXT NOT NULL
                  CONSTRAINT celldesigner_loadouts_name_non_empty CHECK (length(trim(name)) > 0),
  solvent         TEXT NOT NULL DEFAULT 'water'
                  CONSTRAINT celldesigner_loadouts_solvent_check
                  CHECK (solvent IN ('water', 'ammonia')),
  config_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  organelles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public       BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_celldesigner_loadouts_owner
  ON celldesigner_loadouts (owner_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_celldesigner_loadouts_public
  ON celldesigner_loadouts (is_public, updated_at DESC)
  WHERE is_public = true;

CREATE INDEX IF NOT EXISTS idx_celldesigner_loadouts_org
  ON celldesigner_loadouts (org_id)
  WHERE org_id IS NOT NULL;

-- ============================================================================
-- 7. RLS Helper Functions (Fail-Closed, Non-Recursive)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.app_current_galaxy_id()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_galaxy_id', true), '');
$$;

CREATE OR REPLACE FUNCTION public.owns_or_manages_empire(p_empire_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.empires e
    WHERE e.id = p_empire_id
      AND (
        public.app_is_admin()
        OR e.owner_user_id = public.app_current_user_id()
        OR (
          e.is_ai = true
          AND e.owner_user_id IS NULL
          AND public.app_current_user_id() IS NOT NULL
          AND (
            e.org_id IS NULL
            OR e.org_id = public.app_current_org_id()
            OR public.is_org_member(e.org_id, public.app_current_user_id())
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.app_current_galaxy_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.owns_or_manages_empire(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_galaxy_id() TO zook_app;
GRANT EXECUTE ON FUNCTION public.owns_or_manages_empire(UUID) TO zook_app;

-- ============================================================================
-- 8. Mandatory Default-Deny FORCE ROW LEVEL SECURITY Policies (zook_app)
-- ============================================================================

-- 8a. empires
ALTER TABLE empires ENABLE ROW LEVEL SECURITY;
ALTER TABLE empires FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empires_select ON empires;
CREATE POLICY empires_select ON empires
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
      public.app_current_user_id() IS NOT NULL
      AND (
        (is_ai = true AND owner_user_id IS NULL AND org_id IS NULL)
        OR (
          public.app_current_galaxy_id() IS NOT NULL
          AND galaxy_id = public.app_current_galaxy_id()
          AND (
            org_id IS NULL
            OR org_id = public.app_current_org_id()
            OR public.is_org_member(org_id, public.app_current_user_id())
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS empires_write ON empires;
CREATE POLICY empires_write ON empires
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (
      is_ai = true
      AND owner_user_id IS NULL
      AND public.app_current_user_id() IS NOT NULL
      AND (
        org_id IS NULL
        OR org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
    OR (
      is_ai = true
      AND owner_user_id IS NULL
      AND public.app_current_user_id() IS NOT NULL
      AND (
        org_id IS NULL
        OR org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
  );

-- 8b. empire_system_claims
ALTER TABLE empire_system_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_system_claims FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_system_claims_select ON empire_system_claims;
CREATE POLICY empire_system_claims_select ON empire_system_claims
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR claimed_by_user_id = public.app_current_user_id()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.app_current_galaxy_id() IS NOT NULL
      AND galaxy_id = public.app_current_galaxy_id()
    )
  );

DROP POLICY IF EXISTS empire_system_claims_write ON empire_system_claims;
CREATE POLICY empire_system_claims_write ON empire_system_claims
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR claimed_by_user_id = public.app_current_user_id()
    OR public.owns_or_manages_empire(empire_id)
  )
  WITH CHECK (
    public.app_is_admin()
    OR claimed_by_user_id = public.app_current_user_id()
    OR public.owns_or_manages_empire(empire_id)
  );

-- 8c. empire_planet_claims
ALTER TABLE empire_planet_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_planet_claims FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_planet_claims_select ON empire_planet_claims;
CREATE POLICY empire_planet_claims_select ON empire_planet_claims
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR claimed_by_user_id = public.app_current_user_id()
    OR public.owns_or_manages_empire(empire_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.app_current_galaxy_id() IS NOT NULL
      AND galaxy_id = public.app_current_galaxy_id()
    )
  );

DROP POLICY IF EXISTS empire_planet_claims_write ON empire_planet_claims;
CREATE POLICY empire_planet_claims_write ON empire_planet_claims
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR claimed_by_user_id = public.app_current_user_id()
    OR public.owns_or_manages_empire(empire_id)
  )
  WITH CHECK (
    public.app_is_admin()
    OR claimed_by_user_id = public.app_current_user_id()
    OR public.owns_or_manages_empire(empire_id)
  );

-- 8d. empire_alliances
ALTER TABLE empire_alliances ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_alliances FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_alliances_select ON empire_alliances;
CREATE POLICY empire_alliances_select ON empire_alliances
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(leader_empire_id)
    OR (
      org_id IS NOT NULL
      AND (
        org_id = public.app_current_org_id()
        OR public.is_org_member(org_id, public.app_current_user_id())
      )
    )
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.app_current_galaxy_id() IS NOT NULL
      AND galaxy_id = public.app_current_galaxy_id()
    )
  );

DROP POLICY IF EXISTS empire_alliances_write ON empire_alliances;
CREATE POLICY empire_alliances_write ON empire_alliances
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(leader_empire_id)
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.owns_or_manages_empire(leader_empire_id)
  );

-- 8e. empire_alliance_members
ALTER TABLE empire_alliance_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_alliance_members FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_alliance_members_select ON empire_alliance_members;
CREATE POLICY empire_alliance_members_select ON empire_alliance_members
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR EXISTS (
      SELECT 1
      FROM public.empire_alliances a
      WHERE a.id = empire_alliance_members.alliance_id
        AND (
          public.owns_or_manages_empire(a.leader_empire_id)
          OR (
            public.app_current_user_id() IS NOT NULL
            AND public.app_current_galaxy_id() IS NOT NULL
            AND a.galaxy_id = public.app_current_galaxy_id()
          )
        )
    )
  );

DROP POLICY IF EXISTS empire_alliance_members_write ON empire_alliance_members;
CREATE POLICY empire_alliance_members_write ON empire_alliance_members
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR EXISTS (
      SELECT 1
      FROM public.empire_alliances a
      WHERE a.id = empire_alliance_members.alliance_id
        AND public.owns_or_manages_empire(a.leader_empire_id)
    )
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_id)
    OR EXISTS (
      SELECT 1
      FROM public.empire_alliances a
      WHERE a.id = empire_alliance_members.alliance_id
        AND public.owns_or_manages_empire(a.leader_empire_id)
    )
  );

-- 8f. empire_diplomacy
ALTER TABLE empire_diplomacy ENABLE ROW LEVEL SECURITY;
ALTER TABLE empire_diplomacy FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS empire_diplomacy_select ON empire_diplomacy;
CREATE POLICY empire_diplomacy_select ON empire_diplomacy
  AS PERMISSIVE
  FOR SELECT
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_a_id)
    OR public.owns_or_manages_empire(empire_b_id)
    OR (
      public.app_current_user_id() IS NOT NULL
      AND public.app_current_galaxy_id() IS NOT NULL
      AND galaxy_id = public.app_current_galaxy_id()
    )
  );

DROP POLICY IF EXISTS empire_diplomacy_write ON empire_diplomacy;
CREATE POLICY empire_diplomacy_write ON empire_diplomacy
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_a_id)
    OR public.owns_or_manages_empire(empire_b_id)
  )
  WITH CHECK (
    public.app_is_admin()
    OR public.owns_or_manages_empire(empire_a_id)
    OR public.owns_or_manages_empire(empire_b_id)
  );

-- 8g. celldesigner_molecules (owner / org / community public / admin)
ALTER TABLE celldesigner_molecules ENABLE ROW LEVEL SECURITY;
ALTER TABLE celldesigner_molecules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS celldesigner_molecules_select ON celldesigner_molecules;
CREATE POLICY celldesigner_molecules_select ON celldesigner_molecules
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
      AND (
        public.app_current_user_id() IS NOT NULL
        OR current_setting('app.public_catalog_read', true) = 'true'
      )
    )
  );

DROP POLICY IF EXISTS celldesigner_molecules_write ON celldesigner_molecules;
CREATE POLICY celldesigner_molecules_write ON celldesigner_molecules
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- 8h. celldesigner_loadouts (owner / org / community public / admin)
ALTER TABLE celldesigner_loadouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE celldesigner_loadouts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS celldesigner_loadouts_select ON celldesigner_loadouts;
CREATE POLICY celldesigner_loadouts_select ON celldesigner_loadouts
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
      AND (
        public.app_current_user_id() IS NOT NULL
        OR current_setting('app.public_catalog_read', true) = 'true'
      )
    )
  );

DROP POLICY IF EXISTS celldesigner_loadouts_write ON celldesigner_loadouts;
CREATE POLICY celldesigner_loadouts_write ON celldesigner_loadouts
  AS PERMISSIVE
  FOR ALL
  TO zook_app
  USING (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  )
  WITH CHECK (
    public.app_is_admin()
    OR owner_user_id = public.app_current_user_id()
  );

-- ============================================================================
-- 9. Least-Privilege Runtime Role Grants (zook_app)
-- ============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  empires,
  empire_system_claims,
  empire_planet_claims,
  empire_alliances,
  empire_alliance_members,
  empire_diplomacy,
  celldesigner_molecules,
  celldesigner_loadouts
TO zook_app;

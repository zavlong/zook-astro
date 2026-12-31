# Zook Astro — Gamification & Save-Progress Master Architecture Plan

> **Status:** Implemented & Verified (Phases 1A–1D) · Branch: `feat/gamification-persistence` (PR #3)  
> **Baseline Commit:** `main @ e5a18f2` (post PR #2 Google OAuth / Firebase Sign-In)  
> **Target Stack:** Go 1.24 (`backend-go/`) · PostgreSQL 16 + `FORCE ROW LEVEL SECURITY` (`zook_app`) · React 19 + TanStack Query + WebGPU (`frontend/`)

![Zook Astro Gamification and Save-Progress Loop](diagrams/gamification-loop.svg)

This document defines the unified single-player and multiplayer save-progress, discovery, gamification, fog-of-war, and economy roadmap across all five Zook Astro modules: **Galaxy**, **Sector & Empires**, **Star System**, **Planetary Surface & Xenobiology**, and **Cell Designer**.

---

## 1. Product Vision & Locked-In Design Decisions

Every decision below was locked in through design review to give Zook Astro cohesive progression without losing its scientific sandbox roots:

| Area | Locked-In Design |
| :--- | :--- |
| **Game Loop Identity** | **Hybrid:** Exploration Codex, scanning, First-Discoverer credits, ranks, and achievements operate across every module. Each galaxy can optionally enable the full **4X Empire & Economy ruleset** via `galaxies.ruleset_json`. |
| **Global vs. Per-Save Split** | **Account-wide Explorer Profile:** Rank, XP, achievements/badges, global Discovery Codex (including **custom Cell Designer creations**), and unlocked biochemical traits/organelles.<br>**Per-Galaxy Campaign State:** Fog-of-war, exploration/survey tiers, prospected surface features, claimed systems & planets, colonies, stations, diplomacy, surface savepoints, and resource treasuries. |
| **New Game & Mode Launchpad** | Unified **Galaxy / Codex Planet Picker** supporting three distinct modes:<br>1. **Observatory / Exploration** — freeform scientific exploration, scanning, and codex logging with zero 4X resource pressure.<br>2. **Space Stage** — full 4X empire campaign on a galaxy seed (solo or multiplayer).<br>3. **Cell Stage** *(separate game mode)* — browse **already-discovered planets** from your Codex OR click through the galaxy to choose a planet, then launch a Cell Stage save seeded with that world's actual solvent, temperature, pressure, and stellar radiation. |
| **Economy & Time Clock** | **Hybrid Clock:** Instant event-driven rewards (XP, Codex unlocks, prospecting multipliers, station placement) happen immediately. Colony economies and resource treasuries accrue on an optional **Stardate / Turn** cycle:<br>• **Solo:** manual **"Advance Year"** button.<br>• **Multiplayer:** host-configurable per lobby in `turn_config_json` — **Manual Host Advance**, **All-Ready Auto-Advance**, or **Scheduled Tick** (`1h` / `6h` / `24h`). |
| **Local Sandbox → Cloud Save** | Signed-out users explore in an ephemeral **Local Sandbox** with a clear **"Save to Cloud"** CTA that prompts Google/Email sign-in and uploads the active galaxy seed, sector edits, empires, and custom cells into a new Solo Cloud Save. Once inside a Cloud Save, changes **auto-save** (debounced) with explicit named manual **Checkpoints / Snapshots** for rollback or branching. |
| **Solo → Multiplayer Promotion** | Any Solo Cloud Save can be promoted into a Multiplayer Lobby with an invite code at any time. The host selects either:<br>• **`keep_empire`** — keep the host's existing empire/colonies and spawn joining players in balanced unclaimed frontier sectors.<br>• **`fresh_start`** — clone/reset the galaxy seed into a fresh balanced multiplayer start. |
| **Multiplayer Fog-of-War** | **Strict 4X Competitive Fog-of-War:** Server-side redaction hides rival claims, colony stats, and unscouted planetary telemetry behind fogged/unknown stubs until scouted within sensor range or shared via explicit **Star Chart Trade** (`share_star_charts`) or **Active Sensor Link** (`share_sensors`) diplomacy treaties. **First-Discoverer credit** is tracked permanently on the server and revealed to other players only after they scout or trade charts for that body. |

---

## 2. Architecture Invariants & Concrete Codebase Audit Gaps

### Core Invariants
1. **Seed + Delta Storage Only:** Never persist procedurally generated stars, hex grids, terrain tiles, or voxels as database rows. Store canonical seeds, sparse overrides (`sector_deltas`, `stargen_system_overrides`), discovery/survey records, and authoritative campaign ledgers.
2. **Server-First Business Logic:** All XP awards, rank formulas, achievement evaluations, fog-of-war redaction, colony/station economy math, treasury accrual, and turn advancement must execute authoritatively in `backend-go/` (`internal/engines/` and `internal/modules/`).
3. **Zero-Trust PostgreSQL 16 RLS:** Every new table must enable `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` with explicit grants to least-privilege role `zook_app` (`NOBYPASSRLS`) and zero `USING (true)` policies.
4. **Modular `<= 500`-Line Files:** Extract cohesive vertical Go packages and focused React hooks/panels rather than growing existing large components.

### Codebase Audit Gaps — All Resolved (Phases 1A–1D)
1. ✅ **`empire_planet_claims` CHECK Constraint Drift:** Resolved in `0011_campaign_saves_and_designations.sql` and `backend-go/internal/modules/empires/types.go` (`ValidDesignations` now includes `'Tourism Station'`, `'Trade Station'`, and `'Energy Station'`).
2. ✅ **`stargen_system_overrides` Uniqueness Scope:** Resolved in `0011_campaign_saves_and_designations.sql` with partial unique indexes `ux_stargen_overrides_owner_standalone` (`WHERE galaxy_id = ''`) and `ux_stargen_overrides_galaxy_system` (`WHERE galaxy_id <> ''`), plus galaxy-scoped lookups in `internal/modules/stargen/`.
3. ✅ **Unwired Surface Discovery Tables:** Resolved in Phase 1B via `frontend/src/components/stargen/surface/field/` (`useSurfacePersistence.ts`, `SurfaceFieldScanner.tsx`, `SurfaceBookmarksDrawer.tsx`, `SurfaceDiscoveryLog.tsx`, `SurfaceFieldOverlay.tsx`) wiring bookmarks, colony outposts, xenobiology discoveries, and surface pose resume.
4. ✅ **Disconnected `LobbySwitcher` Context:** Resolved in Phase 1A via `frontend/src/core/campaign/CampaignContext.tsx` propagating `activeGalaxy`, `galaxyId`, `campaignStage`, `stardate`, `turnConfig`, `resumeState`, and `syncStatus` across all five modules (`GalaxyGenApp`, `SectorHexApp`, `RealisticStarGenApp`, `PlanetarySurfaceApp`, `CellDesignerApp`).
5. ✅ **Over-Permissive Galaxy-Member Reads for Strict 4X:** Resolved in Phase 1B via `contracts.FogResolver`, Go server-side redaction across `empires`, `sectors`, `stargen`, and `progression/exploration`, plus fog-filtered live fan-out and SSE/WS `Last-Event-ID` replay inside `internal/modules/realtime/hub.go`.
6. ✅ **Client-Side Economy Math:** Resolved in Phase 1C by porting `colonyEconomy.ts` / `habitability.ts` into pure Go `backend-go/internal/engines/economy/` with TS-generated `fixtures/economy_golden.json` parity verification and server-side prospecting multipliers.

---

## 3. Module-by-Module Save-Progress & Gamification Matrix

| Module | Single-Player Save State | Multiplayer Save & Sync | Gamification Loops (XP / Codex / Unlocks) | Target UI Hooks |
| :--- | :--- | :--- | :--- | :--- |
| **Galaxy** (`galaxy-gen`) | Active campaign root (`galaxies`), seed, mode (`sectors`/`compact`), `campaign_stage`, `current_stardate`, `turn_config_json`, resume sector coord, explored sectors map, named `campaign_checkpoints`. | Lobby membership (`galaxy_members`), invite code, host ruleset, turn-ready flags (`ready_for_turn`), WS/SSE presence, strict fogged sector visibility. | **First Sector Surveyed** XP, galaxy chart completion milestones (`10%`, `25%`, `50%`, `100%`), **Cartographer** badges, unified New Game / Lobby Launchpad. | `LobbySwitcher` → Campaign Manager drawer; Galaxy HUD save/stardate pill; fog overlay on Galaxy map. |
| **Sector & Empires** (`sector-hex`) | `sector_configs`, `sector_deltas` (optimistic locking), player/AI `empires`, `empire_system_claims`, `empire_planet_claims` (incl. Tourism/Trade/Energy stations), `empire_treasuries`, `empire_colony_ledger`, tech level, diplomacy. | Atomic territory claim uniqueness (`409 claim_conflict`), alliances & ranks (`leader`/`officer`/`member`), bilateral treaties (`nap`/`defensive_pact`/`federation`/`war`/`rival`) + intel flags (`share_star_charts`, `share_sensors`), live WS/SSE updates filtered by fog. | Claim milestone XP, Alliance/Federation achievements, turn-based empire score snapshots (`galaxy_turn_history`), Leaderboard (score, systems, discoveries, economy). | Active empire treasury bar; **"Advance Year"** / **"Ready"** control; diplomacy intel toggles; fogged unknown-system inspector state. |
| **Star System** (`stargen-lab`) | `stargen_system_overrides` scoped by `(galaxy_id, system_key)`, body survey tiers (`uncharted` → `visited` → `scanned` → `surveyed` → `prospected`), orbital station builds, colony designations & upgrades. | Shared system overrides for authorized galaxy members; fog-gated rival system/colony telemetry; orbital station & designation events broadcast via `realtime`. | Scanning stars/planets/moons/rings logs Codex entries & XP; **First-Discoverer** credit (hidden from rivals until scouted/traded); **Astrophysicist** badges for exotic stars/black holes/trojans. | Survey/Scan action button in System Inspector; badge showing survey tier & First-Discoverer; Save System Edits / Dirty indicator. |
| **Planetary Surface & Xenobiology** (`surface-gen`) | First-person resume pose (`lat`, `lon`, `heading`, `altitude`) in `galaxy_members.last_surface_pose_json`; `surface_survey_bookmarks` (field beacons); `surface_colony_cityscapes` (custom named settlements); `xenobiology_discoveries` (flora/fungi scans); **prospected geological features** per planet. | Public/org/lobby discovery sharing (`is_public` + chart-trade gating); permanent First-Discoverer attribution on flora/fungi & landmarks; colony cityscape sync. | **Field Scanning & First-Discoverer Codex** (biomes, landmarks, flora, fungi); **Surface Resource Prospecting** (scanning volcanoes, craters, reefs, ice cliffs grants persistent Mining/Research/Tourism efficiency multipliers on that planet's colony economy!); **Xenobotanist** & **Geologist** badges. | First-Person Field Scanner reticle/action; Drop Survey Beacon modal (`surface_survey_bookmarks`); Outpost/City save button (`surface_colony_cityscapes`); Planet Discovery Log drawer (`xenobiology_discoveries`). |
| **Cell Designer** (`celldesigner`) | `celldesigner_molecules` & `celldesigner_loadouts` (already cloud-synced); **separate Cell Stage mode** (`cell_stage_saves`) anchored to any discovered or galaxy-selected planet's real solvent, temp, pressure & radiation; adaptation/generation milestones. | Optional `is_public` sharing for custom molecules & cell loadouts; community showcase browsing & remix/attribution; **custom cell designs added directly to global Codex** (`entry_type = 'cell_design'`). | **Xenobiology ↔ Cell Designer Bridge:** discovering exotic solvent worlds (ammonia, methane, extreme pressure/temp) or scanning rare xenoflora unlocks biochemical traits & organelles (`explorer_unlocks`). Creating & publishing custom cells earns **Biochemist** Codex entries, XP, and badges. | **"New Cell Stage"** launcher (pick from discovered Codex planets OR click through galaxy); Trait/Organelle Unlock Badges; "Publish to Codex & Gallery" toggle. |

---

## 4. PostgreSQL 16 Schema (`migrations/0011`–`0014`)

![PostgreSQL 16 Schema ERD for Migrations 0011-0014](diagrams/schema-erd-0011-0014.svg)

All four migrations follow Zook Astro's `FORCE ROW LEVEL SECURITY` invariants (`zook_app` role, zero `USING (true)` policies, idempotent `IF NOT EXISTS` DDL). Note: `0010_ensure_zook_app_grants.sql` already establishes default privileges; each new migration also adds explicit `GRANT` statements for clarity.

### `0011_campaign_saves_and_designations.sql` (Phase 1A)
1. **Fix `empire_planet_claims` designation CHECK constraint:** Add `'Tourism Station'`, `'Trade Station'`, `'Energy Station'`.
2. **Extend `galaxies`:**
   - `campaign_stage TEXT NOT NULL DEFAULT 'space'` (`CHECK IN ('observatory', 'space', 'cell')`)
   - `is_multiplayer BOOLEAN NOT NULL DEFAULT false`
   - `current_stardate INTEGER NOT NULL DEFAULT 2200` (`CHECK >= 0`)
   - `turn_config_json JSONB NOT NULL DEFAULT '{"mode":"manual","intervalSeconds":0,"autoAdvanceAllReady":false}'::jsonb`
   - `last_played_at TIMESTAMPTZ NOT NULL DEFAULT now()`
3. **Extend `galaxy_members` (per-user resume & turn readiness):**
   - `last_scale TEXT NOT NULL DEFAULT 'galaxy'` (`CHECK IN ('home','galaxy','sector','system','surface','cell')`)
   - `last_sector_coord TEXT NOT NULL DEFAULT ''`
   - `last_system_key TEXT NOT NULL DEFAULT ''`
   - `last_planet_key TEXT NOT NULL DEFAULT ''`
   - `last_surface_pose_json JSONB NOT NULL DEFAULT '{}'::jsonb` *(stores `{lat, lon, headingDeg, viewMode}`)*
   - `ready_for_turn BOOLEAN NOT NULL DEFAULT false`
4. **Add `campaign_checkpoints` (named manual snapshots for rollback/branching):**
   - `id UUID PK`, `galaxy_id UUID FK → galaxies(id) ON DELETE CASCADE`, `created_by_user_id UUID FK → users(id)`, `label TEXT`, `stardate INTEGER`, `snapshot_json JSONB` *(compact Seed + Delta manifest referencing galaxy config, sector deltas, system overrides, claims, treasuries, and surface bookmarks — never raw procedural grids)*, `created_at TIMESTAMPTZ`.
   - RLS: readable by galaxy owner / officer / admin (and org members where scoped); writable by galaxy owner / officer / admin.
5. **Add galaxy-scoped uniqueness on `stargen_system_overrides`:**
   - Drop rigid multi-save collision risk: keep standalone owner index for `galaxy_id = ''`, add `CREATE UNIQUE INDEX IF NOT EXISTS ux_stargen_overrides_galaxy_system ON stargen_system_overrides (galaxy_id, system_key) WHERE galaxy_id <> ''`.

### `0012_explorer_profile_codex_fog.sql` (Phase 1B)
1. **`explorer_profiles` (account-wide):**
   - `user_id UUID PK FK → users(id) ON DELETE CASCADE`
   - `xp_total BIGINT NOT NULL DEFAULT 0 CHECK (xp_total >= 0)`
   - `explorer_rank INTEGER NOT NULL DEFAULT 1 CHECK (explorer_rank >= 1)`
   - `rank_title TEXT NOT NULL DEFAULT 'Cadet'`
   - `stats_json JSONB NOT NULL DEFAULT '{}'::jsonb` *(aggregate counters: `systemsScanned`, `planetsSurveyed`, `speciesCatalogued`, `featuresProspected`, `cellDesignsCodexed`, `firstDiscoveries`)*
   - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - RLS: user reads/updates own profile (writes restricted to server-authorized progression logic; users cannot self-grant XP via direct endpoints); admin read all; public leaderboard projection exposed via a safe Go summary endpoint exposing only `displayName`, `avatarUrl`, `explorerRank`, `rankTitle`, `xpTotal`, `firstDiscoveries` (never email).
2. **`explorer_achievements` (account-wide immutable unlocks):**
   - `id UUID PK`, `user_id UUID FK → users(id) ON DELETE CASCADE`, `achievement_key TEXT NOT NULL`, `galaxy_id TEXT NOT NULL DEFAULT ''`, `metadata_json JSONB`, `unlocked_at TIMESTAMPTZ`, `UNIQUE (user_id, achievement_key)`.
3. **`codex_entries` (account-wide Global Discovery Codex, incl. custom cell designs):**
   - `id UUID PK`, `owner_user_id UUID FK → users(id) ON DELETE CASCADE`
   - `entry_type TEXT NOT NULL CHECK (entry_type IN ('system','planet','biome','landmark','flora','fungi','cell_design','molecule'))`
   - `entry_key TEXT NOT NULL` *(deterministic key for procedural objects, e.g. `planet:<seed>:<a_idx>`, or UUID for `cell_design`/`molecule`)*
   - `origin_galaxy_id TEXT NOT NULL DEFAULT ''`
   - `title TEXT NOT NULL`, `subtitle TEXT NOT NULL DEFAULT ''`
   - `rarity TEXT NOT NULL DEFAULT 'common' CHECK (rarity IN ('common','uncommon','rare','exotic','legendary'))`
   - `is_first_discoverer BOOLEAN NOT NULL DEFAULT false`
   - `summary_json JSONB NOT NULL DEFAULT '{}'::jsonb` *(for `planet`, retains compact physics parameters so Cell Stage can launch directly on any discovered planet!)*
   - `is_public BOOLEAN NOT NULL DEFAULT false`
   - `discovered_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - `UNIQUE (owner_user_id, entry_type, entry_key)`
   - RLS: owner full access, admin full access, public read only where `is_public = true`.
4. **`galaxy_exploration_progress` (per-galaxy, per-user/empire Fog-of-War & Surface Prospecting):**
   - `id UUID PK`, `galaxy_id UUID FK → galaxies(id) ON DELETE CASCADE`, `user_id UUID FK → users(id) ON DELETE CASCADE`, `empire_id UUID REFERENCES empires(id) ON DELETE SET NULL`
   - `scope_type TEXT NOT NULL CHECK (scope_type IN ('sector','system','planet'))`
   - `scope_key TEXT NOT NULL` *(e.g. `2525`, `SYS-42`, `SYS-42:P3`)*
   - `sector_coord TEXT NOT NULL DEFAULT ''`
   - `survey_tier TEXT NOT NULL DEFAULT 'visited' CHECK (survey_tier IN ('visited','scanned','surveyed','prospected'))`
   - `prospected_features_json JSONB NOT NULL DEFAULT '[]'::jsonb` *(array of `{featureType: 'volcano'|'crater'|'reef'|'ice_cliff'|'hydrothermal'|'ring', lat, lon, bonusTarget: 'mining'|'research'|'tourism'|'energy', bonusPct}`)*
   - `first_discovered_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL`
   - `first_discovered_at TIMESTAMPTZ`
   - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - `UNIQUE (galaxy_id, user_id, scope_type, scope_key)`
   - Partial unique index / separate attribution table `galaxy_first_discoveries (galaxy_id, scope_type, scope_key)` with `PRIMARY KEY (galaxy_id, scope_type, scope_key)` to guarantee race-free atomic **First-Discoverer** assignment under concurrent multiplayer scans!

### `0013_empire_economy_turns_intel.sql` (Phase 1C)
1. **Extend `empire_diplomacy` with Competitive Fog Intel Treaties:**
   - `share_star_charts BOOLEAN NOT NULL DEFAULT false` *(copies/exposes explored `sector`/`system`/`planet` records & revealed First-Discoverer credits between Treaty partners)*
   - `share_sensors BOOLEAN NOT NULL DEFAULT false` *(grants live sensor vision of partner's claimed sectors & real-time telemetry; automatically active on `federation`)*
2. **`empire_treasuries` (authoritative 6-resource stockpile per empire):**
   - `empire_id UUID PK FK → empires(id) ON DELETE CASCADE`
   - `galaxy_id TEXT NOT NULL`
   - `energy NUMERIC(18,2) NOT NULL DEFAULT 100`
   - `minerals NUMERIC(18,2) NOT NULL DEFAULT 100`
   - `food NUMERIC(18,2) NOT NULL DEFAULT 50`
   - `alloys NUMERIC(18,2) NOT NULL DEFAULT 25`
   - `consumer_goods NUMERIC(18,2) NOT NULL DEFAULT 25`
   - `research NUMERIC(18,2) NOT NULL DEFAULT 0`
   - `tech_level NUMERIC(6,2) NOT NULL DEFAULT 1.0 CHECK (tech_level >= 1.0 AND tech_level <= 10.0)`
   - `score_total NUMERIC(18,2) NOT NULL DEFAULT 0`
   - `last_tick_stardate INTEGER NOT NULL DEFAULT 2200`
   - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
3. **`empire_colony_ledger` (authoritative server-side colony/station state):**
   - `id UUID PK`, `galaxy_id TEXT NOT NULL`, `empire_id UUID FK → empires(id) ON DELETE CASCADE`, `system_id TEXT NOT NULL`, `planet_key TEXT NOT NULL`
   - `role TEXT NOT NULL` *(mirrors `ColonyRole`: `large_colony`, `small_colony`, `agri_world`, `industrial_hub`, `mining_station`, `research_station`, `energy_station`, `tourism_station`, `trade_station`)*
   - `habitability DOUBLE PRECISION NOT NULL CHECK (habitability >= 0 AND habitability <= 1)` *(computed ONCE at spawn on server and cached)*
   - `population_billions DOUBLE PRECISION NOT NULL CHECK (population_billions >= 0)`
   - `prospecting_bonus_json JSONB NOT NULL DEFAULT '{}'::jsonb` *(computed from surveyed geological features in `galaxy_exploration_progress`)*
   - `cached_economy_json JSONB NOT NULL DEFAULT '{}'::jsonb` *(production, upkeep, net, efficiency breakdown)*
   - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - `UNIQUE (galaxy_id, planet_key)`
4. **`galaxy_turn_history` (stardate tick audit & multiplayer score history):**
   - `id UUID PK`, `galaxy_id UUID FK → galaxies(id) ON DELETE CASCADE`, `stardate INTEGER NOT NULL`, `advanced_by_user_id UUID`, `trigger_kind TEXT CHECK (trigger_kind IN ('manual','all_ready','scheduled'))`, `scores_json JSONB NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE (galaxy_id, stardate)`.

### `0014_cell_stage_and_unlocks.sql` (Phase 1D)
1. **`explorer_unlocks` (account-wide biochemical traits, solvents, and organelles):**
   - `id UUID PK`, `user_id UUID FK → users(id) ON DELETE CASCADE`
   - `unlock_type TEXT NOT NULL CHECK (unlock_type IN ('solvent','organelle','biochem_trait','pigment','frame'))`
   - `unlock_key TEXT NOT NULL`
   - `source_codex_entry_id UUID REFERENCES codex_entries(id) ON DELETE SET NULL`
   - `unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - `UNIQUE (user_id, unlock_type, unlock_key)`
2. **`cell_stage_saves` (separate Cell Stage mode anchored to a discovered or galaxy-selected planet):**
   - `id UUID PK`, `owner_user_id UUID FK → users(id) ON DELETE CASCADE`, `org_id UUID`
   - `name TEXT NOT NULL`
   - `origin_galaxy_id TEXT NOT NULL DEFAULT ''`
   - `origin_planet_key TEXT NOT NULL DEFAULT ''`
   - `planet_env_json JSONB NOT NULL` *(captured solvent, surface temp K, pressure atm, gravity g, radiation, stellar Teff)*
   - `loadout_id UUID REFERENCES celldesigner_loadouts(id) ON DELETE SET NULL`
   - `generation INTEGER NOT NULL DEFAULT 1 CHECK (generation >= 1)`
   - `fitness_score DOUBLE PRECISION NOT NULL DEFAULT 0`
   - `evolution_state_json JSONB NOT NULL DEFAULT '{}'::jsonb` *(current mutations, adaptations, metabolic milestones)*
   - `is_public BOOLEAN NOT NULL DEFAULT false`
   - `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.

---

## 5. Competitive Fog-of-War, Realtime Filtering & Solo→Multiplayer Promotion

![Competitive Fog-of-War and PostgreSQL 16 FORCE RLS Pipeline](diagrams/fog-and-rls-flow.svg)

### Server-Side Fog Redaction Contract
In any galaxy where `ruleset_json.fogOfWar` is `true` (default for Space Stage multiplayer lobbies):
1. **Unscouted (`uncharted`) sectors/systems:** Go read handlers omit rival `empire_system_claims`, `empire_planet_claims`, colony designations, population, economy totals, and `first_discovered_by_user_id`. Clients receive only procedural base seeds plus `{ visibility: 'fogged' }`.
2. **Revealed via own exploration (`visited` / `scanned` / `surveyed` / `prospected`) or `share_star_charts`:** Reveals body telemetry, surface features, and permanent **First-Discoverer** attribution (`firstDiscovererName`, `firstDiscoveredAt`). Rival colony details show last-known snapshot unless live sensors apply.
3. **Revealed via `share_sensors` or `federation` (or own empire claims):** Live, real-time rival/ally colony designations, populations, fleets, and economy readouts.
4. **Realtime Hub Filtering (`internal/modules/realtime/hub.go`):** Before broadcasting `empire.system_claimed`, `empire.planet_claimed`, `empire.planet_designated`, or `surface.discovery.created`, resolve recipients' visible empire set (own empire + `share_sensors`/`federation` partners + players who already scouted that `sector_coord`/`system_id`). Non-eligible clients do **not** receive coordinates or empire identities of fogged events.

### First-Discoverer Atomic Attribution
Concurrent multiplayer scanning races are resolved atomically via `INSERT INTO galaxy_first_discoveries (...) VALUES (...) ON CONFLICT DO NOTHING`:
- Winner receives `is_first_discoverer = true`, full First-Discoverer XP bonus (e.g., `2×`), and permanent name credit on the body.
- Latecomers still earn standard Codex XP (`1×`) and unlock their own `codex_entries` row and trait/organelle progression.

### Solo → Multiplayer Lobby Promotion
Endpoint: `POST /api/galaxies/{id}/promote-lobby`
- Payload: `{ mode: "keep_empire" | "fresh_start", maxPlayers?: number, turnConfig?: TurnConfig, fogOfWar?: boolean }`
- **`keep_empire`:** Marks existing galaxy `is_multiplayer = true`, `visibility = 'lobby'`, preserves the host's empire/claims/discoveries/stardate, generates a fresh invite code, and records spawn exclusion zones so joining players auto-spawn in balanced unclaimed frontier sectors.
- **`fresh_start`:** Creates a new sibling lobby galaxy using the exact same `seed`, `mode`, `config_json`, and `quantizer_map_json` (leaving the original Solo Cloud Save untouched for rollback/history) and initializes fresh balanced starting sectors for all joiners.

---

## 6. Phased Delivery Roadmap & Acceptance Criteria

### Phase 1A — Unified Campaign & Lobby Save System *(Recommended Next)*
- **SQL:** `0011_campaign_saves_and_designations.sql`
- **Backend (`internal/modules/galaxies`, `internal/modules/stargen`, `internal/modules/empires`):**
  - Extend `galaxies` CRUD with `campaignStage`, `isMultiplayer`, `currentStardate`, `turnConfig`, `lastPlayedAt`.
  - Add resume-point sync endpoint `PATCH /api/galaxies/{id}/resume-state`.
  - Add named checkpoint endpoints: `GET/POST /api/galaxies/{id}/checkpoints`, `POST /api/galaxies/{id}/checkpoints/{cpId}/restore`, `DELETE /api/galaxies/{id}/checkpoints/{cpId}`.
  - Add Solo → Multiplayer promotion: `POST /api/galaxies/{id}/promote-lobby`.
  - Add one-click Local Sandbox migration endpoint: `POST /api/galaxies/import-sandbox` (uploads seed, sector deltas, system overrides, empires, and custom cells into a new Solo Cloud Save atomically).
  - Add galaxy-scoped lookup support for `stargen_system_overrides`.
- **Frontend:**
  - Create `CampaignContext` (`frontend/src/core/campaign/CampaignContext.tsx`) propagating active `galaxyId`, `campaignStage`, `syncStatus` (`local` / `saving` / `saved` / `error`), and resume state across `AppShell`, `GalaxyGenApp`, `SectorHexApp`, `RealisticStarGenApp`, `PlanetarySurfaceApp`, and `CellDesignerApp`.
  - Upgrade `LobbySwitcher.tsx` + add `CampaignManagerModal.tsx` (New Solo Save, New Multiplayer Lobby, Rename/Delete, Promote to Lobby, Checkpoints, **"Save to Cloud"** migration from Local Sandbox).
- **Recommended Model Routing:** `Gemini Neon` (SQL migration, RLS policies, atomic sandbox import & promotion) + `Gemini Helium` (`CampaignContext`, `LobbySwitcher`, modal UI & tests).
- **Done When:** Signed-out user clicks **"Save to Cloud"** → signs in with Google → entire active galaxy/sector/empire state persists in Postgres, auto-saves edits across page reload, supports named Checkpoints, and promotes cleanly into an invite-code Multiplayer Lobby.

### Phase 1B — Explorer Profile, XP, Ranks, Discovery Codex & Surface Prospecting
- **SQL:** `0012_explorer_profile_codex_fog.sql`
- **Backend (`internal/modules/progression`, `internal/modules/surface`, `internal/modules/realtime`):**
  - New `progression` module exposing:
    - `GET /api/progression/profile` (XP, rank, title, stats, achievements)
    - `GET /api/progression/codex` (filterable by `entryType`, `rarity`, `q`, `scope=mine|public`)
    - `GET /api/progression/leaderboard` (safe public projection)
    - `POST /api/galaxies/{id}/scan` (server-authoritative scanning for `sector`, `system`, `planet`, `landmark`, `flora`, `fungi`; atomically checks `galaxy_first_discoveries`, awards XP, evaluates achievements, updates `explorer_profiles` & `codex_entries`, and records `prospected_features_json`)
    - `GET /api/galaxies/{id}/exploration` (caller's fog-of-war + surveyed/prospected map state)
  - Server-side fog redaction hook applied across `empires`, `sectors`, `stargen`, and `realtime/hub.go`.
  - Auto-sync custom `celldesigner_loadouts` / `celldesigner_molecules` saves into `codex_entries` (`entry_type = 'cell_design'` / `'molecule'`).
- **Frontend:**
  - Wire existing `surfaceApi` endpoints (`listBookmarks`/`createBookmark`, `listColonies`/`createColony`, `listDiscoveries`/`createDiscovery`) into Surface Explorer & First-Person HUD (`SurfaceFieldScanner.tsx`, `SurfaceBookmarksDrawer.tsx`, `SurfaceDiscoveryLog.tsx`).
  - Persist and restore first-person pose (`lat`, `lon`, `headingDeg`, `viewMode`) via `resume-state`.
  - Add Explorer Profile & Global Codex modal (`CodexModal.tsx` accessible from `AccountMenu` and `AppCommandBar`), displaying rank progress bar, achievements, discovered planets/species, and custom Cell Designs.
- **Recommended Model Routing:** `Gemini Neon` (RLS policies, atomic first-discoverer scan transaction, server-side fog redaction, WS hub filtering) + `Gemini Helium` (Codex modal, Surface scanner/bookmark UI, tests).
- **Done When:** Scanning a planet, volcano, reef, and xenoflora logs Postgres rows, awards XP + First-Discoverer badge, updates the Explorer Profile & Codex, persists field beacons & first-person pose across reloads, and hides unscouted rival claims from other accounts in a fog-enabled lobby.

### Phase 1C — Server-Authoritative Empire Economy, Turn/Stardate Engine & Intel Treaties
- **SQL:** `0013_empire_economy_turns_intel.sql`
- **Backend (`internal/engines/economy`, `internal/modules/empires`):**
  - Port `frontend/src/core/economy/colonyEconomy.ts` into pure Go `backend-go/internal/engines/economy` with golden parity unit tests matching TypeScript outputs.
  - Incorporate `prospected_features_json` multipliers from Phase 1B (`volcano` → Mining/Energy, `reef`/`biosphere` → Tourism/Research, `crater`/`ring` → Mining/Alloys, `ice_cliff` → Research/Water).
  - Add treasury, ledger, and turn endpoints:
    - `GET /api/galaxies/{id}/empires/{eid}/economy`
    - `POST /api/galaxies/{id}/turns/ready`
    - `POST /api/galaxies/{id}/turns/advance` *(enforces `manual`, `all_ready`, or `scheduled` ruleset)*
    - `GET /api/galaxies/{id}/turns/history` (score timeline & leaderboard)
  - Extend diplomacy endpoints with `share_star_charts` and `share_sensors` intel treaties (syncing explored charts on acceptance).
- **Frontend:**
  - Add `EmpireTreasuryBar.tsx`, `StardateTurnControl.tsx` (**"Advance Year"** in solo, **"Ready for Year X"** / timer in multiplayer), and Diplomacy Intel Treaty toggles (`Star Charts`, `Active Sensors`).
  - Surface prospecting bonus badges inside colony efficiency breakdown bars (`ColonyEfficiencyBar.tsx`).
- **Recommended Model Routing:** `Gemini Neon` (Go economy parity engine, transactional turn ticker, diplomacy intel SQL/RLS) + `Gemini Helium` (treasury bar, turn controls, diplomacy UI).
- **Done When:** Advancing a stardate year atomically accrues all 6 resources from server-calculated colonies/stations (including surface prospecting bonuses), updates empire scores, logs `galaxy_turn_history`, supports All-Ready/Scheduled lobby ticks, and enforces `share_star_charts` / `share_sensors` visibility.

### Phase 1D — Cell Stage Game Mode, Xenobiology Unlocks & Community Gallery
- **SQL:** `0014_cell_stage_and_unlocks.sql`
- **Backend (`internal/modules/celldesigner`, `internal/modules/progression`):**
  - Hook `progression` scan events to evaluate and grant `explorer_unlocks` (e.g., scanning an ammonia ocean world unlocks ammonia solvent trait; scanning extreme-pressure hydrothermal vents unlocks piezophile membrane trait; scanning rare fungi unlocks bioluminescent organelles).
  - Add Cell Stage CRUD endpoints: `GET/POST /api/celldesigner/cell-stage-saves`, `GET/PUT/DELETE /api/celldesigner/cell-stage-saves/{id}`.
  - Add community showcase / discovery endpoints for public Cell Designs, Codex worlds, and Xenobiology specimens (with creator attribution and fork/remix counts).
- **Frontend:**
  - Build **New Game Mode Picker** (`NewGameLauncherModal.tsx`): choose **Observatory**, **Space Stage**, or **Cell Stage**. For **Cell Stage**, let players pick either from their **Discovered Planets Codex** OR navigate through the galaxy map to select any planet, automatically seeding the cell editor's solvent/temp/pressure/radiation physics.
  - Display unlock requirements and newly earned trait badges inside `CellDesignerApp.tsx` and `BiochemistryPanel.tsx`.
  - Add **Community Showcase** tab in `CodexModal.tsx` for public cell designs & exotic species discoveries.
- **Recommended Model Routing:** `Gemini Neon` (unlock rule engine, planet-to-cell physics binding, RLS) + `Gemini Helium` (New Game Launcher, unlock badges, Community Showcase UI).
- **Done When:** Discovering an exotic world unlocks a real Cell Designer trait, launching **Cell Stage** from a discovered Codex planet saves/resumes a `cell_stage_saves` record bound to that planet's physics, and custom cell designs appear in both the player's Global Codex and (when opted in) the Community Gallery.

---

## 7. Verification Results (Phases 1A–1D on `feat/gamification-persistence`)

- **Backend (`backend-go`):** `go vet ./...` clean; `go test -race -count=1 ./...` — **35/35 packages PASS** (including concurrent 24-goroutine atomic First-Discoverer race test, fog-leakage tests across REST + SSE `Last-Event-ID` replay, unlock idempotency, showcase/remix attribution, and cross-tenant isolation).
- **Economy Golden Parity (`backend-go/internal/engines/economy`):** `fixtures/economy_golden.json` generated directly from TypeScript `colonyEconomy.ts` / `habitability.ts` — **19 habitability cases, 17 colonies (all 9 roles, 5 biologies, water & ammonia solvents, ring mining, trade synergy), and 2 system rollups** match within `< 1e-4` (`round2` exact).
- **Frontend (`frontend`):** `npm run typecheck` — **0 errors**; `npm test` — **33/33 files, 181/181 tests PASS**; `npm run build` — production Vite bundle green.
- **PostgreSQL 16 & Live Docker (`http://zook.localhost:18180`):** Rebuilt `backend` and `frontend` containers; `/api/health` returned `status: "ok"`, `currentUser: "zook_app"`, `roleBypassRls: false`. Migrations `0011`–`0014` applied cleanly and all **11 new tables** verified `relrowsecurity = true` and `relforcerowsecurity = true`.
- **Live API E2E (8/8 PASS):** Sandbox import, named checkpoints + rollback re-advance (`461206d`), `keep_empire` / `fresh_start` lobby promotion & join, surface scan/prospecting/unlocks/CRUD, 2-account fog-of-war + First-Discoverer `2×`/`1×` race + Star Chart Trade reveal, Stardate advance + volcano prospecting bonus, planet-seeded Cell Stage save + showcase + remix, and zero email/PII leakage.
- **Live Browser QA (7/7 Journeys Verified):** Verified interactively across fresh accounts on `http://zook.localhost:18180`, with Wave 4 QA fixes (`546fc9a`) re-verified PASS (`1/6` real member count, `EmpireTreasuryBar` + Stardate auto/manual yield accrual `2200 → 2201`, immediate Codex refresh without reload + unclipped 7-tab strip + drawer below `Beacons`/`Log` pills, surface planet + coordinate resume across reload, and clean account switch with zero `404`s).

### Known Non-Blocking Follow-Ups
- `campaign_checkpoints.snapshot_json` clamps `last_tick_stardate` on rollback without yet snapshotting pre-tick `empire_treasuries` resource balances.
- Minor stage HUD layout polish opportunities remain (Home overlay stacking from Sector, minor toast/camera-hint overlap, small left padding nudge on `SurfaceBookmarksDrawer`, and trimming `galaxies/pg_store.go` from 504 lines back under 500).

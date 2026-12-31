package galaxies

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// ============================================================================
// MemoryStore.ImportSandbox (atomic under lock)
// ============================================================================

func (m *MemoryStore) ImportSandbox(_ context.Context, _ contracts.Principal, g Galaxy, owner GalaxyMember, bundle SandboxImportBundle) (Galaxy, ImportSandboxCounts, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if g.ID == "" {
		g.ID = uuid.NewString()
	}
	if _, exists := m.galaxies[g.ID]; exists {
		return Galaxy{}, ImportSandboxCounts{}, ErrConflict
	}
	if _, exists := m.byInviteCode[g.InviteCode]; exists {
		return Galaxy{}, ImportSandboxCounts{}, ErrConflict
	}

	now := time.Now().UTC()
	if g.CreatedAt.IsZero() {
		g.CreatedAt = now
	}
	g.UpdatedAt = now
	g.LastPlayedAt = now
	if g.CampaignStage == "" {
		g.CampaignStage = StageSpace
	}
	if g.TurnConfig.Mode == "" {
		g.TurnConfig = DefaultTurnConfig()
	}
	g.Config = cloneMap(g.Config)
	g.QuantizerMap = cloneMap(g.QuantizerMap)
	g.Ruleset = cloneMap(g.Ruleset)
	g.SnapshotMeta = cloneMap(g.SnapshotMeta)

	m.galaxies[g.ID] = g
	m.byInviteCode[g.InviteCode] = g.ID
	owner = normalizeNewMember(g.ID, owner, g.OwnerUserID, RoleOwner, now)
	m.members[g.ID] = map[string]GalaxyMember{owner.UserID: owner}
	m.sandboxImports[g.ID] = bundle

	sectorCount := len(bundle.SectorConfigs)
	seenCoords := map[string]bool{}
	for _, sc := range bundle.SectorConfigs {
		if sc.Coord != "" {
			seenCoords[sc.Coord] = true
		}
	}
	for _, d := range bundle.SectorDeltas {
		if d.SectorCoord != "" && !seenCoords[d.SectorCoord] {
			seenCoords[d.SectorCoord] = true
			sectorCount++
		}
	}

	out := cloneGalaxy(g)
	out.MemberCount = 1
	return out, ImportSandboxCounts{
		Sectors:         sectorCount,
		Deltas:          len(bundle.SectorDeltas),
		SystemOverrides: len(bundle.SystemOverrides),
		Empires:         len(bundle.Empires),
		Molecules:       len(bundle.Molecules),
		Loadouts:        len(bundle.Loadouts),
	}, nil
}

// ============================================================================
// PGStore.ImportSandbox (single PostgreSQL 16 + FORCE RLS transaction)
// ============================================================================

func (p *PGStore) ImportSandbox(ctx context.Context, actor contracts.Principal, g Galaxy, owner GalaxyMember, bundle SandboxImportBundle) (Galaxy, ImportSandboxCounts, error) {
	if g.ID == "" {
		g.ID = uuid.NewString()
	}
	if g.CampaignStage == "" {
		g.CampaignStage = StageSpace
	}
	if g.TurnConfig.Mode == "" {
		g.TurnConfig = DefaultTurnConfig()
	}

	var (
		out    Galaxy
		counts ImportSandboxCounts
	)
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO galaxies (
				id, owner_user_id, org_id, name, seed, mode,
				campaign_stage, is_multiplayer, current_stardate, turn_config_json,
				config_json, quantizer_map_json, is_public, visibility,
				invite_code, max_players, ruleset_json, snapshot_meta_json
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
			RETURNING `+galaxyCols,
			g.ID, actor.UserID, nullableUUID(g.OrgID), g.Name, g.Seed, g.Mode,
			g.CampaignStage, g.IsMultiplayer, g.CurrentStardate, encodeTurnConfigJSON(g.TurnConfig),
			encodeMapJSON(g.Config), encodeMapJSON(g.QuantizerMap), g.IsPublic, g.Visibility,
			g.InviteCode, g.MaxPlayers, encodeMapJSON(g.Ruleset), encodeMapJSON(g.SnapshotMeta),
		)
		var err error
		out, err = scanGalaxy(row)
		if err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO galaxy_members (galaxy_id, user_id, role, empire_id)
			VALUES ($1, $2, $3, $4)
		`, out.ID, actor.UserID, RoleOwner, nullableUUID(owner.EmpireID)); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `SELECT set_config('app.current_galaxy_id', $1, true)`, out.ID); err != nil {
			return err
		}

		coordToSectorID := map[string]string{}
		clientToSectorID := map[string]string{}
		for _, sc := range bundle.SectorConfigs {
			newID := uuid.NewString()
			var insertedID string
			if sc.Coord != "" {
				err = tx.QueryRow(ctx, `
					INSERT INTO sector_configs (id, galaxy_id, owner_user_id, org_id, coord, seed, config_json, custom_name)
					VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
					ON CONFLICT (galaxy_id, coord) WHERE galaxy_id IS NOT NULL AND coord <> ''
					DO UPDATE SET seed = EXCLUDED.seed, config_json = EXCLUDED.config_json, custom_name = EXCLUDED.custom_name, updated_at = now()
					RETURNING id
				`, newID, out.ID, actor.UserID, nullableUUID(out.OrgID), sc.Coord, sc.Seed, encodeMapJSON(sc.Config), sc.CustomName).Scan(&insertedID)
			} else {
				err = tx.QueryRow(ctx, `
					INSERT INTO sector_configs (id, galaxy_id, owner_user_id, org_id, coord, seed, config_json, custom_name)
					VALUES ($1, $2, $3, $4, '', $5, $6, $7)
					RETURNING id
				`, newID, out.ID, actor.UserID, nullableUUID(out.OrgID), sc.Seed, encodeMapJSON(sc.Config), sc.CustomName).Scan(&insertedID)
			}
			if err != nil {
				return err
			}
			if sc.Coord != "" {
				coordToSectorID[sc.Coord] = insertedID
			}
			if sc.ID != "" {
				clientToSectorID[sc.ID] = insertedID
			}
			counts.Sectors++
		}

		for _, d := range bundle.SectorDeltas {
			secID := clientToSectorID[d.SectorID]
			if secID == "" && d.SectorCoord != "" {
				secID = coordToSectorID[d.SectorCoord]
			}
			if secID == "" && d.SectorCoord != "" {
				autoID := uuid.NewString()
				if err := tx.QueryRow(ctx, `
					INSERT INTO sector_configs (id, galaxy_id, owner_user_id, org_id, coord, seed, config_json, custom_name)
					VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb, '')
					RETURNING id
				`, autoID, out.ID, actor.UserID, nullableUUID(out.OrgID), d.SectorCoord, out.Seed).Scan(&secID); err != nil {
					return err
				}
				coordToSectorID[d.SectorCoord] = secID
				counts.Sectors++
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO sector_deltas (id, sector_id, galaxy_id, delta_type, target_key, payload_json, version, updated_by)
				VALUES ($1, $2, $3, $4, $5, $6, 1, $7)
				ON CONFLICT (sector_id, delta_type, target_key)
				DO UPDATE SET payload_json = EXCLUDED.payload_json, version = sector_deltas.version + 1, updated_by = EXCLUDED.updated_by, updated_at = now()
			`, uuid.NewString(), secID, out.ID, d.DeltaType, d.TargetKey, encodeMapJSON(d.Payload), actor.UserID); err != nil {
				return err
			}
			counts.Deltas++
		}

		for _, ov := range bundle.SystemOverrides {
			if _, err := tx.Exec(ctx, `
				INSERT INTO stargen_system_overrides (
					id, owner_user_id, org_id, galaxy_id, system_key, seed, params_json, override_json, version, is_public
				) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9)
				ON CONFLICT (galaxy_id, system_key) WHERE galaxy_id <> ''
				DO UPDATE SET seed = EXCLUDED.seed, params_json = EXCLUDED.params_json, override_json = EXCLUDED.override_json, version = stargen_system_overrides.version + 1, updated_at = now()
			`, uuid.NewString(), actor.UserID, nullableUUID(out.OrgID), out.ID, ov.SystemKey, ov.Seed, encodeMapJSON(ov.Params), encodeMapJSON(ov.Override), ov.IsPublic); err != nil {
				return err
			}
			counts.SystemOverrides++
		}

		for _, emp := range bundle.Empires {
			empID := uuid.NewString()
			if _, err := tx.Exec(ctx, `
				INSERT INTO empires (
					id, galaxy_id, org_id, owner_user_id, name, color_hex,
					phenotype_json, government_type, ethics_json,
					homeworld_system_id, homeworld_name, homeworld_coord, homeworld_planet_key,
					is_ai, version, metadata_json
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1,$15)
			`, empID, out.ID, nullableUUID(out.OrgID), actor.UserID, emp.Name, emp.ColorHex,
				encodeMapJSON(emp.Phenotype), emp.GovernmentType, encodeSliceJSON(emp.Ethics),
				emp.HomeworldSystemID, emp.HomeworldName, emp.HomeworldCoord, emp.HomeworldPlanetKey,
				emp.IsAI, encodeMapJSON(emp.Metadata),
			); err != nil {
				return err
			}
			for _, sysID := range emp.ClaimedSystemIDs {
				sID := strings.TrimSpace(sysID)
				if sID == "" {
					continue
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO empire_system_claims (id, galaxy_id, empire_id, system_id, sector_coord, claimed_by_user_id)
					VALUES ($1, $2, $3, $4, $5, $6)
					ON CONFLICT (galaxy_id, system_id) DO NOTHING
				`, uuid.NewString(), out.ID, empID, sID, emp.HomeworldCoord, actor.UserID); err != nil {
					return err
				}
			}
			planetSet := map[string]string{}
			for _, pk := range emp.ClaimedPlanetKeys {
				cleanPK := strings.TrimSpace(pk)
				if cleanPK != "" {
					planetSet[cleanPK] = "Colony"
				}
			}
			for pk, des := range emp.PlanetDesignations {
				cleanPK := strings.TrimSpace(pk)
				if cleanPK != "" {
					planetSet[cleanPK] = des
				}
			}
			pKeys := make([]string, 0, len(planetSet))
			for pk := range planetSet {
				pKeys = append(pKeys, pk)
			}
			sort.Strings(pKeys)
			for _, pk := range pKeys {
				if _, err := tx.Exec(ctx, `
					INSERT INTO empire_planet_claims (id, galaxy_id, empire_id, system_id, planet_key, designation, claimed_by_user_id)
					VALUES ($1, $2, $3, $4, $5, $6, $7)
					ON CONFLICT (galaxy_id, planet_key) DO NOTHING
				`, uuid.NewString(), out.ID, empID, parseSystemIDFromPlanetKey(pk), pk, planetSet[pk], actor.UserID); err != nil {
					return err
				}
			}
			counts.Empires++
		}

		for _, mol := range bundle.Molecules {
			if _, err := tx.Exec(ctx, `
				INSERT INTO celldesigner_molecules (id, owner_user_id, org_id, name, role, formula, atoms_json, bonds_json, is_public, metadata_json)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
			`, uuid.NewString(), actor.UserID, nullableUUID(out.OrgID), mol.Name, mol.Role, mol.Formula,
				encodeSliceJSON(mol.Atoms), encodeSliceJSON(mol.Bonds), mol.IsPublic, encodeMapJSON(mol.Metadata),
			); err != nil {
				return err
			}
			counts.Molecules++
		}

		for _, lo := range bundle.Loadouts {
			if _, err := tx.Exec(ctx, `
				INSERT INTO celldesigner_loadouts (id, owner_user_id, org_id, name, solvent, config_json, organelles_json, is_public)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			`, uuid.NewString(), actor.UserID, nullableUUID(out.OrgID), lo.Name, lo.Solvent,
				encodeMapJSON(lo.Config), encodeSliceJSON(lo.Organelles), lo.IsPublic,
			); err != nil {
				return err
			}
			counts.Loadouts++
		}
		return nil
	})
	if err != nil {
		return Galaxy{}, ImportSandboxCounts{}, translatePGErr(err)
	}
	out.MemberCount = 1
	return out, counts, nil
}

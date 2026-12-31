package galaxies

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// ============================================================================
// MemoryStore implementations for resume-state & checkpoints
// ============================================================================

func (m *MemoryStore) UpdateMemberResumeState(_ context.Context, _ contracts.Principal, galaxyID, userID string, in UpdateResumeStateInput) (GalaxyMember, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	gID := strings.TrimSpace(galaxyID)
	g, ok := m.galaxies[gID]
	if !ok {
		return GalaxyMember{}, ErrNotFound
	}
	memMap := m.members[gID]
	mem, exists := memMap[strings.TrimSpace(userID)]
	if !exists {
		return GalaxyMember{}, ErrForbidden
	}

	if in.LastScale != nil {
		mem.LastScale = *in.LastScale
	}
	if in.LastSectorCoord != nil {
		mem.LastSectorCoord = *in.LastSectorCoord
	}
	if in.LastSystemKey != nil {
		mem.LastSystemKey = *in.LastSystemKey
	}
	if in.LastPlanetKey != nil {
		mem.LastPlanetKey = *in.LastPlanetKey
	}
	if in.LastSurfacePose != nil {
		mem.LastSurfacePose = cloneMap(in.LastSurfacePose)
	}
	if in.ReadyForTurn != nil {
		mem.ReadyForTurn = *in.ReadyForTurn
	}
	now := time.Now().UTC()
	mem.LastSeenAt = now
	memMap[mem.UserID] = mem

	g.LastPlayedAt = now
	m.galaxies[gID] = g
	return cloneMember(mem), nil
}

func (m *MemoryStore) ListCheckpoints(_ context.Context, actor contracts.Principal, galaxyID string) ([]CampaignCheckpoint, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return nil, ErrNotFound
	}
	if !m.canReadLocked(actor, g) {
		return nil, ErrForbidden
	}
	out := make([]CampaignCheckpoint, 0, len(m.checkpoints[g.ID]))
	for _, cp := range m.checkpoints[g.ID] {
		out = append(out, cloneCheckpoint(cp))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}

func (m *MemoryStore) CreateCheckpoint(_ context.Context, actor contracts.Principal, cp CampaignCheckpoint) (CampaignCheckpoint, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	g, ok := m.galaxies[strings.TrimSpace(cp.GalaxyID)]
	if !ok {
		return CampaignCheckpoint{}, ErrNotFound
	}
	if !m.canManageLocked(actor, g) {
		return CampaignCheckpoint{}, ErrForbidden
	}
	if cp.ID == "" {
		cp.ID = uuid.NewString()
	}
	if cp.CreatedAt.IsZero() {
		cp.CreatedAt = time.Now().UTC()
	}
	cp.Snapshot = cloneMap(cp.Snapshot)
	if m.checkpoints[g.ID] == nil {
		m.checkpoints[g.ID] = make(map[string]CampaignCheckpoint)
	}
	m.checkpoints[g.ID][cp.ID] = cp
	return cloneCheckpoint(cp), nil
}

func (m *MemoryStore) GetCheckpoint(_ context.Context, actor contracts.Principal, galaxyID, checkpointID string) (CampaignCheckpoint, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok || !m.canReadLocked(actor, g) {
		return CampaignCheckpoint{}, false, nil
	}
	cp, exists := m.checkpoints[g.ID][strings.TrimSpace(checkpointID)]
	if !exists {
		return CampaignCheckpoint{}, false, nil
	}
	return cloneCheckpoint(cp), true, nil
}

func (m *MemoryStore) DeleteCheckpoint(_ context.Context, actor contracts.Principal, galaxyID, checkpointID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return ErrNotFound
	}
	if !m.canManageLocked(actor, g) {
		return ErrForbidden
	}
	cpID := strings.TrimSpace(checkpointID)
	if _, exists := m.checkpoints[g.ID][cpID]; !exists {
		return ErrNotFound
	}
	delete(m.checkpoints[g.ID], cpID)
	return nil
}

func (m *MemoryStore) TruncateTurnHistoryAfter(_ context.Context, _ contracts.Principal, _ string, _ int) error {
	return nil
}

func (m *MemoryStore) ListEmpireHomeworldCoords(_ context.Context, _ contracts.Principal, galaxyID string) ([]string, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	bundle, ok := m.sandboxImports[strings.TrimSpace(galaxyID)]
	if !ok {
		return nil, nil
	}
	coords := make([]string, 0, len(bundle.Empires))
	for _, emp := range bundle.Empires {
		if c := strings.TrimSpace(emp.HomeworldCoord); c != "" {
			coords = append(coords, c)
		}
	}
	return coords, nil
}

func cloneCheckpoint(cp CampaignCheckpoint) CampaignCheckpoint {
	cp.Snapshot = cloneMap(cp.Snapshot)
	return cp
}

// ============================================================================
// PGStore implementations for resume-state & checkpoints
// ============================================================================

const checkpointCols = `id, galaxy_id, COALESCE(created_by_user_id::text, ''), label, stardate, snapshot_json, created_at`

func scanCheckpoint(row pgx.Row) (CampaignCheckpoint, error) {
	var cp CampaignCheckpoint
	var snapRaw []byte
	if err := row.Scan(&cp.ID, &cp.GalaxyID, &cp.CreatedByUserID, &cp.Label, &cp.Stardate, &snapRaw, &cp.CreatedAt); err != nil {
		return CampaignCheckpoint{}, err
	}
	cp.Snapshot = decodeMapJSON(snapRaw)
	return cp, nil
}

func (p *PGStore) UpdateMemberResumeState(ctx context.Context, actor contracts.Principal, galaxyID, userID string, in UpdateResumeStateInput) (GalaxyMember, error) {
	var out GalaxyMember
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE galaxy_members SET
				last_scale = COALESCE($3, last_scale),
				last_sector_coord = COALESCE($4, last_sector_coord),
				last_system_key = COALESCE($5, last_system_key),
				last_planet_key = COALESCE($6, last_planet_key),
				last_surface_pose_json = COALESCE($7, last_surface_pose_json),
				ready_for_turn = COALESCE($8, ready_for_turn),
				last_seen_at = now()
			WHERE galaxy_id = $1 AND user_id = $2
			RETURNING `+memberCols,
			galaxyID, userID, in.LastScale, in.LastSectorCoord, in.LastSystemKey,
			in.LastPlanetKey, nullableJSON(in.LastSurfacePose), in.ReadyForTurn,
		)
		var err error
		out, err = scanMember(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrForbidden
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `SELECT public.touch_galaxy_last_played($1::uuid)`, galaxyID)
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) ListCheckpoints(ctx context.Context, actor contracts.Principal, galaxyID string) ([]CampaignCheckpoint, error) {
	var out []CampaignCheckpoint
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+checkpointCols+`
			FROM campaign_checkpoints
			WHERE galaxy_id = $1
			ORDER BY created_at DESC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			cp, err := scanCheckpoint(rows)
			if err != nil {
				return err
			}
			out = append(out, cp)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) CreateCheckpoint(ctx context.Context, actor contracts.Principal, cp CampaignCheckpoint) (CampaignCheckpoint, error) {
	if cp.ID == "" {
		cp.ID = uuid.NewString()
	}
	var out CampaignCheckpoint
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO campaign_checkpoints (id, galaxy_id, created_by_user_id, label, stardate, snapshot_json)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING `+checkpointCols,
			cp.ID, cp.GalaxyID, nullableUUID(cp.CreatedByUserID), cp.Label, cp.Stardate, encodeMapJSON(cp.Snapshot),
		)
		var err error
		out, err = scanCheckpoint(row)
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) GetCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID, checkpointID string) (CampaignCheckpoint, bool, error) {
	var out CampaignCheckpoint
	var found bool
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		cp, err := scanCheckpoint(tx.QueryRow(ctx, `
			SELECT `+checkpointCols+`
			FROM campaign_checkpoints
			WHERE galaxy_id = $1 AND id = $2
		`, galaxyID, checkpointID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = cp
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) DeleteCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID, checkpointID string) error {
	return db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM campaign_checkpoints WHERE galaxy_id = $1 AND id = $2`, galaxyID, checkpointID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) TruncateTurnHistoryAfter(ctx context.Context, actor contracts.Principal, galaxyID string, stardate int) error {
	return db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('app.current_galaxy_id', $1, true)`, galaxyID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM galaxy_turn_history WHERE galaxy_id = $1::uuid AND stardate > $2`, galaxyID, stardate); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE empire_treasuries SET last_tick_stardate = $2 WHERE galaxy_id = $1 AND last_tick_stardate > $2`, galaxyID, stardate)
		return err
	})
}

func (p *PGStore) ListEmpireHomeworldCoords(ctx context.Context, actor contracts.Principal, galaxyID string) ([]string, error) {
	var out []string
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('app.current_galaxy_id', $1, true)`, galaxyID); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `
			SELECT DISTINCT homeworld_coord
			FROM empires
			WHERE galaxy_id = $1 AND homeworld_coord <> ''
			ORDER BY homeworld_coord ASC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var coord string
			if err := rows.Scan(&coord); err != nil {
				return err
			}
			out = append(out, coord)
		}
		return rows.Err()
	})
	return out, err
}

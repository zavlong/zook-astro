package celldesigner

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/zookastro/backend-go/internal/platform/db"
)

const cellStageCols = `id::text, owner_user_id::text, COALESCE(org_id::text, ''), name, origin_galaxy_id, origin_planet_key, planet_env_json, COALESCE(loadout_id::text, ''), generation, fitness_score, evolution_state_json, is_public, created_at, updated_at`

func scanCellStageSave(row pgx.Row) (CellStageSaveRecord, error) {
	var rec CellStageSaveRecord
	var envRaw, evoRaw []byte
	err := row.Scan(
		&rec.ID, &rec.OwnerUserID, &rec.OrgID, &rec.Name,
		&rec.OriginGalaxyID, &rec.OriginPlanetKey, &envRaw,
		&rec.LoadoutID, &rec.Generation, &rec.FitnessScore,
		&evoRaw, &rec.IsPublic, &rec.CreatedAt, &rec.UpdatedAt,
	)
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	rec.PlanetEnv = map[string]any{}
	if len(envRaw) > 0 {
		_ = json.Unmarshal(envRaw, &rec.PlanetEnv)
	}
	rec.EvolutionState = map[string]any{}
	if len(evoRaw) > 0 {
		_ = json.Unmarshal(evoRaw, &rec.EvolutionState)
	}
	return rec, nil
}

// RememberUserDisplay is a no-op on PGStore because Postgres resolves display names via public.user_display_name.
func (p *PGStore) RememberUserDisplay(_, _ string) {}

// GetUserDisplayName resolves a safe non-PII display name using public.user_display_name (never email).
func (p *PGStore) GetUserDisplayName(ctx context.Context, scope TenantScope, userID string) (string, error) {
	if _, err := uuid.Parse(strings.TrimSpace(userID)); err != nil {
		return "Explorer", nil
	}
	var name string
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT public.user_display_name($1)`, userID).Scan(&name)
	})
	if err != nil || strings.TrimSpace(name) == "" {
		return "Explorer", err
	}
	return name, nil
}

// IncrementLoadoutRemixCount calls the FORCE-RLS-safe SECURITY DEFINER helper to increment remix_count.
func (p *PGStore) IncrementLoadoutRemixCount(ctx context.Context, scope TenantScope, id string) (int, error) {
	var newCount int
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `SELECT public.increment_loadout_remix_count($1)`, id).Scan(&newCount)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return newCount, err
}

// CreateCellStageSave inserts a cell_stage_saves row under FORCE RLS.
func (p *PGStore) CreateCellStageSave(ctx context.Context, scope TenantScope, save CellStageSaveRecord) (CellStageSaveRecord, error) {
	if save.ID == "" {
		save.ID = uuid.NewString()
	}
	var out CellStageSaveRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanCellStageSave(tx.QueryRow(ctx, `
			INSERT INTO cell_stage_saves (
				id, owner_user_id, org_id, name, origin_galaxy_id, origin_planet_key,
				planet_env_json, loadout_id, generation, fitness_score, evolution_state_json, is_public
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
			RETURNING `+cellStageCols,
			save.ID, save.OwnerUserID, nullableUUID(save.OrgID), save.Name,
			save.OriginGalaxyID, save.OriginPlanetKey, marshalOrDefault(save.PlanetEnv, "{}"),
			nullableUUID(save.LoadoutID), save.Generation, save.FitnessScore,
			marshalOrDefault(save.EvolutionState, "{}"), save.IsPublic,
		))
		return err
	})
	return out, err
}

// GetCellStageSave retrieves a cell_stage_saves row visible under FORCE RLS.
func (p *PGStore) GetCellStageSave(ctx context.Context, scope TenantScope, id string) (CellStageSaveRecord, bool, error) {
	var out CellStageSaveRecord
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rec, err := scanCellStageSave(tx.QueryRow(ctx, `SELECT `+cellStageCols+` FROM cell_stage_saves WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = rec
		found = true
		return nil
	})
	return out, found, err
}

// ListCellStageSaves lists cell_stage_saves rows filtered by scope (default "mine") and query.
func (p *PGStore) ListCellStageSaves(ctx context.Context, scope TenantScope, filter CellStageListFilter) ([]CellStageSaveRecord, error) {
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	if listScope == "" {
		listScope = "mine"
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	var out []CellStageSaveRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+cellStageCols+`
			FROM cell_stage_saves
			WHERE (($1 = 'mine' AND owner_user_id = public.app_current_user_id())
			    OR ($1 = 'public' AND is_public = true)
			    OR ($1 = 'all'))
			  AND ($2 = '' OR LOWER(name) LIKE '%' || $2 || '%'
			               OR LOWER(origin_planet_key) LIKE '%' || $2 || '%'
			               OR LOWER(origin_galaxy_id) LIKE '%' || $2 || '%')
			ORDER BY updated_at DESC
		`, listScope, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			rec, err := scanCellStageSave(rows)
			if err != nil {
				return err
			}
			out = append(out, rec)
		}
		return rows.Err()
	})
	return out, err
}

// UpdateCellStageSave updates an owned cell_stage_saves row under FORCE RLS.
func (p *PGStore) UpdateCellStageSave(ctx context.Context, scope TenantScope, save CellStageSaveRecord) (CellStageSaveRecord, error) {
	var out CellStageSaveRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanCellStageSave(tx.QueryRow(ctx, `
			UPDATE cell_stage_saves SET
				name = $2,
				origin_galaxy_id = $3,
				origin_planet_key = $4,
				planet_env_json = $5,
				loadout_id = $6,
				generation = $7,
				fitness_score = $8,
				evolution_state_json = $9,
				is_public = $10,
				updated_at = now()
			WHERE id = $1
			RETURNING `+cellStageCols,
			save.ID, save.Name, save.OriginGalaxyID, save.OriginPlanetKey,
			marshalOrDefault(save.PlanetEnv, "{}"), nullableUUID(save.LoadoutID),
			save.Generation, save.FitnessScore, marshalOrDefault(save.EvolutionState, "{}"),
			save.IsPublic,
		))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

// DeleteCellStageSave deletes an owned cell_stage_saves row under FORCE RLS.
func (p *PGStore) DeleteCellStageSave(ctx context.Context, scope TenantScope, id string) error {
	return db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM cell_stage_saves WHERE id = $1`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

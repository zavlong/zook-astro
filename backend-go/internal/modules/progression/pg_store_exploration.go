package progression

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

func (p *PGStore) ClaimFirstDiscovery(ctx context.Context, scope TenantScope, galaxyID, scopeType, scopeKey, userID string) (bool, FirstDiscoveryRecord, error) {
	var isFirst bool
	var out FirstDiscoveryRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var uid string
		var discoveredAt time.Time
		err := tx.QueryRow(ctx, `
			INSERT INTO galaxy_first_discoveries (galaxy_id, scope_type, scope_key, user_id)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (galaxy_id, scope_type, scope_key) DO NOTHING
			RETURNING user_id::text, discovered_at
		`, galaxyID, scopeType, scopeKey, userID).Scan(&uid, &discoveredAt)
		if err == nil {
			isFirst = true
			out = FirstDiscoveryRecord{
				GalaxyID: galaxyID, ScopeType: scopeType, ScopeKey: scopeKey,
				UserID: uid, DiscoveredAt: discoveredAt,
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		err = tx.QueryRow(ctx, `
			SELECT user_id::text, discovered_at
			FROM galaxy_first_discoveries
			WHERE galaxy_id = $1 AND scope_type = $2 AND scope_key = $3
		`, galaxyID, scopeType, scopeKey).Scan(&uid, &discoveredAt)
		if err != nil {
			return err
		}
		out = FirstDiscoveryRecord{
			GalaxyID: galaxyID, ScopeType: scopeType, ScopeKey: scopeKey,
			UserID: uid, DiscoveredAt: discoveredAt,
		}
		return nil
	})
	return isFirst, out, err
}

func (p *PGStore) ListFirstDiscoveries(ctx context.Context, scope TenantScope, galaxyID string) ([]FirstDiscoveryRecord, error) {
	var out []FirstDiscoveryRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT galaxy_id::text, scope_type, scope_key, user_id::text, public.user_display_name(user_id), discovered_at
			FROM galaxy_first_discoveries
			WHERE galaxy_id = $1
			ORDER BY discovered_at ASC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var r FirstDiscoveryRecord
			if err := rows.Scan(&r.GalaxyID, &r.ScopeType, &r.ScopeKey, &r.UserID, &r.DisplayName, &r.DiscoveredAt); err != nil {
				return err
			}
			out = append(out, r)
		}
		return rows.Err()
	})
	return out, err
}

const progressCols = `id::text, galaxy_id::text, user_id::text, COALESCE(empire_id::text, ''), scope_type, scope_key, sector_coord, survey_tier, prospected_features_json, COALESCE(first_discovered_by_user_id::text, ''), first_discovered_at, updated_at`

func scanProgress(row pgx.Row) (ExplorationProgress, error) {
	var r ExplorationProgress
	var featRaw []byte
	if err := row.Scan(
		&r.ID, &r.GalaxyID, &r.UserID, &r.EmpireID, &r.ScopeType, &r.ScopeKey,
		&r.SectorCoord, &r.SurveyTier, &featRaw, &r.FirstDiscoveredByUserID,
		&r.FirstDiscoveredAt, &r.UpdatedAt,
	); err != nil {
		return ExplorationProgress{}, err
	}
	r.ProspectedFeatures = []contracts.ProspectedFeature{}
	if len(featRaw) > 0 {
		_ = json.Unmarshal(featRaw, &r.ProspectedFeatures)
	}
	return r, nil
}

func (p *PGStore) UpsertExplorationProgress(ctx context.Context, scope TenantScope, rec ExplorationProgress) (ExplorationProgress, bool, int, error) {
	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	var out ExplorationProgress
	var tierUpgraded bool
	var featuresAdded int
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		cur, err := scanProgress(tx.QueryRow(ctx, `
			SELECT `+progressCols+` FROM galaxy_exploration_progress
			WHERE galaxy_id = $1 AND user_id = $2 AND scope_type = $3 AND scope_key = $4
			FOR UPDATE
		`, rec.GalaxyID, rec.UserID, rec.ScopeType, rec.ScopeKey))

		var nextTier string
		var mergedFeatures []contracts.ProspectedFeature
		if errors.Is(err, pgx.ErrNoRows) {
			tierUpgraded = true
			nextTier = rec.SurveyTier
			mergedFeatures, featuresAdded = MergeProspectedFeatures(nil, rec.ProspectedFeatures...)
		} else if err != nil {
			return err
		} else {
			nextTier = MaxSurveyTier(cur.SurveyTier, rec.SurveyTier)
			tierUpgraded = SurveyTierOrder(nextTier) > SurveyTierOrder(cur.SurveyTier)
			mergedFeatures, featuresAdded = MergeProspectedFeatures(cur.ProspectedFeatures, rec.ProspectedFeatures...)
			if rec.EmpireID == "" {
				rec.EmpireID = cur.EmpireID
			}
			if rec.SectorCoord == "" {
				rec.SectorCoord = cur.SectorCoord
			}
			if cur.FirstDiscoveredByUserID != "" {
				rec.FirstDiscoveredByUserID = cur.FirstDiscoveredByUserID
				rec.FirstDiscoveredAt = cur.FirstDiscoveredAt
			}
		}

		out, err = scanProgress(tx.QueryRow(ctx, `
			INSERT INTO galaxy_exploration_progress (
				id, galaxy_id, user_id, empire_id, scope_type, scope_key,
				sector_coord, survey_tier, prospected_features_json,
				first_discovered_by_user_id, first_discovered_at, updated_at
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
			ON CONFLICT (galaxy_id, user_id, scope_type, scope_key) DO UPDATE SET
				empire_id = COALESCE(EXCLUDED.empire_id, galaxy_exploration_progress.empire_id),
				sector_coord = CASE WHEN EXCLUDED.sector_coord <> '' THEN EXCLUDED.sector_coord ELSE galaxy_exploration_progress.sector_coord END,
				survey_tier = EXCLUDED.survey_tier,
				prospected_features_json = EXCLUDED.prospected_features_json,
				first_discovered_by_user_id = COALESCE(galaxy_exploration_progress.first_discovered_by_user_id, EXCLUDED.first_discovered_by_user_id),
				first_discovered_at = COALESCE(galaxy_exploration_progress.first_discovered_at, EXCLUDED.first_discovered_at),
				updated_at = now()
			RETURNING `+progressCols,
			rec.ID, rec.GalaxyID, rec.UserID, nullableUUID(rec.EmpireID), rec.ScopeType, rec.ScopeKey,
			rec.SectorCoord, nextTier, marshalOrDefault(mergedFeatures, "[]"),
			nullableUUID(rec.FirstDiscoveredByUserID), rec.FirstDiscoveredAt,
		))
		return err
	})
	return out, tierUpgraded, featuresAdded, err
}

func (p *PGStore) ListExplorationProgress(ctx context.Context, scope TenantScope, galaxyID string, userIDs []string) ([]ExplorationProgress, error) {
	var out []ExplorationProgress
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		return queryProgressRows(ctx, tx, galaxyID, userIDs, &out)
	})
	return out, err
}

func (p *PGStore) ListExplorationProgressInternal(ctx context.Context, galaxyID string, userIDs []string) ([]ExplorationProgress, error) {
	if _, err := uuid.Parse(strings.TrimSpace(galaxyID)); err != nil {
		return nil, nil
	}
	var out []ExplorationProgress
	err := db.WithTenantContext(ctx, p.pool, "", "", true, func(tx pgx.Tx) error {
		return queryProgressRows(ctx, tx, galaxyID, userIDs, &out)
	})
	return out, err
}

func queryProgressRows(ctx context.Context, tx pgx.Tx, galaxyID string, userIDs []string, out *[]ExplorationProgress) error {
	var (
		rows pgx.Rows
		err  error
	)
	if len(userIDs) > 0 {
		rows, err = tx.Query(ctx, `
			SELECT `+progressCols+` FROM galaxy_exploration_progress
			WHERE galaxy_id = $1 AND user_id::text = ANY($2)
			ORDER BY updated_at DESC
		`, galaxyID, userIDs)
	} else {
		rows, err = tx.Query(ctx, `
			SELECT `+progressCols+` FROM galaxy_exploration_progress
			WHERE galaxy_id = $1
			ORDER BY updated_at DESC
		`, galaxyID)
	}
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		r, err := scanProgress(rows)
		if err != nil {
			return err
		}
		*out = append(*out, r)
	}
	return rows.Err()
}

func (p *PGStore) GetPlanetProspectedFeatures(ctx context.Context, galaxyID, planetKey string) ([]contracts.ProspectedFeature, error) {
	if _, err := uuid.Parse(strings.TrimSpace(galaxyID)); err != nil {
		return []contracts.ProspectedFeature{}, nil
	}
	var merged []contracts.ProspectedFeature
	err := db.WithTenantContext(ctx, p.pool, "", "", true, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT prospected_features_json
			FROM galaxy_exploration_progress
			WHERE galaxy_id = $1 AND scope_type = 'planet' AND scope_key = $2
		`, galaxyID, planetKey)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var raw []byte
			if err := rows.Scan(&raw); err != nil {
				return err
			}
			var items []contracts.ProspectedFeature
			if len(raw) > 0 && json.Unmarshal(raw, &items) == nil {
				merged, _ = MergeProspectedFeatures(merged, items...)
			}
		}
		return rows.Err()
	})
	if merged == nil {
		merged = []contracts.ProspectedFeature{}
	}
	return merged, err
}

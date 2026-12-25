package empires

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (p *PGStore) ClaimSystem(ctx context.Context, scope TenantScope, claim SystemClaim) (SystemClaim, error) {
	if claim.ID == "" {
		claim.ID = uuid.NewString()
	}
	scope.GalaxyID = claim.GalaxyID
	var out SystemClaim
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO empire_system_claims (id, galaxy_id, empire_id, system_id, sector_coord, claimed_by_user_id)
			VALUES ($1,$2,$3,$4,$5,$6)
			RETURNING id, galaxy_id, empire_id, system_id, sector_coord, COALESCE(claimed_by_user_id::text, ''), version, claimed_at
		`, claim.ID, claim.GalaxyID, claim.EmpireID, claim.SystemID, claim.SectorCoord, nullableUUID(claim.ClaimedByUserID)).Scan(
			&out.ID, &out.GalaxyID, &out.EmpireID, &out.SystemID, &out.SectorCoord, &out.ClaimedByUserID, &out.Version, &out.ClaimedAt,
		)
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return SystemClaim{}, p.lookupSystemConflict(ctx, scope, claim.GalaxyID, claim.SystemID)
		}
		return SystemClaim{}, err
	}
	return out, nil
}

func (p *PGStore) lookupSystemConflict(ctx context.Context, scope TenantScope, galaxyID, systemID string) error {
	conflict := &ClaimConflictError{ResourceType: "system", GalaxyID: galaxyID, ResourceID: systemID}
	_ = p.withScope(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT c.empire_id, COALESCE(e.name, ''), COALESCE(c.claimed_by_user_id::text, ''), c.version
			FROM empire_system_claims c
			LEFT JOIN empires e ON e.id = c.empire_id
			WHERE c.galaxy_id = $1 AND c.system_id = $2
		`, galaxyID, systemID).Scan(&conflict.CurrentEmpireID, &conflict.CurrentEmpireName, &conflict.ClaimedByUserID, &conflict.CurrentVersion)
	})
	return conflict
}

func (p *PGStore) UnclaimSystem(ctx context.Context, scope TenantScope, galaxyID, empireID, systemID string) error {
	scope.GalaxyID = galaxyID
	return p.withScope(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM empire_system_claims WHERE galaxy_id = $1 AND empire_id = $2 AND system_id = $3`, galaxyID, empireID, systemID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) ListSystemClaims(ctx context.Context, scope TenantScope, galaxyID string) ([]SystemClaim, error) {
	scope.GalaxyID = galaxyID
	var out []SystemClaim
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, galaxy_id, empire_id, system_id, sector_coord, COALESCE(claimed_by_user_id::text, ''), version, claimed_at
			FROM empire_system_claims WHERE galaxy_id = $1 ORDER BY system_id ASC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var c SystemClaim
			if err := rows.Scan(&c.ID, &c.GalaxyID, &c.EmpireID, &c.SystemID, &c.SectorCoord, &c.ClaimedByUserID, &c.Version, &c.ClaimedAt); err != nil {
				return err
			}
			out = append(out, c)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) ClaimPlanet(ctx context.Context, scope TenantScope, claim PlanetClaim) (PlanetClaim, error) {
	if claim.ID == "" {
		claim.ID = uuid.NewString()
	}
	scope.GalaxyID = claim.GalaxyID
	var out PlanetClaim
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO empire_planet_claims (id, galaxy_id, empire_id, system_id, planet_key, designation, claimed_by_user_id)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
			RETURNING id, galaxy_id, empire_id, system_id, planet_key, designation, version, COALESCE(claimed_by_user_id::text, ''), claimed_at, updated_at
		`, claim.ID, claim.GalaxyID, claim.EmpireID, claim.SystemID, claim.PlanetKey, claim.Designation, nullableUUID(claim.ClaimedByUserID)).Scan(
			&out.ID, &out.GalaxyID, &out.EmpireID, &out.SystemID, &out.PlanetKey, &out.Designation, &out.Version, &out.ClaimedByUserID, &out.ClaimedAt, &out.UpdatedAt,
		)
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return PlanetClaim{}, p.lookupPlanetConflict(ctx, scope, claim.GalaxyID, claim.PlanetKey)
		}
		return PlanetClaim{}, err
	}
	return out, nil
}

func (p *PGStore) lookupPlanetConflict(ctx context.Context, scope TenantScope, galaxyID, planetKey string) error {
	conflict := &ClaimConflictError{ResourceType: "planet", GalaxyID: galaxyID, ResourceID: planetKey}
	_ = p.withScope(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT c.empire_id, COALESCE(e.name, ''), COALESCE(c.claimed_by_user_id::text, ''), c.version
			FROM empire_planet_claims c
			LEFT JOIN empires e ON e.id = c.empire_id
			WHERE c.galaxy_id = $1 AND c.planet_key = $2
		`, galaxyID, planetKey).Scan(&conflict.CurrentEmpireID, &conflict.CurrentEmpireName, &conflict.ClaimedByUserID, &conflict.CurrentVersion)
	})
	return conflict
}

func (p *PGStore) UpdatePlanetDesignation(ctx context.Context, scope TenantScope, galaxyID, empireID, planetKey, designation string, expectedVersion int) (PlanetClaim, error) {
	scope.GalaxyID = galaxyID
	var out PlanetClaim
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var row pgx.Row
		if expectedVersion > 0 {
			row = tx.QueryRow(ctx, `
				UPDATE empire_planet_claims SET designation = $4, version = version + 1, updated_at = now()
				WHERE galaxy_id = $1 AND empire_id = $2 AND planet_key = $3 AND version = $5
				RETURNING id, galaxy_id, empire_id, system_id, planet_key, designation, version, COALESCE(claimed_by_user_id::text, ''), claimed_at, updated_at
			`, galaxyID, empireID, planetKey, designation, expectedVersion)
		} else {
			row = tx.QueryRow(ctx, `
				UPDATE empire_planet_claims SET designation = $4, version = version + 1, updated_at = now()
				WHERE galaxy_id = $1 AND empire_id = $2 AND planet_key = $3
				RETURNING id, galaxy_id, empire_id, system_id, planet_key, designation, version, COALESCE(claimed_by_user_id::text, ''), claimed_at, updated_at
			`, galaxyID, empireID, planetKey, designation)
		}
		err := row.Scan(&out.ID, &out.GalaxyID, &out.EmpireID, &out.SystemID, &out.PlanetKey, &out.Designation, &out.Version, &out.ClaimedByUserID, &out.ClaimedAt, &out.UpdatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			if expectedVersion > 0 {
				var curVer int
				if checkErr := tx.QueryRow(ctx, `SELECT version FROM empire_planet_claims WHERE galaxy_id = $1 AND empire_id = $2 AND planet_key = $3`, galaxyID, empireID, planetKey).Scan(&curVer); checkErr == nil {
					return fmt.Errorf("%w: expected version %d, current version %d", ErrVersionConflict, expectedVersion, curVer)
				}
			}
			return ErrNotFound
		}
		return err
	})
	return out, err
}

func (p *PGStore) UnclaimPlanet(ctx context.Context, scope TenantScope, galaxyID, empireID, planetKey string) error {
	scope.GalaxyID = galaxyID
	return p.withScope(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM empire_planet_claims WHERE galaxy_id = $1 AND empire_id = $2 AND planet_key = $3`, galaxyID, empireID, planetKey)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) ListPlanetClaims(ctx context.Context, scope TenantScope, galaxyID string) ([]PlanetClaim, error) {
	scope.GalaxyID = galaxyID
	var out []PlanetClaim
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, galaxy_id, empire_id, system_id, planet_key, designation, version, COALESCE(claimed_by_user_id::text, ''), claimed_at, updated_at
			FROM empire_planet_claims WHERE galaxy_id = $1 ORDER BY planet_key ASC
		`, galaxyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var c PlanetClaim
			if err := rows.Scan(&c.ID, &c.GalaxyID, &c.EmpireID, &c.SystemID, &c.PlanetKey, &c.Designation, &c.Version, &c.ClaimedByUserID, &c.ClaimedAt, &c.UpdatedAt); err != nil {
				return err
			}
			out = append(out, c)
		}
		return rows.Err()
	})
	return out, err
}

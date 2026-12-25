package empires

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/platform/db"
)

// PGStore is the PostgreSQL 16 + FORCE RLS implementation of Store.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore constructs a PostgreSQL-backed empires Store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

func (p *PGStore) withScope(ctx context.Context, scope TenantScope, fn func(tx pgx.Tx) error) error {
	u, o, err := db.ValidateTenantScope(scope.UserID, scope.OrgID, scope.IsAdmin)
	if err != nil {
		return err
	}
	adminFlag := "false"
	if scope.IsAdmin {
		adminFlag = "true"
	}
	gucs := map[string]string{
		"app.current_user_id": u,
		"app.current_org_id":  o,
		"app.is_admin":        adminFlag,
	}
	if g := strings.TrimSpace(scope.GalaxyID); g != "" {
		gucs["app.current_galaxy_id"] = g
	}
	return db.WithScopedGUCs(ctx, p.pool, gucs, fn)
}

func nullableUUID(val string) any {
	s := strings.TrimSpace(val)
	if s == "" {
		return nil
	}
	return s
}

func marshalJSONOrDefault(v any, def string) []byte {
	if v == nil {
		return []byte(def)
	}
	b, err := json.Marshal(v)
	if err != nil || len(b) == 0 || string(b) == "null" {
		return []byte(def)
	}
	return b
}

const empireCols = `id, galaxy_id, COALESCE(org_id::text, ''), COALESCE(owner_user_id::text, ''),
	name, color_hex, phenotype_json, government_type, ethics_json,
	homeworld_system_id, homeworld_name, homeworld_coord, homeworld_planet_key,
	is_ai, version, metadata_json, created_at, updated_at`

func scanEmpire(row pgx.Row) (Empire, error) {
	var e Empire
	var phenoRaw, ethicsRaw, metaRaw []byte
	err := row.Scan(
		&e.ID, &e.GalaxyID, &e.OrgID, &e.OwnerUserID,
		&e.Name, &e.ColorHex, &phenoRaw, &e.GovernmentType, &ethicsRaw,
		&e.HomeworldSystemID, &e.HomeworldName, &e.HomeworldCoord, &e.HomeworldPlanetKey,
		&e.IsAI, &e.Version, &metaRaw, &e.CreatedAt, &e.UpdatedAt,
	)
	if err != nil {
		return Empire{}, err
	}
	e.Phenotype = map[string]any{}
	if len(phenoRaw) > 0 {
		_ = json.Unmarshal(phenoRaw, &e.Phenotype)
	}
	e.Ethics = []any{}
	if len(ethicsRaw) > 0 {
		_ = json.Unmarshal(ethicsRaw, &e.Ethics)
	}
	if len(metaRaw) > 0 {
		_ = json.Unmarshal(metaRaw, &e.Metadata)
	}
	e.ClaimedSystemIDs = []string{}
	e.ClaimedPlanetKeys = []string{}
	e.PlanetDesignations = map[string]string{}
	return e, nil
}

func hydrateEmpireClaimsPG(ctx context.Context, tx pgx.Tx, emp *Empire) error {
	sysRows, err := tx.Query(ctx, `SELECT system_id FROM empire_system_claims WHERE empire_id = $1 ORDER BY system_id ASC`, emp.ID)
	if err != nil {
		return err
	}
	defer sysRows.Close()
	for sysRows.Next() {
		var sid string
		if err := sysRows.Scan(&sid); err != nil {
			return err
		}
		emp.ClaimedSystemIDs = append(emp.ClaimedSystemIDs, sid)
	}
	if err := sysRows.Err(); err != nil {
		return err
	}

	plRows, err := tx.Query(ctx, `SELECT planet_key, designation FROM empire_planet_claims WHERE empire_id = $1 ORDER BY planet_key ASC`, emp.ID)
	if err != nil {
		return err
	}
	defer plRows.Close()
	for plRows.Next() {
		var pk, des string
		if err := plRows.Scan(&pk, &des); err != nil {
			return err
		}
		emp.ClaimedPlanetKeys = append(emp.ClaimedPlanetKeys, pk)
		emp.PlanetDesignations[pk] = des
	}
	return plRows.Err()
}

func (p *PGStore) CreateEmpire(ctx context.Context, scope TenantScope, emp Empire) (Empire, error) {
	if emp.ID == "" {
		emp.ID = uuid.NewString()
	}
	scope.GalaxyID = emp.GalaxyID
	var out Empire
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO empires (
				id, galaxy_id, org_id, owner_user_id, name, color_hex,
				phenotype_json, government_type, ethics_json,
				homeworld_system_id, homeworld_name, homeworld_coord, homeworld_planet_key,
				is_ai, metadata_json
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
			RETURNING `+empireCols,
			emp.ID, emp.GalaxyID, nullableUUID(emp.OrgID), nullableUUID(emp.OwnerUserID),
			emp.Name, emp.ColorHex, marshalJSONOrDefault(emp.Phenotype, "{}"), emp.GovernmentType,
			marshalJSONOrDefault(emp.Ethics, "[]"), emp.HomeworldSystemID, emp.HomeworldName,
			emp.HomeworldCoord, emp.HomeworldPlanetKey, emp.IsAI, marshalJSONOrDefault(emp.Metadata, "{}"),
		)
		var err error
		out, err = scanEmpire(row)
		return err
	})
	return out, err
}

func (p *PGStore) GetEmpire(ctx context.Context, scope TenantScope, empireID string) (Empire, bool, error) {
	var out Empire
	var found bool
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		e, err := scanEmpire(tx.QueryRow(ctx, `SELECT `+empireCols+` FROM empires WHERE id = $1`, empireID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := hydrateEmpireClaimsPG(ctx, tx, &e); err != nil {
			return err
		}
		out = e
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListEmpires(ctx context.Context, scope TenantScope, galaxyID string) ([]Empire, error) {
	if galaxyID != "" {
		scope.GalaxyID = galaxyID
	}
	var out []Empire
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var rows pgx.Rows
		var err error
		if galaxyID != "" {
			rows, err = tx.Query(ctx, `SELECT `+empireCols+` FROM empires WHERE galaxy_id = $1 ORDER BY created_at ASC`, galaxyID)
		} else {
			rows, err = tx.Query(ctx, `SELECT `+empireCols+` FROM empires ORDER BY created_at ASC`)
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			e, err := scanEmpire(rows)
			if err != nil {
				return err
			}
			out = append(out, e)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for i := range out {
			if err := hydrateEmpireClaimsPG(ctx, tx, &out[i]); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

func (p *PGStore) UpdateEmpire(ctx context.Context, scope TenantScope, emp Empire, expectedVersion int) (Empire, error) {
	scope.GalaxyID = emp.GalaxyID
	var out Empire
	err := p.withScope(ctx, scope, func(tx pgx.Tx) error {
		var row pgx.Row
		if expectedVersion > 0 {
			row = tx.QueryRow(ctx, `
				UPDATE empires SET
					name = $2, color_hex = $3, phenotype_json = $4, government_type = $5,
					ethics_json = $6, homeworld_system_id = $7, homeworld_name = $8,
					homeworld_coord = $9, homeworld_planet_key = $10, metadata_json = $11,
					version = version + 1, updated_at = now()
				WHERE id = $1 AND version = $12
				RETURNING `+empireCols,
				emp.ID, emp.Name, emp.ColorHex, marshalJSONOrDefault(emp.Phenotype, "{}"),
				emp.GovernmentType, marshalJSONOrDefault(emp.Ethics, "[]"),
				emp.HomeworldSystemID, emp.HomeworldName, emp.HomeworldCoord, emp.HomeworldPlanetKey,
				marshalJSONOrDefault(emp.Metadata, "{}"), expectedVersion,
			)
		} else {
			row = tx.QueryRow(ctx, `
				UPDATE empires SET
					name = $2, color_hex = $3, phenotype_json = $4, government_type = $5,
					ethics_json = $6, homeworld_system_id = $7, homeworld_name = $8,
					homeworld_coord = $9, homeworld_planet_key = $10, metadata_json = $11,
					version = version + 1, updated_at = now()
				WHERE id = $1
				RETURNING `+empireCols,
				emp.ID, emp.Name, emp.ColorHex, marshalJSONOrDefault(emp.Phenotype, "{}"),
				emp.GovernmentType, marshalJSONOrDefault(emp.Ethics, "[]"),
				emp.HomeworldSystemID, emp.HomeworldName, emp.HomeworldCoord, emp.HomeworldPlanetKey,
				marshalJSONOrDefault(emp.Metadata, "{}"),
			)
		}
		var err error
		out, err = scanEmpire(row)
		if errors.Is(err, pgx.ErrNoRows) {
			if expectedVersion > 0 {
				var curVer int
				if checkErr := tx.QueryRow(ctx, `SELECT version FROM empires WHERE id = $1`, emp.ID).Scan(&curVer); checkErr == nil {
					return fmt.Errorf("%w: expected version %d, current version %d", ErrVersionConflict, expectedVersion, curVer)
				}
			}
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		return hydrateEmpireClaimsPG(ctx, tx, &out)
	})
	return out, err
}

func (p *PGStore) DeleteEmpire(ctx context.Context, scope TenantScope, empireID string) error {
	return p.withScope(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM empires WHERE id = $1`, empireID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

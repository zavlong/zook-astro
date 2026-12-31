package stargen

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// PGStore is the PostgreSQL 16 + FORCE RLS twin of MemoryStore.
type PGStore struct {
	pool *pgxpool.Pool
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed stargen overrides store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

const overrideCols = `id, owner_user_id, COALESCE(org_id::text, ''), galaxy_id, system_key,
	seed, params_json, override_json, version, is_public, created_at, updated_at`

func scanOverride(row pgx.Row) (SystemOverride, error) {
	var rec SystemOverride
	var paramsRaw, overrideRaw []byte
	err := row.Scan(
		&rec.ID, &rec.OwnerUserID, &rec.OrgID, &rec.GalaxyID, &rec.SystemKey,
		&rec.Seed, &paramsRaw, &overrideRaw, &rec.Version, &rec.IsPublic,
		&rec.CreatedAt, &rec.UpdatedAt,
	)
	if err != nil {
		return SystemOverride{}, err
	}
	rec.Params = decodeMapJSON(paramsRaw)
	rec.Override = decodeMapJSON(overrideRaw)
	return rec, nil
}

func (p *PGStore) List(ctx context.Context, actor contracts.Principal, galaxyID string, includePublic bool) ([]SystemOverride, error) {
	var out []SystemOverride
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		var (
			rows pgx.Rows
			err  error
		)
		gFilter := strings.TrimSpace(galaxyID)
		switch {
		case gFilter != "" && includePublic:
			rows, err = tx.Query(ctx, `SELECT `+overrideCols+` FROM stargen_system_overrides WHERE galaxy_id = $1 ORDER BY updated_at DESC`, gFilter)
		case gFilter != "":
			rows, err = tx.Query(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE galaxy_id = $1
				  AND (owner_user_id = $2::uuid OR ($3::uuid IS NOT NULL AND org_id = $3::uuid) OR public.is_galaxy_member_text(galaxy_id, $2::uuid))
				ORDER BY updated_at DESC
			`, gFilter, nullableUUID(actor.UserID), nullableUUID(actor.OrgID))
		case includePublic:
			rows, err = tx.Query(ctx, `SELECT `+overrideCols+` FROM stargen_system_overrides ORDER BY updated_at DESC`)
		default:
			rows, err = tx.Query(ctx, `SELECT `+overrideCols+` FROM stargen_system_overrides WHERE owner_user_id = $1 OR org_id = $2 ORDER BY updated_at DESC`, nullableUUID(actor.UserID), nullableUUID(actor.OrgID))
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		out = make([]SystemOverride, 0)
		for rows.Next() {
			rec, err := scanOverride(rows)
			if err != nil {
				return err
			}
			out = append(out, rec)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) GetByKey(ctx context.Context, actor contracts.Principal, systemKey, galaxyID string) (SystemOverride, bool, error) {
	var out SystemOverride
	var found bool
	key := strings.TrimSpace(systemKey)
	gID := strings.TrimSpace(galaxyID)

	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
			"app.current_user_id": "",
			"app.current_org_id":  "",
			"app.is_admin":        "false",
		}, func(tx pgx.Tx) error {
			var row pgx.Row
			if gID != "" {
				row = tx.QueryRow(ctx, `
					SELECT `+overrideCols+` FROM stargen_system_overrides
					WHERE system_key = $1 AND galaxy_id = $2 AND is_public = true
					ORDER BY updated_at DESC
					LIMIT 1
				`, key, gID)
			} else {
				row = tx.QueryRow(ctx, `
					SELECT `+overrideCols+` FROM stargen_system_overrides
					WHERE system_key = $1 AND is_public = true
					ORDER BY (galaxy_id = '') DESC, updated_at DESC
					LIMIT 1
				`, key)
			}
			rec, err := scanOverride(row)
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

	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		var row pgx.Row
		if gID != "" {
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1 AND galaxy_id = $2
				ORDER BY (owner_user_id = $3) DESC, updated_at DESC
				LIMIT 1
			`, key, gID, nullableUUID(actor.UserID))
		} else {
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1
				ORDER BY (galaxy_id = '') DESC, (owner_user_id = $2) DESC, updated_at DESC
				LIMIT 1
			`, key, nullableUUID(actor.UserID))
		}
		rec, err := scanOverride(row)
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

func (p *PGStore) Create(ctx context.Context, actor contracts.Principal, rec SystemOverride) (SystemOverride, error) {
	if strings.TrimSpace(rec.ID) == "" {
		rec.ID = uuid.NewString()
	}
	var out SystemOverride
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO stargen_system_overrides (
				id, owner_user_id, org_id, galaxy_id, system_key, seed, params_json, override_json, version, is_public
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9)
			RETURNING `+overrideCols,
			rec.ID, rec.OwnerUserID, nullableUUID(rec.OrgID), strings.TrimSpace(rec.GalaxyID), strings.TrimSpace(rec.SystemKey),
			rec.Seed, encodeMapJSON(rec.Params), encodeMapJSON(rec.Override), rec.IsPublic,
		)
		var err error
		out, err = scanOverride(row)
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) Update(
	ctx context.Context,
	actor contracts.Principal,
	systemKey string,
	scopeGalaxyID string,
	expectedVersion int,
	patch SystemOverride,
	updateGalaxy, updateSeed, updateParams, updateOverride, updatePublic bool,
) (SystemOverride, error) {
	var out SystemOverride
	key := strings.TrimSpace(systemKey)
	gScope := strings.TrimSpace(scopeGalaxyID)
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		var row pgx.Row
		switch {
		case gScope != "":
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1 AND galaxy_id = $2
				ORDER BY (owner_user_id = $3) DESC, updated_at DESC
				LIMIT 1
				FOR UPDATE
			`, key, gScope, nullableUUID(actor.UserID))
		case updateGalaxy && strings.TrimSpace(patch.GalaxyID) != "":
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1
				ORDER BY (galaxy_id = $2) DESC, (galaxy_id = '') DESC, (owner_user_id = $3) DESC, updated_at DESC
				LIMIT 1
				FOR UPDATE
			`, key, strings.TrimSpace(patch.GalaxyID), nullableUUID(actor.UserID))
		default:
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1
				ORDER BY (galaxy_id = '') DESC, (owner_user_id = $2) DESC, updated_at DESC
				LIMIT 1
				FOR UPDATE
			`, key, nullableUUID(actor.UserID))
		}
		existing, err := scanOverride(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if expectedVersion != existing.Version {
			cp := existing
			return &VersionConflictError{
				ExpectedVersion: expectedVersion,
				CurrentVersion:  existing.Version,
				CurrentOverride: &cp,
			}
		}

		nextGalaxy := existing.GalaxyID
		if updateGalaxy {
			nextGalaxy = strings.TrimSpace(patch.GalaxyID)
		}
		nextSeed := existing.Seed
		if updateSeed {
			nextSeed = patch.Seed
		}
		nextParams := existing.Params
		if updateParams {
			nextParams = patch.Params
		}
		nextOverride := existing.Override
		if updateOverride {
			nextOverride = patch.Override
		}
		nextPublic := existing.IsPublic
		if updatePublic {
			nextPublic = patch.IsPublic
		}

		updated, err := scanOverride(tx.QueryRow(ctx, `
			UPDATE stargen_system_overrides
			SET galaxy_id = $2, seed = $3, params_json = $4, override_json = $5,
			    is_public = $6, version = version + 1, updated_at = now()
			WHERE id = $1 AND version = $7
			RETURNING `+overrideCols,
			existing.ID, nextGalaxy, nextSeed, encodeMapJSON(nextParams), encodeMapJSON(nextOverride),
			nextPublic, expectedVersion,
		))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrForbidden
		}
		if err != nil {
			return err
		}
		out = updated
		return nil
	})
	return out, translatePGErr(err)
}

func (p *PGStore) Delete(ctx context.Context, actor contracts.Principal, systemKey, galaxyID string, expectedVersion *int) (SystemOverride, error) {
	var out SystemOverride
	key := strings.TrimSpace(systemKey)
	gID := strings.TrimSpace(galaxyID)
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		var row pgx.Row
		if gID != "" {
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1 AND galaxy_id = $2
				ORDER BY (owner_user_id = $3) DESC, updated_at DESC
				LIMIT 1
				FOR UPDATE
			`, key, gID, nullableUUID(actor.UserID))
		} else {
			row = tx.QueryRow(ctx, `
				SELECT `+overrideCols+` FROM stargen_system_overrides
				WHERE system_key = $1
				ORDER BY (galaxy_id = '') DESC, (owner_user_id = $2) DESC, updated_at DESC
				LIMIT 1
				FOR UPDATE
			`, key, nullableUUID(actor.UserID))
		}
		existing, err := scanOverride(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if expectedVersion != nil && *expectedVersion != existing.Version {
			cp := existing
			return &VersionConflictError{
				ExpectedVersion: *expectedVersion,
				CurrentVersion:  existing.Version,
				CurrentOverride: &cp,
			}
		}
		tag, err := tx.Exec(ctx, `DELETE FROM stargen_system_overrides WHERE id = $1`, existing.ID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrForbidden
		}
		out = existing
		return nil
	})
	return out, err
}

func nullableUUID(val string) any {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return nil
	}
	return trimmed
}

func encodeMapJSON(m map[string]any) []byte {
	if len(m) == 0 {
		return []byte("{}")
	}
	raw, err := json.Marshal(m)
	if err != nil || len(raw) == 0 || string(raw) == "null" {
		return []byte("{}")
	}
	return raw
}

func decodeMapJSON(raw []byte) map[string]any {
	out := map[string]any{}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	return out
}

func translatePGErr(err error) error {
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return ErrConflict
	}
	return err
}

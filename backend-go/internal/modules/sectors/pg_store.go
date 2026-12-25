package sectors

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

// NewPGStore constructs a PostgreSQL-backed sectors store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

const sectorCols = `id, COALESCE(galaxy_id::text, ''), owner_user_id, COALESCE(org_id::text, ''),
	coord, seed, config_json, custom_name, created_at, updated_at`

const deltaCols = `id, sector_id, COALESCE(galaxy_id::text, ''), delta_type, target_key,
	payload_json, version, COALESCE(updated_by::text, ''), updated_at`

const presetCols = `id, owner_user_id, COALESCE(org_id::text, ''), name, config_json, created_at, updated_at`

func scanSector(row pgx.Row) (SectorConfig, error) {
	var s SectorConfig
	var cfgRaw []byte
	err := row.Scan(
		&s.ID, &s.GalaxyID, &s.OwnerUserID, &s.OrgID,
		&s.Coord, &s.Seed, &cfgRaw, &s.CustomName, &s.CreatedAt, &s.UpdatedAt,
	)
	if err != nil {
		return SectorConfig{}, err
	}
	s.Config = decodeMapJSON(cfgRaw)
	return s, nil
}

func scanDelta(row pgx.Row) (SectorDelta, error) {
	var d SectorDelta
	var payloadRaw []byte
	err := row.Scan(
		&d.ID, &d.SectorID, &d.GalaxyID, &d.DeltaType, &d.TargetKey,
		&payloadRaw, &d.Version, &d.UpdatedBy, &d.UpdatedAt,
	)
	if err != nil {
		return SectorDelta{}, err
	}
	d.Payload = decodeMapJSON(payloadRaw)
	return d, nil
}

func scanPreset(row pgx.Row) (Sector3DPreset, error) {
	var p Sector3DPreset
	var cfgRaw []byte
	err := row.Scan(
		&p.ID, &p.OwnerUserID, &p.OrgID, &p.Name, &cfgRaw, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return Sector3DPreset{}, err
	}
	p.Config = decodeMapJSON(cfgRaw)
	return p, nil
}

func (p *PGStore) CreateSector(ctx context.Context, actor contracts.Principal, s SectorConfig) (SectorConfig, error) {
	if s.ID == "" {
		s.ID = uuid.NewString()
	}
	var out SectorConfig
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO sector_configs (id, galaxy_id, owner_user_id, org_id, coord, seed, config_json, custom_name)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			RETURNING `+sectorCols,
			s.ID, nullableUUID(s.GalaxyID), s.OwnerUserID, nullableUUID(s.OrgID),
			s.Coord, s.Seed, encodeMapJSON(s.Config), s.CustomName,
		)
		var err error
		out, err = scanSector(row)
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) GetSectorByID(ctx context.Context, actor contracts.Principal, sectorID string) (SectorConfig, bool, error) {
	var out SectorConfig
	var found bool
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		s, err := scanSector(tx.QueryRow(ctx, `SELECT `+sectorCols+` FROM sector_configs WHERE id = $1`, sectorID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = s
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) GetSectorByGalaxyCoord(ctx context.Context, actor contracts.Principal, galaxyID, coord string) (SectorConfig, bool, error) {
	var out SectorConfig
	var found bool
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		s, err := scanSector(tx.QueryRow(ctx, `
			SELECT `+sectorCols+` FROM sector_configs WHERE galaxy_id = $1 AND coord = $2
		`, galaxyID, coord))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = s
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListSectors(ctx context.Context, actor contracts.Principal, galaxyID string) ([]SectorConfig, error) {
	var out []SectorConfig
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		var (
			rows pgx.Rows
			err  error
		)
		if strings.TrimSpace(galaxyID) != "" {
			rows, err = tx.Query(ctx, `SELECT `+sectorCols+` FROM sector_configs WHERE galaxy_id = $1 ORDER BY updated_at DESC`, galaxyID)
		} else {
			rows, err = tx.Query(ctx, `SELECT `+sectorCols+` FROM sector_configs ORDER BY updated_at DESC`)
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			s, err := scanSector(rows)
			if err != nil {
				return err
			}
			out = append(out, s)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpdateSector(ctx context.Context, actor contracts.Principal, s SectorConfig) (SectorConfig, error) {
	var out SectorConfig
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE sector_configs SET
				coord = $2, seed = $3, config_json = $4, custom_name = $5, updated_at = now()
			WHERE id = $1
			RETURNING `+sectorCols,
			s.ID, s.Coord, s.Seed, encodeMapJSON(s.Config), s.CustomName,
		)
		var err error
		out, err = scanSector(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) RenameSector(ctx context.Context, actor contracts.Principal, sectorID, customName string) (SectorConfig, error) {
	var out SectorConfig
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE sector_configs SET custom_name = $2, updated_at = now()
			WHERE id = $1
			RETURNING `+sectorCols,
			sectorID, customName,
		)
		var err error
		out, err = scanSector(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

func (p *PGStore) DeleteSector(ctx context.Context, actor contracts.Principal, sectorID string) error {
	return db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM sector_configs WHERE id = $1`, sectorID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) ListDeltas(ctx context.Context, actor contracts.Principal, sectorID string) ([]SectorDelta, error) {
	var out []SectorDelta
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+deltaCols+` FROM sector_deltas WHERE sector_id = $1 ORDER BY updated_at ASC
		`, sectorID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanDelta(rows)
			if err != nil {
				return err
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) ApplyDelta(ctx context.Context, actor contracts.Principal, delta SectorDelta, expectedVersion int) (SectorDelta, error) {
	var out SectorDelta
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		sec, err := scanSector(tx.QueryRow(ctx, `SELECT `+sectorCols+` FROM sector_configs WHERE id = $1`, delta.SectorID))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}

		var existing SectorDelta
		var found bool
		if strings.TrimSpace(delta.ID) != "" {
			d, err := scanDelta(tx.QueryRow(ctx, `SELECT `+deltaCols+` FROM sector_deltas WHERE id = $1 AND sector_id = $2 FOR UPDATE`, delta.ID, sec.ID))
			if err == nil {
				existing = d
				found = true
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}
		if !found {
			d, err := scanDelta(tx.QueryRow(ctx, `
				SELECT `+deltaCols+` FROM sector_deltas
				WHERE sector_id = $1 AND delta_type = $2 AND target_key = $3
				FOR UPDATE
			`, sec.ID, delta.DeltaType, delta.TargetKey))
			if err == nil {
				existing = d
				found = true
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}

		if found {
			if expectedVersion != existing.Version {
				cp := existing
				return &VersionConflictError{
					ExpectedVersion: expectedVersion,
					CurrentVersion:  existing.Version,
					CurrentDelta:    &cp,
				}
			}
			updated, err := scanDelta(tx.QueryRow(ctx, `
				UPDATE sector_deltas
				SET payload_json = $2, version = version + 1, updated_by = $3, updated_at = now()
				WHERE id = $1 AND version = $4
				RETURNING `+deltaCols,
				existing.ID, encodeMapJSON(delta.Payload), nullableUUID(actor.UserID), expectedVersion,
			))
			if err != nil {
				return err
			}
			out = updated
			return nil
		}

		if expectedVersion != 0 {
			return &VersionConflictError{
				ExpectedVersion: expectedVersion,
				CurrentVersion:  0,
			}
		}

		if strings.TrimSpace(delta.ID) == "" {
			delta.ID = uuid.NewString()
		}
		inserted, err := scanDelta(tx.QueryRow(ctx, `
			INSERT INTO sector_deltas (id, sector_id, galaxy_id, delta_type, target_key, payload_json, version, updated_by)
			VALUES ($1, $2, $3, $4, $5, $6, 1, $7)
			RETURNING `+deltaCols,
			delta.ID, sec.ID, nullableUUID(sec.GalaxyID), delta.DeltaType, delta.TargetKey,
			encodeMapJSON(delta.Payload), nullableUUID(actor.UserID),
		))
		if err != nil {
			return err
		}
		out = inserted
		return nil
	})
	return out, translatePGErr(err)
}

func (p *PGStore) DeleteDelta(ctx context.Context, actor contracts.Principal, sectorID, deltaID string, expectedVersion *int) (SectorDelta, error) {
	var out SectorDelta
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		existing, err := scanDelta(tx.QueryRow(ctx, `
			SELECT `+deltaCols+` FROM sector_deltas WHERE id = $1 AND sector_id = $2 FOR UPDATE
		`, deltaID, sectorID))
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
				CurrentDelta:    &cp,
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sector_deltas WHERE id = $1 AND sector_id = $2`, deltaID, sectorID); err != nil {
			return err
		}
		out = existing
		return nil
	})
	return out, err
}

func (p *PGStore) List3DPresets(ctx context.Context, actor contracts.Principal) ([]Sector3DPreset, error) {
	var out []Sector3DPreset
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT `+presetCols+` FROM sector_3d_presets ORDER BY updated_at DESC`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			pr, err := scanPreset(rows)
			if err != nil {
				return err
			}
			out = append(out, pr)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) Create3DPreset(ctx context.Context, actor contracts.Principal, preset Sector3DPreset) (Sector3DPreset, error) {
	if preset.ID == "" {
		preset.ID = uuid.NewString()
	}
	var out Sector3DPreset
	err := db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO sector_3d_presets (id, owner_user_id, org_id, name, config_json)
			VALUES ($1, $2, $3, $4, $5)
			RETURNING `+presetCols,
			preset.ID, preset.OwnerUserID, nullableUUID(preset.OrgID), preset.Name, encodeMapJSON(preset.Config),
		)
		var err error
		out, err = scanPreset(row)
		return err
	})
	return out, translatePGErr(err)
}

func (p *PGStore) Delete3DPreset(ctx context.Context, actor contracts.Principal, presetID string) error {
	return db.WithTenantContext(ctx, p.pool, actor.UserID, actor.OrgID, actor.IsPlatformAdmin(), func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM sector_3d_presets WHERE id = $1`, presetID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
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

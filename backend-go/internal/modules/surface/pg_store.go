package surface

import (
	"context"
	"encoding/json"
	"errors"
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

// NewPGStore constructs a PostgreSQL-backed surface Store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

func nullableUUID(val string) any {
	s := strings.TrimSpace(val)
	if s == "" {
		return nil
	}
	return s
}

func marshalOrDefault(v any, def string) []byte {
	if v == nil {
		return []byte(def)
	}
	b, err := json.Marshal(v)
	if err != nil || len(b) == 0 || string(b) == "null" {
		return []byte(def)
	}
	return b
}

// --- Bookmarks ---

const bookmarkCols = `id, owner_user_id, COALESCE(org_id::text, ''), galaxy_id, planet_key, lat, lon, label, notes, created_at, updated_at`

func scanBookmark(row pgx.Row) (BookmarkRecord, error) {
	var r BookmarkRecord
	err := row.Scan(
		&r.ID, &r.OwnerUserID, &r.OrgID, &r.GalaxyID, &r.PlanetKey,
		&r.Lat, &r.Lon, &r.Label, &r.Notes, &r.CreatedAt, &r.UpdatedAt,
	)
	return r, err
}

func (p *PGStore) CreateBookmark(ctx context.Context, scope TenantScope, rec BookmarkRecord) (BookmarkRecord, error) {
	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	var out BookmarkRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanBookmark(tx.QueryRow(ctx, `
			INSERT INTO surface_survey_bookmarks (id, owner_user_id, org_id, galaxy_id, planet_key, lat, lon, label, notes)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
			RETURNING `+bookmarkCols,
			rec.ID, rec.OwnerUserID, nullableUUID(rec.OrgID), rec.GalaxyID, rec.PlanetKey,
			rec.Lat, rec.Lon, rec.Label, rec.Notes,
		))
		return err
	})
	return out, err
}

func (p *PGStore) GetBookmark(ctx context.Context, scope TenantScope, id string) (BookmarkRecord, bool, error) {
	var out BookmarkRecord
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		r, err := scanBookmark(tx.QueryRow(ctx, `SELECT `+bookmarkCols+` FROM surface_survey_bookmarks WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = r
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListBookmarks(ctx context.Context, scope TenantScope, filter ListFilter) ([]BookmarkRecord, error) {
	gal := strings.TrimSpace(filter.GalaxyID)
	pl := strings.TrimSpace(filter.PlanetKey)
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	var out []BookmarkRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+bookmarkCols+`
			FROM surface_survey_bookmarks
			WHERE ($1 = '' OR galaxy_id = $1)
			  AND ($2 = '' OR planet_key = $2)
			  AND ($3 = '' OR LOWER(label) LIKE '%' || $3 || '%' OR LOWER(notes) LIKE '%' || $3 || '%')
			ORDER BY updated_at DESC
		`, gal, pl, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			r, err := scanBookmark(rows)
			if err != nil {
				return err
			}
			out = append(out, r)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) DeleteBookmark(ctx context.Context, scope TenantScope, id string) error {
	return db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM surface_survey_bookmarks WHERE id = $1`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// --- Colonies ---

const colonyCols = `id, owner_user_id, COALESCE(org_id::text, ''), galaxy_id, planet_key, city_name, designation, coords_json, metrics_json, created_at, updated_at`

func scanColony(row pgx.Row) (ColonyRecord, error) {
	var c ColonyRecord
	var coordsRaw, metricsRaw []byte
	err := row.Scan(
		&c.ID, &c.OwnerUserID, &c.OrgID, &c.GalaxyID, &c.PlanetKey,
		&c.CityName, &c.Designation, &coordsRaw, &metricsRaw, &c.CreatedAt, &c.UpdatedAt,
	)
	if err != nil {
		return ColonyRecord{}, err
	}
	c.Coords = map[string]any{}
	if len(coordsRaw) > 0 {
		_ = json.Unmarshal(coordsRaw, &c.Coords)
	}
	c.Metrics = map[string]any{}
	if len(metricsRaw) > 0 {
		_ = json.Unmarshal(metricsRaw, &c.Metrics)
	}
	return c, nil
}

func (p *PGStore) CreateColony(ctx context.Context, scope TenantScope, rec ColonyRecord) (ColonyRecord, error) {
	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	var out ColonyRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanColony(tx.QueryRow(ctx, `
			INSERT INTO surface_colony_cityscapes (id, owner_user_id, org_id, galaxy_id, planet_key, city_name, designation, coords_json, metrics_json)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
			RETURNING `+colonyCols,
			rec.ID, rec.OwnerUserID, nullableUUID(rec.OrgID), rec.GalaxyID, rec.PlanetKey,
			rec.CityName, rec.Designation, marshalOrDefault(rec.Coords, "{}"), marshalOrDefault(rec.Metrics, "{}"),
		))
		return err
	})
	return out, err
}

func (p *PGStore) GetColony(ctx context.Context, scope TenantScope, id string) (ColonyRecord, bool, error) {
	var out ColonyRecord
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		c, err := scanColony(tx.QueryRow(ctx, `SELECT `+colonyCols+` FROM surface_colony_cityscapes WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = c
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListColonies(ctx context.Context, scope TenantScope, filter ListFilter) ([]ColonyRecord, error) {
	gal := strings.TrimSpace(filter.GalaxyID)
	pl := strings.TrimSpace(filter.PlanetKey)
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	var out []ColonyRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+colonyCols+`
			FROM surface_colony_cityscapes
			WHERE ($1 = '' OR galaxy_id = $1)
			  AND ($2 = '' OR planet_key = $2)
			  AND ($3 = '' OR LOWER(city_name) LIKE '%' || $3 || '%' OR LOWER(designation) LIKE '%' || $3 || '%')
			ORDER BY updated_at DESC
		`, gal, pl, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			c, err := scanColony(rows)
			if err != nil {
				return err
			}
			out = append(out, c)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpdateColony(ctx context.Context, scope TenantScope, rec ColonyRecord) (ColonyRecord, error) {
	var out ColonyRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanColony(tx.QueryRow(ctx, `
			UPDATE surface_colony_cityscapes SET
				galaxy_id = $2, planet_key = $3, city_name = $4, designation = $5,
				coords_json = $6, metrics_json = $7, updated_at = now()
			WHERE id = $1
			RETURNING `+colonyCols,
			rec.ID, rec.GalaxyID, rec.PlanetKey, rec.CityName, rec.Designation,
			marshalOrDefault(rec.Coords, "{}"), marshalOrDefault(rec.Metrics, "{}"),
		))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

func (p *PGStore) DeleteColony(ctx context.Context, scope TenantScope, id string) error {
	return db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM surface_colony_cityscapes WHERE id = $1`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// --- Xenobiology Discoveries ---

const discoveryCols = `id, owner_user_id, COALESCE(org_id::text, ''), galaxy_id, planet_key, species_key, kingdom, binomial_name, common_name, species_json, is_public, discovered_at`

func scanDiscovery(row pgx.Row) (DiscoveryRecord, error) {
	var d DiscoveryRecord
	var speciesRaw []byte
	err := row.Scan(
		&d.ID, &d.OwnerUserID, &d.OrgID, &d.GalaxyID, &d.PlanetKey, &d.SpeciesKey,
		&d.Kingdom, &d.BinomialName, &d.CommonName, &speciesRaw, &d.IsPublic, &d.DiscoveredAt,
	)
	if err != nil {
		return DiscoveryRecord{}, err
	}
	d.Species = map[string]any{}
	if len(speciesRaw) > 0 {
		_ = json.Unmarshal(speciesRaw, &d.Species)
	}
	return d, nil
}

func (p *PGStore) CreateDiscovery(ctx context.Context, scope TenantScope, rec DiscoveryRecord) (DiscoveryRecord, error) {
	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	var out DiscoveryRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanDiscovery(tx.QueryRow(ctx, `
			INSERT INTO xenobiology_discoveries (id, owner_user_id, org_id, galaxy_id, planet_key, species_key, kingdom, binomial_name, common_name, species_json, is_public)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
			RETURNING `+discoveryCols,
			rec.ID, rec.OwnerUserID, nullableUUID(rec.OrgID), rec.GalaxyID, rec.PlanetKey,
			rec.SpeciesKey, rec.Kingdom, rec.BinomialName, rec.CommonName,
			marshalOrDefault(rec.Species, "{}"), rec.IsPublic,
		))
		return err
	})
	return out, err
}

func (p *PGStore) GetDiscovery(ctx context.Context, scope TenantScope, id string) (DiscoveryRecord, bool, error) {
	var out DiscoveryRecord
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		d, err := scanDiscovery(tx.QueryRow(ctx, `SELECT `+discoveryCols+` FROM xenobiology_discoveries WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = d
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListDiscoveries(ctx context.Context, scope TenantScope, filter ListFilter) ([]DiscoveryRecord, error) {
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	gal := strings.TrimSpace(filter.GalaxyID)
	pl := strings.TrimSpace(filter.PlanetKey)
	king := strings.ToLower(strings.TrimSpace(filter.Kingdom))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	var out []DiscoveryRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+discoveryCols+`
			FROM xenobiology_discoveries
			WHERE ($1 = '' OR ($1 = 'mine' AND owner_user_id = public.app_current_user_id()) OR ($1 = 'public' AND is_public = true) OR $1 = 'all')
			  AND ($2 = '' OR galaxy_id = $2)
			  AND ($3 = '' OR planet_key = $3)
			  AND ($4 = '' OR LOWER(kingdom) = $4)
			  AND ($5 = '' OR LOWER(binomial_name) LIKE '%' || $5 || '%' OR LOWER(common_name) LIKE '%' || $5 || '%')
			ORDER BY discovered_at DESC
		`, listScope, gal, pl, king, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanDiscovery(rows)
			if err != nil {
				return err
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) DeleteDiscovery(ctx context.Context, scope TenantScope, id string) error {
	return db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM xenobiology_discoveries WHERE id = $1`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

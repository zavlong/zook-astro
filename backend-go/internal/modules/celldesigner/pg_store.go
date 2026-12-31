package celldesigner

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

// NewPGStore constructs a PostgreSQL-backed celldesigner Store.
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

const molCols = `id, owner_user_id, COALESCE(org_id::text, ''), name, role, formula, atoms_json, bonds_json, is_public, metadata_json, created_at, updated_at`

func scanMolecule(row pgx.Row) (MoleculeRecord, error) {
	var m MoleculeRecord
	var atomsRaw, bondsRaw, metaRaw []byte
	err := row.Scan(
		&m.ID, &m.OwnerUserID, &m.OrgID, &m.Name, &m.Role, &m.Formula,
		&atomsRaw, &bondsRaw, &m.IsPublic, &metaRaw, &m.CreatedAt, &m.UpdatedAt,
	)
	if err != nil {
		return MoleculeRecord{}, err
	}
	m.Atoms = []Atom{}
	if len(atomsRaw) > 0 {
		_ = json.Unmarshal(atomsRaw, &m.Atoms)
	}
	m.Bonds = []Bond{}
	if len(bondsRaw) > 0 {
		_ = json.Unmarshal(bondsRaw, &m.Bonds)
	}
	if len(metaRaw) > 0 {
		_ = json.Unmarshal(metaRaw, &m.Metadata)
	}
	maxID := 0
	for _, a := range m.Atoms {
		if a.ID > maxID {
			maxID = a.ID
		}
	}
	for _, b := range m.Bonds {
		if b.ID > maxID {
			maxID = b.ID
		}
	}
	m.NextID = maxID + 1
	return m, nil
}

func (p *PGStore) CreateMolecule(ctx context.Context, scope TenantScope, mol MoleculeRecord) (MoleculeRecord, error) {
	if mol.ID == "" {
		mol.ID = uuid.NewString()
	}
	var out MoleculeRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanMolecule(tx.QueryRow(ctx, `
			INSERT INTO celldesigner_molecules (id, owner_user_id, org_id, name, role, formula, atoms_json, bonds_json, is_public, metadata_json)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			RETURNING `+molCols,
			mol.ID, mol.OwnerUserID, nullableUUID(mol.OrgID), mol.Name, mol.Role, mol.Formula,
			marshalOrDefault(mol.Atoms, "[]"), marshalOrDefault(mol.Bonds, "[]"),
			mol.IsPublic, marshalOrDefault(mol.Metadata, "{}"),
		))
		return err
	})
	return out, err
}

func (p *PGStore) GetMolecule(ctx context.Context, scope TenantScope, id string) (MoleculeRecord, bool, error) {
	var out MoleculeRecord
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		m, err := scanMolecule(tx.QueryRow(ctx, `SELECT `+molCols+` FROM celldesigner_molecules WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = m
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListMolecules(ctx context.Context, scope TenantScope, filter ListFilter) ([]MoleculeRecord, error) {
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	roleFilter := strings.ToLower(strings.TrimSpace(filter.Role))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	var out []MoleculeRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+molCols+`
			FROM celldesigner_molecules
			WHERE ($1 = '' OR ($1 = 'mine' AND owner_user_id = public.app_current_user_id()) OR ($1 = 'public' AND is_public = true) OR $1 = 'all')
			  AND ($2 = '' OR LOWER(role) = $2)
			  AND ($3 = '' OR LOWER(name) LIKE '%' || $3 || '%' OR LOWER(formula) LIKE '%' || $3 || '%')
			ORDER BY updated_at DESC
		`, listScope, roleFilter, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			m, err := scanMolecule(rows)
			if err != nil {
				return err
			}
			out = append(out, m)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpdateMolecule(ctx context.Context, scope TenantScope, mol MoleculeRecord) (MoleculeRecord, error) {
	var out MoleculeRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanMolecule(tx.QueryRow(ctx, `
			UPDATE celldesigner_molecules SET
				name = $2, role = $3, formula = $4, atoms_json = $5, bonds_json = $6,
				is_public = $7, metadata_json = $8, updated_at = now()
			WHERE id = $1
			RETURNING `+molCols,
			mol.ID, mol.Name, mol.Role, mol.Formula,
			marshalOrDefault(mol.Atoms, "[]"), marshalOrDefault(mol.Bonds, "[]"),
			mol.IsPublic, marshalOrDefault(mol.Metadata, "{}"),
		))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

func (p *PGStore) DeleteMolecule(ctx context.Context, scope TenantScope, id string) error {
	return db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM celldesigner_molecules WHERE id = $1`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

const loadoutCols = `id, owner_user_id, COALESCE(org_id::text, ''), name, solvent, config_json, organelles_json, is_public, remix_count, created_at, updated_at`

func scanLoadout(row pgx.Row) (LoadoutRecord, error) {
	var l LoadoutRecord
	var cfgRaw, orgRaw []byte
	err := row.Scan(
		&l.ID, &l.OwnerUserID, &l.OrgID, &l.Name, &l.Solvent,
		&cfgRaw, &orgRaw, &l.IsPublic, &l.RemixCount, &l.CreatedAt, &l.UpdatedAt,
	)
	if err != nil {
		return LoadoutRecord{}, err
	}
	l.Config = map[string]any{}
	if len(cfgRaw) > 0 {
		_ = json.Unmarshal(cfgRaw, &l.Config)
	}
	l.Organelles = []map[string]any{}
	if len(orgRaw) > 0 {
		_ = json.Unmarshal(orgRaw, &l.Organelles)
	}
	return l, nil
}

func (p *PGStore) CreateLoadout(ctx context.Context, scope TenantScope, loadout LoadoutRecord) (LoadoutRecord, error) {
	if loadout.ID == "" {
		loadout.ID = uuid.NewString()
	}
	var out LoadoutRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanLoadout(tx.QueryRow(ctx, `
			INSERT INTO celldesigner_loadouts (id, owner_user_id, org_id, name, solvent, config_json, organelles_json, is_public)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
			RETURNING `+loadoutCols,
			loadout.ID, loadout.OwnerUserID, nullableUUID(loadout.OrgID), loadout.Name, loadout.Solvent,
			marshalOrDefault(loadout.Config, "{}"), marshalOrDefault(loadout.Organelles, "[]"), loadout.IsPublic,
		))
		return err
	})
	return out, err
}

func (p *PGStore) GetLoadout(ctx context.Context, scope TenantScope, id string) (LoadoutRecord, bool, error) {
	var out LoadoutRecord
	var found bool
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		l, err := scanLoadout(tx.QueryRow(ctx, `SELECT `+loadoutCols+` FROM celldesigner_loadouts WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = l
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListLoadouts(ctx context.Context, scope TenantScope, filter ListFilter) ([]LoadoutRecord, error) {
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	solventFilter := strings.ToLower(strings.TrimSpace(filter.Solvent))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	var out []LoadoutRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT `+loadoutCols+`
			FROM celldesigner_loadouts
			WHERE ($1 = '' OR ($1 = 'mine' AND owner_user_id = public.app_current_user_id()) OR ($1 = 'public' AND is_public = true) OR $1 = 'all')
			  AND ($2 = '' OR LOWER(solvent) = $2)
			  AND ($3 = '' OR LOWER(name) LIKE '%' || $3 || '%')
			ORDER BY updated_at DESC
		`, listScope, solventFilter, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			l, err := scanLoadout(rows)
			if err != nil {
				return err
			}
			out = append(out, l)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpdateLoadout(ctx context.Context, scope TenantScope, loadout LoadoutRecord) (LoadoutRecord, error) {
	var out LoadoutRecord
	err := db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		var err error
		out, err = scanLoadout(tx.QueryRow(ctx, `
			UPDATE celldesigner_loadouts SET
				name = $2, solvent = $3, config_json = $4, organelles_json = $5, is_public = $6, updated_at = now()
			WHERE id = $1
			RETURNING `+loadoutCols,
			loadout.ID, loadout.Name, loadout.Solvent,
			marshalOrDefault(loadout.Config, "{}"), marshalOrDefault(loadout.Organelles, "[]"), loadout.IsPublic,
		))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

func (p *PGStore) DeleteLoadout(ctx context.Context, scope TenantScope, id string) error {
	return db.WithTenantContext(ctx, p.pool, scope.UserID, scope.OrgID, scope.IsAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM celldesigner_loadouts WHERE id = $1`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

package architect

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists Architect cloud projects in PostgreSQL `architect_projects`
// using transaction-local FORCE RLS via db.WithTenantContext.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore creates a PostgreSQL-backed Architect project store.
func NewPGStore(q Querier) *PGStore {
	return &PGStore{db: q}
}

func (p *PGStore) withTenantTx(ctx context.Context, principal contracts.Principal, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("architect: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithTenantContext(
			ctx,
			pool,
			strings.TrimSpace(principal.UserID),
			strings.TrimSpace(principal.OrgID),
			principal.IsPlatformAdmin(),
			func(tx pgx.Tx) error { return fn(tx) },
		)
	}
	return fn(p.db)
}

func scanProject(row pgx.Row) (Project, error) {
	var proj Project
	var nodesRaw, lanesRaw, sysRaw, scaleRaw []byte
	err := row.Scan(
		&proj.ID,
		&proj.OwnerUserID,
		&proj.OrgID,
		&proj.Name,
		&proj.Description,
		&nodesRaw,
		&lanesRaw,
		&sysRaw,
		&scaleRaw,
		&proj.IsPublic,
		&proj.CreatedAt,
		&proj.UpdatedAt,
	)
	if err != nil {
		return Project{}, err
	}
	if len(nodesRaw) > 0 {
		_ = json.Unmarshal(nodesRaw, &proj.GalaxyNodes)
	}
	if proj.GalaxyNodes == nil {
		proj.GalaxyNodes = []GalaxySystemNode{}
	}
	if len(lanesRaw) > 0 {
		_ = json.Unmarshal(lanesRaw, &proj.Hyperlanes)
	}
	if proj.Hyperlanes == nil {
		proj.Hyperlanes = []Hyperlane{}
	}
	if len(sysRaw) > 0 {
		_ = json.Unmarshal(sysRaw, &proj.Systems)
	}
	if proj.Systems == nil {
		proj.Systems = map[string]ArchitectSystem{}
	}
	proj.ScalingConfig = DefaultScaling()
	if len(scaleRaw) > 0 {
		_ = json.Unmarshal(scaleRaw, &proj.ScalingConfig)
	}
	return proj, nil
}

func marshalProjectJSON(proj Project) (nodesJSON, lanesJSON, sysJSON, scaleJSON string, err error) {
	nodes := proj.GalaxyNodes
	if nodes == nil {
		nodes = []GalaxySystemNode{}
	}
	lanes := proj.Hyperlanes
	if lanes == nil {
		lanes = []Hyperlane{}
	}
	systems := proj.Systems
	if systems == nil {
		systems = map[string]ArchitectSystem{}
	}
	nb, err := json.Marshal(nodes)
	if err != nil {
		return "", "", "", "", err
	}
	lb, err := json.Marshal(lanes)
	if err != nil {
		return "", "", "", "", err
	}
	sb, err := json.Marshal(systems)
	if err != nil {
		return "", "", "", "", err
	}
	scb, err := json.Marshal(proj.ScalingConfig)
	if err != nil {
		return "", "", "", "", err
	}
	return string(nb), string(lb), string(sb), string(scb), nil
}

func (p *PGStore) ListProjects(ctx context.Context, principal contracts.Principal, includePublic bool) ([]Project, error) {
	var out []Project
	err := p.withTenantTx(ctx, principal, func(q Querier) error {
		query := `
			SELECT
				id::text, owner_user_id::text, COALESCE(org_id::text, ''),
				name, description, galaxy_nodes_json, hyperlanes_json,
				systems_json, scaling_config_json, is_public, created_at, updated_at
			FROM architect_projects
			WHERE ($1::boolean = true OR owner_user_id = public.app_current_user_id()
				OR (org_id IS NOT NULL AND org_id = public.app_current_org_id())
				OR public.app_is_admin())
			ORDER BY updated_at DESC, id ASC
		`
		rows, err := q.Query(ctx, query, includePublic)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			proj, scanErr := scanProject(rows)
			if scanErr != nil {
				return scanErr
			}
			out = append(out, proj)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	if out == nil {
		out = []Project{}
	}
	return out, nil
}

func (p *PGStore) GetProject(ctx context.Context, principal contracts.Principal, id string) (Project, error) {
	var out Project
	err := p.withTenantTx(ctx, principal, func(q Querier) error {
		row := q.QueryRow(ctx, `
			SELECT
				id::text, owner_user_id::text, COALESCE(org_id::text, ''),
				name, description, galaxy_nodes_json, hyperlanes_json,
				systems_json, scaling_config_json, is_public, created_at, updated_at
			FROM architect_projects
			WHERE id = $1::uuid
		`, strings.TrimSpace(id))
		proj, scanErr := scanProject(row)
		if errors.Is(scanErr, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if scanErr != nil {
			return scanErr
		}
		out = proj
		return nil
	})
	return out, err
}

func (p *PGStore) CreateProject(ctx context.Context, principal contracts.Principal, proj Project) (Project, error) {
	nodesJSON, lanesJSON, sysJSON, scaleJSON, err := marshalProjectJSON(proj)
	if err != nil {
		return Project{}, err
	}
	err = p.withTenantTx(ctx, principal, func(q Querier) error {
		_, execErr := q.Exec(ctx, `
			INSERT INTO architect_projects (
				id, owner_user_id, org_id, name, description,
				galaxy_nodes_json, hyperlanes_json, systems_json, scaling_config_json,
				is_public, created_at, updated_at
			)
			VALUES (
				$1::uuid, $2::uuid, NULLIF($3, '')::uuid, $4, $5,
				$6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb,
				$10, $11, $12
			)
		`,
			proj.ID, proj.OwnerUserID, strings.TrimSpace(proj.OrgID), proj.Name, proj.Description,
			nodesJSON, lanesJSON, sysJSON, scaleJSON,
			proj.IsPublic, proj.CreatedAt, proj.UpdatedAt,
		)
		return execErr
	})
	if err != nil {
		return Project{}, err
	}
	return proj, nil
}

func (p *PGStore) UpdateProject(ctx context.Context, principal contracts.Principal, proj Project) (Project, error) {
	nodesJSON, lanesJSON, sysJSON, scaleJSON, err := marshalProjectJSON(proj)
	if err != nil {
		return Project{}, err
	}
	err = p.withTenantTx(ctx, principal, func(q Querier) error {
		tag, execErr := q.Exec(ctx, `
			UPDATE architect_projects
			SET
				name = $2,
				description = $3,
				galaxy_nodes_json = $4::jsonb,
				hyperlanes_json = $5::jsonb,
				systems_json = $6::jsonb,
				scaling_config_json = $7::jsonb,
				is_public = $8,
				updated_at = $9
			WHERE id = $1::uuid
		`,
			proj.ID, proj.Name, proj.Description,
			nodesJSON, lanesJSON, sysJSON, scaleJSON,
			proj.IsPublic, proj.UpdatedAt,
		)
		if execErr != nil {
			return execErr
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		return Project{}, err
	}
	return proj, nil
}

func (p *PGStore) DeleteProject(ctx context.Context, principal contracts.Principal, id string) error {
	return p.withTenantTx(ctx, principal, func(q Querier) error {
		tag, execErr := q.Exec(ctx, `DELETE FROM architect_projects WHERE id = $1::uuid`, strings.TrimSpace(id))
		if execErr != nil {
			return execErr
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

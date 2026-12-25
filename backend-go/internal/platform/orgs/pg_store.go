package orgs

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/platform/db"
)

// PGStore is the PostgreSQL 16 + FORCE RLS twin of MemoryStore.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore creates a PostgreSQL-backed orgs store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

func scanOrg(row pgx.Row) (Org, error) {
	var o Org
	var metaRaw []byte
	err := row.Scan(
		&o.ID, &o.Slug, &o.Name, &o.Kind, &o.OwnerUserID,
		&o.InviteCode, &o.MaxMembers, &o.Status, &metaRaw, &o.CreatedAt, &o.UpdatedAt,
	)
	if err != nil {
		return Org{}, err
	}
	if len(metaRaw) > 0 {
		_ = json.Unmarshal(metaRaw, &o.Metadata)
	}
	return o, nil
}

const orgCols = `id, slug, name, kind, owner_user_id, invite_code, max_members, status, metadata_json, created_at, updated_at`

func (p *PGStore) CreateOrg(ctx context.Context, org Org, owner OrgMember) (Org, error) {
	if org.ID == "" {
		org.ID = uuid.NewString()
	}
	if owner.ID == "" {
		owner.ID = uuid.NewString()
	}
	metaBytes, _ := json.Marshal(org.Metadata)
	if len(metaBytes) == 0 || string(metaBytes) == "null" {
		metaBytes = []byte("{}")
	}

	var out Org
	err := db.WithTenantContext(ctx, p.pool, org.OwnerUserID, org.ID, false, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO orgs (id, slug, name, kind, owner_user_id, invite_code, max_members, status, metadata_json)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
			RETURNING `+orgCols,
			org.ID, org.Slug, org.Name, org.Kind, org.OwnerUserID, org.InviteCode, org.MaxMembers, org.Status, metaBytes,
		)
		var scanErr error
		out, scanErr = scanOrg(row)
		if scanErr != nil {
			return scanErr
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO org_members (id, org_id, user_id, role)
			VALUES ($1, $2, $3, $4)
		`, owner.ID, out.ID, org.OwnerUserID, RoleOwner)
		return err
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Org{}, ErrConflict
		}
		return Org{}, err
	}
	return out, nil
}

func (p *PGStore) GetOrgByID(ctx context.Context, userID, orgID string, isAdmin bool) (Org, bool, error) {
	var out Org
	var found bool
	// Do NOT pass orgID into app.current_org_id here; otherwise RLS `id = app_current_org_id()`
	// would let a non-member read another tenant's org by guessing its UUID.
	err := db.WithTenantContext(ctx, p.pool, userID, "", isAdmin, func(tx pgx.Tx) error {
		o, err := scanOrg(tx.QueryRow(ctx, `SELECT `+orgCols+` FROM orgs WHERE id = $1`, orgID))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = o
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) GetOrgByInviteCode(ctx context.Context, inviteCode string) (Org, bool, error) {
	var out Org
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.org_lookup_invite_code": inviteCode,
	}, func(tx pgx.Tx) error {
		o, err := scanOrg(tx.QueryRow(ctx, `SELECT `+orgCols+` FROM orgs WHERE invite_code = $1`, inviteCode))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = o
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListOrgsForUser(ctx context.Context, userID string) ([]Org, error) {
	var out []Org
	err := db.WithTenantContext(ctx, p.pool, userID, "", false, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT o.id, o.slug, o.name, o.kind, o.owner_user_id, o.invite_code,
			       o.max_members, o.status, o.metadata_json, o.created_at, o.updated_at
			FROM orgs o
			INNER JOIN org_members om ON om.org_id = o.id
			WHERE om.user_id = $1
			ORDER BY o.created_at ASC
		`, userID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			o, err := scanOrg(rows)
			if err != nil {
				return err
			}
			out = append(out, o)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpdateOrg(ctx context.Context, userID string, org Org, isAdmin bool) (Org, error) {
	metaBytes, _ := json.Marshal(org.Metadata)
	if len(metaBytes) == 0 || string(metaBytes) == "null" {
		metaBytes = []byte("{}")
	}
	var out Org
	err := db.WithTenantContext(ctx, p.pool, userID, org.ID, isAdmin, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE orgs SET
				name = $2, kind = $3, invite_code = $4, max_members = $5,
				status = $6, metadata_json = $7, updated_at = now()
			WHERE id = $1
			RETURNING `+orgCols,
			org.ID, org.Name, org.Kind, org.InviteCode, org.MaxMembers, org.Status, metaBytes,
		)
		var scanErr error
		out, scanErr = scanOrg(row)
		if errors.Is(scanErr, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return scanErr
	})
	return out, err
}

func (p *PGStore) DeleteOrg(ctx context.Context, userID, orgID string, isAdmin bool) error {
	return db.WithTenantContext(ctx, p.pool, userID, orgID, isAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM orgs WHERE id = $1`, orgID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) GetMember(ctx context.Context, orgID, userID string) (OrgMember, bool, error) {
	var out OrgMember
	var found bool
	err := db.WithTenantContext(ctx, p.pool, userID, "", false, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, org_id, user_id, role, joined_at, updated_at
			FROM org_members WHERE org_id = $1 AND user_id = $2
		`, orgID, userID).Scan(&out.ID, &out.OrgID, &out.UserID, &out.Role, &out.JoinedAt, &out.UpdatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListMembers(ctx context.Context, actorUserID, orgID string, isAdmin bool) ([]OrgMember, error) {
	var out []OrgMember
	err := db.WithTenantContext(ctx, p.pool, actorUserID, orgID, isAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, org_id, user_id, role, joined_at, updated_at
			FROM org_members WHERE org_id = $1 ORDER BY joined_at ASC
		`, orgID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m OrgMember
			if err := rows.Scan(&m.ID, &m.OrgID, &m.UserID, &m.Role, &m.JoinedAt, &m.UpdatedAt); err != nil {
				return err
			}
			out = append(out, m)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) UpsertMember(ctx context.Context, actorUserID string, member OrgMember, isAdmin bool) (OrgMember, error) {
	if member.ID == "" {
		member.ID = uuid.NewString()
	}
	var out OrgMember
	err := db.WithTenantContext(ctx, p.pool, actorUserID, member.OrgID, isAdmin, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO org_members (id, org_id, user_id, role)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role, updated_at = now()
			RETURNING id, org_id, user_id, role, joined_at, updated_at
		`, member.ID, member.OrgID, member.UserID, member.Role).Scan(
			&out.ID, &out.OrgID, &out.UserID, &out.Role, &out.JoinedAt, &out.UpdatedAt,
		)
	})
	return out, err
}

func (p *PGStore) DeleteMember(ctx context.Context, actorUserID, orgID, targetUserID string, isAdmin bool) error {
	return db.WithTenantContext(ctx, p.pool, actorUserID, orgID, isAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM org_members WHERE org_id = $1 AND user_id = $2`, orgID, targetUserID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (p *PGStore) CreateGuestShare(ctx context.Context, actorUserID string, share GuestShare, isAdmin bool) (GuestShare, error) {
	if share.ID == "" {
		share.ID = uuid.NewString()
	}
	var out GuestShare
	err := db.WithTenantContext(ctx, p.pool, actorUserID, share.OrgID, isAdmin, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO guest_shares (id, org_id, created_by_user_id, token_hash, resource_type, resource_id, label, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			RETURNING id, org_id, created_by_user_id, token_hash, resource_type, resource_id, label, expires_at, revoked_at, created_at
		`, share.ID, share.OrgID, share.CreatedByUserID, share.TokenHash, share.ResourceType, share.ResourceID, share.Label, share.ExpiresAt).Scan(
			&out.ID, &out.OrgID, &out.CreatedByUserID, &out.TokenHash, &out.ResourceType,
			&out.ResourceID, &out.Label, &out.ExpiresAt, &out.RevokedAt, &out.CreatedAt,
		)
	})
	return out, err
}

func (p *PGStore) GetGuestShareByTokenHash(ctx context.Context, tokenHash string) (GuestShare, bool, error) {
	var out GuestShare
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.share_lookup_token_hash": tokenHash,
	}, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, org_id, created_by_user_id, token_hash, resource_type, resource_id, label, expires_at, revoked_at, created_at
			FROM guest_shares WHERE token_hash = $1
		`, tokenHash).Scan(
			&out.ID, &out.OrgID, &out.CreatedByUserID, &out.TokenHash, &out.ResourceType,
			&out.ResourceID, &out.Label, &out.ExpiresAt, &out.RevokedAt, &out.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) GetGuestShareByID(ctx context.Context, actorUserID, shareID string, isAdmin bool) (GuestShare, bool, error) {
	var out GuestShare
	var found bool
	err := db.WithTenantContext(ctx, p.pool, actorUserID, "", isAdmin, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, org_id, created_by_user_id, token_hash, resource_type, resource_id, label, expires_at, revoked_at, created_at
			FROM guest_shares WHERE id = $1
		`, shareID).Scan(
			&out.ID, &out.OrgID, &out.CreatedByUserID, &out.TokenHash, &out.ResourceType,
			&out.ResourceID, &out.Label, &out.ExpiresAt, &out.RevokedAt, &out.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) ListGuestShares(ctx context.Context, actorUserID, orgID string, isAdmin bool) ([]GuestShare, error) {
	var out []GuestShare
	err := db.WithTenantContext(ctx, p.pool, actorUserID, orgID, isAdmin, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, org_id, created_by_user_id, token_hash, resource_type, resource_id, label, expires_at, revoked_at, created_at
			FROM guest_shares WHERE org_id = $1 ORDER BY created_at DESC
		`, orgID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var sh GuestShare
			if err := rows.Scan(
				&sh.ID, &sh.OrgID, &sh.CreatedByUserID, &sh.TokenHash, &sh.ResourceType,
				&sh.ResourceID, &sh.Label, &sh.ExpiresAt, &sh.RevokedAt, &sh.CreatedAt,
			); err != nil {
				return err
			}
			out = append(out, sh)
		}
		return rows.Err()
	})
	return out, err
}

func (p *PGStore) RevokeGuestShare(ctx context.Context, actorUserID, shareID string, revokedAt time.Time, isAdmin bool) error {
	return db.WithTenantContext(ctx, p.pool, actorUserID, "", isAdmin, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE guest_shares SET revoked_at = $2 WHERE id = $1`, shareID, revokedAt)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

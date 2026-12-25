package adminportal

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// ListCapabilities reads `capability_flags` (falling back to DefaultCapabilities if empty).
func (p *PGStore) ListCapabilities(ctx context.Context) ([]contracts.CapabilityFlag, error) {
	var out []contracts.CapabilityFlag
	err := p.withPublicCatalog(ctx, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT id, name, category, COALESCE(description, ''), status,
			       COALESCE(required_tier, 'free'), COALESCE(sort_order, 0),
			       COALESCE(updated_by, ''), updated_at
			FROM capability_flags
			ORDER BY sort_order ASC, id ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var c contracts.CapabilityFlag
			if err := rows.Scan(&c.ID, &c.Name, &c.Category, &c.Description, &c.Status, &c.RequiredTier, &c.SortOrder, &c.UpdatedBy, &c.UpdatedAt); err != nil {
				return err
			}
			if norm, ok := contracts.NormalizeCapabilityStatus(c.Status); ok {
				c.Status = norm
			}
			out = append(out, c)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return DefaultCapabilities(time.Now().UTC()), nil
	}
	return out, nil
}

// GetCapability looks up one capability from `capability_flags`.
func (p *PGStore) GetCapability(ctx context.Context, id string) (contracts.CapabilityFlag, bool, error) {
	caps, err := p.ListCapabilities(ctx)
	if err != nil {
		return contracts.CapabilityFlag{}, false, err
	}
	norm := strings.ToLower(strings.TrimSpace(id))
	for _, c := range caps {
		if c.ID == norm {
			return c, true, nil
		}
	}
	return contracts.CapabilityFlag{}, false, nil
}

// SetCapabilityStatus updates `capability_flags`.
func (p *PGStore) SetCapabilityStatus(ctx context.Context, id, status, actor string) (contracts.CapabilityFlag, error) {
	existing, ok, err := p.GetCapability(ctx, id)
	if err != nil {
		return contracts.CapabilityFlag{}, err
	}
	if !ok {
		return contracts.CapabilityFlag{}, ErrNotFound
	}
	now := time.Now().UTC()
	existing.Status = status
	existing.UpdatedBy = strings.TrimSpace(actor)
	existing.UpdatedAt = now
	dbStatus := strings.ToLower(strings.TrimSpace(status))

	err = p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO capability_flags (id, name, category, description, status, required_tier, sort_order, updated_by, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
		`, existing.ID, existing.Name, existing.Category, existing.Description, dbStatus, existing.RequiredTier, existing.SortOrder, existing.UpdatedBy, now)
		return err
	})
	return existing, err
}

// GetThemeDefaults reads `theme_defaults` (falling back to DefaultThemeDefaults).
func (p *PGStore) GetThemeDefaults(ctx context.Context) (ThemeDefaults, error) {
	var raw []byte
	var updatedBy string
	var updatedAt time.Time
	var found bool
	err := p.withPublicCatalog(ctx, func(q Querier) error {
		err := q.QueryRow(ctx, `
			SELECT value_json, COALESCE(updated_by, ''), updated_at
			FROM theme_defaults
			ORDER BY updated_at DESC
			LIMIT 1
		`).Scan(&raw, &updatedBy, &updatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	if err != nil {
		return ThemeDefaults{}, err
	}
	if !found {
		return DefaultThemeDefaults(time.Now().UTC()), nil
	}
	td := DefaultThemeDefaults(updatedAt)
	_ = json.Unmarshal(raw, &td)
	td.UpdatedBy = updatedBy
	td.UpdatedAt = &updatedAt
	return td, nil
}

// SaveThemeDefaults upserts the singleton row in `theme_defaults`.
func (p *PGStore) SaveThemeDefaults(ctx context.Context, td ThemeDefaults) (ThemeDefaults, error) {
	now := time.Now().UTC()
	td.UpdatedAt = &now
	raw, err := json.Marshal(td)
	if err != nil {
		return ThemeDefaults{}, err
	}
	err = p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO theme_defaults (key, value_json, updated_by, updated_at)
			VALUES ('default', $1::jsonb, $2, $3)
			ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
		`, string(raw), td.UpdatedBy, now)
		return err
	})
	return td, err
}

// ListTeamAdmins lists users holding one of the 4 platform admin roles.
func (p *PGStore) ListTeamAdmins(ctx context.Context) ([]TeamAdmin, error) {
	var out []TeamAdmin
	err := p.withAdmin(ctx, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT id::text, email, COALESCE(display_name, ''), platform_role, COALESCE(status, 'active'), created_at, updated_at
			FROM users
			WHERE platform_role IN ('super_admin', 'ops_support', 'finance_analytics', 'support_readonly')
			ORDER BY created_at ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var a TeamAdmin
			if err := rows.Scan(&a.ID, &a.Email, &a.DisplayName, &a.Role, &a.Status, &a.CreatedAt, &a.UpdatedAt); err != nil {
				return err
			}
			a.UserID = a.ID
			out = append(out, a)
		}
		return rows.Err()
	})
	return out, err
}

// GetTeamAdminByUserOrEmail looks up an admin user in `users`.
func (p *PGStore) GetTeamAdminByUserOrEmail(ctx context.Context, userID, email string) (TeamAdmin, bool, error) {
	var a TeamAdmin
	var found bool
	err := p.withAdmin(ctx, func(q Querier) error {
		err := q.QueryRow(ctx, `
			SELECT id::text, email, COALESCE(display_name, ''), platform_role, COALESCE(status, 'active'), created_at, updated_at
			FROM users
			WHERE platform_role IN ('super_admin', 'ops_support', 'finance_analytics', 'support_readonly')
			  AND (($1 <> '' AND id::text = $1) OR ($2 <> '' AND LOWER(email) = LOWER($2)))
			LIMIT 1
		`, strings.TrimSpace(userID), strings.TrimSpace(email)).Scan(
			&a.ID, &a.Email, &a.DisplayName, &a.Role, &a.Status, &a.CreatedAt, &a.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		a.UserID = a.ID
		found = true
		return nil
	})
	return a, found, err
}

// CreateTeamAdmin elevates an existing user to an Admin HQ role.
func (p *PGStore) CreateTeamAdmin(ctx context.Context, admin TeamAdmin) (TeamAdmin, error) {
	err := p.withAdmin(ctx, func(q Querier) error {
		tag, err := q.Exec(ctx, `
			UPDATE users SET platform_role = $2, display_name = COALESCE(NULLIF($3, ''), display_name), updated_at = $4
			WHERE LOWER(email) = LOWER($1)
		`, admin.Email, admin.Role, admin.DisplayName, admin.UpdatedAt)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		return TeamAdmin{}, err
	}
	got, _, err := p.GetTeamAdminByUserOrEmail(ctx, "", admin.Email)
	return got, err
}

// UpdateTeamAdmin updates role/status on `users`.
func (p *PGStore) UpdateTeamAdmin(ctx context.Context, id string, patch TeamAdminPatch) (TeamAdmin, error) {
	cur, ok, err := p.GetTeamAdminByUserOrEmail(ctx, id, "")
	if err != nil {
		return TeamAdmin{}, err
	}
	if !ok {
		return TeamAdmin{}, ErrNotFound
	}
	if patch.DisplayName != nil {
		cur.DisplayName = strings.TrimSpace(*patch.DisplayName)
	}
	if patch.Role != nil {
		cur.Role = strings.ToLower(strings.TrimSpace(*patch.Role))
	}
	if patch.Status != nil {
		cur.Status = strings.ToLower(strings.TrimSpace(*patch.Status))
	}
	cur.UpdatedAt = time.Now().UTC()
	err = p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `
			UPDATE users SET display_name = $2, platform_role = $3, status = $4, updated_at = $5
			WHERE id::text = $1
		`, cur.ID, cur.DisplayName, cur.Role, cur.Status, cur.UpdatedAt)
		return err
	})
	return cur, err
}

// DeleteTeamAdmin demotes an admin back to standard `user` role.
func (p *PGStore) DeleteTeamAdmin(ctx context.Context, id string) error {
	return p.withAdmin(ctx, func(q Querier) error {
		tag, err := q.Exec(ctx, `UPDATE users SET platform_role = 'user', updated_at = $2 WHERE id::text = $1`, strings.TrimSpace(id), time.Now().UTC())
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// AppendAuditLog inserts an immutable row into `admin_audit_logs` (strictly append-only: no UPDATE/DELETE ever exists).
func (p *PGStore) AppendAuditLog(ctx context.Context, entry contracts.AuditEntry) error {
	if entry.ID == "" {
		entry.ID = "aud-" + uuid.NewString()
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now().UTC()
	}
	details := []byte("{}")
	if len(entry.Details) > 0 {
		if b, err := json.Marshal(entry.Details); err == nil {
			details = b
		}
	}
	return p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO admin_audit_logs (
				id, actor_user_id, actor_email, actor_role, action,
				target_type, target_id, details_json, created_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
		`, entry.ID, entry.ActorID, entry.ActorEmail, entry.ActorRole, entry.Action,
			entry.TargetType, entry.TargetID, string(details), entry.CreatedAt)
		return err
	})
}

// ListAuditLogs reads immutable records from `admin_audit_logs`.
func (p *PGStore) ListAuditLogs(ctx context.Context, filter AuditFilter) ([]contracts.AuditEntry, error) {
	limit := filter.Limit
	if limit <= 0 {
		limit = 100
	}
	var out []contracts.AuditEntry
	err := p.withAdmin(ctx, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT id, COALESCE(actor_user_id, ''), COALESCE(actor_email, ''), COALESCE(actor_role, ''),
			       action, COALESCE(target_type, ''), COALESCE(target_id, ''), COALESCE(details_json, '{}'::jsonb), created_at
			FROM admin_audit_logs
			WHERE ($1 = '' OR LOWER(action) = LOWER($1))
			ORDER BY created_at DESC
			LIMIT $2
		`, strings.TrimSpace(filter.Action), limit)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var e contracts.AuditEntry
			var rawDetails []byte
			if err := rows.Scan(&e.ID, &e.ActorID, &e.ActorEmail, &e.ActorRole, &e.Action, &e.TargetType, &e.TargetID, &rawDetails, &e.CreatedAt); err != nil {
				return err
			}
			if len(rawDetails) > 0 {
				_ = json.Unmarshal(rawDetails, &e.Details)
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}

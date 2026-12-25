package adminportal

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx cleanly.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists Admin Center HQ state against PostgreSQL `users`, `orgs`,
// `promo_codes`, `capability_flags`, `theme_defaults`, and append-only `admin_audit_logs`
// using transaction-local FORCE RLS context.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed Admin HQ Store.
func NewPGStore(db Querier) *PGStore {
	return &PGStore{db: db}
}

func (p *PGStore) withAdmin(ctx context.Context, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("adminportal: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithTenantContext(ctx, pool, "", "", true, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

func (p *PGStore) withPublicCatalog(ctx context.Context, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("adminportal: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithScopedGUCs(ctx, pool, map[string]string{
			"app.public_catalog_read": "true",
		}, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

// ComputeOverview aggregates executive KPIs from PostgreSQL control-plane tables.
func (p *PGStore) ComputeOverview(ctx context.Context) (OverviewKPIs, error) {
	kpi := OverviewKPIs{
		SubscriptionsByTier:  make(map[string]int),
		TicketsByStatus:      make(map[string]int),
		CapabilitiesByStatus: make(map[string]int),
		GeneratedAt:          time.Now().UTC(),
	}
	err := p.withAdmin(ctx, func(q Querier) error {
		if err := q.QueryRow(ctx, `
			SELECT
				COUNT(*),
				COUNT(*) FILTER (WHERE COALESCE(status, 'active') = 'active'),
				COUNT(*) FILTER (WHERE COALESCE(status, 'active') = 'suspended'),
				COUNT(*) FILTER (WHERE COALESCE(is_comp, false) = true)
			FROM users
		`).Scan(&kpi.TotalUsers, &kpi.ActiveUsers, &kpi.SuspendedUsers, &kpi.CompedUsers); err != nil {
			return err
		}

		if err := q.QueryRow(ctx, `
			SELECT COUNT(*), COUNT(*) FILTER (WHERE kind = 'lobby')
			FROM orgs
		`).Scan(&kpi.TotalLobbies, &kpi.ActiveMultiplayerLobbies); err != nil {
			return err
		}

		if err := q.QueryRow(ctx, `
			SELECT
				COUNT(*) FILTER (WHERE active = true),
				COALESCE(SUM(uses_count), 0)
			FROM promo_codes
		`).Scan(&kpi.ActivePromos, &kpi.TotalPromoRedemptions); err != nil {
			return err
		}

		if rows, err := q.Query(ctx, `SELECT status, COUNT(*) FROM capability_flags GROUP BY status`); err == nil && rows != nil {
			for rows.Next() {
				var st string
				var cnt int
				if rows.Scan(&st, &cnt) == nil {
					if norm, ok := contracts.NormalizeCapabilityStatus(st); ok {
						st = norm
					}
					kpi.CapabilitiesByStatus[st] += cnt
				}
			}
			rows.Close()
		}
		return nil
	})
	return kpi, err
}

// ListUsers queries `users` with lobby counts.
func (p *PGStore) ListUsers(ctx context.Context, query string) ([]AdminUser, error) {
	var out []AdminUser
	err := p.withAdmin(ctx, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT
				u.id::text, u.email, COALESCE(u.display_name, ''), COALESCE(u.platform_role, 'user'),
				COALESCE(u.status, 'active'),
				COALESCE(NULLIF(u.plan_override, ''), (SELECT s.plan_id FROM user_subscriptions s WHERE s.user_id = u.id ORDER BY s.updated_at DESC LIMIT 1), 'free'),
				COALESCE(u.plan_override, ''), COALESCE(u.is_comp, false), COALESCE(u.comp_note, ''),
				COALESCE(u.email_verified, false), COALESCE(u.mfa_enabled, false),
				(SELECT COUNT(*) FROM org_members om WHERE om.user_id = u.id),
				u.created_at, u.updated_at
			FROM users u
			WHERE ($1 = '' OR LOWER(u.email) LIKE '%' || LOWER($1) || '%' OR LOWER(COALESCE(u.display_name, '')) LIKE '%' || LOWER($1) || '%')
			ORDER BY u.created_at DESC
			LIMIT 200
		`, strings.TrimSpace(query))
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var u AdminUser
			if err := rows.Scan(
				&u.ID, &u.Email, &u.DisplayName, &u.PlatformRole,
				&u.AccountStatus, &u.PlanTier, &u.PlanOverride, &u.IsComp, &u.CompNote,
				&u.EmailVerified, &u.MFAEnabled, &u.LobbyCount, &u.CreatedAt, &u.UpdatedAt,
			); err != nil {
				return err
			}
			out = append(out, u)
		}
		return rows.Err()
	})
	return out, err
}

// GetUser fetches a single user from `users`.
func (p *PGStore) GetUser(ctx context.Context, userID string) (AdminUser, bool, error) {
	var u AdminUser
	var found bool
	err := p.withAdmin(ctx, func(q Querier) error {
		err := q.QueryRow(ctx, `
			SELECT
				u.id::text, u.email, COALESCE(u.display_name, ''), COALESCE(u.platform_role, 'user'),
				COALESCE(u.status, 'active'),
				COALESCE(NULLIF(u.plan_override, ''), (SELECT s.plan_id FROM user_subscriptions s WHERE s.user_id = u.id ORDER BY s.updated_at DESC LIMIT 1), 'free'),
				COALESCE(u.plan_override, ''), COALESCE(u.is_comp, false), COALESCE(u.comp_note, ''),
				COALESCE(u.email_verified, false), COALESCE(u.mfa_enabled, false),
				(SELECT COUNT(*) FROM org_members om WHERE om.user_id = u.id),
				u.created_at, u.updated_at
			FROM users u
			WHERE u.id::text = $1
		`, strings.TrimSpace(userID)).Scan(
			&u.ID, &u.Email, &u.DisplayName, &u.PlatformRole,
			&u.AccountStatus, &u.PlanTier, &u.PlanOverride, &u.IsComp, &u.CompNote,
			&u.EmailVerified, &u.MFAEnabled, &u.LobbyCount, &u.CreatedAt, &u.UpdatedAt,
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
	return u, found, err
}

// UpdateUser updates account status, comp flags, and plan override on `users`.
func (p *PGStore) UpdateUser(ctx context.Context, userID string, patch UserPatch) (AdminUser, error) {
	u, ok, err := p.GetUser(ctx, userID)
	if err != nil {
		return AdminUser{}, err
	}
	if !ok {
		return AdminUser{}, ErrNotFound
	}
	if patch.AccountStatus != nil {
		u.AccountStatus = strings.ToLower(strings.TrimSpace(*patch.AccountStatus))
	}
	if patch.IsComp != nil {
		u.IsComp = *patch.IsComp
	}
	if patch.CompNote != nil {
		u.CompNote = strings.TrimSpace(*patch.CompNote)
	}
	if patch.PlanOverride != nil {
		u.PlanOverride = strings.ToLower(strings.TrimSpace(*patch.PlanOverride))
		if u.PlanOverride != "" {
			u.PlanTier = u.PlanOverride
		}
	}
	u.UpdatedAt = time.Now().UTC()
	err = p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `UPDATE users SET status = $2, is_comp = $3, comp_note = $4, plan_override = $5, updated_at = $6 WHERE id::text = $1`,
			u.ID, u.AccountStatus, u.IsComp, u.CompNote, u.PlanOverride, u.UpdatedAt)
		return err
	})
	if err != nil {
		return AdminUser{}, err
	}
	return u, nil
}

// CreateCompUser inserts a complimentary account row into `users`.
func (p *PGStore) CreateCompUser(ctx context.Context, in CompUserInput) (AdminUser, error) {
	now := time.Now().UTC()
	id := uuid.NewString()
	tier := strings.ToLower(strings.TrimSpace(in.PlanOverride))
	if tier == "" {
		tier = "pro"
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	err := p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO users (
				id, email, display_name, platform_role, status,
				plan_override, is_comp, comp_note, email_verified, created_at, updated_at
			)
			VALUES ($1::uuid, $2, $3, 'user', 'active', $4, true, $5, true, $6, $6)
		`, id, email, strings.TrimSpace(in.DisplayName), tier, strings.TrimSpace(in.CompNote), now)
		return err
	})
	if err != nil {
		return AdminUser{}, err
	}
	return AdminUser{
		ID:            id,
		Email:         email,
		DisplayName:   strings.TrimSpace(in.DisplayName),
		PlatformRole:  contracts.RoleUser,
		AccountStatus: AccountActive,
		PlanTier:      tier,
		PlanOverride:  tier,
		IsComp:        true,
		CompNote:      strings.TrimSpace(in.CompNote),
		EmailVerified: true,
		CreatedAt:     now,
		UpdatedAt:     now,
	}, nil
}

// DeleteUser deletes a non-super_admin user row from `users`.
func (p *PGStore) DeleteUser(ctx context.Context, userID string) error {
	u, ok, err := p.GetUser(ctx, userID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if u.PlatformRole == RoleSuperAdmin {
		return ErrProtectedFounder
	}
	return p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `DELETE FROM users WHERE id::text = $1 AND COALESCE(platform_role, 'user') <> 'super_admin'`, u.ID)
		return err
	})
}

// CleanupQAUsers deletes non-admin QA test users matching `@qa.zook.local`, `@example.test`, or `+qa@`.
func (p *PGStore) CleanupQAUsers(ctx context.Context) (QACleanupResult, error) {
	var deleted int
	err := p.withAdmin(ctx, func(q Querier) error {
		tag, err := q.Exec(ctx, `
			DELETE FROM users
			WHERE COALESCE(platform_role, 'user') = 'user'
			  AND (LOWER(email) LIKE '%@qa.zook.local' OR LOWER(email) LIKE '%@example.test' OR LOWER(email) LIKE '%+qa@%')
		`)
		if err != nil {
			return err
		}
		deleted = int(tag.RowsAffected())
		return nil
	})
	if err != nil {
		return QACleanupResult{}, err
	}
	return QACleanupResult{
		OK:           true,
		DeletedUsers: deleted,
		Message:      "PostgreSQL QA test accounts cleaned.",
		CleanedAt:    time.Now().UTC(),
	}, nil
}

// ListLobbies queries `orgs` joined with owner metadata.
func (p *PGStore) ListLobbies(ctx context.Context, query string) ([]LobbySummary, error) {
	var out []LobbySummary
	err := p.withAdmin(ctx, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT
				o.id::text, o.name, COALESCE(o.slug, ''), COALESCE(o.owner_user_id::text, ''),
				COALESCE(u.email, ''), COALESCE(NULLIF(o.metadata_json->>'plan_tier', ''), 'free'),
				(SELECT COUNT(*) FROM org_members om WHERE om.org_id = o.id),
				COALESCE(o.max_members, 32), (o.kind = 'lobby'),
				COALESCE((o.metadata_json->>'budget_cap_usd')::float8, 5.0),
				COALESCE((o.metadata_json->>'quota_units')::int, 25),
				o.created_at, o.updated_at
			FROM orgs o
			LEFT JOIN users u ON u.id = o.owner_user_id
			WHERE ($1 = '' OR LOWER(o.name) LIKE '%' || LOWER($1) || '%' OR LOWER(COALESCE(o.slug, '')) LIKE '%' || LOWER($1) || '%')
			ORDER BY o.updated_at DESC
			LIMIT 200
		`, strings.TrimSpace(query))
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var l LobbySummary
			if err := rows.Scan(
				&l.ID, &l.Name, &l.Slug, &l.OwnerID, &l.OwnerEmail, &l.PlanTier,
				&l.MemberCount, &l.MaxPlayers, &l.IsMultiplayer,
				&l.BudgetCapUSD, &l.QuotaUnits, &l.CreatedAt, &l.UpdatedAt,
			); err != nil {
				return err
			}
			out = append(out, l)
		}
		return rows.Err()
	})
	return out, err
}

// BoostLobbyBudget increments quota units and USD budget cap stored in `orgs.metadata_json`.
func (p *PGStore) BoostLobbyBudget(ctx context.Context, lobbyID string, addUnits int, addBudgetUSD float64) (LobbySummary, error) {
	var l LobbySummary
	err := p.withAdmin(ctx, func(q Querier) error {
		err := q.QueryRow(ctx, `
			UPDATE orgs
			SET metadata_json = jsonb_set(
			        jsonb_set(
			            COALESCE(metadata_json, '{}'::jsonb),
			            '{quota_units}',
			            to_jsonb(COALESCE((metadata_json->>'quota_units')::int, 25) + $2),
			            true
			        ),
			        '{budget_cap_usd}',
			        to_jsonb(COALESCE((metadata_json->>'budget_cap_usd')::float8, 5.0) + $3),
			        true
			    ),
			    updated_at = $4
			WHERE id::text = $1
			RETURNING id::text, name, COALESCE(slug, ''),
			          COALESCE(NULLIF(metadata_json->>'plan_tier', ''), 'free'),
			          COALESCE((metadata_json->>'budget_cap_usd')::float8, 5.0),
			          COALESCE((metadata_json->>'quota_units')::int, 25),
			          created_at, updated_at
		`, strings.TrimSpace(lobbyID), addUnits, addBudgetUSD, time.Now().UTC()).Scan(
			&l.ID, &l.Name, &l.Slug, &l.PlanTier, &l.BudgetCapUSD, &l.QuotaUnits, &l.CreatedAt, &l.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return l, err
}

// ListPromos queries `promo_codes`.
func (p *PGStore) ListPromos(ctx context.Context) ([]PromoCode, error) {
	var out []PromoCode
	err := p.withAdmin(ctx, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT
				code, COALESCE(label, ''), COALESCE(plan_id, 'pro'),
				discount_percent, COALESCE(bonus_months, 0), max_uses, uses_count,
				active, expires_at, COALESCE(created_by, ''), created_at, updated_at
			FROM promo_codes
			ORDER BY created_at DESC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var pr PromoCode
			if err := rows.Scan(
				&pr.Code, &pr.Label, &pr.PlanTier,
				&pr.DiscountPercent, &pr.BonusCredits, &pr.MaxUses, &pr.UsesCount,
				&pr.Active, &pr.ExpiresAt, &pr.CreatedBy, &pr.CreatedAt, &pr.UpdatedAt,
			); err != nil {
				return err
			}
			out = append(out, pr)
		}
		return rows.Err()
	})
	return out, err
}

// CreatePromo inserts a row into `promo_codes`.
func (p *PGStore) CreatePromo(ctx context.Context, pr PromoCode) (PromoCode, error) {
	err := p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO promo_codes (
				code, label, plan_id, discount_percent, bonus_months,
				max_uses, uses_count, active, expires_at, created_by, created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, $10, $10)
		`, pr.Code, pr.Label, pr.PlanTier, pr.DiscountPercent, pr.BonusCredits,
			pr.MaxUses, pr.Active, pr.ExpiresAt, pr.CreatedBy, pr.CreatedAt)
		return err
	})
	if err != nil {
		return PromoCode{}, err
	}
	return pr, nil
}

// UpdatePromo updates fields on `promo_codes`.
func (p *PGStore) UpdatePromo(ctx context.Context, code string, patch PromoPatch) (PromoCode, error) {
	list, err := p.ListPromos(ctx)
	if err != nil {
		return PromoCode{}, err
	}
	norm := strings.ToUpper(strings.TrimSpace(code))
	var target *PromoCode
	for i := range list {
		if list[i].Code == norm {
			target = &list[i]
			break
		}
	}
	if target == nil {
		return PromoCode{}, ErrNotFound
	}
	if patch.Label != nil {
		target.Label = strings.TrimSpace(*patch.Label)
	}
	if patch.PlanTier != nil {
		target.PlanTier = strings.ToLower(strings.TrimSpace(*patch.PlanTier))
	}
	if patch.DiscountPercent != nil {
		target.DiscountPercent = *patch.DiscountPercent
	}
	if patch.BonusCredits != nil {
		target.BonusCredits = *patch.BonusCredits
	}
	if patch.MaxUses != nil {
		target.MaxUses = *patch.MaxUses
	}
	if patch.Active != nil {
		target.Active = *patch.Active
	}
	if patch.ExpiresAt != nil {
		target.ExpiresAt = patch.ExpiresAt
	}
	target.UpdatedAt = time.Now().UTC()
	err = p.withAdmin(ctx, func(q Querier) error {
		_, err := q.Exec(ctx, `UPDATE promo_codes SET label = $2, plan_id = $3, discount_percent = $4, bonus_months = $5, max_uses = $6, active = $7, expires_at = $8, updated_at = $9 WHERE code = $1`,
			target.Code, target.Label, target.PlanTier, target.DiscountPercent, target.BonusCredits, target.MaxUses, target.Active, target.ExpiresAt, target.UpdatedAt)
		return err
	})
	if err != nil {
		return PromoCode{}, err
	}
	return *target, nil
}

// DeletePromo removes a row from `promo_codes`.
func (p *PGStore) DeletePromo(ctx context.Context, code string) error {
	return p.withAdmin(ctx, func(q Querier) error {
		tag, err := q.Exec(ctx, `DELETE FROM promo_codes WHERE code = $1`, strings.ToUpper(strings.TrimSpace(code)))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

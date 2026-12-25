package adminportal

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx cleanly.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists Admin Center HQ state against PostgreSQL `users`, `orgs`,
// `promo_codes`, `capability_flags`, `theme_defaults`, and append-only `admin_audit_logs`.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed Admin HQ Store.
func NewPGStore(db Querier) *PGStore {
	return &PGStore{db: db}
}

// ComputeOverview aggregates executive KPIs from PostgreSQL control-plane tables.
func (p *PGStore) ComputeOverview(ctx context.Context) (OverviewKPIs, error) {
	if p == nil || p.db == nil {
		return OverviewKPIs{}, errors.New("adminportal: pg store db is nil")
	}
	kpi := OverviewKPIs{
		SubscriptionsByTier:  make(map[string]int),
		TicketsByStatus:      make(map[string]int),
		CapabilitiesByStatus: make(map[string]int),
		GeneratedAt:          time.Now().UTC(),
	}
	_ = p.db.QueryRow(ctx, `
		SELECT
			COUNT(*),
			COUNT(*) FILTER (WHERE COALESCE(account_status, 'active') = 'active'),
			COUNT(*) FILTER (WHERE COALESCE(account_status, 'active') = 'suspended'),
			COUNT(*) FILTER (WHERE COALESCE(is_comp, false) = true)
		FROM users
	`).Scan(&kpi.TotalUsers, &kpi.ActiveUsers, &kpi.SuspendedUsers, &kpi.CompedUsers)

	_ = p.db.QueryRow(ctx, `
		SELECT COUNT(*), COUNT(*) FILTER (WHERE COALESCE(is_multiplayer, false) = true)
		FROM orgs
	`).Scan(&kpi.TotalLobbies, &kpi.ActiveMultiplayerLobbies)

	_ = p.db.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE active = true),
			COALESCE(SUM(uses_count), 0)
		FROM promo_codes
	`).Scan(&kpi.ActivePromos, &kpi.TotalPromoRedemptions)

	if rows, err := p.db.Query(ctx, `SELECT status, COUNT(*) FROM capability_flags GROUP BY status`); err == nil && rows != nil {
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
	return kpi, nil
}

// ListUsers queries `users` with lobby counts.
func (p *PGStore) ListUsers(ctx context.Context, query string) ([]AdminUser, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("adminportal: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			u.id::text, u.email, COALESCE(u.display_name, ''), COALESCE(u.platform_role, 'user'),
			COALESCE(u.account_status, 'active'), COALESCE(u.plan_tier, 'free'),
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
		return nil, err
	}
	defer rows.Close()

	var out []AdminUser
	for rows.Next() {
		var u AdminUser
		if err := rows.Scan(
			&u.ID, &u.Email, &u.DisplayName, &u.PlatformRole,
			&u.AccountStatus, &u.PlanTier, &u.PlanOverride, &u.IsComp, &u.CompNote,
			&u.EmailVerified, &u.MFAEnabled, &u.LobbyCount, &u.CreatedAt, &u.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// GetUser fetches a single user from `users`.
func (p *PGStore) GetUser(ctx context.Context, userID string) (AdminUser, bool, error) {
	if p == nil || p.db == nil {
		return AdminUser{}, false, errors.New("adminportal: pg store db is nil")
	}
	var u AdminUser
	err := p.db.QueryRow(ctx, `
		SELECT
			u.id::text, u.email, COALESCE(u.display_name, ''), COALESCE(u.platform_role, 'user'),
			COALESCE(u.account_status, 'active'), COALESCE(u.plan_tier, 'free'),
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
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AdminUser{}, false, nil
		}
		return AdminUser{}, false, err
	}
	return u, true, nil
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
	}
	u.UpdatedAt = time.Now().UTC()

	_, err = p.db.Exec(ctx, `
		UPDATE users
		SET account_status = $2, is_comp = $3, comp_note = $4, plan_override = $5, updated_at = $6
		WHERE id::text = $1
	`, u.ID, u.AccountStatus, u.IsComp, u.CompNote, u.PlanOverride, u.UpdatedAt)
	if err != nil {
		return AdminUser{}, err
	}
	return u, nil
}

// CreateCompUser inserts a complimentary account row into `users`.
func (p *PGStore) CreateCompUser(ctx context.Context, in CompUserInput) (AdminUser, error) {
	if p == nil || p.db == nil {
		return AdminUser{}, errors.New("adminportal: pg store db is nil")
	}
	now := time.Now().UTC()
	id := uuid.NewString()
	tier := strings.ToLower(strings.TrimSpace(in.PlanOverride))
	if tier == "" {
		tier = "pro"
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	_, err := p.db.Exec(ctx, `
		INSERT INTO users (
			id, email, display_name, platform_role, account_status,
			plan_tier, plan_override, is_comp, comp_note, email_verified, created_at, updated_at
		)
		VALUES ($1, $2, $3, 'user', 'active', $4, $4, true, $5, true, $6, $6)
	`, id, email, strings.TrimSpace(in.DisplayName), tier, strings.TrimSpace(in.CompNote), now)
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
	_, err = p.db.Exec(ctx, `DELETE FROM users WHERE id::text = $1 AND COALESCE(platform_role, 'user') <> 'super_admin'`, u.ID)
	return err
}

// CleanupQAUsers deletes non-admin QA test users matching `@qa.zook.local`, `@example.test`, or `+qa@`.
func (p *PGStore) CleanupQAUsers(ctx context.Context) (QACleanupResult, error) {
	if p == nil || p.db == nil {
		return QACleanupResult{}, errors.New("adminportal: pg store db is nil")
	}
	tag, err := p.db.Exec(ctx, `
		DELETE FROM users
		WHERE COALESCE(platform_role, 'user') = 'user'
		  AND (LOWER(email) LIKE '%@qa.zook.local' OR LOWER(email) LIKE '%@example.test' OR LOWER(email) LIKE '%+qa@%')
	`)
	if err != nil {
		return QACleanupResult{}, err
	}
	return QACleanupResult{
		OK:           true,
		DeletedUsers: int(tag.RowsAffected()),
		Message:      "PostgreSQL QA test accounts cleaned.",
		CleanedAt:    time.Now().UTC(),
	}, nil
}

// ListLobbies queries `orgs` joined with owner metadata.
func (p *PGStore) ListLobbies(ctx context.Context, query string) ([]LobbySummary, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("adminportal: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			o.id::text, o.name, COALESCE(o.slug, ''), COALESCE(o.owner_id::text, ''),
			COALESCE(u.email, ''), COALESCE(o.plan_tier, 'free'),
			(SELECT COUNT(*) FROM org_members om WHERE om.org_id = o.id),
			COALESCE(o.max_players, 4), COALESCE(o.is_multiplayer, false),
			COALESCE(o.budget_cap_usd, 5.0)::float8, COALESCE(o.quota_units, 25),
			o.created_at, o.updated_at
		FROM orgs o
		LEFT JOIN users u ON u.id = o.owner_id
		WHERE ($1 = '' OR LOWER(o.name) LIKE '%' || LOWER($1) || '%' OR LOWER(COALESCE(o.slug, '')) LIKE '%' || LOWER($1) || '%')
		ORDER BY o.updated_at DESC
		LIMIT 200
	`, strings.TrimSpace(query))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []LobbySummary
	for rows.Next() {
		var l LobbySummary
		if err := rows.Scan(
			&l.ID, &l.Name, &l.Slug, &l.OwnerID, &l.OwnerEmail, &l.PlanTier,
			&l.MemberCount, &l.MaxPlayers, &l.IsMultiplayer,
			&l.BudgetCapUSD, &l.QuotaUnits, &l.CreatedAt, &l.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// BoostLobbyBudget increments quota units and USD budget cap on `orgs`.
func (p *PGStore) BoostLobbyBudget(ctx context.Context, lobbyID string, addUnits int, addBudgetUSD float64) (LobbySummary, error) {
	if p == nil || p.db == nil {
		return LobbySummary{}, errors.New("adminportal: pg store db is nil")
	}
	var l LobbySummary
	err := p.db.QueryRow(ctx, `
		UPDATE orgs
		SET quota_units = COALESCE(quota_units, 25) + $2,
		    budget_cap_usd = COALESCE(budget_cap_usd, 5.0) + $3,
		    updated_at = $4
		WHERE id::text = $1
		RETURNING id::text, name, COALESCE(slug, ''), COALESCE(plan_tier, 'free'),
		          COALESCE(budget_cap_usd, 0)::float8, COALESCE(quota_units, 0), created_at, updated_at
	`, strings.TrimSpace(lobbyID), addUnits, addBudgetUSD, time.Now().UTC()).Scan(
		&l.ID, &l.Name, &l.Slug, &l.PlanTier, &l.BudgetCapUSD, &l.QuotaUnits, &l.CreatedAt, &l.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return LobbySummary{}, ErrNotFound
		}
		return LobbySummary{}, err
	}
	return l, nil
}

// ListPromos queries `promo_codes`.
func (p *PGStore) ListPromos(ctx context.Context) ([]PromoCode, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("adminportal: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			code, COALESCE(label, ''), COALESCE(plan_tier, 'pro'),
			discount_percent, COALESCE(bonus_credits, 0), max_uses, uses_count,
			active, expires_at, COALESCE(created_by, ''), created_at, updated_at
		FROM promo_codes
		ORDER BY created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []PromoCode
	for rows.Next() {
		var pr PromoCode
		if err := rows.Scan(
			&pr.Code, &pr.Label, &pr.PlanTier,
			&pr.DiscountPercent, &pr.BonusCredits, &pr.MaxUses, &pr.UsesCount,
			&pr.Active, &pr.ExpiresAt, &pr.CreatedBy, &pr.CreatedAt, &pr.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, pr)
	}
	return out, rows.Err()
}

// CreatePromo inserts a row into `promo_codes`.
func (p *PGStore) CreatePromo(ctx context.Context, pr PromoCode) (PromoCode, error) {
	if p == nil || p.db == nil {
		return PromoCode{}, errors.New("adminportal: pg store db is nil")
	}
	_, err := p.db.Exec(ctx, `
		INSERT INTO promo_codes (
			code, label, plan_tier, discount_percent, bonus_credits,
			max_uses, uses_count, active, expires_at, created_by, created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, $10, $10)
	`, pr.Code, pr.Label, pr.PlanTier, pr.DiscountPercent, pr.BonusCredits,
		pr.MaxUses, pr.Active, pr.ExpiresAt, pr.CreatedBy, pr.CreatedAt)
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
	_, err = p.db.Exec(ctx, `
		UPDATE promo_codes
		SET label = $2, plan_tier = $3, discount_percent = $4, bonus_credits = $5,
		    max_uses = $6, active = $7, expires_at = $8, updated_at = $9
		WHERE code = $1
	`, target.Code, target.Label, target.PlanTier, target.DiscountPercent, target.BonusCredits,
		target.MaxUses, target.Active, target.ExpiresAt, target.UpdatedAt)
	if err != nil {
		return PromoCode{}, err
	}
	return *target, nil
}

// DeletePromo removes a row from `promo_codes`.
func (p *PGStore) DeletePromo(ctx context.Context, code string) error {
	tag, err := p.db.Exec(ctx, `DELETE FROM promo_codes WHERE code = $1`, strings.ToUpper(strings.TrimSpace(code)))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

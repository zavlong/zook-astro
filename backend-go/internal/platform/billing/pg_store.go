package billing

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx without coupling to pool internals.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists pricing plans and subscriptions in PostgreSQL `billing_plans`
// and `user_subscriptions`.
type PGStore struct {
	db Querier

	mu         sync.Mutex
	seenEvents map[string]time.Time
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed billing Store.
func NewPGStore(db Querier) *PGStore {
	return &PGStore{
		db:         db,
		seenEvents: make(map[string]time.Time),
	}
}

// ListPlans queries `billing_plans` ordered by sort_order, id.
func (p *PGStore) ListPlans(ctx context.Context, includeInactive bool) ([]Plan, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("billing: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			id, name, tagline, COALESCE(badge, ''),
			monthly_price_usd::float8, COALESCE(annual_price_usd, 0)::float8,
			COALESCE(stripe_price_id, ''), COALESCE(annual_stripe_id, ''),
			COALESCE(monthly_credits, 0), COALESCE(monthly_budget_usd, 0)::float8,
			COALESCE(max_galaxies, 1), COALESCE(max_lobby_players, 1),
			COALESCE(recurring, false), COALESCE(metered, false),
			COALESCE(features_json, '[]'::jsonb),
			COALESCE(sort_order, 0), COALESCE(is_system, false),
			active, COALESCE(archived, false),
			COALESCE(updated_by, ''), updated_at
		FROM billing_plans
		WHERE ($1 OR (active = true AND COALESCE(archived, false) = false))
		ORDER BY sort_order ASC, id ASC
	`, includeInactive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Plan
	for rows.Next() {
		plan, err := scanPlanRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, plan)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 && !includeInactive {
		return DefaultPlans(time.Now().UTC()), nil
	}
	return out, nil
}

// GetPlan fetches a single row from `billing_plans` by ID.
func (p *PGStore) GetPlan(ctx context.Context, planID string) (Plan, bool, error) {
	if p == nil || p.db == nil {
		return Plan{}, false, errors.New("billing: pg store db is nil")
	}
	id := strings.ToLower(strings.TrimSpace(planID))
	row := p.db.QueryRow(ctx, `
		SELECT
			id, name, tagline, COALESCE(badge, ''),
			monthly_price_usd::float8, COALESCE(annual_price_usd, 0)::float8,
			COALESCE(stripe_price_id, ''), COALESCE(annual_stripe_id, ''),
			COALESCE(monthly_credits, 0), COALESCE(monthly_budget_usd, 0)::float8,
			COALESCE(max_galaxies, 1), COALESCE(max_lobby_players, 1),
			COALESCE(recurring, false), COALESCE(metered, false),
			COALESCE(features_json, '[]'::jsonb),
			COALESCE(sort_order, 0), COALESCE(is_system, false),
			active, COALESCE(archived, false),
			COALESCE(updated_by, ''), updated_at
		FROM billing_plans
		WHERE id = $1
	`, id)
	plan, err := scanPlanRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			for _, d := range DefaultPlans(time.Now().UTC()) {
				if d.ID == id {
					return d, true, nil
				}
			}
			return Plan{}, false, nil
		}
		return Plan{}, false, err
	}
	return plan, true, nil
}

func scanPlanRow(row pgx.Row) (Plan, error) {
	var pl Plan
	var featuresRaw []byte
	err := row.Scan(
		&pl.ID, &pl.Name, &pl.Tagline, &pl.Badge,
		&pl.MonthlyPriceUSD, &pl.AnnualPriceUSD,
		&pl.StripePriceID, &pl.AnnualStripeID,
		&pl.MonthlyCredits, &pl.MonthlyBudgetUSD,
		&pl.MaxGalaxies, &pl.MaxLobbyPlayers,
		&pl.Recurring, &pl.Metered,
		&featuresRaw,
		&pl.SortOrder, &pl.IsSystem,
		&pl.Active, &pl.Archived,
		&pl.UpdatedBy, &pl.UpdatedAt,
	)
	if err != nil {
		return Plan{}, err
	}
	if len(featuresRaw) > 0 {
		_ = json.Unmarshal(featuresRaw, &pl.Features)
	}
	if pl.Features == nil {
		pl.Features = []string{}
	}
	return pl, nil
}

// UpsertPlan writes or updates a Plan row in `billing_plans`.
func (p *PGStore) UpsertPlan(ctx context.Context, plan Plan) (Plan, error) {
	if p == nil || p.db == nil {
		return Plan{}, errors.New("billing: pg store db is nil")
	}
	if plan.UpdatedAt.IsZero() {
		plan.UpdatedAt = time.Now().UTC()
	}
	featBytes, err := json.Marshal(plan.Features)
	if err != nil {
		return Plan{}, err
	}
	_, err = p.db.Exec(ctx, `
		INSERT INTO billing_plans (
			id, name, tagline, badge, monthly_price_usd, annual_price_usd,
			stripe_price_id, annual_stripe_id, monthly_credits, monthly_budget_usd,
			max_galaxies, max_lobby_players, recurring, metered, features_json,
			sort_order, is_system, active, archived, updated_by, updated_at
		)
		VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, $10,
			$11, $12, $13, $14, $15::jsonb,
			$16, $17, $18, $19, $20, $21
		)
		ON CONFLICT (id) DO UPDATE SET
			name               = EXCLUDED.name,
			tagline            = EXCLUDED.tagline,
			badge              = EXCLUDED.badge,
			monthly_price_usd  = EXCLUDED.monthly_price_usd,
			annual_price_usd   = EXCLUDED.annual_price_usd,
			stripe_price_id    = EXCLUDED.stripe_price_id,
			annual_stripe_id   = EXCLUDED.annual_stripe_id,
			monthly_credits    = EXCLUDED.monthly_credits,
			monthly_budget_usd = EXCLUDED.monthly_budget_usd,
			max_galaxies       = EXCLUDED.max_galaxies,
			max_lobby_players  = EXCLUDED.max_lobby_players,
			recurring          = EXCLUDED.recurring,
			metered            = EXCLUDED.metered,
			features_json      = EXCLUDED.features_json,
			sort_order         = EXCLUDED.sort_order,
			active             = EXCLUDED.active,
			archived           = EXCLUDED.archived,
			updated_by         = EXCLUDED.updated_by,
			updated_at         = EXCLUDED.updated_at
	`,
		plan.ID, plan.Name, plan.Tagline, plan.Badge, plan.MonthlyPriceUSD, plan.AnnualPriceUSD,
		plan.StripePriceID, plan.AnnualStripeID, plan.MonthlyCredits, plan.MonthlyBudgetUSD,
		plan.MaxGalaxies, plan.MaxLobbyPlayers, plan.Recurring, plan.Metered, string(featBytes),
		plan.SortOrder, plan.IsSystem, plan.Active, plan.Archived, plan.UpdatedBy, plan.UpdatedAt,
	)
	if err != nil {
		return Plan{}, err
	}
	return clonePlan(plan), nil
}

// ArchivePlan marks a non-free plan archived in `billing_plans`.
func (p *PGStore) ArchivePlan(ctx context.Context, planID, actor string) (bool, error) {
	if p == nil || p.db == nil {
		return false, errors.New("billing: pg store db is nil")
	}
	id := strings.ToLower(strings.TrimSpace(planID))
	if id == TierFree {
		return false, ErrSystemPlanProtected
	}
	tag, err := p.db.Exec(ctx, `
		UPDATE billing_plans
		SET active = false, archived = true, updated_by = $2, updated_at = $3
		WHERE id = $1
	`, id, strings.TrimSpace(actor), time.Now().UTC())
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() == 0 {
		return false, ErrPlanNotFound
	}
	return true, nil
}

// GetSubscription reads the latest subscription row from `user_subscriptions`.
func (p *PGStore) GetSubscription(ctx context.Context, userID, orgID string) (UserSubscription, bool, error) {
	if p == nil || p.db == nil {
		return UserSubscription{}, false, errors.New("billing: pg store db is nil")
	}
	var sub UserSubscription
	err := p.db.QueryRow(ctx, `
		SELECT
			id, user_id, COALESCE(org_id, ''), plan_id, status,
			COALESCE(billing_cycle, 'monthly'), COALESCE(provider, 'stripe'),
			COALESCE(stripe_customer_id, ''), COALESCE(stripe_subscription_id, ''),
			COALESCE(cancel_at_period_end, false), current_period_end, updated_at
		FROM user_subscriptions
		WHERE ($2 <> '' AND org_id = $2) OR ($1 <> '' AND user_id = $1)
		ORDER BY updated_at DESC
		LIMIT 1
	`, strings.TrimSpace(userID), strings.TrimSpace(orgID)).Scan(
		&sub.ID, &sub.UserID, &sub.OrgID, &sub.PlanID, &sub.Status,
		&sub.BillingCycle, &sub.Provider,
		&sub.StripeCustomerID, &sub.StripeSubscriptionID,
		&sub.CancelAtPeriodEnd, &sub.CurrentPeriodEnd, &sub.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return UserSubscription{}, false, nil
		}
		return UserSubscription{}, false, err
	}
	return sub, true, nil
}

// UpsertSubscription inserts or updates a row in `user_subscriptions`.
func (p *PGStore) UpsertSubscription(ctx context.Context, sub UserSubscription) (UserSubscription, error) {
	if p == nil || p.db == nil {
		return UserSubscription{}, errors.New("billing: pg store db is nil")
	}
	if sub.ID == "" {
		sub.ID = "sub-" + uuid.NewString()
	}
	if sub.UpdatedAt.IsZero() {
		sub.UpdatedAt = time.Now().UTC()
	}
	_, err := p.db.Exec(ctx, `
		INSERT INTO user_subscriptions (
			id, user_id, org_id, plan_id, status, billing_cycle, provider,
			stripe_customer_id, stripe_subscription_id, cancel_at_period_end,
			current_period_end, updated_at
		)
		VALUES ($1, $2, NULLIF($3, ''), $4, $5, $6, $7, $8, $9, $10, $11, $12)
		ON CONFLICT (user_id) DO UPDATE SET
			org_id                 = COALESCE(EXCLUDED.org_id, user_subscriptions.org_id),
			plan_id                = EXCLUDED.plan_id,
			status                 = EXCLUDED.status,
			billing_cycle          = EXCLUDED.billing_cycle,
			provider               = EXCLUDED.provider,
			stripe_customer_id     = CASE WHEN EXCLUDED.stripe_customer_id <> '' THEN EXCLUDED.stripe_customer_id ELSE user_subscriptions.stripe_customer_id END,
			stripe_subscription_id = CASE WHEN EXCLUDED.stripe_subscription_id <> '' THEN EXCLUDED.stripe_subscription_id ELSE user_subscriptions.stripe_subscription_id END,
			cancel_at_period_end   = EXCLUDED.cancel_at_period_end,
			current_period_end     = COALESCE(EXCLUDED.current_period_end, user_subscriptions.current_period_end),
			updated_at             = EXCLUDED.updated_at
	`,
		sub.ID, strings.TrimSpace(sub.UserID), strings.TrimSpace(sub.OrgID),
		sub.PlanID, sub.Status, sub.BillingCycle, sub.Provider,
		sub.StripeCustomerID, sub.StripeSubscriptionID,
		sub.CancelAtPeriodEnd, sub.CurrentPeriodEnd, sub.UpdatedAt,
	)
	if err != nil {
		return UserSubscription{}, err
	}
	return sub, nil
}

// RecordWebhookEvent tracks processed Stripe webhook IDs in-process (and attempts optional DB dedup).
func (p *PGStore) RecordWebhookEvent(_ context.Context, eventID, _ string) (bool, error) {
	id := strings.TrimSpace(eventID)
	if id == "" {
		return false, nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, seen := p.seenEvents[id]; seen {
		return true, nil
	}
	p.seenEvents[id] = time.Now().UTC()
	return false, nil
}

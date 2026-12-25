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
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx without coupling to pool internals.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists pricing plans and subscriptions in PostgreSQL `billing_plans`
// and `user_subscriptions` under transaction-local FORCE RLS context.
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

func (p *PGStore) withScoped(ctx context.Context, gucs map[string]string, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("billing: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithScopedGUCs(ctx, pool, gucs, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

func (p *PGStore) withTenant(ctx context.Context, userID, orgID string, isAdmin bool, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("billing: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithTenantContext(ctx, pool, userID, orgID, isAdmin, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

type planLimitsMeta struct {
	AnnualStripeID   string   `json:"annual_stripe_id,omitempty"`
	MonthlyCredits   *int     `json:"monthly_credits,omitempty"`
	MonthlyBudgetUSD *float64 `json:"monthly_budget_usd,omitempty"`
	MaxGalaxies      *int     `json:"max_galaxies,omitempty"`
	MaxLobbyPlayers  *int     `json:"max_lobby_players,omitempty"`
	Recurring        *bool    `json:"recurring,omitempty"`
	Metered          *bool    `json:"metered,omitempty"`
	IsSystem         *bool    `json:"is_system,omitempty"`
}

func defaultPlanByID(id string) (Plan, bool) {
	for _, d := range DefaultPlans(time.Now().UTC()) {
		if d.ID == id {
			return d, true
		}
	}
	return Plan{}, false
}

// ListPlans queries `billing_plans` ordered by sort_order, id.
func (p *PGStore) ListPlans(ctx context.Context, includeInactive bool) ([]Plan, error) {
	gucs := map[string]string{"app.public_catalog_read": "true"}
	if includeInactive {
		gucs["app.is_admin"] = "true"
	}
	var out []Plan
	err := p.withScoped(ctx, gucs, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT
				id, name, tagline, COALESCE(badge, ''),
				monthly_price_usd::float8, COALESCE(annual_price_usd, 0)::float8,
				COALESCE(stripe_price_id, ''),
				COALESCE(features_json, '[]'::jsonb),
				COALESCE(limits_json, '{}'::jsonb),
				COALESCE(sort_order, 0),
				active, COALESCE(archived, false),
				COALESCE(updated_by, ''), updated_at
			FROM billing_plans
			WHERE ($1 OR (active = true AND COALESCE(archived, false) = false))
			ORDER BY sort_order ASC, id ASC
		`, includeInactive)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			plan, err := scanPlanRow(rows)
			if err != nil {
				return err
			}
			out = append(out, plan)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	if len(out) == 0 && !includeInactive {
		return DefaultPlans(time.Now().UTC()), nil
	}
	return out, nil
}

// GetPlan fetches a single row from `billing_plans` by ID.
func (p *PGStore) GetPlan(ctx context.Context, planID string) (Plan, bool, error) {
	id := strings.ToLower(strings.TrimSpace(planID))
	var out Plan
	var found bool
	err := p.withScoped(ctx, map[string]string{"app.public_catalog_read": "true"}, func(q Querier) error {
		row := q.QueryRow(ctx, `
			SELECT
				id, name, tagline, COALESCE(badge, ''),
				monthly_price_usd::float8, COALESCE(annual_price_usd, 0)::float8,
				COALESCE(stripe_price_id, ''),
				COALESCE(features_json, '[]'::jsonb),
				COALESCE(limits_json, '{}'::jsonb),
				COALESCE(sort_order, 0),
				active, COALESCE(archived, false),
				COALESCE(updated_by, ''), updated_at
			FROM billing_plans
			WHERE id = $1
		`, id)
		plan, err := scanPlanRow(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = plan
		found = true
		return nil
	})
	if err != nil {
		return Plan{}, false, err
	}
	if !found {
		if d, ok := defaultPlanByID(id); ok {
			return d, true, nil
		}
		return Plan{}, false, nil
	}
	return out, true, nil
}

func scanPlanRow(row pgx.Row) (Plan, error) {
	var pl Plan
	var featuresRaw, limitsRaw []byte
	err := row.Scan(
		&pl.ID, &pl.Name, &pl.Tagline, &pl.Badge,
		&pl.MonthlyPriceUSD, &pl.AnnualPriceUSD,
		&pl.StripePriceID,
		&featuresRaw,
		&limitsRaw,
		&pl.SortOrder,
		&pl.Active, &pl.Archived,
		&pl.UpdatedBy, &pl.UpdatedAt,
	)
	if err != nil {
		return Plan{}, err
	}
	if def, ok := defaultPlanByID(pl.ID); ok {
		pl.AnnualStripeID = def.AnnualStripeID
		pl.MonthlyCredits = def.MonthlyCredits
		pl.MonthlyBudgetUSD = def.MonthlyBudgetUSD
		pl.MaxGalaxies = def.MaxGalaxies
		pl.MaxLobbyPlayers = def.MaxLobbyPlayers
		pl.Recurring = def.Recurring
		pl.Metered = def.Metered
		pl.IsSystem = def.IsSystem
	} else {
		pl.MaxGalaxies = 1
		pl.MaxLobbyPlayers = 1
		pl.Recurring = pl.MonthlyPriceUSD > 0
	}
	if len(featuresRaw) > 0 {
		_ = json.Unmarshal(featuresRaw, &pl.Features)
	}
	if pl.Features == nil {
		pl.Features = []string{}
	}
	if len(limitsRaw) > 0 {
		var meta planLimitsMeta
		if json.Unmarshal(limitsRaw, &meta) == nil {
			if meta.AnnualStripeID != "" {
				pl.AnnualStripeID = meta.AnnualStripeID
			}
			if meta.MonthlyCredits != nil {
				pl.MonthlyCredits = *meta.MonthlyCredits
			}
			if meta.MonthlyBudgetUSD != nil {
				pl.MonthlyBudgetUSD = *meta.MonthlyBudgetUSD
			}
			if meta.MaxGalaxies != nil {
				pl.MaxGalaxies = *meta.MaxGalaxies
			}
			if meta.MaxLobbyPlayers != nil {
				pl.MaxLobbyPlayers = *meta.MaxLobbyPlayers
			}
			if meta.Recurring != nil {
				pl.Recurring = *meta.Recurring
			}
			if meta.Metered != nil {
				pl.Metered = *meta.Metered
			}
			if meta.IsSystem != nil {
				pl.IsSystem = *meta.IsSystem
			}
		}
	}
	return pl, nil
}

// UpsertPlan writes or updates a Plan row in `billing_plans`.
func (p *PGStore) UpsertPlan(ctx context.Context, plan Plan) (Plan, error) {
	if plan.UpdatedAt.IsZero() {
		plan.UpdatedAt = time.Now().UTC()
	}
	featBytes, err := json.Marshal(plan.Features)
	if err != nil {
		return Plan{}, err
	}
	limitsBytes, err := json.Marshal(map[string]any{
		"annual_stripe_id":   plan.AnnualStripeID,
		"monthly_credits":    plan.MonthlyCredits,
		"monthly_budget_usd": plan.MonthlyBudgetUSD,
		"max_galaxies":       plan.MaxGalaxies,
		"max_lobby_players":  plan.MaxLobbyPlayers,
		"recurring":          plan.Recurring,
		"metered":            plan.Metered,
		"is_system":          plan.IsSystem,
	})
	if err != nil {
		return Plan{}, err
	}
	err = p.withTenant(ctx, "", "", true, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO billing_plans (
				id, name, tagline, badge, monthly_price_usd, annual_price_usd,
				stripe_price_id, features_json, limits_json,
				sort_order, active, archived, updated_by, updated_at
			)
			VALUES (
				$1, $2, $3, $4, $5, $6,
				$7, $8::jsonb, $9::jsonb,
				$10, $11, $12, $13, $14
			)
			ON CONFLICT (id) DO UPDATE SET
				name              = EXCLUDED.name,
				tagline           = EXCLUDED.tagline,
				badge             = EXCLUDED.badge,
				monthly_price_usd = EXCLUDED.monthly_price_usd,
				annual_price_usd  = EXCLUDED.annual_price_usd,
				stripe_price_id   = EXCLUDED.stripe_price_id,
				features_json     = EXCLUDED.features_json,
				limits_json       = EXCLUDED.limits_json,
				sort_order        = EXCLUDED.sort_order,
				active            = EXCLUDED.active,
				archived          = EXCLUDED.archived,
				updated_by        = EXCLUDED.updated_by,
				updated_at        = EXCLUDED.updated_at
		`,
			plan.ID, plan.Name, plan.Tagline, plan.Badge, plan.MonthlyPriceUSD, plan.AnnualPriceUSD,
			plan.StripePriceID, string(featBytes), string(limitsBytes),
			plan.SortOrder, plan.Active, plan.Archived, plan.UpdatedBy, plan.UpdatedAt,
		)
		return err
	})
	if err != nil {
		return Plan{}, err
	}
	return clonePlan(plan), nil
}

// ArchivePlan marks a non-free plan archived in `billing_plans`.
func (p *PGStore) ArchivePlan(ctx context.Context, planID, actor string) (bool, error) {
	id := strings.ToLower(strings.TrimSpace(planID))
	if id == TierFree {
		return false, ErrSystemPlanProtected
	}
	err := p.withTenant(ctx, "", "", true, func(q Querier) error {
		tag, err := q.Exec(ctx, `
			UPDATE billing_plans
			SET active = false, archived = true, updated_by = $2, updated_at = $3
			WHERE id = $1
		`, id, strings.TrimSpace(actor), time.Now().UTC())
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrPlanNotFound
		}
		return nil
	})
	if err != nil {
		return false, err
	}
	return true, nil
}

// GetSubscription reads the latest subscription row from `user_subscriptions`.
func (p *PGStore) GetSubscription(ctx context.Context, userID, orgID string) (UserSubscription, bool, error) {
	uid := strings.TrimSpace(userID)
	oid := strings.TrimSpace(orgID)
	var sub UserSubscription
	var found bool
	err := p.withTenant(ctx, uid, oid, uid == "" && oid == "", func(q Querier) error {
		err := q.QueryRow(ctx, `
			SELECT
				id::text, user_id::text, COALESCE(org_id::text, ''), plan_id, status,
				COALESCE(stripe_customer_id, ''), COALESCE(stripe_subscription_id, ''),
				COALESCE(cancel_at_period_end, false), current_period_end, updated_at
			FROM user_subscriptions
			WHERE ($2 <> '' AND org_id::text = $2) OR ($1 <> '' AND user_id::text = $1)
			ORDER BY updated_at DESC
			LIMIT 1
		`, uid, oid).Scan(
			&sub.ID, &sub.UserID, &sub.OrgID, &sub.PlanID, &sub.Status,
			&sub.StripeCustomerID, &sub.StripeSubscriptionID,
			&sub.CancelAtPeriodEnd, &sub.CurrentPeriodEnd, &sub.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		sub.BillingCycle = CycleMonthly
		if sub.StripeSubscriptionID != "" {
			sub.Provider = "stripe"
		} else {
			sub.Provider = "sandbox"
		}
		found = true
		return nil
	})
	return sub, found, err
}

// UpsertSubscription inserts or updates a row in `user_subscriptions`.
func (p *PGStore) UpsertSubscription(ctx context.Context, sub UserSubscription) (UserSubscription, error) {
	if _, err := uuid.Parse(sub.ID); err != nil {
		sub.ID = uuid.NewString()
	}
	if sub.UpdatedAt.IsZero() {
		sub.UpdatedAt = time.Now().UTC()
	}
	uid := strings.TrimSpace(sub.UserID)
	oid := strings.TrimSpace(sub.OrgID)
	err := p.withTenant(ctx, uid, oid, uid == "", func(q Querier) error {
		tag, err := q.Exec(ctx, `
			UPDATE user_subscriptions SET
				org_id                 = COALESCE(NULLIF($2, '')::uuid, org_id),
				plan_id                = $3,
				status                 = $4,
				stripe_customer_id     = CASE WHEN $5 <> '' THEN $5 ELSE stripe_customer_id END,
				stripe_subscription_id = CASE WHEN $6 <> '' THEN $6 ELSE stripe_subscription_id END,
				cancel_at_period_end   = $7,
				current_period_end     = COALESCE($8, current_period_end),
				updated_at             = $9
			WHERE user_id = $1::uuid
		`, uid, oid, sub.PlanID, sub.Status, sub.StripeCustomerID, sub.StripeSubscriptionID,
			sub.CancelAtPeriodEnd, sub.CurrentPeriodEnd, sub.UpdatedAt)
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 {
			return nil
		}
		_, err = q.Exec(ctx, `
			INSERT INTO user_subscriptions (
				id, user_id, org_id, plan_id, status,
				stripe_customer_id, stripe_subscription_id, cancel_at_period_end,
				current_period_end, updated_at
			)
			VALUES ($1::uuid, $2::uuid, NULLIF($3, '')::uuid, $4, $5, $6, $7, $8, $9, $10)
		`,
			sub.ID, uid, oid, sub.PlanID, sub.Status,
			sub.StripeCustomerID, sub.StripeSubscriptionID,
			sub.CancelAtPeriodEnd, sub.CurrentPeriodEnd, sub.UpdatedAt,
		)
		return err
	})
	if err != nil {
		return UserSubscription{}, err
	}
	return sub, nil
}

// RecordWebhookEvent tracks processed Stripe webhook IDs in-process.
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

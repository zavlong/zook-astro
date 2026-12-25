package billing

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Authoritative Zook Astro plan tier identifiers.
const (
	TierFree            = "free"
	TierPro             = "pro"
	TierMultiplayerHost = "multiplayer_host"
	TierPAYG            = "payg"
)

// Billing cycle constants.
const (
	CycleMonthly = "monthly"
	CycleAnnual  = "annual"
	CycleOneTime = "one_time"
)

// Subscription lifecycle statuses.
const (
	SubStatusActive   = "active"
	SubStatusPastDue  = "past_due"
	SubStatusCanceled = "canceled"
	SubStatusTrialing = "trialing"
)

var (
	// ErrInvalidInput indicates invalid plan, checkout, or webhook input.
	ErrInvalidInput = errors.New("billing: invalid input")
	// ErrPlanNotFound indicates a requested plan ID does not exist.
	ErrPlanNotFound = errors.New("billing: plan not found")
	// ErrSystemPlanProtected indicates an attempt to delete the core free fallback plan.
	ErrSystemPlanProtected = errors.New("billing: core system plan cannot be deleted")
	// ErrStripeNotConfigured indicates live Stripe credentials are unconfigured in production.
	ErrStripeNotConfigured = errors.New("billing: Stripe secret key is not configured")
	// ErrWebhookSecretMissing indicates STRIPE_WEBHOOK_SECRET is not configured.
	ErrWebhookSecretMissing = errors.New("billing: STRIPE_WEBHOOK_SECRET is not configured")
	// ErrInvalidWebhookSignature indicates HMAC-SHA256 verification or replay skew failed.
	ErrInvalidWebhookSignature = errors.New("billing: invalid Stripe webhook signature")
	// ErrUnauthorized indicates an unauthenticated caller on protected billing routes.
	ErrUnauthorized = errors.New("billing: authentication required")
)

var slugPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,39}$`)

// Plan aliases contracts.CatalogPlan so billing.Service implements contracts.BillingCatalogAdmin seamlessly.
type Plan = contracts.CatalogPlan

// UserSubscription models a row in `user_subscriptions`.
type UserSubscription struct {
	ID                   string     `json:"id"`
	UserID               string     `json:"userId"`
	OrgID                string     `json:"orgId,omitempty"`
	PlanID               string     `json:"planId"`
	Status               string     `json:"status"`
	BillingCycle         string     `json:"billingCycle"`
	Provider             string     `json:"provider"` // stripe | sandbox | comp
	StripeCustomerID     string     `json:"stripeCustomerId,omitempty"`
	StripeSubscriptionID string     `json:"stripeSubscriptionId,omitempty"`
	CancelAtPeriodEnd    bool       `json:"cancelAtPeriodEnd"`
	CurrentPeriodEnd     *time.Time `json:"currentPeriodEnd,omitempty"`
	UpdatedAt            time.Time  `json:"updatedAt"`
}

// CheckoutInput defines parameters for creating a Stripe or sandbox checkout session.
type CheckoutInput struct {
	UserID       string  `json:"userId"`
	UserEmail    string  `json:"userEmail,omitempty"`
	OrgID        string  `json:"orgId,omitempty"`
	PlanID       string  `json:"planId"`
	BillingCycle string  `json:"billingCycle,omitempty"` // monthly | annual | one_time
	TopUpUSD     float64 `json:"topUpUsd,omitempty"`     // optional PAYG top-up amount
	SuccessURL   string  `json:"successUrl,omitempty"`
	CancelURL    string  `json:"cancelUrl,omitempty"`
}

// CheckoutSession is returned by CreateCheckoutSession.
type CheckoutSession struct {
	SessionID   string `json:"sessionId"`
	CheckoutURL string `json:"checkoutUrl"`
	Mode        string `json:"mode"`     // subscription | payment
	Provider    string `json:"provider"` // stripe | sandbox
	Sandbox     bool   `json:"sandbox"`
	PlanID      string `json:"planId"`
}

// WebhookOutcome describes the processed outcome of a verified Stripe webhook event.
type WebhookOutcome struct {
	EventID        string `json:"eventId"`
	EventType      string `json:"eventType"`
	UserID         string `json:"userId,omitempty"`
	OrgID          string `json:"orgId,omitempty"`
	PlanID         string `json:"planId,omitempty"`
	Status         string `json:"status,omitempty"`
	CreditsGranted int    `json:"creditsGranted"`
	Duplicate      bool   `json:"duplicate"`
}

// DefaultPlans returns Zook Astro's 4 authoritative pricing plans (`free`, `pro`, `multiplayer_host`, `payg`).
func DefaultPlans(now time.Time) []Plan {
	ts := now.UTC()
	return []Plan{
		{
			ID:               TierFree,
			Name:             "Explorer Free",
			Tagline:          "Deterministic procedural galaxies, stars, surfaces & SpaceEngine/Stellaris exports.",
			MonthlyPriceUSD:  0,
			AnnualPriceUSD:   0,
			MonthlyCredits:   25,
			MonthlyBudgetUSD: 0.50,
			MaxGalaxies:      3,
			MaxLobbyPlayers:  1,
			Recurring:        false,
			Metered:          false,
			Features: []string{
				"Deterministic spiral, barred-spiral & compact 4X galaxy generation",
				"Unary, binary, triple & quadruple astrophysical star systems",
				"Radiative-convective planetary surfaces & xenobiology explorer",
				"SpaceEngine .sc and Stellaris script exports (up to 3 saved galaxies)",
			},
			SortOrder: 10,
			IsSystem:  true,
			Active:    true,
			UpdatedBy: "system",
			UpdatedAt: ts,
		},
		{
			ID:               TierPro,
			Name:             "Astrophysicist Pro",
			Tagline:          "Cloud galaxy archives, high-res AI planet/xenoflora renders & co-op exploration.",
			Badge:            "Most Popular",
			MonthlyPriceUSD:  14.00,
			AnnualPriceUSD:   140.00,
			MonthlyCredits:   300,
			MonthlyBudgetUSD: 8.00,
			MaxGalaxies:      100,
			MaxLobbyPlayers:  4,
			Recurring:        true,
			Metered:          false,
			Features: []string{
				"Up to 100 cloud-synced galaxies, sectors & custom civilizations",
				"300 monthly AI lore & FLUX planet/flora media generation credits",
				"4-seat co-op workspace & signed read-only spectator shares",
				"Priority simulation & batch sector export pipelines",
			},
			SortOrder: 20,
			IsSystem:  true,
			Active:    true,
			UpdatedBy: "system",
			UpdatedAt: ts,
		},
		{
			ID:               TierMultiplayerHost,
			Name:             "4X Multiplayer Host",
			Tagline:          "Authoritative server turn engine & realtime WebSocket lobbies for up to 16 empires.",
			Badge:            "Multiplayer",
			MonthlyPriceUSD:  29.00,
			AnnualPriceUSD:   290.00,
			MonthlyCredits:   800,
			MonthlyBudgetUSD: 20.00,
			MaxGalaxies:      250,
			MaxLobbyPlayers:  16,
			Recurring:        true,
			Metered:          false,
			Features: []string{
				"Host up to 16 concurrent players + spectators in 4X galaxy lobbies",
				"Server-authoritative empire turns, fleets, diplomacy & alliance chat",
				"800 monthly AI credits & $20/mo AI media generation budget",
				"Lobby officer RBAC, turn snapshots & persistent campaign history",
			},
			SortOrder: 30,
			IsSystem:  true,
			Active:    true,
			UpdatedBy: "system",
			UpdatedAt: ts,
		},
		{
			ID:               TierPAYG,
			Name:             "Pay-As-You-Go",
			Tagline:          "$0 monthly base fee with on-demand credit packs for burst AI renders & simulations.",
			Badge:            "Flexible",
			MonthlyPriceUSD:  0,
			AnnualPriceUSD:   0,
			MonthlyCredits:   50,
			MonthlyBudgetUSD: 15.00,
			MaxGalaxies:      25,
			MaxLobbyPlayers:  4,
			Recurring:        false,
			Metered:          true,
			Features: []string{
				"Zero recurring subscription fee — pay only for top-up credit packs",
				"Non-expiring AI planet, nebula & xenobiology media credits",
				"Up to 25 saved cloud galaxies & 4-player co-op lobbies",
			},
			SortOrder: 40,
			IsSystem:  true,
			Active:    true,
			UpdatedBy: "system",
			UpdatedAt: ts,
		},
	}
}

// NormalizeAndValidatePlan validates and canonicalizes a Plan before persistence.
func NormalizeAndValidatePlan(in Plan) (Plan, error) {
	id := strings.ToLower(strings.TrimSpace(in.ID))
	if !slugPattern.MatchString(id) {
		return Plan{}, fmt.Errorf("%w: plan id %q must be 2-40 lowercase alphanumeric/_/- chars", ErrInvalidInput, in.ID)
	}
	in.ID = id
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Plan{}, fmt.Errorf("%w: plan name is required", ErrInvalidInput)
	}
	if in.MonthlyPriceUSD < 0 || in.AnnualPriceUSD < 0 || in.MonthlyCredits < 0 || in.MonthlyBudgetUSD < 0 {
		return Plan{}, fmt.Errorf("%w: plan prices, credits, and budget must be non-negative", ErrInvalidInput)
	}
	if in.MaxGalaxies < 1 {
		in.MaxGalaxies = 1
	}
	if in.MaxLobbyPlayers < 1 {
		in.MaxLobbyPlayers = 1
	}
	if in.SortOrder == 0 {
		in.SortOrder = 100
	}
	if in.Recurring && in.AnnualPriceUSD == 0 && in.MonthlyPriceUSD > 0 {
		in.AnnualPriceUSD = in.MonthlyPriceUSD * 10
	}
	in.Tagline = strings.TrimSpace(in.Tagline)
	in.Badge = strings.TrimSpace(in.Badge)
	in.StripePriceID = strings.TrimSpace(in.StripePriceID)
	in.AnnualStripeID = strings.TrimSpace(in.AnnualStripeID)

	cleaned := make([]string, 0, len(in.Features))
	for _, f := range in.Features {
		if t := strings.TrimSpace(f); t != "" {
			cleaned = append(cleaned, t)
		}
	}
	in.Features = cleaned
	return in, nil
}

// NormalizeCycle canonicalizes billing cycle strings.
func NormalizeCycle(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case CycleAnnual, "yearly", "year":
		return CycleAnnual
	case CycleOneTime:
		return CycleOneTime
	default:
		return CycleMonthly
	}
}

func clonePlan(p Plan) Plan {
	cp := p
	if p.Features != nil {
		cp.Features = append([]string(nil), p.Features...)
	} else {
		cp.Features = []string{}
	}
	return cp
}

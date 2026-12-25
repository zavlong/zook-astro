package billing

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain event published when a user/org subscription changes.
const EventSubscriptionUpdated = "billing.subscription.updated"

// Config configures the billing Service.
type Config struct {
	AppEnv              string
	SandboxMode         bool
	StripeSecretKey     string
	StripeWebhookSecret string
	StripeAPIBaseURL    string
	HTTPClient          *http.Client
	Secrets             contracts.SecretProvider
	Quota               contracts.QuotaGuard
	Publisher           contracts.EventPublisher
	NowFn               func() time.Time
	MaxWebhookSkewSec   int64
}

// Service manages Zook Astro's pricing catalog, stdlib Stripe Checkout sessions,
// sandbox fallback mode, and HMAC-SHA256 verified Stripe webhooks.
type Service struct {
	store Store
	cfg   Config
}

var (
	_ contracts.CatalogProvider     = (*Service)(nil)
	_ contracts.BillingCatalogAdmin = (*Service)(nil)
)

// NewService constructs a billing Service.
func NewService(store Store, cfg Config) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	if strings.TrimSpace(cfg.StripeAPIBaseURL) == "" {
		cfg.StripeAPIBaseURL = defaultStripeAPIBase
	}
	if cfg.HTTPClient == nil {
		cfg.HTTPClient = &http.Client{Timeout: 12 * time.Second}
	}
	if cfg.NowFn == nil {
		cfg.NowFn = func() time.Time { return time.Now().UTC() }
	}
	if cfg.MaxWebhookSkewSec <= 0 {
		cfg.MaxWebhookSkewSec = defaultMaxWebhookSkewSec
	}
	return &Service{
		store: store,
		cfg:   cfg,
	}
}

func (s *Service) stripeSecretKey(ctx context.Context) string {
	if s.cfg.Secrets != nil {
		if v := strings.TrimSpace(s.cfg.Secrets.GetSecret(ctx, "STRIPE_SECRET_KEY")); v != "" {
			return v
		}
	}
	return strings.TrimSpace(s.cfg.StripeSecretKey)
}

func (s *Service) stripeWebhookSecret(ctx context.Context) string {
	if s.cfg.Secrets != nil {
		if v := strings.TrimSpace(s.cfg.Secrets.GetSecret(ctx, "STRIPE_WEBHOOK_SECRET")); v != "" {
			return v
		}
	}
	return strings.TrimSpace(s.cfg.StripeWebhookSecret)
}

func (s *Service) isProduction() bool {
	switch strings.ToLower(strings.TrimSpace(s.cfg.AppEnv)) {
	case "prod", "production":
		return true
	default:
		return false
	}
}

// ListActivePlans returns active, non-archived pricing plans for `GET /api/billing/catalog`.
func (s *Service) ListActivePlans(ctx context.Context) ([]Plan, error) {
	return s.store.ListPlans(ctx, false)
}

// ListAllPlans returns all plans including archived/inactive ones for Admin Center HQ.
func (s *Service) ListAllPlans(ctx context.Context) ([]Plan, error) {
	return s.store.ListPlans(ctx, true)
}

// GetPlan looks up a pricing plan by ID.
func (s *Service) GetPlan(ctx context.Context, planID string) (Plan, bool, error) {
	return s.store.GetPlan(ctx, planID)
}

// UpsertPlan validates and persists an admin-created or updated pricing plan.
func (s *Service) UpsertPlan(ctx context.Context, in Plan, actor string) (Plan, error) {
	clean, err := NormalizeAndValidatePlan(in)
	if err != nil {
		return Plan{}, err
	}
	clean.UpdatedBy = strings.TrimSpace(actor)
	if clean.UpdatedBy == "" {
		clean.UpdatedBy = "super_admin"
	}
	clean.UpdatedAt = s.cfg.NowFn()
	return s.store.UpsertPlan(ctx, clean)
}

// DeleteOrArchivePlan archives a non-system plan (`free` is protected).
func (s *Service) DeleteOrArchivePlan(ctx context.Context, planID, actor string) (bool, error) {
	return s.store.ArchivePlan(ctx, planID, actor)
}

// GetSubscription returns the caller's active subscription or a default `free` record.
func (s *Service) GetSubscription(ctx context.Context, userID, orgID string) (UserSubscription, error) {
	sub, ok, err := s.store.GetSubscription(ctx, userID, orgID)
	if err != nil {
		return UserSubscription{}, err
	}
	if ok {
		return sub, nil
	}
	return UserSubscription{
		UserID:       strings.TrimSpace(userID),
		OrgID:        strings.TrimSpace(orgID),
		PlanID:       TierFree,
		Status:       SubStatusActive,
		BillingCycle: CycleMonthly,
		Provider:     "none",
		UpdatedAt:    s.cfg.NowFn(),
	}, nil
}

// CreateCheckoutSession starts a stdlib Stripe Checkout session (`pro`, `multiplayer_host`, `payg`),
// or falls back cleanly to a sandbox checkout session when SandboxMode is enabled in non-prod.
func (s *Service) CreateCheckoutSession(ctx context.Context, in CheckoutInput) (CheckoutSession, error) {
	if strings.TrimSpace(in.UserID) == "" {
		return CheckoutSession{}, fmt.Errorf("%w: userId is required", ErrInvalidInput)
	}
	planID := strings.ToLower(strings.TrimSpace(in.PlanID))
	if planID == "" || planID == TierFree {
		return CheckoutSession{}, fmt.Errorf("%w: checkout requires a paid or metered plan (pro, multiplayer_host, payg)", ErrInvalidInput)
	}
	plan, ok, err := s.store.GetPlan(ctx, planID)
	if err != nil {
		return CheckoutSession{}, err
	}
	if !ok || !plan.Active || plan.Archived {
		return CheckoutSession{}, ErrPlanNotFound
	}

	secretKey := s.stripeSecretKey(ctx)
	if secretKey == "" {
		if s.cfg.SandboxMode && !s.isProduction() {
			return s.createSandboxCheckout(ctx, plan, in)
		}
		return CheckoutSession{}, ErrStripeNotConfigured
	}
	return createStdlibStripeCheckout(ctx, s.cfg.HTTPClient, s.cfg.StripeAPIBaseURL, secretKey, plan, in)
}

func (s *Service) createSandboxCheckout(ctx context.Context, plan Plan, in CheckoutInput) (CheckoutSession, error) {
	sessID := "cs_sandbox_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:20]
	mode := "subscription"
	cycle := NormalizeCycle(in.BillingCycle)
	if !plan.Recurring || plan.Metered {
		mode = "payment"
		cycle = CycleOneTime
	}

	// Provision subscription immediately in sandbox mode so local dev & QA flows work end-to-end.
	now := s.cfg.NowFn()
	periodEnd := now.AddDate(0, 1, 0)
	if cycle == CycleAnnual {
		periodEnd = now.AddDate(1, 0, 0)
	}
	_, err := s.store.UpsertSubscription(ctx, UserSubscription{
		UserID:           strings.TrimSpace(in.UserID),
		OrgID:            strings.TrimSpace(in.OrgID),
		PlanID:           plan.ID,
		Status:           SubStatusActive,
		BillingCycle:     cycle,
		Provider:         "sandbox",
		CurrentPeriodEnd: &periodEnd,
		UpdatedAt:        now,
	})
	if err != nil {
		return CheckoutSession{}, err
	}
	if s.cfg.Quota != nil && plan.MonthlyCredits > 0 {
		subj := strings.TrimSpace(in.OrgID)
		if subj == "" {
			subj = strings.TrimSpace(in.UserID)
		}
		_, _ = s.cfg.Quota.GrantCredits(ctx, subj, "sandbox.checkout."+plan.ID, plan.MonthlyCredits, plan.MonthlyBudgetUSD, sessID)
	}

	successURL := strings.TrimSpace(in.SuccessURL)
	if successURL == "" {
		successURL = defaultSuccessURL
	}
	sep := "?"
	if strings.Contains(successURL, "?") {
		sep = "&"
	}
	return CheckoutSession{
		SessionID:   sessID,
		CheckoutURL: fmt.Sprintf("%s%ssession_id=%s&sandbox=true", successURL, sep, sessID),
		Mode:        mode,
		Provider:    "sandbox",
		Sandbox:     true,
		PlanID:      plan.ID,
	}, nil
}

// HandleStripeWebhook verifies the HMAC-SHA256 Stripe-Signature header, enforces
// event idempotency, updates `user_subscriptions`, grants credits, and emits events.
func (s *Service) HandleStripeWebhook(ctx context.Context, rawBody []byte, sigHeader string) (WebhookOutcome, error) {
	secret := s.stripeWebhookSecret(ctx)
	if err := VerifyStripeSignature(rawBody, sigHeader, secret, s.cfg.NowFn(), s.cfg.MaxWebhookSkewSec); err != nil {
		return WebhookOutcome{}, err
	}

	parsed, billingReason, err := parseStripeWebhookPayload(rawBody)
	if err != nil {
		return WebhookOutcome{}, err
	}

	dup, err := s.store.RecordWebhookEvent(ctx, parsed.EventID, parsed.EventType)
	if err != nil {
		return WebhookOutcome{}, err
	}
	if dup {
		return WebhookOutcome{
			EventID:   parsed.EventID,
			EventType: parsed.EventType,
			UserID:    parsed.UserID,
			OrgID:     parsed.OrgID,
			PlanID:    parsed.PlanID,
			Status:    parsed.Status,
			Duplicate: true,
		}, nil
	}

	var granted int
	if parsed.UserID != "" || parsed.OrgID != "" {
		planID := parsed.PlanID
		if planID == "" {
			planID = TierPro
		}
		_, err := s.store.UpsertSubscription(ctx, UserSubscription{
			UserID:               parsed.UserID,
			OrgID:                parsed.OrgID,
			PlanID:               planID,
			Status:               parsed.Status,
			BillingCycle:         parsed.BillingCycle,
			Provider:             "stripe",
			StripeCustomerID:     parsed.CustomerID,
			StripeSubscriptionID: parsed.SubscriptionID,
			CancelAtPeriodEnd:    parsed.CancelAtPeriodEnd,
			CurrentPeriodEnd:     parsed.CurrentPeriodEnd,
			UpdatedAt:            s.cfg.NowFn(),
		})
		if err != nil {
			return WebhookOutcome{}, err
		}

		shouldGrant := parsed.EventType == "checkout.session.completed" ||
			(parsed.EventType == "invoice.paid" && billingReason != "subscription_create")
		if shouldGrant {
			if plan, ok, _ := s.store.GetPlan(ctx, planID); ok && plan.MonthlyCredits > 0 {
				granted = plan.MonthlyCredits
				if s.cfg.Quota != nil {
					subj := parsed.OrgID
					if subj == "" {
						subj = parsed.UserID
					}
					_, _ = s.cfg.Quota.GrantCredits(ctx, subj, "stripe."+parsed.EventType, plan.MonthlyCredits, plan.MonthlyBudgetUSD, "stripe:"+parsed.EventID)
				}
			}
		}

		if s.cfg.Publisher != nil {
			s.cfg.Publisher.Publish(ctx, contracts.Event{
				Type:    EventSubscriptionUpdated,
				OrgID:   parsed.OrgID,
				ActorID: parsed.UserID,
				Payload: map[string]any{
					"eventId":        parsed.EventID,
					"eventType":      parsed.EventType,
					"planId":         planID,
					"status":         parsed.Status,
					"creditsGranted": granted,
				},
			})
		}
	}

	return WebhookOutcome{
		EventID:        parsed.EventID,
		EventType:      parsed.EventType,
		UserID:         parsed.UserID,
		OrgID:          parsed.OrgID,
		PlanID:         parsed.PlanID,
		Status:         parsed.Status,
		CreditsGranted: granted,
		Duplicate:      false,
	}, nil
}

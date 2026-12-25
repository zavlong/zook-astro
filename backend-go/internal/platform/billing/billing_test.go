package billing

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

type stubQuotaGrant struct {
	granted int
	budget  float64
}

func (q *stubQuotaGrant) GetStatus(_ context.Context, subj string) (contracts.QuotaStatus, error) {
	return contracts.QuotaStatus{SubjectID: subj}, nil
}
func (q *stubQuotaGrant) GrantCredits(_ context.Context, _, _ string, units int, addUSD float64, _ string) (contracts.QuotaStatus, error) {
	q.granted += units
	q.budget += addUSD
	return contracts.QuotaStatus{LimitUnits: q.granted, BudgetCapUSD: q.budget}, nil
}
func (q *stubQuotaGrant) Reserve(_ context.Context, _ contracts.QuotaReserveRequest) (contracts.QuotaReservation, error) {
	return contracts.QuotaReservation{}, nil
}
func (q *stubQuotaGrant) Commit(_ context.Context, _ string, _ int, _ float64) (contracts.QuotaStatus, error) {
	return contracts.QuotaStatus{}, nil
}
func (q *stubQuotaGrant) Refund(_ context.Context, _, _ string) (contracts.QuotaStatus, error) {
	return contracts.QuotaStatus{}, nil
}

func TestAuthoritativeCatalogCRUDAndProtection(t *testing.T) {
	ctx := context.Background()
	svc := NewService(NewMemoryStore(), Config{})

	plans, err := svc.ListActivePlans(ctx)
	if err != nil {
		t.Fatalf("ListActivePlans: %v", err)
	}
	if len(plans) != 4 {
		t.Fatalf("expected 4 authoritative plans, got %d", len(plans))
	}
	wantIDs := []string{TierFree, TierPro, TierMultiplayerHost, TierPAYG}
	for i, want := range wantIDs {
		if plans[i].ID != want {
			t.Fatalf("plan[%d] = %q, want %q", i, plans[i].ID, want)
		}
	}

	// Admin create custom tier, update, then archive.
	created, err := svc.UpsertPlan(ctx, Plan{
		ID:               "academy_team",
		Name:             "Observatory Team",
		Tagline:          "Academic astrophysics cohort license.",
		MonthlyPriceUSD:  59.00,
		MonthlyCredits:   2000,
		MonthlyBudgetUSD: 50.00,
		MaxGalaxies:      500,
		MaxLobbyPlayers:  32,
		Recurring:        true,
		Features:         []string{"32-seat observatory lobby"},
		Active:           true,
	}, "founder@zook.astro")
	if err != nil || created.ID != "academy_team" {
		t.Fatalf("UpsertPlan failed: %+v err=%v", created, err)
	}

	if _, err := svc.DeleteOrArchivePlan(ctx, TierFree, "founder@zook.astro"); !errors.Is(err, ErrSystemPlanProtected) {
		t.Fatalf("expected ErrSystemPlanProtected when deleting free plan, got %v", err)
	}

	archived, err := svc.DeleteOrArchivePlan(ctx, "academy_team", "founder@zook.astro")
	if err != nil || !archived {
		t.Fatalf("expected academy_team to archive cleanly, archived=%v err=%v", archived, err)
	}

	activeAfter, _ := svc.ListActivePlans(ctx)
	if len(activeAfter) != 4 {
		t.Fatalf("archived plan must not appear in public catalog, got %d", len(activeAfter))
	}
}

func TestStdlibStripeCheckoutAndHMACWebhookVerification(t *testing.T) {
	var capturedForm url.Values
	var capturedAuth string

	stripeServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/checkout/sessions" {
			http.NotFound(w, r)
			return
		}
		capturedAuth = r.Header.Get("Authorization")
		_ = r.ParseForm()
		capturedForm = r.PostForm
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"cs_test_astro_123","url":"https://checkout.stripe.com/c/pay/cs_test_astro_123"}`))
	}))
	defer stripeServer.Close()

	fixedNow := time.Date(2026, 6, 15, 12, 0, 0, 0, time.UTC)
	quotaStub := &stubQuotaGrant{}
	bus := eventbus.New()
	var subEvents int
	bus.Subscribe(EventSubscriptionUpdated, func(_ context.Context, _ eventbus.Event) {
		subEvents++
	})

	webhookSecret := "whsec_test_zookastro_signing_secret_999"
	svc := NewService(NewMemoryStore(), Config{
		AppEnv:              "staging",
		StripeSecretKey:     "sk_test_zookastro_secret_key_888",
		StripeWebhookSecret: webhookSecret,
		StripeAPIBaseURL:    stripeServer.URL,
		HTTPClient:          stripeServer.Client(),
		Quota:               quotaStub,
		Publisher:           bus,
		NowFn:               func() time.Time { return fixedNow },
	})

	mux := http.NewServeMux()
	RegisterRoutes(mux, svc, nil)

	// 1. Public catalog endpoint
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/billing/catalog", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "multiplayer_host") {
		t.Fatalf("GET /api/billing/catalog failed: %d %s", rec.Code, rec.Body.String())
	}

	// 2. Authenticated Stripe Checkout session creation
	checkoutBody := `{"planId":"multiplayer_host","billingCycle":"annual"}`
	req := httptest.NewRequest(http.MethodPost, "/api/billing/checkout", strings.NewReader(checkoutBody))
	req = req.WithContext(contracts.WithPrincipal(req.Context(), contracts.Principal{
		UserID: "usr-42",
		Email:  "captain@zook.astro",
		OrgID:  "org-fleet",
	}))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/billing/checkout failed: %d %s", rec.Code, rec.Body.String())
	}
	if capturedAuth != "Bearer sk_test_zookastro_secret_key_888" {
		t.Fatalf("unexpected Stripe Authorization header: %q", capturedAuth)
	}
	if capturedForm.Get("mode") != "subscription" ||
		capturedForm.Get("metadata[plan_id]") != TierMultiplayerHost ||
		capturedForm.Get("line_items[0][price_data][unit_amount]") != "29000" {
		t.Fatalf("unexpected Stripe form values: %v", capturedForm)
	}

	// 3. HMAC-SHA256 Stripe Webhook verification (valid, replay idempotency, bad sig, expired skew)
	webhookPayload := []byte(`{
		"id":"evt_astro_001",
		"type":"checkout.session.completed",
		"data":{
			"object":{
				"id":"cs_test_astro_123",
				"mode":"subscription",
				"customer":"cus_astro_77",
				"subscription":"sub_astro_88",
				"current_period_end":1784116800,
				"metadata":{
					"user_id":"usr-42",
					"org_id":"org-fleet",
					"plan_id":"multiplayer_host",
					"billing_cycle":"annual"
				}
			}
		}
	}`)

	// Invalid signature must return 401.
	badReq := httptest.NewRequest(http.MethodPost, "/api/webhooks/stripe", bytes.NewReader(webhookPayload))
	badReq.Header.Set("Stripe-Signature", "t=1781524800,v1=deadbeef")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, badReq)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for bad signature, got %d", rec.Code)
	}

	// Timestamp outside 300s skew window must return 401.
	staleSig := SignStripeWebhook(webhookSecret, fixedNow.Add(-10*time.Minute).Unix(), webhookPayload)
	staleReq := httptest.NewRequest(http.MethodPost, "/api/webhooks/stripe", bytes.NewReader(webhookPayload))
	staleReq.Header.Set("Stripe-Signature", staleSig)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, staleReq)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for stale timestamp skew, got %d", rec.Code)
	}

	// Valid HMAC signature updates user_subscriptions, grants 800 credits, and publishes event!
	validSig := SignStripeWebhook(webhookSecret, fixedNow.Unix(), webhookPayload)
	okReq := httptest.NewRequest(http.MethodPost, "/api/webhooks/stripe", bytes.NewReader(webhookPayload))
	okReq.Header.Set("Stripe-Signature", validSig)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, okReq)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for valid webhook, got %d %s", rec.Code, rec.Body.String())
	}
	if quotaStub.granted != 800 || subEvents != 1 {
		t.Fatalf("expected 800 credits granted & 1 event, got credits=%d events=%d", quotaStub.granted, subEvents)
	}

	// Duplicate delivery of evt_astro_001 is idempotent and does NOT double-grant credits.
	dupReq := httptest.NewRequest(http.MethodPost, "/api/webhooks/stripe", bytes.NewReader(webhookPayload))
	dupReq.Header.Set("Stripe-Signature", validSig)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, dupReq)
	var dupOut WebhookOutcome
	_ = json.Unmarshal(rec.Body.Bytes(), &dupOut)
	if !dupOut.Duplicate || quotaStub.granted != 800 {
		t.Fatalf("expected idempotent duplicate without double credit grant, got %+v credits=%d", dupOut, quotaStub.granted)
	}

	sub, err := svc.GetSubscription(context.Background(), "usr-42", "org-fleet")
	if err != nil || sub.PlanID != TierMultiplayerHost || sub.StripeSubscriptionID != "sub_astro_88" {
		t.Fatalf("unexpected persisted subscription: %+v err=%v", sub, err)
	}
}

func TestSandboxModeFallbackVsProdFailClosed(t *testing.T) {
	ctx := context.Background()

	sandboxSvc := NewService(NewMemoryStore(), Config{
		AppEnv:      "development",
		SandboxMode: true,
	})
	sess, err := sandboxSvc.CreateCheckoutSession(ctx, CheckoutInput{
		UserID: "usr-dev",
		PlanID: TierPro,
	})
	if err != nil || !sess.Sandbox || sess.Provider != "sandbox" {
		t.Fatalf("expected sandbox checkout session, got %+v err=%v", sess, err)
	}

	prodSvc := NewService(NewMemoryStore(), Config{
		AppEnv:      "production",
		SandboxMode: true, // Even if misconfigured true, production must fail closed!
	})
	if _, err := prodSvc.CreateCheckoutSession(ctx, CheckoutInput{
		UserID: "usr-prod",
		PlanID: TierPro,
	}); !errors.Is(err, ErrStripeNotConfigured) {
		t.Fatalf("expected production to fail closed with ErrStripeNotConfigured, got %v", err)
	}
}

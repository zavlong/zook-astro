package billing

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const (
	maxCheckoutJSONBytes = 1 << 20 // 1 MiB
	maxWebhookBodyBytes  = 2 << 20 // 2 MiB
)

// RegisterRoutes mounts the public billing catalog, authenticated subscription &
// checkout endpoints, and HMAC-verified Stripe webhook receiver onto mux.
func RegisterRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	if mux == nil || svc == nil {
		return
	}

	mux.HandleFunc("GET /api/billing/catalog", func(w http.ResponseWriter, r *http.Request) {
		plans, err := svc.ListActivePlans(r.Context())
		if err != nil {
			writeBillingErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"plans":           plans,
			"activePlanCount": len(plans),
		})
	})

	mux.HandleFunc("GET /api/billing/subscription", func(w http.ResponseWriter, r *http.Request) {
		p, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok || !p.IsAuthenticated() {
			writeBillingErr(w, ErrUnauthorized)
			return
		}
		sub, err := svc.GetSubscription(r.Context(), p.UserID, p.OrgID)
		if err != nil {
			writeBillingErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"subscription": sub,
		})
	})

	checkoutHandler := func(w http.ResponseWriter, r *http.Request) {
		p, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok || !p.IsAuthenticated() {
			writeBillingErr(w, ErrUnauthorized)
			return
		}
		if r.Body == nil {
			writeBillingErr(w, ErrInvalidInput)
			return
		}
		limited := http.MaxBytesReader(w, r.Body, maxCheckoutJSONBytes)
		defer limited.Close()

		var payload struct {
			PlanID       string  `json:"planId"`
			Tier         string  `json:"tier"`
			BillingCycle string  `json:"billingCycle"`
			TopUpUSD     float64 `json:"topUpUsd"`
			SuccessURL   string  `json:"successUrl"`
			CancelURL    string  `json:"cancelUrl"`
		}
		if err := json.NewDecoder(limited).Decode(&payload); err != nil {
			writeBillingErr(w, ErrInvalidInput)
			return
		}
		planID := strings.TrimSpace(payload.PlanID)
		if planID == "" {
			planID = strings.TrimSpace(payload.Tier)
		}

		sess, err := svc.CreateCheckoutSession(r.Context(), CheckoutInput{
			UserID:       p.UserID,
			UserEmail:    p.Email,
			OrgID:        p.OrgID,
			PlanID:       planID,
			BillingCycle: payload.BillingCycle,
			TopUpUSD:     payload.TopUpUSD,
			SuccessURL:   payload.SuccessURL,
			CancelURL:    payload.CancelURL,
		})
		if err != nil {
			writeBillingErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, sess)
	}

	mux.HandleFunc("POST /api/billing/checkout", checkoutHandler)
	mux.HandleFunc("POST /api/billing/checkout-session", checkoutHandler)

	webhookHandler := func(w http.ResponseWriter, r *http.Request) {
		if r.Body == nil {
			writeBillingErr(w, ErrInvalidInput)
			return
		}
		limited := http.MaxBytesReader(w, r.Body, maxWebhookBodyBytes)
		defer limited.Close()

		raw, err := io.ReadAll(limited)
		if err != nil || len(raw) == 0 {
			writeBillingErr(w, ErrInvalidInput)
			return
		}
		sig := strings.TrimSpace(r.Header.Get("Stripe-Signature"))
		outcome, err := svc.HandleStripeWebhook(r.Context(), raw, sig)
		if err != nil {
			writeBillingErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, outcome)
	}

	mux.HandleFunc("POST /api/webhooks/stripe", webhookHandler)
	mux.HandleFunc("POST /api/billing/stripe/webhook", webhookHandler)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeBillingErr(w http.ResponseWriter, err error) {
	status := http.StatusInternalServerError
	switch {
	case errors.Is(err, ErrUnauthorized):
		status = http.StatusUnauthorized
	case errors.Is(err, ErrInvalidWebhookSignature):
		status = http.StatusUnauthorized
	case errors.Is(err, ErrWebhookSecretMissing), errors.Is(err, ErrStripeNotConfigured):
		status = http.StatusServiceUnavailable
	case errors.Is(err, ErrPlanNotFound):
		status = http.StatusNotFound
	case errors.Is(err, ErrSystemPlanProtected):
		status = http.StatusForbidden
	case errors.Is(err, ErrInvalidInput):
		status = http.StatusBadRequest
	}
	writeJSON(w, status, map[string]any{
		"error":  err.Error(),
		"status": status,
	})
}

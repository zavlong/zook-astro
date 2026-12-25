package billing

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	defaultStripeAPIBase       = "https://api.stripe.com"
	defaultMaxWebhookSkewSec   = 300
	defaultSuccessURL          = "http://zook.localhost:18180/?billing=success"
	defaultCancelURL           = "http://zook.localhost:18180/?billing=cancel"
)

// SignStripeWebhook computes a standard Stripe-Signature header ("t=<unix>,v1=<hex>").
func SignStripeWebhook(secret string, unixTs int64, rawBody []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(unixTs, 10)))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return fmt.Sprintf("t=%d,v1=%s", unixTs, hex.EncodeToString(mac.Sum(nil)))
}

// VerifyStripeSignature verifies a Stripe-Signature header using constant-time
// HMAC-SHA256 over "<timestamp>.<rawBody>" and enforces <= maxSkewSec replay bounds.
func VerifyStripeSignature(rawBody []byte, sigHeader, secret string, now time.Time, maxSkewSec int64) error {
	sec := strings.TrimSpace(secret)
	if sec == "" {
		return ErrWebhookSecretMissing
	}
	if len(rawBody) == 0 || strings.TrimSpace(sigHeader) == "" {
		return ErrInvalidWebhookSignature
	}
	if maxSkewSec <= 0 {
		maxSkewSec = defaultMaxWebhookSkewSec
	}

	var tsStr string
	var v1Sigs []string
	for _, part := range strings.Split(sigHeader, ",") {
		kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
		if len(kv) != 2 {
			continue
		}
		switch strings.TrimSpace(kv[0]) {
		case "t":
			tsStr = strings.TrimSpace(kv[1])
		case "v1":
			if v := strings.TrimSpace(kv[1]); v != "" {
				v1Sigs = append(v1Sigs, v)
			}
		}
	}
	if tsStr == "" || len(v1Sigs) == 0 {
		return ErrInvalidWebhookSignature
	}
	tsUnix, err := strconv.ParseInt(tsStr, 10, 64)
	if err != nil {
		return ErrInvalidWebhookSignature
	}
	diff := now.UTC().Unix() - tsUnix
	if diff < -maxSkewSec || diff > maxSkewSec {
		return fmt.Errorf("%w: timestamp outside %ds replay window", ErrInvalidWebhookSignature, maxSkewSec)
	}

	mac := hmac.New(sha256.New, []byte(sec))
	mac.Write([]byte(tsStr))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	expected := mac.Sum(nil)

	for _, candidateHex := range v1Sigs {
		decoded, err := hex.DecodeString(candidateHex)
		if err != nil {
			continue
		}
		if hmac.Equal(decoded, expected) {
			return nil
		}
	}
	return ErrInvalidWebhookSignature
}

type parsedWebhook struct {
	EventID           string
	EventType         string
	UserID            string
	OrgID             string
	PlanID            string
	BillingCycle      string
	Status            string
	CustomerID        string
	SubscriptionID    string
	CancelAtPeriodEnd bool
	CurrentPeriodEnd  *time.Time
}

type stripeWebhookEnvelope struct {
	ID   string `json:"id"`
	Type string `json:"type"`
	Data struct {
		Object struct {
			ID                string            `json:"id"`
			Mode              string            `json:"mode"`
			Status            string            `json:"status"`
			ClientReferenceID string            `json:"client_reference_id"`
			Customer          string            `json:"customer"`
			Subscription      string            `json:"subscription"`
			BillingReason     string            `json:"billing_reason"`
			CancelAtPeriodEnd bool              `json:"cancel_at_period_end"`
			CurrentPeriodEnd  int64             `json:"current_period_end"`
			Metadata          map[string]string `json:"metadata"`
		} `json:"object"`
	} `json:"data"`
}

func parseStripeWebhookPayload(rawBody []byte) (parsedWebhook, string, error) {
	var env stripeWebhookEnvelope
	if err := json.Unmarshal(rawBody, &env); err != nil {
		return parsedWebhook{}, "", fmt.Errorf("%w: malformed webhook JSON", ErrInvalidInput)
	}
	if strings.TrimSpace(env.ID) == "" || strings.TrimSpace(env.Type) == "" {
		return parsedWebhook{}, "", fmt.Errorf("%w: missing webhook event id or type", ErrInvalidInput)
	}

	obj := env.Data.Object
	meta := obj.Metadata
	userID := strings.TrimSpace(meta["user_id"])
	if userID == "" {
		userID = strings.TrimSpace(obj.ClientReferenceID)
	}
	orgID := strings.TrimSpace(meta["org_id"])
	planID := strings.ToLower(strings.TrimSpace(meta["plan_id"]))
	cycle := NormalizeCycle(meta["billing_cycle"])

	subID := strings.TrimSpace(obj.Subscription)
	if strings.HasPrefix(env.Type, "customer.subscription.") && subID == "" {
		subID = strings.TrimSpace(obj.ID)
	}

	var periodEnd *time.Time
	if obj.CurrentPeriodEnd > 0 {
		t := time.Unix(obj.CurrentPeriodEnd, 0).UTC()
		periodEnd = &t
	}

	status := SubStatusActive
	switch env.Type {
	case "customer.subscription.deleted":
		status = SubStatusCanceled
		planID = TierFree
	case "invoice.payment_failed":
		status = SubStatusPastDue
	case "customer.subscription.created", "customer.subscription.updated":
		switch strings.ToLower(strings.TrimSpace(obj.Status)) {
		case "canceled", "unpaid", "incomplete_expired":
			status = SubStatusCanceled
			planID = TierFree
		case "past_due":
			status = SubStatusPastDue
		case "trialing":
			status = SubStatusTrialing
		default:
			status = SubStatusActive
		}
	}

	return parsedWebhook{
		EventID:           strings.TrimSpace(env.ID),
		EventType:         strings.TrimSpace(env.Type),
		UserID:            userID,
		OrgID:             orgID,
		PlanID:            planID,
		BillingCycle:      cycle,
		Status:            status,
		CustomerID:        strings.TrimSpace(obj.Customer),
		SubscriptionID:    subID,
		CancelAtPeriodEnd: obj.CancelAtPeriodEnd,
		CurrentPeriodEnd:  periodEnd,
	}, strings.TrimSpace(obj.BillingReason), nil
}

func createStdlibStripeCheckout(
	ctx context.Context,
	client *http.Client,
	apiBaseURL, secretKey string,
	plan Plan,
	in CheckoutInput,
) (CheckoutSession, error) {
	successURL := strings.TrimSpace(in.SuccessURL)
	if successURL == "" {
		successURL = defaultSuccessURL
	}
	cancelURL := strings.TrimSpace(in.CancelURL)
	if cancelURL == "" {
		cancelURL = defaultCancelURL
	}

	cycle := NormalizeCycle(in.BillingCycle)
	mode := "subscription"
	if !plan.Recurring || plan.Metered {
		mode = "payment"
		cycle = CycleOneTime
	}

	form := url.Values{}
	form.Set("mode", mode)
	form.Set("success_url", successURL)
	form.Set("cancel_url", cancelURL)
	form.Set("client_reference_id", strings.TrimSpace(in.UserID))
	form.Set("metadata[user_id]", strings.TrimSpace(in.UserID))
	form.Set("metadata[org_id]", strings.TrimSpace(in.OrgID))
	form.Set("metadata[plan_id]", plan.ID)
	form.Set("metadata[billing_cycle]", cycle)
	if email := strings.TrimSpace(in.UserEmail); email != "" {
		form.Set("customer_email", email)
	}
	form.Set("line_items[0][quantity]", "1")

	if mode == "subscription" {
		form.Set("subscription_data[metadata][user_id]", strings.TrimSpace(in.UserID))
		form.Set("subscription_data[metadata][org_id]", strings.TrimSpace(in.OrgID))
		form.Set("subscription_data[metadata][plan_id]", plan.ID)
		form.Set("subscription_data[metadata][billing_cycle]", cycle)

		priceID := plan.StripePriceID
		unitCents := int(math.Round(plan.MonthlyPriceUSD * 100))
		interval := "month"
		if cycle == CycleAnnual {
			if plan.AnnualStripeID != "" {
				priceID = plan.AnnualStripeID
			} else {
				priceID = ""
			}
			unitCents = int(math.Round(plan.AnnualPriceUSD * 100))
			interval = "year"
		}
		if priceID != "" {
			form.Set("line_items[0][price]", priceID)
		} else {
			form.Set("line_items[0][price_data][currency]", "usd")
			form.Set("line_items[0][price_data][unit_amount]", strconv.Itoa(unitCents))
			form.Set("line_items[0][price_data][recurring][interval]", interval)
			form.Set("line_items[0][price_data][product_data][name]", "Zook Astro "+plan.Name)
		}
	} else {
		topUp := in.TopUpUSD
		if topUp <= 0 {
			topUp = 10.00
		}
		unitCents := int(math.Round(topUp * 100))
		if plan.StripePriceID != "" && in.TopUpUSD <= 0 {
			form.Set("line_items[0][price]", plan.StripePriceID)
		} else {
			form.Set("line_items[0][price_data][currency]", "usd")
			form.Set("line_items[0][price_data][unit_amount]", strconv.Itoa(unitCents))
			form.Set("line_items[0][price_data][product_data][name]", "Zook Astro "+plan.Name+" Credits")
		}
	}

	endpoint := strings.TrimRight(apiBaseURL, "/") + "/v1/checkout/sessions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return CheckoutSession{}, err
	}
	req.Header.Set("Authorization", "Bearer "+secretKey)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := client.Do(req)
	if err != nil {
		return CheckoutSession{}, fmt.Errorf("billing: stripe checkout HTTP failed: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var errEnv struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.Unmarshal(body, &errEnv)
		if errEnv.Error.Message != "" {
			return CheckoutSession{}, fmt.Errorf("billing: stripe API (%d): %s", resp.StatusCode, errEnv.Error.Message)
		}
		return CheckoutSession{}, fmt.Errorf("billing: stripe API returned HTTP %d", resp.StatusCode)
	}

	var out struct {
		ID  string `json:"id"`
		URL string `json:"url"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return CheckoutSession{}, fmt.Errorf("billing: decode stripe session: %w", err)
	}
	return CheckoutSession{
		SessionID:   out.ID,
		CheckoutURL: out.URL,
		Mode:        mode,
		Provider:    "stripe",
		Sandbox:     strings.HasPrefix(secretKey, "sk_test_"),
		PlanID:      plan.ID,
	}, nil
}

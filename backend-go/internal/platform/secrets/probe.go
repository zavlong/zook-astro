package secrets

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const defaultProbeTimeout = 4 * time.Second

var defaultProviderBaseURLs = map[string]string{
	ProviderTogether:    "https://api.together.xyz",
	ProviderGemini:      "https://generativelanguage.googleapis.com",
	ProviderStripe:      "https://api.stripe.com",
	ProviderGoogleOAuth: "https://accounts.google.com",
}

// ProbeConnectivity validates credential configuration/syntax and runs a live
// non-destructive HTTP probe against `together`, `gemini`, `stripe`, or `google_oauth`
// when LiveProbes is enabled, scrubbing any secret tokens from all outputs.
func (v *Vault) ProbeConnectivity(ctx context.Context, providerOrKey string) (contracts.SecretProbeResult, error) {
	start := time.Now()
	now := func() time.Time { return time.Now().UTC() }

	provider, primaryKey, ok := ResolveProbeProvider(providerOrKey)
	if !ok {
		return contracts.SecretProbeResult{
			Provider:  strings.TrimSpace(providerOrKey),
			Key:       strings.TrimSpace(providerOrKey),
			OK:        false,
			Mode:      "error",
			LatencyMs: elapsedMs(start),
			Message:   "Unknown provider or integration key.",
			CheckedAt: now(),
		}, ErrUnknownKey
	}

	val := v.GetSecret(ctx, primaryKey)
	if provider == ProviderGoogleOAuth {
		clientID := v.GetSecret(ctx, KeyGoogleClientID)
		clientSecret := v.GetSecret(ctx, KeyGoogleClientSecret)
		return v.probeGoogleOAuth(ctx, start, clientID, clientSecret), nil
	}

	if val == "" {
		return contracts.SecretProbeResult{
			Provider:   provider,
			Key:        primaryKey,
			Configured: false,
			OK:         false,
			Mode:       "unconfigured",
			LatencyMs:  elapsedMs(start),
			Message:    fmt.Sprintf("%s is not configured.", primaryKey),
			CheckedAt:  now(),
		}, nil
	}

	valid, mode, msg := validateSingleCredential(primaryKey, val)
	if !valid {
		return contracts.SecretProbeResult{
			Provider:   provider,
			Key:        primaryKey,
			Configured: true,
			OK:         false,
			Mode:       "error",
			LatencyMs:  elapsedMs(start),
			Message:    redactSecret(msg, val),
			CheckedAt:  now(),
		}, nil
	}

	// Non-probed companion keys (e.g. webhook secret, publishable key) succeed on format verification.
	if primaryKey == KeyStripeWebhook || primaryKey == KeyStripePublishable {
		return contracts.SecretProbeResult{
			Provider:   provider,
			Key:        primaryKey,
			Configured: true,
			OK:         true,
			Mode:       mode,
			LatencyMs:  elapsedMs(start),
			Message:    redactSecret(msg, val),
			CheckedAt:  now(),
		}, nil
	}

	if !v.liveProbes {
		return contracts.SecretProbeResult{
			Provider:   provider,
			Key:        primaryKey,
			Configured: true,
			OK:         true,
			Mode:       mode,
			LatencyMs:  elapsedMs(start),
			Message:    redactSecret(msg+" (offline format check passed)", val),
			CheckedAt:  now(),
		}, nil
	}

	probeOK, probeMsg := v.executeHTTPProbe(ctx, provider, val)
	resMode := mode
	if !probeOK {
		resMode = "error"
	}
	return contracts.SecretProbeResult{
		Provider:   provider,
		Key:        primaryKey,
		Configured: true,
		OK:         probeOK,
		Mode:       resMode,
		LatencyMs:  elapsedMs(start),
		Message:    redactSecret(probeMsg, val),
		CheckedAt:  now(),
	}, nil
}

func (v *Vault) probeGoogleOAuth(ctx context.Context, start time.Time, clientID, clientSecret string) contracts.SecretProbeResult {
	now := time.Now().UTC()
	if clientID == "" && clientSecret == "" {
		return contracts.SecretProbeResult{
			Provider:   ProviderGoogleOAuth,
			Key:        KeyGoogleClientID,
			Configured: false,
			OK:         false,
			Mode:       "unconfigured",
			LatencyMs:  elapsedMs(start),
			Message:    "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not configured.",
			CheckedAt:  now,
		}
	}
	if clientID == "" || !strings.HasSuffix(clientID, ".apps.googleusercontent.com") || containsSpace(clientID) {
		return contracts.SecretProbeResult{
			Provider:   ProviderGoogleOAuth,
			Key:        KeyGoogleClientID,
			Configured: true,
			OK:         false,
			Mode:       "error",
			LatencyMs:  elapsedMs(start),
			Message:    "GOOGLE_OAUTH_CLIENT_ID must end with .apps.googleusercontent.com.",
			CheckedAt:  now,
		}
	}
	if clientSecret == "" || len(clientSecret) < 12 || containsSpace(clientSecret) {
		return contracts.SecretProbeResult{
			Provider:   ProviderGoogleOAuth,
			Key:        KeyGoogleClientSecret,
			Configured: true,
			OK:         false,
			Mode:       "error",
			LatencyMs:  elapsedMs(start),
			Message:    "GOOGLE_OAUTH_CLIENT_SECRET must be configured with at least 12 non-whitespace characters.",
			CheckedAt:  now,
		}
	}
	if !v.liveProbes {
		return contracts.SecretProbeResult{
			Provider:   ProviderGoogleOAuth,
			Key:        KeyGoogleClientID,
			Configured: true,
			OK:         true,
			Mode:       "live",
			LatencyMs:  elapsedMs(start),
			Message:    "Google OAuth Client ID and Client Secret verified (offline format check passed).",
			CheckedAt:  now,
		}
	}
	probeOK, probeMsg := v.executeHTTPProbe(ctx, ProviderGoogleOAuth, "")
	resMode := "live"
	if !probeOK {
		resMode = "error"
	}
	return contracts.SecretProbeResult{
		Provider:   ProviderGoogleOAuth,
		Key:        KeyGoogleClientID,
		Configured: true,
		OK:         probeOK,
		Mode:       resMode,
		LatencyMs:  elapsedMs(start),
		Message:    redactSecret(probeMsg, clientSecret),
		CheckedAt:  time.Now().UTC(),
	}
}

func validateSingleCredential(key, val string) (ok bool, mode string, message string) {
	if containsSpace(val) {
		return false, "error", fmt.Sprintf("%s must not contain whitespace.", key)
	}
	switch key {
	case KeyTogetherAPI:
		if len(val) < 16 {
			return false, "error", "TOGETHER_API_KEY must be at least 16 characters."
		}
		return true, "live", "Together AI API key format verified."
	case KeyGeminiAPI:
		if !strings.HasPrefix(val, "AIza") || len(val) < 20 {
			return false, "error", "GEMINI_API_KEY must start with AIza and be at least 20 characters."
		}
		return true, "live", "Google Gemini API key format verified."
	case KeyStripeSecret:
		if len(val) < 16 {
			return false, "error", "STRIPE_SECRET_KEY must be at least 16 characters."
		}
		switch {
		case strings.HasPrefix(val, "sk_live_"), strings.HasPrefix(val, "rk_live_"):
			return true, "live", "Stripe live secret key format verified."
		case strings.HasPrefix(val, "sk_test_"), strings.HasPrefix(val, "rk_test_"):
			return true, "sandbox", "Stripe test secret key format verified."
		default:
			return false, "error", "STRIPE_SECRET_KEY must start with sk_live_, sk_test_, rk_live_, or rk_test_."
		}
	case KeyStripeWebhook:
		if !strings.HasPrefix(val, "whsec_") || len(val) < 16 {
			return false, "error", "STRIPE_WEBHOOK_SECRET must start with whsec_ and be at least 16 characters."
		}
		return true, "live", "Stripe webhook signing secret format verified."
	case KeyStripePublishable:
		if (!strings.HasPrefix(val, "pk_live_") && !strings.HasPrefix(val, "pk_test_")) || len(val) < 16 {
			return false, "error", "STRIPE_PUBLISHABLE_KEY must start with pk_live_ or pk_test_."
		}
		if strings.HasPrefix(val, "pk_test_") {
			return true, "sandbox", "Stripe test publishable key verified."
		}
		return true, "live", "Stripe live publishable key verified."
	default:
		return false, "error", "Unsupported integration key."
	}
}

func (v *Vault) providerBaseURL(provider string) string {
	if custom, ok := v.baseURLs[provider]; ok && custom != "" {
		return custom
	}
	return defaultProviderBaseURLs[provider]
}

func (v *Vault) executeHTTPProbe(ctx context.Context, provider, credential string) (bool, string) {
	if ctx == nil {
		ctx = context.Background()
	}
	probeCtx, cancel := context.WithTimeout(ctx, defaultProbeTimeout)
	defer cancel()

	base := v.providerBaseURL(provider)
	var (
		endpoint   string
		headerName string
		headerVal  string
		okMessage  string
	)
	switch provider {
	case ProviderTogether:
		endpoint = base + "/v1/models"
		headerName = "Authorization"
		headerVal = "Bearer " + credential
		okMessage = "Connected to Together AI (/v1/models verified)."
	case ProviderGemini:
		endpoint = base + "/v1beta/models?pageSize=1"
		headerName = "x-goog-api-key"
		headerVal = credential
		okMessage = "Connected to Google Gemini API (/v1beta/models verified)."
	case ProviderStripe:
		endpoint = base + "/v1/balance"
		headerName = "Authorization"
		headerVal = "Bearer " + credential
		okMessage = "Connected to Stripe API (/v1/balance verified)."
	case ProviderGoogleOAuth:
		endpoint = base + "/.well-known/openid-configuration"
		okMessage = "Connected to Google OAuth OpenID discovery endpoint."
	default:
		return false, "Unsupported provider probe."
	}

	req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, "Failed to construct provider probe request."
	}
	if headerName != "" {
		req.Header.Set(headerName, headerVal)
	}
	req.Header.Set("Accept", "application/json")

	resp, err := v.httpClient.Do(req)
	if err != nil {
		return false, fmt.Sprintf("Upstream connectivity failed: %s", redactSecret(err.Error(), credential))
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return true, okMessage
	}
	return false, fmt.Sprintf("Upstream returned HTTP %d: %s", resp.StatusCode, redactSecret(extractErrorText(body), credential))
}

func extractErrorText(body []byte) string {
	var parsed map[string]any
	if err := json.Unmarshal(body, &parsed); err == nil {
		if errObj, ok := parsed["error"].(map[string]any); ok {
			if m, ok := errObj["message"].(string); ok && strings.TrimSpace(m) != "" {
				return truncateProbeMsg(m)
			}
		}
		if m, ok := parsed["message"].(string); ok && strings.TrimSpace(m) != "" {
			return truncateProbeMsg(m)
		}
	}
	raw := strings.TrimSpace(string(body))
	if raw == "" {
		return "empty upstream error body"
	}
	return truncateProbeMsg(raw)
}

func truncateProbeMsg(s string) string {
	collapsed := strings.Join(strings.Fields(s), " ")
	if len(collapsed) <= 160 {
		return collapsed
	}
	return collapsed[:157] + "..."
}

func containsSpace(s string) bool {
	return strings.ContainsAny(s, " \t\r\n")
}

func elapsedMs(start time.Time) int64 {
	ms := time.Since(start).Milliseconds()
	if ms < 0 {
		return 0
	}
	return ms
}

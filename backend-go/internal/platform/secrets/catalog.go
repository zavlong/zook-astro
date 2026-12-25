package secrets

import (
	"strings"
)

// Provider identifiers supported by Zook Astro's API Vault & live probes.
const (
	ProviderTogether    = "together"
	ProviderGemini      = "gemini"
	ProviderStripe      = "stripe"
	ProviderGoogleOAuth = "google_oauth"
)

// Canonical integration secret keys.
const (
	KeyTogetherAPI        = "TOGETHER_API_KEY"
	KeyGeminiAPI          = "GEMINI_API_KEY"
	KeyStripeSecret       = "STRIPE_SECRET_KEY"
	KeyStripeWebhook      = "STRIPE_WEBHOOK_SECRET"
	KeyStripePublishable  = "STRIPE_PUBLISHABLE_KEY"
	KeyGoogleClientID     = "GOOGLE_OAUTH_CLIENT_ID"
	KeyGoogleClientSecret = "GOOGLE_OAUTH_CLIENT_SECRET"
)

// Definition describes an integration credential entry in the API Vault catalog.
type Definition struct {
	Key         string `json:"key"`
	Provider    string `json:"provider"`
	Label       string `json:"label"`
	Description string `json:"description"`
	IsSecret    bool   `json:"isSecret"`
}

var integrationCatalog = []Definition{
	{
		Key:         KeyTogetherAPI,
		Provider:    ProviderTogether,
		Label:       "Together AI API Key",
		Description: "Powers FLUX cosmic planet, nebula, and xenoflora media generation.",
		IsSecret:    true,
	},
	{
		Key:         KeyGeminiAPI,
		Provider:    ProviderGemini,
		Label:       "Google Gemini API Key",
		Description: "Powers astrophysical synthesis, empire lore, and xenobiology narratives.",
		IsSecret:    true,
	},
	{
		Key:         KeyStripeSecret,
		Provider:    ProviderStripe,
		Label:       "Stripe Secret Key",
		Description: "Server-side Stripe Checkout & subscription management credential.",
		IsSecret:    true,
	},
	{
		Key:         KeyStripeWebhook,
		Provider:    ProviderStripe,
		Label:       "Stripe Webhook Signing Secret",
		Description: "HMAC-SHA256 webhook verification secret (whsec_...).",
		IsSecret:    true,
	},
	{
		Key:         KeyStripePublishable,
		Provider:    ProviderStripe,
		Label:       "Stripe Publishable Key",
		Description: "Client-safe Stripe Checkout publishable key (pk_...).",
		IsSecret:    false,
	},
	{
		Key:         KeyGoogleClientID,
		Provider:    ProviderGoogleOAuth,
		Label:       "Google OAuth Client ID",
		Description: "Google Identity OAuth 2.0 Web Client ID (.apps.googleusercontent.com).",
		IsSecret:    false,
	},
	{
		Key:         KeyGoogleClientSecret,
		Provider:    ProviderGoogleOAuth,
		Label:       "Google OAuth Client Secret",
		Description: "Google Identity OAuth 2.0 Client Secret (GOCSPX-...).",
		IsSecret:    true,
	},
}

// Catalog returns a defensive copy of all registered integration definitions.
func Catalog() []Definition {
	out := make([]Definition, len(integrationCatalog))
	copy(out, integrationCatalog)
	return out
}

// LookupDefinition resolves an integration Definition by exact key (case-insensitive).
func LookupDefinition(key string) (Definition, bool) {
	norm := strings.ToUpper(strings.TrimSpace(key))
	for _, d := range integrationCatalog {
		if d.Key == norm {
			return d, true
		}
	}
	return Definition{}, false
}

// ResolveProbeProvider maps either a provider slug ("together", "gemini", "stripe",
// "google_oauth") or a specific key name ("TOGETHER_API_KEY", etc.) to (provider, primaryKey, ok).
func ResolveProbeProvider(providerOrKey string) (provider string, primaryKey string, ok bool) {
	raw := strings.TrimSpace(providerOrKey)
	switch strings.ToLower(raw) {
	case ProviderTogether:
		return ProviderTogether, KeyTogetherAPI, true
	case ProviderGemini:
		return ProviderGemini, KeyGeminiAPI, true
	case ProviderStripe:
		return ProviderStripe, KeyStripeSecret, true
	case ProviderGoogleOAuth, "google":
		return ProviderGoogleOAuth, KeyGoogleClientID, true
	}
	if def, found := LookupDefinition(raw); found {
		return def.Provider, def.Key, true
	}
	return "", "", false
}

var knownSecretPrefixes = []string{
	"sk_live_",
	"sk_test_",
	"rk_live_",
	"rk_test_",
	"whsec_",
	"GOCSPX-",
	"tgp_v1_",
	"AIza",
	"sk-",
}

// MaskSecret generates a safe masked hint such as "sk-...xxxx" without ever
// exposing middle characters or short secret values.
func MaskSecret(isSecret bool, raw string) string {
	val := strings.TrimSpace(raw)
	if val == "" {
		return ""
	}
	if !isSecret {
		if len(val) > 48 {
			return val[:16] + "..." + val[len(val)-16:]
		}
		return val
	}
	if len(val) <= 8 {
		return "****"
	}
	suffix := val[len(val)-4:]
	for _, pfx := range knownSecretPrefixes {
		if strings.HasPrefix(val, pfx) && len(val) >= len(pfx)+6 {
			return pfx + "..." + suffix
		}
	}
	return val[:3] + "..." + suffix
}

func redactSecret(msg string, secretsToScrub ...string) string {
	clean := strings.TrimSpace(msg)
	if clean == "" {
		return ""
	}
	for _, s := range secretsToScrub {
		sec := strings.TrimSpace(s)
		if sec != "" {
			clean = strings.ReplaceAll(clean, sec, "[REDACTED]")
		}
	}
	return clean
}

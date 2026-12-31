package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	EnvDevelopment = "development"
	EnvStaging     = "staging"
	EnvProduction  = "production"

	AuthModeSession   = "session"
	AuthModeDevBypass = "dev_bypass"

	DefaultPort                 = "8080"
	DefaultDevSessionSecret     = "zook-astro-dev-session-secret-not-for-prod"
	DefaultDevIntegrationMaster = "zook-astro-dev-vault-master-key-not-for-prod"
	DefaultSessionTTL           = 7 * 24 * time.Hour

	minProductionSecretLen = 32
)

// DefaultAllowedOrigins covers local Zook Astro dev subdomains and Vite/Next dev ports.
var DefaultAllowedOrigins = []string{
	"http://zook.localhost:18180",
	"http://admin.zook.localhost:18180",
	"http://localhost:3000",
	"http://localhost:5173",
}

var insecureSecrets = map[string]struct{}{
	"":                                 {},
	DefaultDevSessionSecret:            {},
	DefaultDevIntegrationMaster:        {},
	"changeme":                         {},
	"change-me":                        {},
	"secret":                           {},
	"default":                          {},
	"development":                      {},
	"changeme-changeme-changeme-1234":  {},
	"00000000000000000000000000000000": {},
}

// Config holds strongly-typed runtime configuration for the Zook Astro Go backend.
type Config struct {
	Port                   string
	AppEnv                 string
	AuthMode               string
	SessionSecret          string
	IntegrationMasterKey   string
	CookieDomain           string
	SessionTTL             time.Duration
	DatabaseURL            string
	MigrationDatabaseURL   string
	DBMaxConns             int32
	DBMinConns             int32
	GCPProjectID           string
	GCPRegion              string
	AllowedOrigins         []string
	BaseDomain             string
	AdminBootstrapEmail     string
	AdminBootstrapPassword  string
	AdminBootstrapName      string
	FirebaseProjectID       string
	GoogleOAuthClientID     string
	GoogleOAuthClientSecret string
	GoogleOAuthRedirectURL  string
	StripeSecretKey        string
	StripeWebhookSecret    string
	StripePublishableKey   string
	StripeSandboxMode      bool
	DemoLoginPassword      string
}

// Load reads configuration from process environment variables and validates it.
func Load() (Config, error) {
	return LoadFromLookup(os.Getenv)
}

// LoadFromLookup reads configuration via a custom getenv function (ideal for unit tests)
// and enforces fail-closed production validation.
func LoadFromLookup(getenv func(string) string) (Config, error) {
	get := func(key, fallback string) string {
		if getenv == nil {
			return fallback
		}
		if v := strings.TrimSpace(getenv(key)); v != "" {
			return v
		}
		return fallback
	}

	appEnv := strings.ToLower(get("APP_ENV", EnvDevelopment))
	authMode := strings.ToLower(get("AUTH_MODE", AuthModeSession))

	sessionSecret := get("SESSION_SECRET", "")
	if sessionSecret == "" && appEnv == EnvDevelopment {
		sessionSecret = DefaultDevSessionSecret
	}

	masterKey := get("INTEGRATION_MASTER_KEY", "")
	if masterKey == "" && appEnv == EnvDevelopment {
		masterKey = DefaultDevIntegrationMaster
	}

	sessionTTL := DefaultSessionTTL
	if rawHours := get("SESSION_TTL_HOURS", ""); rawHours != "" {
		if hrs, err := strconv.Atoi(rawHours); err == nil && hrs > 0 {
			sessionTTL = time.Duration(hrs) * time.Hour
		}
	}

	origins := parseCSV(get("ALLOWED_ORIGINS", ""))
	if len(origins) == 0 {
		origins = append([]string(nil), DefaultAllowedOrigins...)
	}

	defaultMaxConns := int32(20)
	defaultMinConns := int32(2)
	if appEnv != EnvDevelopment {
		defaultMaxConns = 8
		defaultMinConns = 1
	}
	dbMaxConns := parseInt32WithDefault(get("DB_MAX_CONNS", ""), defaultMaxConns)
	if dbMaxConns < 1 {
		dbMaxConns = 1
	} else if dbMaxConns > 100 {
		dbMaxConns = 100
	}
	dbMinConns := parseInt32WithDefault(get("DB_MIN_CONNS", ""), defaultMinConns)
	if dbMinConns < 0 {
		dbMinConns = 0
	}
	if dbMinConns > dbMaxConns {
		dbMinConns = dbMaxConns
	}

	sandbox := strings.EqualFold(get("STRIPE_SANDBOX_MODE", ""), "true")
	if get("STRIPE_SANDBOX_MODE", "") == "" && appEnv == EnvDevelopment {
		sandbox = true
	}

	cfg := Config{
		Port:                    get("PORT", DefaultPort),
		AppEnv:                  appEnv,
		AuthMode:                authMode,
		SessionSecret:           sessionSecret,
		IntegrationMasterKey:    masterKey,
		CookieDomain:            get("COOKIE_DOMAIN", ""),
		SessionTTL:              sessionTTL,
		DatabaseURL:             get("DATABASE_URL", ""),
		MigrationDatabaseURL:    get("MIGRATION_DATABASE_URL", ""),
		DBMaxConns:              dbMaxConns,
		DBMinConns:              dbMinConns,
		GCPProjectID:            get("GCP_PROJECT_ID", ""),
		GCPRegion:               get("GCP_REGION", "us-east1"),
		AllowedOrigins:          origins,
		BaseDomain:              get("BASE_DOMAIN", get("APP_DOMAIN", "")),
		AdminBootstrapEmail:     get("ADMIN_BOOTSTRAP_EMAIL", ""),
		AdminBootstrapPassword:  get("ADMIN_BOOTSTRAP_PASSWORD", ""),
		AdminBootstrapName:      get("ADMIN_BOOTSTRAP_NAME", "Zook Astro Admin"),
		FirebaseProjectID:       get("FIREBASE_PROJECT_ID", ""),
		GoogleOAuthClientID:     get("GOOGLE_OAUTH_CLIENT_ID", ""),
		GoogleOAuthClientSecret: get("GOOGLE_OAUTH_CLIENT_SECRET", ""),
		GoogleOAuthRedirectURL:  get("GOOGLE_OAUTH_REDIRECT_URL", ""),
		StripeSecretKey:         get("STRIPE_SECRET_KEY", ""),
		StripeWebhookSecret:     get("STRIPE_WEBHOOK_SECRET", ""),
		StripePublishableKey:    get("STRIPE_PUBLISHABLE_KEY", ""),
		StripeSandboxMode:       sandbox,
		DemoLoginPassword:       get("DEMO_LOGIN_PASSWORD", ""),
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// IsDevelopment returns true strictly when APP_ENV is "development".
func (c Config) IsDevelopment() bool {
	return c.AppEnv == EnvDevelopment
}

// IsProduction returns true when APP_ENV is "production".
func (c Config) IsProduction() bool {
	return c.AppEnv == EnvProduction
}

// Validate enforces fail-closed security constraints outside development.
func (c Config) Validate() error {
	switch c.AppEnv {
	case EnvDevelopment, EnvStaging, EnvProduction:
	default:
		return fmt.Errorf("config: invalid APP_ENV %q (must be development, staging, or production)", c.AppEnv)
	}

	switch c.AuthMode {
	case AuthModeSession, AuthModeDevBypass:
	default:
		return fmt.Errorf("config: invalid AUTH_MODE %q (must be session or dev_bypass)", c.AuthMode)
	}

	if !c.IsDevelopment() {
		if c.AuthMode == AuthModeDevBypass {
			return errors.New("config: AUTH_MODE=dev_bypass is forbidden outside development")
		}
		if err := validateStrongSecret("SESSION_SECRET", c.SessionSecret); err != nil {
			return err
		}
		if err := validateStrongSecret("INTEGRATION_MASTER_KEY", c.IntegrationMasterKey); err != nil {
			return err
		}
		if strings.TrimSpace(c.DatabaseURL) == "" {
			return errors.New("config: DATABASE_URL is required outside development")
		}
	} else {
		if strings.TrimSpace(c.SessionSecret) == "" {
			return errors.New("config: SESSION_SECRET must not be empty")
		}
	}

	return nil
}

func validateStrongSecret(name, value string) error {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return fmt.Errorf("config: %s is required outside development", name)
	}
	lower := strings.ToLower(trimmed)
	if _, bad := insecureSecrets[lower]; bad ||
		strings.Contains(lower, "dev-session-secret") ||
		strings.Contains(lower, "not-for-prod") ||
		strings.Contains(lower, "changeme") ||
		strings.Contains(lower, "replace-me") {
		return fmt.Errorf("config: %s cannot use a development or placeholder secret outside development", name)
	}
	if len(trimmed) < minProductionSecretLen {
		return fmt.Errorf("config: %s must be at least %d characters outside development", name, minProductionSecretLen)
	}
	return nil
}

func parseInt32WithDefault(raw string, fallback int32) int32 {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return fallback
	}
	v, err := strconv.Atoi(trimmed)
	if err != nil {
		return fallback
	}
	return int32(v)
}

func parseCSV(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimRight(strings.TrimSpace(p), "/"); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

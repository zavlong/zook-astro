package config

import (
	"strings"
	"testing"
)

func envMap(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestLoadDevelopmentDefaults(t *testing.T) {
	cfg, err := LoadFromLookup(envMap(map[string]string{}))
	if err != nil {
		t.Fatalf("expected dev defaults to load cleanly, got: %v", err)
	}
	if !cfg.IsDevelopment() {
		t.Fatalf("expected development env, got %q", cfg.AppEnv)
	}
	if cfg.Port != DefaultPort {
		t.Errorf("Port = %q, want %q", cfg.Port, DefaultPort)
	}
	if cfg.SessionSecret != DefaultDevSessionSecret {
		t.Errorf("expected default dev session secret")
	}
	if cfg.IntegrationMasterKey != DefaultDevIntegrationMaster {
		t.Errorf("expected default dev integration master key")
	}
	if len(cfg.AllowedOrigins) < 4 {
		t.Errorf("expected default local origins, got %v", cfg.AllowedOrigins)
	}
}

func TestLoadProductionFailClosed(t *testing.T) {
	validProd := map[string]string{
		"APP_ENV":                "production",
		"AUTH_MODE":              "session",
		"SESSION_SECRET":         "prod-ultra-strong-secret-key-at-least-32-bytes-01",
		"INTEGRATION_MASTER_KEY": "prod-vault-master-key-at-least-32-bytes-02",
		"DATABASE_URL":           "postgres://zook_app:secret@db.internal:5432/zookastro?sslmode=require",
	}

	if cfg, err := LoadFromLookup(envMap(validProd)); err != nil {
		t.Fatalf("expected valid prod config to pass, got: %v", err)
	} else if !cfg.IsProduction() {
		t.Fatalf("expected IsProduction() == true")
	}

	cases := []struct {
		name     string
		override map[string]string
		wantErr  string
	}{
		{
			name:     "empty session secret",
			override: map[string]string{"SESSION_SECRET": ""},
			wantErr:  "SESSION_SECRET",
		},
		{
			name:     "short session secret",
			override: map[string]string{"SESSION_SECRET": "short-secret"},
			wantErr:  "32 characters",
		},
		{
			name:     "placeholder session secret",
			override: map[string]string{"SESSION_SECRET": "changeme-super-long-placeholder-secret-12345"},
			wantErr:  "placeholder",
		},
		{
			name:     "empty integration master key",
			override: map[string]string{"INTEGRATION_MASTER_KEY": ""},
			wantErr:  "INTEGRATION_MASTER_KEY",
		},
		{
			name:     "dev_bypass in production",
			override: map[string]string{"AUTH_MODE": "dev_bypass"},
			wantErr:  "dev_bypass",
		},
		{
			name:     "dev_bypass in staging",
			override: map[string]string{"APP_ENV": "staging", "AUTH_MODE": "dev_bypass"},
			wantErr:  "dev_bypass",
		},
		{
			name:     "missing DATABASE_URL in production",
			override: map[string]string{"DATABASE_URL": ""},
			wantErr:  "DATABASE_URL",
		},
		{
			name:     "invalid APP_ENV",
			override: map[string]string{"APP_ENV": "qa"},
			wantErr:  "APP_ENV",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := make(map[string]string, len(validProd))
			for k, v := range validProd {
				m[k] = v
			}
			for k, v := range tc.override {
				m[k] = v
			}
			_, err := LoadFromLookup(envMap(m))
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("error = %q, want substring %q", err.Error(), tc.wantErr)
			}
		})
	}
}

func TestAllowedOriginsParsing(t *testing.T) {
	cfg, err := LoadFromLookup(envMap(map[string]string{
		"ALLOWED_ORIGINS": "https://zook.astro/, https://admin.zook.astro ",
	}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(cfg.AllowedOrigins) != 2 ||
		cfg.AllowedOrigins[0] != "https://zook.astro" ||
		cfg.AllowedOrigins[1] != "https://admin.zook.astro" {
		t.Fatalf("unexpected AllowedOrigins: %#v", cfg.AllowedOrigins)
	}
}

func TestAppDomainFallbackAndDBPoolDefaults(t *testing.T) {
	devCfg, err := LoadFromLookup(envMap(map[string]string{
		"APP_DOMAIN": "zook.localhost",
	}))
	if err != nil {
		t.Fatalf("unexpected dev error: %v", err)
	}
	if devCfg.BaseDomain != "zook.localhost" {
		t.Errorf("BaseDomain = %q, want %q", devCfg.BaseDomain, "zook.localhost")
	}
	if devCfg.DBMaxConns != 20 || devCfg.DBMinConns != 2 {
		t.Errorf("dev pool = (%d, %d), want (20, 2)", devCfg.DBMaxConns, devCfg.DBMinConns)
	}
	if devCfg.GCPRegion != "us-east1" {
		t.Errorf("GCPRegion = %q, want %q", devCfg.GCPRegion, "us-east1")
	}

	precedenceCfg, err := LoadFromLookup(envMap(map[string]string{
		"BASE_DOMAIN": "primary.zook.astro",
		"APP_DOMAIN":  "fallback.zook.astro",
	}))
	if err != nil {
		t.Fatalf("unexpected precedence error: %v", err)
	}
	if precedenceCfg.BaseDomain != "primary.zook.astro" {
		t.Errorf("BaseDomain = %q, want %q", precedenceCfg.BaseDomain, "primary.zook.astro")
	}

	for _, env := range []string{"staging", "production"} {
		cfg, err := LoadFromLookup(envMap(map[string]string{
			"APP_ENV":                env,
			"SESSION_SECRET":         "cloud-ultra-strong-secret-key-at-least-32-bytes-01",
			"INTEGRATION_MASTER_KEY": "cloud-vault-master-key-at-least-32-bytes-02",
			"DATABASE_URL":           "postgres://zook_app:secret@10.142.0.2:5432/zookastro?sslmode=require",
		}))
		if err != nil {
			t.Fatalf("unexpected %s error: %v", env, err)
		}
		if cfg.DBMaxConns != 8 || cfg.DBMinConns != 1 {
			t.Errorf("%s pool = (%d, %d), want (8, 1)", env, cfg.DBMaxConns, cfg.DBMinConns)
		}
	}

	overrideCfg, err := LoadFromLookup(envMap(map[string]string{
		"DB_MAX_CONNS": "5",
		"DB_MIN_CONNS": "12",
	}))
	if err != nil {
		t.Fatalf("unexpected override error: %v", err)
	}
	if overrideCfg.DBMaxConns != 5 || overrideCfg.DBMinConns != 5 {
		t.Errorf("override pool = (%d, %d), want (5, 5)", overrideCfg.DBMaxConns, overrideCfg.DBMinConns)
	}
}

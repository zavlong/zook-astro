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

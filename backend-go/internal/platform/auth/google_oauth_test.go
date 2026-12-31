package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestAuthProvidersModePrecedenceAndVaultHotReload(t *testing.T) {
	var mu sync.RWMutex
	vaultMap := map[string]string{}
	lookup := func(k string) string {
		mu.RLock()
		defer mu.RUnlock()
		return vaultMap[k]
	}

	// 1. Development with simulator & neither OAuth nor Firebase -> dev_simulator.
	simOnlySvc := NewService(ServiceConfig{
		Store:         NewMemoryStore(),
		AppEnv:        "development",
		SessionSecret: "test-secret-at-least-32-bytes-long-0009",
		GoogleOAuth: GoogleOAuthConfig{
			AllowDevSimulator: true,
		},
	})
	simOnlyMux := http.NewServeMux()
	simOnlySvc.RegisterRoutes(simOnlyMux)

	checkMode := func(mux *http.ServeMux, wantMode string, wantEnabled, wantDemo bool) {
		t.Helper()
		rr := doJSON(t, mux, "GET", "/api/auth/providers", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("GET /api/auth/providers = %d, want 200", rr.Code)
		}
		var got AuthProvidersResponse
		if err := json.Unmarshal(rr.Body.Bytes(), &got); err != nil {
			t.Fatalf("decode providers: %v", err)
		}
		if got.GoogleMode != wantMode || got.GoogleEnabled != wantEnabled || got.DemoAccountsEnabled != wantDemo {
			t.Fatalf("providers = %+v, want mode=%q enabled=%v demo=%v", got, wantMode, wantEnabled, wantDemo)
		}
	}

	checkMode(simOnlyMux, GoogleModeDevSimulator, true, true)

	// 2. Development with FirebaseProjectID (and no OAuth creds) -> prefers real firebase popup.
	devSvc := NewService(ServiceConfig{
		Store:         NewMemoryStore(),
		AppEnv:        "development",
		SessionSecret: "test-secret-at-least-32-bytes-long-0010",
		GoogleOAuth: GoogleOAuthConfig{
			KeyLookup:         lookup,
			FirebaseProjectID: "zook-astro",
			AllowDevSimulator: true,
		},
	})
	devMux := http.NewServeMux()
	devSvc.RegisterRoutes(devMux)

	checkMode(devMux, GoogleModeFirebase, true, true)

	// 3. Vault hot-reload populates OAuth credentials -> switches to oauth immediately.
	mu.Lock()
	vaultMap["GOOGLE_OAUTH_CLIENT_ID"] = "12345.apps.googleusercontent.com"
	vaultMap["GOOGLE_OAUTH_CLIENT_SECRET"] = "GOCSPX-secret-value-123456"
	mu.Unlock()
	checkMode(devMux, GoogleModeOAuth, true, true)

	// 4. Production with FirebaseProjectID and no OAuth -> firebase (demo disabled).
	prodSvc := NewService(ServiceConfig{
		Store:         NewMemoryStore(),
		AppEnv:        "production",
		SessionSecret: "test-secret-at-least-32-bytes-long-0011",
		GoogleOAuth: GoogleOAuthConfig{
			FirebaseProjectID: "zook-astro",
			AllowDevSimulator: true, // ignored outside dev
		},
	})
	prodMux := http.NewServeMux()
	prodSvc.RegisterRoutes(prodMux)
	checkMode(prodMux, GoogleModeFirebase, true, false)

	// 5. Production with neither OAuth nor Firebase -> disabled.
	disabledSvc := NewService(ServiceConfig{
		Store:         NewMemoryStore(),
		AppEnv:        "production",
		SessionSecret: "test-secret-at-least-32-bytes-long-0012",
	})
	disabledMux := http.NewServeMux()
	disabledSvc.RegisterRoutes(disabledMux)
	checkMode(disabledMux, GoogleModeDisabled, false, false)
}

func TestGoogleOAuthCallbackVerifiedStateAndMFA(t *testing.T) {
	emailVerified := false
	mockGoogle := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "mock-at"})
		case "/userinfo":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"sub":            "oauth-sub-99",
				"email":          "navigator@zook.astro",
				"name":           "Navigator Kai",
				"picture":        "https://lh3.googleusercontent.com/kai.png",
				"email_verified": emailVerified,
			})
		}
	}))
	defer mockGoogle.Close()

	now := time.Date(2026, 12, 31, 5, 30, 0, 0, time.UTC)
	store := NewMemoryStore()
	svc := NewService(ServiceConfig{
		Store:         store,
		AppEnv:        "development",
		SessionSecret: "test-secret-at-least-32-bytes-long-0013",
		NowFn:         func() time.Time { return now },
		GoogleOAuth: GoogleOAuthConfig{
			ClientID:     "cid.apps.googleusercontent.com",
			ClientSecret: "csecret-123456",
			RedirectURL:  "http://zook.localhost/api/auth/google/callback",
			AuthURL:      mockGoogle.URL + "/auth",
			TokenURL:     mockGoogle.URL + "/token",
			UserInfoURL:  mockGoogle.URL + "/userinfo",
			HTTPClient:   mockGoogle.Client(),
		},
	})
	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)

	// Start sets zook_oauth_state cookie and redirects to Google consent URL.
	startReq := httptest.NewRequest(http.MethodGet, "/api/auth/google/start?next=/admin", nil)
	startRR := httptest.NewRecorder()
	mux.ServeHTTP(startRR, startReq)
	if startRR.Code != http.StatusFound {
		t.Fatalf("start status = %d, want 302", startRR.Code)
	}
	var stateCookie *http.Cookie
	for _, c := range startRR.Result().Cookies() {
		if c.Name == oauthStateCookieName {
			stateCookie = c
		}
	}
	if stateCookie == nil || stateCookie.Value == "" {
		t.Fatalf("expected %s cookie from start", oauthStateCookieName)
	}

	// Mismatched state cookie is rejected.
	badReq := httptest.NewRequest(http.MethodGet, "/api/auth/google/callback?code=c1&state=wrong-state", nil)
	badReq.AddCookie(stateCookie)
	badRR := httptest.NewRecorder()
	mux.ServeHTTP(badRR, badReq)
	if badRR.Code != http.StatusFound || !strings.Contains(badRR.Header().Get("Location"), "auth_error=invalid_oauth_state") {
		t.Fatalf("expected invalid_oauth_state redirect, got %d %q", badRR.Code, badRR.Header().Get("Location"))
	}

	// Unverified Google email is rejected.
	unverReq := httptest.NewRequest(http.MethodGet, "/api/auth/google/callback?code=c1&state="+stateCookie.Value, nil)
	unverReq.AddCookie(stateCookie)
	unverRR := httptest.NewRecorder()
	mux.ServeHTTP(unverRR, unverReq)
	if unverRR.Code != http.StatusFound || !strings.Contains(unverRR.Header().Get("Location"), "auth_error=oauth_failed") {
		t.Fatalf("expected unverified email rejection, got %d %q", unverRR.Code, unverRR.Header().Get("Location"))
	}

	// Verified email with MFA enabled redirects with mfa_challenge and NO session cookie.
	emailVerified = true
	if _, err := store.CreateUser(context.Background(), User{
		ID:             "u-oauth-mfa",
		Email:          "navigator@zook.astro",
		DisplayName:    "Navigator Kai",
		EmailVerified:  true,
		MFAEnabled:     true,
		MFAMethod:      MFAMethodEmailOTP,
		Status:         AccountStatusActive,
		SessionVersion: 1,
	}); err != nil {
		t.Fatalf("create user: %v", err)
	}
	mfaReq := httptest.NewRequest(http.MethodGet, "/api/auth/google/callback?code=c2&state="+stateCookie.Value, nil)
	mfaReq.AddCookie(stateCookie)
	mfaRR := httptest.NewRecorder()
	mux.ServeHTTP(mfaRR, mfaReq)
	loc := mfaRR.Header().Get("Location")
	if mfaRR.Code != http.StatusFound || !strings.HasPrefix(loc, "/admin?") || !strings.Contains(loc, "mfa_challenge=") {
		t.Fatalf("expected /admin MFA redirect, got %d %q", mfaRR.Code, loc)
	}
	for _, c := range mfaRR.Result().Cookies() {
		if c.Name == SessionCookieName && c.Value != "" {
			t.Fatalf("must not issue session cookie before MFA verification")
		}
	}
}

func TestGoogleDevLoginStrictly403OutsideDevelopment(t *testing.T) {
	// Allowed in development when simulator is enabled.
	devSvc := NewService(ServiceConfig{
		Store:         NewMemoryStore(),
		AppEnv:        "development",
		SessionSecret: "test-secret-at-least-32-bytes-long-0014",
		GoogleOAuth:   GoogleOAuthConfig{AllowDevSimulator: true},
	})
	devMux := http.NewServeMux()
	devSvc.RegisterRoutes(devMux)
	okRR := doJSON(t, devMux, "POST", "/api/auth/google/dev-login", map[string]string{
		"email":       "devpilot@gmail.com",
		"displayName": "Dev Pilot",
	})
	if okRR.Code != http.StatusOK {
		t.Fatalf("dev google login = %d, want 200 (body=%s)", okRR.Code, okRR.Body.String())
	}

	// Strictly 403 in staging & production even if AllowDevSimulator is true.
	for _, env := range []string{"staging", "production"} {
		svc := NewService(ServiceConfig{
			Store:         NewMemoryStore(),
			AppEnv:        env,
			SessionSecret: "test-secret-at-least-32-bytes-long-0015",
			GoogleOAuth:   GoogleOAuthConfig{AllowDevSimulator: true},
		})
		mux := http.NewServeMux()
		svc.RegisterRoutes(mux)
		rr := doJSON(t, mux, "POST", "/api/auth/google/dev-login", map[string]string{
			"email":       "devpilot@gmail.com",
			"displayName": "Dev Pilot",
		})
		if rr.Code != http.StatusForbidden {
			t.Fatalf("%s dev google login = %d, want 403", env, rr.Code)
		}
	}
}

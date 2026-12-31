package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func newTestAuthService(appEnv string, nowFn func() time.Time) (*Service, *MemoryStore, *http.ServeMux) {
	store := NewMemoryStore()
	svc := NewService(ServiceConfig{
		Store:         store,
		AppEnv:        appEnv,
		SessionSecret: "test-secret-at-least-32-bytes-long-0001",
		NowFn:         nowFn,
	})
	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)
	return svc, store, mux
}

func doJSON(t *testing.T, h http.Handler, method, path string, body any, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	return rr
}

func TestPasswordHashAndVerify(t *testing.T) {
	if _, err := HashPassword("short"); err == nil {
		t.Fatalf("expected error for short password")
	}
	h, err := HashPassword("CorrectHorseBattery99!")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if !strings.HasPrefix(h, "pbkdf2-sha256$210000$") {
		t.Fatalf("unexpected hash format: %q", h)
	}
	if ok, err := VerifyPassword("CorrectHorseBattery99!", h); err != nil || !ok {
		t.Fatalf("expected valid password verify, ok=%v err=%v", ok, err)
	}
	if ok, _ := VerifyPassword("WrongPassword123!", h); ok {
		t.Fatalf("expected wrong password to fail")
	}
}

func TestSignupLoginLockoutAndSessionVersionRevocation(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	svc, store, mux := newTestAuthService("development", func() time.Time { return now })

	// 1. Signup sets HttpOnly zook_session cookie.
	rr := doJSON(t, mux, "POST", "/api/auth/signup", map[string]string{
		"email":       "captain@zook.astro",
		"password":    "NebulaPass#2026",
		"displayName": "Captain Nova",
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("signup status = %d, body=%s", rr.Code, rr.Body.String())
	}
	cookies := rr.Result().Cookies()
	if len(cookies) == 0 || cookies[0].Name != SessionCookieName || !cookies[0].HttpOnly {
		t.Fatalf("expected HttpOnly %s cookie, got %+v", SessionCookieName, cookies)
	}
	sessionCookie := cookies[0]

	// 2. /api/auth/me succeeds with valid cookie.
	meRR := doJSON(t, mux, "GET", "/api/auth/me", nil, sessionCookie)
	if meRR.Code != http.StatusOK {
		t.Fatalf("me status = %d, body=%s", meRR.Code, meRR.Body.String())
	}

	// 3. Verify email via dev outbox token.
	ev, ok := svc.LastDevDelivery("email_verify", "captain@zook.astro")
	if !ok {
		t.Fatalf("expected email verification token in dev outbox")
	}
	verRR := doJSON(t, mux, "POST", "/api/auth/verify-email/confirm", map[string]string{"token": ev.Code})
	if verRR.Code != http.StatusOK {
		t.Fatalf("verify email status = %d", verRR.Code)
	}

	// 4. Logout-all bumps session_version -> old cookie immediately fails /me!
	laRR := doJSON(t, mux, "POST", "/api/auth/logout-all", nil, sessionCookie)
	if laRR.Code != http.StatusOK {
		t.Fatalf("logout-all status = %d", laRR.Code)
	}
	meAfter := doJSON(t, mux, "GET", "/api/auth/me", nil, sessionCookie)
	if meAfter.Code != http.StatusUnauthorized {
		t.Fatalf("expected revoked cookie to get 401, got %d", meAfter.Code)
	}

	// 5. 5 failed login attempts trigger 15-minute lockout (429).
	for i := 1; i <= 4; i++ {
		bad := doJSON(t, mux, "POST", "/api/auth/login", map[string]string{
			"email":    "captain@zook.astro",
			"password": "WrongPassword99!",
		})
		if bad.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: want 401, got %d", i, bad.Code)
		}
	}
	fifth := doJSON(t, mux, "POST", "/api/auth/login", map[string]string{
		"email":    "captain@zook.astro",
		"password": "WrongPassword99!",
	})
	if fifth.Code != http.StatusTooManyRequests {
		t.Fatalf("5th failed attempt: want 429 lockout, got %d", fifth.Code)
	}
	// Correct password is still locked during 15-minute window.
	locked := doJSON(t, mux, "POST", "/api/auth/login", map[string]string{
		"email":    "captain@zook.astro",
		"password": "NebulaPass#2026",
	})
	if locked.Code != http.StatusTooManyRequests {
		t.Fatalf("expected locked account to reject valid password with 429, got %d", locked.Code)
	}

	// Advance clock 16 minutes -> login succeeds again.
	now = now.Add(16 * time.Minute)
	okLogin := doJSON(t, mux, "POST", "/api/auth/login", map[string]string{
		"email":    "captain@zook.astro",
		"password": "NebulaPass#2026",
	})
	if okLogin.Code != http.StatusOK {
		t.Fatalf("login after lockout expiry failed: %d %s", okLogin.Code, okLogin.Body.String())
	}
	freshCookie := okLogin.Result().Cookies()[0]

	// 6. Account suspension immediately revokes active sessions.
	u, _, _ := store.GetUserByEmail(context.Background(), "captain@zook.astro")
	u.Status = AccountStatusSuspended
	_, _ = store.UpdateUser(context.Background(), u)
	suspRR := doJSON(t, mux, "GET", "/api/auth/me", nil, freshCookie)
	if suspRR.Code != http.StatusForbidden {
		t.Fatalf("expected suspended account to get 403, got %d", suspRR.Code)
	}
}

func TestEmailOTPMFAAndRecoveryCodes(t *testing.T) {
	now := time.Date(2026, 12, 25, 13, 0, 0, 0, time.UTC)
	svc, _, mux := newTestAuthService("development", func() time.Time { return now })

	rr := doJSON(t, mux, "POST", "/api/auth/signup", map[string]string{
		"email":    "mfa@zook.astro",
		"password": "Starlight#2026",
	})
	cookie := rr.Result().Cookies()[0]

	// Setup MFA -> emits OTP.
	setupRR := doJSON(t, mux, "POST", "/api/auth/mfa/setup", nil, cookie)
	if setupRR.Code != http.StatusOK {
		t.Fatalf("mfa setup status = %d", setupRR.Code)
	}
	otp, ok := svc.LastDevDelivery("mfa_otp", "mfa@zook.astro")
	if !ok {
		t.Fatalf("missing MFA setup OTP")
	}

	// Enable MFA -> returns 8 single-use recovery codes.
	enableRR := doJSON(t, mux, "POST", "/api/auth/mfa/enable", map[string]string{"code": otp.Code}, cookie)
	if enableRR.Code != http.StatusOK {
		t.Fatalf("mfa enable status = %d body=%s", enableRR.Code, enableRR.Body.String())
	}
	var enableResp struct {
		RecoveryCodes []string `json:"recoveryCodes"`
	}
	_ = json.Unmarshal(enableRR.Body.Bytes(), &enableResp)
	if len(enableResp.RecoveryCodes) != 8 {
		t.Fatalf("expected 8 recovery codes, got %d", len(enableResp.RecoveryCodes))
	}

	// Login now demands MFA challenge.
	loginRR := doJSON(t, mux, "POST", "/api/auth/login", map[string]string{
		"email":    "mfa@zook.astro",
		"password": "Starlight#2026",
	})
	var loginResp AuthResult
	_ = json.Unmarshal(loginRR.Body.Bytes(), &loginResp)
	if !loginResp.MFARequired || loginResp.MFAChallengeToken == "" {
		t.Fatalf("expected MFARequired challenge, got %+v", loginResp)
	}

	// Verify using single-use recovery code #0.
	verifyRR := doJSON(t, mux, "POST", "/api/auth/mfa/verify", map[string]string{
		"challengeToken": loginResp.MFAChallengeToken,
		"code":           enableResp.RecoveryCodes[0],
	})
	if verifyRR.Code != http.StatusOK {
		t.Fatalf("mfa recovery verify failed: %d %s", verifyRR.Code, verifyRR.Body.String())
	}

	// Reusing recovery code #0 must fail!
	reuseRR := doJSON(t, mux, "POST", "/api/auth/mfa/verify", map[string]string{
		"challengeToken": loginResp.MFAChallengeToken,
		"code":           enableResp.RecoveryCodes[0],
	})
	if reuseRR.Code != http.StatusUnauthorized {
		t.Fatalf("expected reused recovery code to fail with 401, got %d", reuseRR.Code)
	}
}

func TestDemoSessionStrictly403OutsideDevelopment(t *testing.T) {
	_, _, devMux := newTestAuthService("development", nil)
	devRR := doJSON(t, devMux, "POST", "/api/auth/demo-session", map[string]string{})
	if devRR.Code != http.StatusOK {
		t.Fatalf("dev demo-session want 200, got %d", devRR.Code)
	}

	for _, env := range []string{"production", "staging"} {
		_, _, prodMux := newTestAuthService(env, nil)
		rr := doJSON(t, prodMux, "POST", "/api/auth/demo-session", map[string]string{})
		if rr.Code != http.StatusForbidden {
			t.Fatalf("%s demo-session want strictly 403, got %d", env, rr.Code)
		}
	}
}

func TestBootstrapSuperAdminIdempotentAndPasswordResetRevokesSessions(t *testing.T) {
	svc, _, mux := newTestAuthService("development", nil)
	ctx := context.Background()

	u1, err := svc.BootstrapSuperAdmin(ctx, "admin@zook.astro", "SuperSecret#2026", "Admiral")
	if err != nil {
		t.Fatalf("BootstrapSuperAdmin failed: %v", err)
	}
	u2, err := svc.BootstrapSuperAdmin(ctx, "admin@zook.astro", "SuperSecret#2026", "Admiral")
	if err != nil {
		t.Fatalf("second BootstrapSuperAdmin failed: %v", err)
	}
	if u1.ID != u2.ID || u2.PlatformRole != PlatformRoleSuperAdmin {
		t.Fatalf("idempotency failed: u1=%+v u2=%+v", u1, u2)
	}

	loginRR := doJSON(t, mux, "POST", "/api/auth/login", map[string]string{
		"email":    "admin@zook.astro",
		"password": "SuperSecret#2026",
	})
	cookie := loginRR.Result().Cookies()[0]

	_ = doJSON(t, mux, "POST", "/api/auth/password-reset/request", map[string]string{"email": "admin@zook.astro"})
	resetDev, ok := svc.LastDevDelivery("password_reset", "admin@zook.astro")
	if !ok {
		t.Fatalf("expected password reset delivery")
	}
	resRR := doJSON(t, mux, "POST", "/api/auth/password-reset/confirm", map[string]string{
		"token":       resetDev.Code,
		"newPassword": "BrandNewSecret#2027",
	})
	if resRR.Code != http.StatusOK {
		t.Fatalf("password reset confirm failed: %d %s", resRR.Code, resRR.Body.String())
	}

	// Old session cookie must now be revoked via bumped session_version!
	if rr := doJSON(t, mux, "GET", "/api/auth/me", nil, cookie); rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after password reset, got %d", rr.Code)
	}
}

func TestGoogleOAuthCallbackOffline(t *testing.T) {
	mockGoogle := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "mock-google-at"})
		case "/userinfo":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"sub":            "google-sub-42",
				"email":          "astro@gmail.com",
				"name":           "Astro Explorer",
				"email_verified": true,
			})
		}
	}))
	defer mockGoogle.Close()

	store := NewMemoryStore()
	svc := NewService(ServiceConfig{
		Store:         store,
		AppEnv:        "development",
		SessionSecret: "test-secret-at-least-32-bytes-long-0002",
		GoogleOAuth: GoogleOAuthConfig{
			ClientID:     "gid",
			ClientSecret: "gsecret",
			RedirectURL:  "http://zook.localhost:18180/api/auth/google/callback",
			AuthURL:      mockGoogle.URL + "/auth",
			TokenURL:     mockGoogle.URL + "/token",
			UserInfoURL:  mockGoogle.URL + "/userinfo",
			HTTPClient:   mockGoogle.Client(),
		},
	})

	authURL, state, err := svc.StartGoogleOAuth("/galaxy")
	if err != nil || !strings.Contains(authURL, "client_id=gid") {
		t.Fatalf("StartGoogleOAuth failed: url=%q err=%v", authURL, err)
	}
	res, nextPath, err := svc.HandleGoogleOAuthCallback(context.Background(), "auth-code-123", state)
	if err != nil {
		t.Fatalf("HandleGoogleOAuthCallback failed: %v", err)
	}
	if res.User == nil || res.User.Email != "astro@gmail.com" || nextPath != "/galaxy" {
		t.Fatalf("unexpected oauth result: %+v next=%q", res, nextPath)
	}
}

func TestSessionCookieNameLegacyFallbackAndLogoutClear(t *testing.T) {
	now := time.Date(2026, 12, 31, 7, 0, 0, 0, time.UTC)
	_, _, mux := newTestAuthService("development", func() time.Time { return now })

	// 1. Signup emits a single HttpOnly __session cookie.
	rr := doJSON(t, mux, "POST", "/api/auth/signup", map[string]string{
		"email":       "firebase@zook.astro",
		"password":    "StarlightPass#2026",
		"displayName": "Commander Sol",
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("signup status = %d, body=%s", rr.Code, rr.Body.String())
	}
	cookies := rr.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != "__session" || !cookies[0].HttpOnly {
		t.Fatalf("expected single HttpOnly __session cookie, got %+v", cookies)
	}
	primary := cookies[0]

	// 2. Legacy zook_session cookie is still accepted for GET /api/auth/me.
	legacy := &http.Cookie{Name: LegacySessionCookieName, Value: primary.Value}
	if me := doJSON(t, mux, "GET", "/api/auth/me", nil, legacy); me.Code != http.StatusOK {
		t.Fatalf("expected legacy %s cookie to authenticate /me, got %d (%s)", LegacySessionCookieName, me.Code, me.Body.String())
	}

	// 3. __session takes precedence over an invalid legacy zook_session cookie.
	badLegacy := &http.Cookie{Name: LegacySessionCookieName, Value: "stale.invalid"}
	if me := doJSON(t, mux, "GET", "/api/auth/me", nil, primary, badLegacy); me.Code != http.StatusOK {
		t.Fatalf("expected __session to take precedence over invalid legacy cookie, got %d", me.Code)
	}

	// 4. Logout clears both __session and legacy zook_session.
	logoutRR := doJSON(t, mux, "POST", "/api/auth/logout", nil, primary)
	if logoutRR.Code != http.StatusOK {
		t.Fatalf("logout status = %d", logoutRR.Code)
	}
	cleared := map[string]bool{}
	for _, c := range logoutRR.Result().Cookies() {
		if c.MaxAge < 0 && c.Value == "" {
			cleared[c.Name] = true
		}
	}
	if !cleared[SessionCookieName] || !cleared[LegacySessionCookieName] {
		t.Fatalf("expected logout to clear both %s and %s, got %+v", SessionCookieName, LegacySessionCookieName, logoutRR.Result().Cookies())
	}
}

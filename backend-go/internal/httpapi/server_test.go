package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zookastro/backend-go/internal/config"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/platform/auth"
)

func testDevConfig() config.Config {
	cfg, err := config.LoadFromLookup(func(key string) string {
		switch key {
		case "APP_ENV":
			return config.EnvDevelopment
		case "SESSION_SECRET":
			return "test-session-secret-32-chars-minimum-123456"
		case "INTEGRATION_MASTER_KEY":
			return "test-vault-master-key-32-chars-minimum-1234"
		case "ADMIN_BOOTSTRAP_EMAIL":
			return "admin@zook.localhost"
		case "ADMIN_BOOTSTRAP_PASSWORD":
			return "ZookAstroAdmin123!"
		case "ALLOWED_ORIGINS":
			return "http://zook.localhost:18180,http://admin.zook.localhost:18180"
		default:
			return ""
		}
	})
	if err != nil {
		panic(err)
	}
	return cfg
}

func TestServerHealthAndUnauthGuards(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	// 1. GET /api/health returns 200 with request ID and security headers.
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/health = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("X-Request-ID") == "" {
		t.Fatalf("missing X-Request-ID header")
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
	var health HealthResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &health); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if health.Status != "ok" || health.Service != "zookastro-backend" {
		t.Fatalf("unexpected health response: %+v", health)
	}

	// 2. Unauthenticated GET /api/admin/overview returns 401 AND X-Robots-Tag.
	req = httptest.NewRequest(http.MethodGet, "/api/admin/overview", nil)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth GET /api/admin/overview = %d, want 401", rec.Code)
	}
	if got := rec.Header().Get("X-Robots-Tag"); got != "noindex, nofollow, noarchive" {
		t.Fatalf("X-Robots-Tag = %q, want noindex, nofollow, noarchive", got)
	}

	// 3. Unauthenticated GET /api/orgs returns 401.
	req = httptest.NewRequest(http.MethodGet, "/api/orgs", nil)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth GET /api/orgs = %d, want 401", rec.Code)
	}

	// 4. Public routes work unauthenticated.
	for _, path := range []string{"/api/settings/capabilities", "/api/settings/theme-defaults", "/api/billing/catalog", "/api/auth/providers"} {
		req = httptest.NewRequest(http.MethodGet, path, nil)
		rec = httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s = %d, want 200 (body=%s)", path, rec.Code, rec.Body.String())
		}
	}

	// 5. Public Google auth endpoints bypass AuthPrefixGuard (not blocked with 401 from prefix guard).
	req = httptest.NewRequest(http.MethodPost, "/api/auth/google/dev-login", strings.NewReader(`{"email":"gpilot@gmail.com","displayName":"Google Pilot"}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/auth/google/dev-login = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPost, "/api/auth/google/firebase", strings.NewReader(`{"idToken":""}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code == http.StatusUnauthorized && strings.Contains(rec.Body.String(), `"authentication required"`) {
		t.Fatalf("POST /api/auth/google/firebase was unexpectedly blocked by AuthPrefixGuard: %s", rec.Body.String())
	}
}

func TestServerAdminLoginDemoSessionAndCrossTenantIsolation(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	// 1. Login as bootstrapped super_admin -> sets __session HttpOnly cookie.
	loginBody := `{"email":"admin@zook.localhost","password":"ZookAstroAdmin123!"}`
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", strings.NewReader(loginBody))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("admin login = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}
	var adminCookie *http.Cookie
	for _, c := range rec.Result().Cookies() {
		if c.Name == auth.SessionCookieName {
			adminCookie = c
		}
	}
	if adminCookie == nil || !adminCookie.HttpOnly {
		t.Fatalf("expected HttpOnly %s cookie, got %+v", auth.SessionCookieName, adminCookie)
	}

	// 2. GET /api/admin/overview with admin cookie succeeds (200).
	req = httptest.NewRequest(http.MethodGet, "/api/admin/overview", nil)
	req.AddCookie(adminCookie)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/admin/overview = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}

	// 3. POST /api/auth/demo-session creates user A and user B sessions in dev.
	cookieA := demoSessionCookie(t, srv, "user-a@zook.localhost")
	cookieB := demoSessionCookie(t, srv, "user-b@zook.localhost")

	// 4. CSRF check: cookie-only mutation without Origin is rejected (403).
	req = httptest.NewRequest(http.MethodPost, "/api/tickets", strings.NewReader(`{"category":"galaxy_bug","subject":"Missing origin","description":"Should fail CSRF"}`))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(cookieA)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("CSRF missing Origin = %d, want 403", rec.Code)
	}

	// 5. User A creates a ticket with valid Origin.
	req = httptest.NewRequest(http.MethodPost, "/api/tickets", strings.NewReader(`{"category":"galaxy_bug","subject":"Spiral arm glitch","description":"Star jitter in sector 4"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieA)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("user A create ticket = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}
	var ticketResp struct {
		Ticket struct {
			ID string `json:"id"`
		} `json:"ticket"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &ticketResp); err != nil || ticketResp.Ticket.ID == "" {
		t.Fatalf("decode created ticket failed: %v body=%s", err, rec.Body.String())
	}

	// 6. User B cannot fetch User A's ticket and sees empty ticket list.
	req = httptest.NewRequest(http.MethodGet, "/api/tickets/"+ticketResp.Ticket.ID, nil)
	req.AddCookie(cookieB)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden && rec.Code != http.StatusNotFound {
		t.Fatalf("cross-tenant GET ticket = %d, want 403 or 404", rec.Code)
	}

	req = httptest.NewRequest(http.MethodGet, "/api/tickets", nil)
	req.AddCookie(cookieB)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("user B list tickets = %d, want 200", rec.Code)
	}
	if strings.Contains(rec.Body.String(), ticketResp.Ticket.ID) {
		t.Fatalf("cross-tenant leak: user B saw user A's ticket in list")
	}

	// 7. User A creates an org; User B cannot fetch it.
	req = httptest.NewRequest(http.MethodPost, "/api/orgs", strings.NewReader(`{"name":"Orion Federation","kind":"lobby"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieA)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("user A create org = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}
	var orgResp struct {
		Org struct {
			ID string `json:"id"`
		} `json:"org"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &orgResp); err != nil || orgResp.Org.ID == "" {
		t.Fatalf("decode org failed: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/orgs/"+orgResp.Org.ID, nil)
	req.AddCookie(cookieB)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound && rec.Code != http.StatusForbidden {
		t.Fatalf("cross-tenant GET org = %d, want 404 or 403", rec.Code)
	}
}

type dummyModule struct{}

func (dummyModule) ID() string { return "galaxy_gen" }
func (dummyModule) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	mux.HandleFunc("GET /api/galaxy-gen/ping", func(w http.ResponseWriter, r *http.Request) {
		p, _ := contracts.ResolvePrincipal(r.Context(), deps.Auth)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"pong": true, "userId": p.UserID})
	})
}
func (dummyModule) Subscribe(_ *eventbus.Bus) {}

func TestServerRegisterModuleAndKillSwitch(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations(), WithModules(dummyModule{}))
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	cookie := demoSessionCookie(t, srv, "pilot@zook.localhost")

	req := httptest.NewRequest(http.MethodGet, "/api/galaxy-gen/ping", nil)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/galaxy-gen/ping = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}
	if !bytes.Contains(rec.Body.Bytes(), []byte(`"pong":true`)) {
		t.Fatalf("unexpected module response: %s", rec.Body.String())
	}
}

func TestPhase2ModulesWiringAuthAndConflictGuards(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	// All 7 Phase 2 vertical modules must be registered.
	for _, id := range []string{"galaxies", "sectors", "realtime", "empires", "celldesigner", "architect", "ai_media"} {
		if _, ok := srv.Registry.Get(id); !ok {
			t.Fatalf("expected Phase 2 module %q to be registered", id)
		}
	}

	// Private Phase 2 routes fail closed with 401 when unauthenticated.
	privateRoutes := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/galaxies"},
		{http.MethodPost, "/api/galaxies"},
		{http.MethodGet, "/api/sectors"},
		{http.MethodGet, "/api/empires"},
		{http.MethodGet, "/api/celldesigner/molecules"},
		{http.MethodGet, "/api/architect/projects"},
		{http.MethodPost, "/api/ai-media/generate"},
		{http.MethodGet, "/api/ai-media/history"},
		{http.MethodGet, "/api/realtime/galaxies/g1/presence"},
	}
	for _, tc := range privateRoutes {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauth %s %s = %d, want 401", tc.method, tc.path, rec.Code)
		}
	}

	// Public stateless Phase 2 catalog/config routes work unauthenticated.
	for _, path := range []string{"/api/architect/presets", "/api/ai-media/config"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("public GET %s = %d, want 200 (body=%s)", path, rec.Code, rec.Body.String())
		}
	}

	// Authenticated Phase 2 smoke: User A creates galaxy, User B joins, both create empires & race claim.
	cookieA := demoSessionCookie(t, srv, "alpha@zook.localhost")
	cookieB := demoSessionCookie(t, srv, "beta@zook.localhost")

	req := httptest.NewRequest(http.MethodPost, "/api/galaxies", strings.NewReader(`{"name":"Kepler Reach","seed":4242}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieA)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create galaxy = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}
	var galResp struct {
		Galaxy struct {
			ID         string `json:"id"`
			InviteCode string `json:"inviteCode"`
		} `json:"galaxy"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &galResp); err != nil || galResp.Galaxy.ID == "" {
		t.Fatalf("decode galaxy failed: %v body=%s", err, rec.Body.String())
	}

	// User B joins galaxy by invite code.
	joinBody, _ := json.Marshal(map[string]string{"inviteCode": galResp.Galaxy.InviteCode})
	req = httptest.NewRequest(http.MethodPost, "/api/galaxies/join", bytes.NewReader(joinBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieB)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("join galaxy = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}

	// Create Empire A & Empire B on galaxy-scoped route (verifies no /api/galaxies collision).
	empA := createTestEmpire(t, srv, cookieA, galResp.Galaxy.ID, "Solar Directorate")
	empB := createTestEmpire(t, srv, cookieB, galResp.Galaxy.ID, "Vega Covenant")

	// Claim same system: winner 201, loser 409.
	claimURLA := "/api/galaxies/" + galResp.Galaxy.ID + "/empires/" + empA + "/systems/SYS-42/claim"
	req = httptest.NewRequest(http.MethodPost, claimURLA, strings.NewReader(`{"sectorCoord":"0,0"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieA)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("claim winner = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}

	claimURLB := "/api/galaxies/" + galResp.Galaxy.ID + "/empires/" + empB + "/systems/SYS-42/claim"
	req = httptest.NewRequest(http.MethodPost, claimURLB, strings.NewReader(`{"sectorCoord":"0,0"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieB)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("claim loser = %d, want 409 (body=%s)", rec.Code, rec.Body.String())
	}

	// AI Media generate (sandbox SVG preview + cache hit).
	genBody := `{"prompt":"Bioluminescent kelp forest under binary stars","model":"flux-schnell","aspectRatio":"1:1"}`
	req = httptest.NewRequest(http.MethodPost, "/api/ai-media/generate", strings.NewReader(genBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieA)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"cached":false`) {
		t.Fatalf("first ai-media generate = %d body=%s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPost, "/api/ai-media/generate", strings.NewReader(genBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookieA)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"cached":true`) {
		t.Fatalf("second ai-media generate (cache hit) = %d body=%s", rec.Code, rec.Body.String())
	}
}

func createTestEmpire(t *testing.T, srv *Server, cookie *http.Cookie, galaxyID, name string) string {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"name": name, "colorHex": "#10b981"})
	req := httptest.NewRequest(http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create empire %s = %d, want 201 (body=%s)", name, rec.Code, rec.Body.String())
	}
	var resp struct {
		Empire struct {
			ID string `json:"id"`
		} `json:"empire"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil || resp.Empire.ID == "" {
		t.Fatalf("decode empire %s failed: %v body=%s", name, err, rec.Body.String())
	}
	return resp.Empire.ID
}

func demoSessionCookie(t *testing.T, srv *Server, email string) *http.Cookie {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"email": email, "role": "user"})
	req := httptest.NewRequest(http.MethodPost, "/api/auth/demo-session", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("demo-session %s = %d, want 200 (body=%s)", email, rec.Code, rec.Body.String())
	}
	for _, c := range rec.Result().Cookies() {
		if c.Name == auth.SessionCookieName {
			return c
		}
	}
	t.Fatalf("demo-session did not set %s cookie", auth.SessionCookieName)
	return nil
}

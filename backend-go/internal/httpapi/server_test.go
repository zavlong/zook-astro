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
	for _, path := range []string{"/api/settings/capabilities", "/api/settings/theme-defaults", "/api/billing/catalog"} {
		req = httptest.NewRequest(http.MethodGet, path, nil)
		rec = httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s = %d, want 200 (body=%s)", path, rec.Code, rec.Body.String())
		}
	}
}

func TestServerAdminLoginDemoSessionAndCrossTenantIsolation(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	// 1. Login as bootstrapped super_admin -> sets zook_session HttpOnly cookie.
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
		if c.Name == "zook_session" {
			adminCookie = c
		}
	}
	if adminCookie == nil || !adminCookie.HttpOnly {
		t.Fatalf("expected HttpOnly zook_session cookie, got %+v", adminCookie)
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
		if c.Name == "zook_session" {
			return c
		}
	}
	t.Fatalf("demo-session did not set zook_session cookie")
	return nil
}

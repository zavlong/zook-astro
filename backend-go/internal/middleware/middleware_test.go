package middleware

import (
	"bufio"
	"compress/gzip"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCORSAllowlistAndCredentials(t *testing.T) {
	h := CORS(DefaultDevOrigins, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Allowed origin gets credentialed headers.
	req := httptest.NewRequest(http.MethodOptions, "/api/orgs", nil)
	req.Header.Set("Origin", "http://admin.zook.localhost:18180")
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusNoContent {
		t.Fatalf("preflight status = %d, want 204", rr.Code)
	}
	if rr.Header().Get("Access-Control-Allow-Origin") != "http://admin.zook.localhost:18180" ||
		rr.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatalf("missing expected CORS headers: %+v", rr.Header())
	}

	// Disallowed origin gets 403 on preflight and no ACAO header.
	bad := httptest.NewRequest(http.MethodOptions, "/api/orgs", nil)
	bad.Header.Set("Origin", "https://evil.example.com")
	badRR := httptest.NewRecorder()
	h.ServeHTTP(badRR, bad)
	if badRR.Code != http.StatusForbidden || badRR.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("disallowed origin not rejected cleanly: code=%d acao=%q", badRR.Code, badRR.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestSecurityHeadersAndAdminNoIndex(t *testing.T) {
	h := SecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Regular API route has baseline headers but NO X-Robots-Tag.
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if rr.Header().Get("X-Content-Type-Options") != "nosniff" ||
		rr.Header().Get("X-Frame-Options") != "DENY" ||
		rr.Header().Get("Referrer-Policy") != "strict-origin-when-cross-origin" {
		t.Fatalf("missing baseline security headers: %+v", rr.Header())
	}
	if rr.Header().Get("X-Robots-Tag") != "" {
		t.Fatalf("unexpected X-Robots-Tag on non-admin path: %q", rr.Header().Get("X-Robots-Tag"))
	}

	// /api/admin and /admin get X-Robots-Tag: noindex, nofollow, noarchive.
	for _, p := range []string{"/api/admin", "/api/admin/overview", "/admin", "/admin/vault"} {
		adm := httptest.NewRecorder()
		h.ServeHTTP(adm, httptest.NewRequest(http.MethodGet, p, nil))
		if got := adm.Header().Get("X-Robots-Tag"); got != "noindex, nofollow, noarchive" {
			t.Errorf("path %q: X-Robots-Tag = %q, want noindex, nofollow, noarchive", p, got)
		}
	}
}

func TestGzipAndObservabilityHook(t *testing.T) {
	var recordedMethod, recordedPath string
	var recordedStatus int
	var recordedDur time.Duration

	rec := LatencyRecorderFunc(func(method, path string, statusCode int, duration time.Duration) {
		recordedMethod = method
		recordedPath = path
		recordedStatus = statusCode
		recordedDur = duration
	})

	h := RequestIDAndMetrics(rec, Gzip(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if RequestIDFromContext(r.Context()) == "" {
			t.Errorf("expected request ID in context")
		}
		WriteJSON(w, http.StatusCreated, map[string]string{"galaxy": "andromeda"})
	})))

	req := httptest.NewRequest(http.MethodPost, "/api/galaxies", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)

	if rr.Header().Get("X-Request-ID") == "" {
		t.Fatalf("expected X-Request-ID response header")
	}
	if rr.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip Content-Encoding")
	}
	gz, err := gzip.NewReader(rr.Body)
	if err != nil {
		t.Fatalf("gzip reader: %v", err)
	}
	defer gz.Close()
	body, _ := io.ReadAll(gz)
	if !strings.Contains(string(body), "andromeda") {
		t.Fatalf("unexpected decompressed body: %q", string(body))
	}
	if recordedMethod != http.MethodPost || recordedPath != "/api/galaxies" || recordedStatus != http.StatusCreated || recordedDur < 0 {
		t.Fatalf("unexpected telemetry record: %s %s %d %v", recordedMethod, recordedPath, recordedStatus, recordedDur)
	}
}

func TestAuthPrefixGuardAndRBACMiddlewares(t *testing.T) {
	mockAuth := AuthenticatorFunc(func(_ context.Context, r *http.Request) (Principal, error) {
		tok := r.Header.Get("Authorization")
		switch tok {
		case "Bearer super":
			return Principal{UserID: "u-admin", PlatformRole: "super_admin"}, nil
		case "Bearer player":
			return Principal{UserID: "u-player", PlatformRole: "user"}, nil
		default:
			return Principal{}, errors.New("unauthorized")
		}
	})

	mockOrgResolver := OrgResolverFunc(func(_ context.Context, p Principal, orgID string) (OrgContext, error) {
		if p.UserID == "u-admin" {
			return OrgContext{OrgID: orgID, Role: "owner"}, nil
		}
		if p.UserID == "u-player" && orgID == "org-1" {
			return OrgContext{OrgID: orgID, Role: "player"}, nil
		}
		return OrgContext{}, errors.New("not a member")
	})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mux.HandleFunc("GET /api/shares/abc", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mux.Handle("GET /api/admin/vault", RequirePlatformRole("super_admin")(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})))
	mux.Handle("POST /api/orgs/{orgId}/kick", RequireOrgRole(mockOrgResolver, "owner", "officer")(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})))

	guarded := AuthPrefixGuard(AuthPrefixGuardConfig{
		Authenticator:  mockAuth,
		AllowedOrigins: DefaultDevOrigins,
	}, mux)

	// 1. Public endpoints pass without auth.
	for _, p := range []string{"/api/health", "/api/shares/abc"} {
		rr := httptest.NewRecorder()
		guarded.ServeHTTP(rr, httptest.NewRequest(http.MethodGet, p, nil))
		if rr.Code != http.StatusOK {
			t.Fatalf("public path %q got %d, want 200", p, rr.Code)
		}
	}

	// 2. Unauthenticated protected route fails closed with 401.
	unauth := httptest.NewRecorder()
	guarded.ServeHTTP(unauth, httptest.NewRequest(http.MethodGet, "/api/admin/vault", nil))
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauth protected path got %d, want 401", unauth.Code)
	}

	// 3. Normal user blocked from super_admin route with 403.
	reqPlayerAdmin := httptest.NewRequest(http.MethodGet, "/api/admin/vault", nil)
	reqPlayerAdmin.Header.Set("Authorization", "Bearer player")
	rrPA := httptest.NewRecorder()
	guarded.ServeHTTP(rrPA, reqPlayerAdmin)
	if rrPA.Code != http.StatusForbidden {
		t.Fatalf("player on super_admin route got %d, want 403", rrPA.Code)
	}

	// 4. Super admin allowed on super_admin route.
	reqSuper := httptest.NewRequest(http.MethodGet, "/api/admin/vault", nil)
	reqSuper.Header.Set("Authorization", "Bearer super")
	rrSA := httptest.NewRecorder()
	guarded.ServeHTTP(rrSA, reqSuper)
	if rrSA.Code != http.StatusOK {
		t.Fatalf("super_admin route got %d, want 200", rrSA.Code)
	}

	// 5. Player blocked from owner/officer org action; owner allowed.
	reqKickPlayer := httptest.NewRequest(http.MethodPost, "/api/orgs/org-1/kick", nil)
	reqKickPlayer.Header.Set("Authorization", "Bearer player")
	rrKP := httptest.NewRecorder()
	guarded.ServeHTTP(rrKP, reqKickPlayer)
	if rrKP.Code != http.StatusForbidden {
		t.Fatalf("player kick got %d, want 403", rrKP.Code)
	}

	reqKickOwner := httptest.NewRequest(http.MethodPost, "/api/orgs/org-1/kick", nil)
	reqKickOwner.Header.Set("Authorization", "Bearer super")
	rrKO := httptest.NewRecorder()
	guarded.ServeHTTP(rrKO, reqKickOwner)
	if rrKO.Code != http.StatusOK {
		t.Fatalf("owner kick got %d, want 200", rrKO.Code)
	}

	// 6. Cross-origin cookie-authenticated mutating request blocked by CSRF guard with 403.
	csrfReq := httptest.NewRequest(http.MethodPost, "/api/orgs/org-1/kick", nil)
	csrfReq.AddCookie(&http.Cookie{Name: "zook_session", Value: "fake-cookie"})
	csrfReq.Header.Set("Origin", "https://attacker.example")
	csrfRR := httptest.NewRecorder()
	guarded.ServeHTTP(csrfRR, csrfReq)
	if csrfRR.Code != http.StatusForbidden {
		t.Fatalf("cross-origin cookie POST got %d, want 403", csrfRR.Code)
	}
}

type hijackableRecorder struct {
	*httptest.ResponseRecorder
	hijacked bool
}

func (h *hijackableRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h.hijacked = true
	c1, c2 := net.Pipe()
	_ = c2.Close()
	return c1, bufio.NewReadWriter(bufio.NewReader(c1), bufio.NewWriter(c1)), nil
}

func TestGzipAndObservabilityUnwrapHijackAndSSEBypass(t *testing.T) {
	// 1. ResponseController.Hijack works through RequestIDAndMetrics -> Gzip even with Accept-Encoding: gzip.
	h := RequestIDAndMetrics(nil, Gzip(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, _, err := http.NewResponseController(w).Hijack()
		if err != nil {
			t.Fatalf("ResponseController.Hijack failed: %v", err)
		}
		_ = conn.Close()
	})))

	for _, upgrade := range []string{"", "websocket"} {
		rec := &hijackableRecorder{ResponseRecorder: httptest.NewRecorder()}
		req := httptest.NewRequest(http.MethodGet, "/api/realtime/galaxies/g1/ws", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		if upgrade != "" {
			req.Header.Set("Upgrade", upgrade)
		}
		h.ServeHTTP(rec, req)
		if !rec.hijacked {
			t.Fatalf("expected Hijack to reach underlying writer (upgrade=%q)", upgrade)
		}
	}

	// 2. text/event-stream SSE responses bypass gzip compression.
	sseHandler := RequestIDAndMetrics(nil, Gzip(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("event: ping\ndata: {}\n\n"))
	})))
	sseReq := httptest.NewRequest(http.MethodGet, "/api/realtime/galaxies/g1/stream", nil)
	sseReq.Header.Set("Accept-Encoding", "gzip")
	sseRec := httptest.NewRecorder()
	sseHandler.ServeHTTP(sseRec, sseReq)
	if sseRec.Header().Get("Content-Encoding") != "" {
		t.Fatalf("expected SSE not to be gzipped, got Content-Encoding=%q", sseRec.Header().Get("Content-Encoding"))
	}
	if !strings.Contains(sseRec.Body.String(), "event: ping") {
		t.Fatalf("unexpected SSE body: %q", sseRec.Body.String())
	}
}

func TestCSRFMultiCookieBaseDomainAndAPICacheHeaders(t *testing.T) {
	inner := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	guarded := SecurityHeaders(AuthPrefixGuard(AuthPrefixGuardConfig{
		Authenticator: AuthenticatorFunc(func(_ context.Context, _ *http.Request) (Principal, error) {
			return Principal{UserID: "u-1", PlatformRole: "user"}, nil
		}),
		AllowedOrigins: []string{"https://zook-astro.web.app"},
		BaseDomain:     "zook.astro",
		SessionCookie:  "__session",
		SessionCookies: []string{"zook_session"},
	}, inner))

	// 1. Cross-origin cookie mutation is denied for both __session and legacy zook_session.
	for _, name := range []string{"__session", "zook_session"} {
		req := httptest.NewRequest(http.MethodPost, "/api/galaxies", nil)
		req.AddCookie(&http.Cookie{Name: name, Value: "tok"})
		req.Header.Set("Origin", "https://attacker.example")
		rr := httptest.NewRecorder()
		guarded.ServeHTTP(rr, req)
		if rr.Code != http.StatusForbidden {
			t.Fatalf("cookie %s cross-origin POST got %d, want 403", name, rr.Code)
		}
	}

	// 2. BaseDomain allows apex https://zook.astro while preserving /api/ cache headers.
	okReq := httptest.NewRequest(http.MethodPost, "/api/galaxies", nil)
	okReq.AddCookie(&http.Cookie{Name: "__session", Value: "tok"})
	okReq.Header.Set("Origin", "https://zook.astro")
	okRR := httptest.NewRecorder()
	guarded.ServeHTTP(okRR, okReq)
	if okRR.Code != http.StatusOK {
		t.Fatalf("baseDomain POST got %d, want 200", okRR.Code)
	}
	if cc := okRR.Header().Get("Cache-Control"); cc != "private, no-store, no-cache, must-revalidate" {
		t.Fatalf("expected private no-store Cache-Control on /api/, got %q", cc)
	}
	varies := strings.Join(okRR.Header().Values("Vary"), ", ")
	if !strings.Contains(varies, "Cookie") || !strings.Contains(varies, "Authorization") {
		t.Fatalf("expected Vary to include Cookie and Authorization, got %q", varies)
	}
}

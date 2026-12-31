package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPhase1DFailClosedAuthAndCrossModuleShowcaseWiring(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	// 1. All Phase 1D routes must fail closed with 401 when unauthenticated.
	protected := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/progression/unlocks"},
		{http.MethodGet, "/api/celldesigner/cell-stage-saves"},
		{http.MethodPost, "/api/celldesigner/cell-stage-saves"},
		{http.MethodGet, "/api/celldesigner/cell-stage-saves/save-1"},
		{http.MethodPut, "/api/celldesigner/cell-stage-saves/save-1"},
		{http.MethodDelete, "/api/celldesigner/cell-stage-saves/save-1"},
		{http.MethodGet, "/api/celldesigner/showcase"},
		{http.MethodPost, "/api/celldesigner/loadouts/loadout-1/remix"},
	}
	for _, tc := range protected {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauth %s %s = %d, want 401 (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// 2. Authenticated scan of public exotic ammonia planet grants unlock AND surfaces in celldesigner showcase!
	cookie := demoSessionCookie(t, srv, "astro@zook.localhost")

	scanBody := `{"scopeType":"planet","scopeKey":"SYS-1D:P2","title":"Ammonia Haven","subtitle":"Liquid NH3 Ocean","rarity":"exotic","isPublic":true,"summary":{"solvent":"ammonia","surfaceTempK":215}}`
	scanReq := httptest.NewRequest(http.MethodPost, "/api/galaxies/gal-1d/scan", strings.NewReader(scanBody))
	scanReq.Header.Set("Content-Type", "application/json")
	scanReq.Header.Set("Origin", "http://zook.localhost:18180")
	scanReq.AddCookie(cookie)
	scanRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(scanRec, scanReq)
	if scanRec.Code != http.StatusOK {
		t.Fatalf("POST scan = %d %s", scanRec.Code, scanRec.Body.String())
	}

	unlockReq := httptest.NewRequest(http.MethodGet, "/api/progression/unlocks", nil)
	unlockReq.AddCookie(cookie)
	unlockRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(unlockRec, unlockReq)
	if unlockRec.Code != http.StatusOK {
		t.Fatalf("GET unlocks = %d %s", unlockRec.Code, unlockRec.Body.String())
	}
	if !strings.Contains(unlockRec.Body.String(), `"unlockKey":"ammonia"`) {
		t.Fatalf("expected ammonia unlock in response: %s", unlockRec.Body.String())
	}

	// Verify progression -> celldesigner showcase callback surfaces the public planet without leaking email.
	showReq := httptest.NewRequest(http.MethodGet, "/api/celldesigner/showcase?kind=planet", nil)
	showReq.AddCookie(cookie)
	showRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(showRec, showReq)
	if showRec.Code != http.StatusOK {
		t.Fatalf("GET showcase = %d %s", showRec.Code, showRec.Body.String())
	}
	raw := showRec.Body.String()
	if strings.Contains(raw, "astro@zook.localhost") {
		t.Fatalf("showcase leaked user email: %s", raw)
	}
	var showBody struct {
		Items []struct {
			ItemType string `json:"itemType"`
			Title    string `json:"title"`
			IsPublic bool   `json:"isPublic"`
		} `json:"items"`
	}
	if err := json.Unmarshal(showRec.Body.Bytes(), &showBody); err != nil {
		t.Fatalf("decode showcase: %v", err)
	}
	if len(showBody.Items) != 1 || showBody.Items[0].Title != "Ammonia Haven" || !showBody.Items[0].IsPublic {
		t.Fatalf("unexpected planet showcase items: %+v", showBody.Items)
	}
}

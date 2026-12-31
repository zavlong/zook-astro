package stargen

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	engine "github.com/zookastro/backend-go/internal/engines/stargen"
)

func setupTestModule(t *testing.T) (*http.ServeMux, *Module, *eventbus.Bus, *[]eventbus.Event, *sync.Mutex) {
	t.Helper()
	bus := eventbus.New()
	var eventsMu sync.Mutex
	var events []eventbus.Event
	bus.Subscribe("*", func(_ context.Context, evt eventbus.Event) {
		eventsMu.Lock()
		events = append(events, evt)
		eventsMu.Unlock()
	})

	mod := NewMemoryModule()
	if mod.ID() != "stargen" {
		t.Fatalf("expected module ID 'stargen', got %q", mod.ID())
	}

	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register stargen module: %v", err)
	}
	mux := http.NewServeMux()
	reg.Mount(mux, core.Deps{Bus: bus})
	return mux, mod, bus, &events, &eventsMu
}

func doJSONReq(t *testing.T, handler http.Handler, method, path string, body any, p *contracts.Principal, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode request body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	if p != nil {
		req = req.WithContext(contracts.WithPrincipal(req.Context(), *p))
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestGenerateAndPresetsRoutes(t *testing.T) {
	mux, _, _, _, _ := setupTestModule(t)

	// GET /api/stargen/presets
	rec := doJSONReq(t, mux, http.MethodGet, "/api/stargen/presets", nil, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/stargen/presets status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var presetsResp struct {
		Presets    []engine.BenchmarkPreset          `json:"presets"`
		PresetsMap map[string]engine.BenchmarkPreset `json:"presetsMap"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &presetsResp); err != nil {
		t.Fatalf("decode presets: %v", err)
	}
	if len(presetsResp.Presets) != 7 || presetsResp.PresetsMap["sol"].SysMass != 1.0 {
		t.Fatalf("unexpected presets response: %+v", presetsResp)
	}

	// POST /api/stargen/generate (deterministic Sol Analog)
	genReq := map[string]any{
		"sysMass":    1.0,
		"age":        4.6,
		"feh":        0.0,
		"id":         "PARITY-UNARY-SOL",
		"name":       "Sol Analog",
		"forcedMult": "1",
	}
	rec = doJSONReq(t, mux, http.MethodPost, "/api/stargen/generate", genReq, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/stargen/generate status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var genOut engine.StarSystemResult
	if err := json.Unmarshal(rec.Body.Bytes(), &genOut); err != nil {
		t.Fatalf("decode generate result: %v", err)
	}
	if len(genOut.Hierarchy.Stars) != 1 || genOut.Hierarchy.Stars[0].SpectralType != "G5V" {
		t.Fatalf("unexpected generated star: %+v", genOut.Hierarchy.Stars)
	}
	if len(genOut.Zones) != 1 || len(genOut.Zones[0].Bodies) != 9 {
		t.Fatalf("unexpected generated zones/bodies: %d zones", len(genOut.Zones))
	}

	// POST /api/stargen/generate with rollStep1=true
	rec = doJSONReq(t, mux, http.MethodPost, "/api/stargen/generate", map[string]any{
		"id":        "AUTO-ROLL-TEST",
		"rollStep1": true,
	}, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/stargen/generate rollStep1 status = %d, want 200: %s", rec.Code, rec.Body.String())
	}

	// Invalid forcedMult -> 400
	rec = doJSONReq(t, mux, http.MethodPost, "/api/stargen/generate", map[string]any{
		"sysMass":    1.0,
		"forcedMult": "9",
	}, nil, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid forcedMult, got %d", rec.Code)
	}
}

func TestSystemOverridesCRUDOptimisticConcurrencyAndIsolation(t *testing.T) {
	mux, _, _, events, eventsMu := setupTestModule(t)

	alice := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "alice@zook.astro",
		PlatformRole: contracts.RoleUser,
		OrgID:        uuid.NewString(),
	}
	bob := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "bob@zook.astro",
		PlatformRole: contracts.RoleUser,
	}

	// Unauthenticated POST /api/stargen/systems -> 401
	rec := doJSONReq(t, mux, http.MethodPost, "/api/stargen/systems", map[string]any{"systemKey": "sys-1"}, nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 unauthenticated POST, got %d", rec.Code)
	}

	// Alice creates a private override
	createBody := map[string]any{
		"systemKey": "SOL-CUSTOM-01",
		"galaxyId":  "gal-alpha",
		"seed":      459267610,
		"params": map[string]any{
			"sysMass":    1.0,
			"age":        4.6,
			"feh":        0.0,
			"forcedMult": "1",
			"name":       "Sol Prime",
		},
		"override": map[string]any{
			"step1": map[string]any{
				"name": "Sol Prime (Renamed)",
			},
			"customNotes": "Terraformed third world",
		},
		"isPublic": false,
	}
	rec = doJSONReq(t, mux, http.MethodPost, "/api/stargen/systems", createBody, &alice, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/stargen/systems status = %d, want 201: %s", rec.Code, rec.Body.String())
	}
	var createResp struct {
		System SystemOverride `json:"system"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &createResp); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	if createResp.System.Version != 1 || createResp.System.SystemKey != "SOL-CUSTOM-01" {
		t.Fatalf("unexpected created override: %+v", createResp.System)
	}

	// Duplicate systemKey for Alice -> 409 Conflict
	rec = doJSONReq(t, mux, http.MethodPost, "/api/stargen/systems", createBody, &alice, nil)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 duplicate create, got %d", rec.Code)
	}

	// Alice GET /api/stargen/systems/SOL-CUSTOM-01 loads seed + applies override delta
	rec = doJSONReq(t, mux, http.MethodGet, "/api/stargen/systems/SOL-CUSTOM-01", nil, &alice, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/stargen/systems/SOL-CUSTOM-01 status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var resolved ResolvedSystemResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resolved); err != nil {
		t.Fatalf("decode resolved system: %v", err)
	}
	if resolved.Override.Version != 1 || len(resolved.BaseSystem.Hierarchy.Stars) != 1 {
		t.Fatalf("unexpected resolved base system: %+v", resolved.Override)
	}
	step1Map, _ := resolved.System["step1"].(map[string]any)
	if step1Map["name"] != "Sol Prime (Renamed)" || resolved.System["customNotes"] != "Terraformed third world" {
		t.Fatalf("override delta not applied to merged system: %+v", resolved.System["step1"])
	}

	// Bob cannot read Alice's private override -> 404
	rec = doJSONReq(t, mux, http.MethodGet, "/api/stargen/systems/SOL-CUSTOM-01", nil, &bob, nil)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for Bob reading Alice's private system, got %d", rec.Code)
	}

	// Optimistic locking: PUT with stale expectedVersion=99 -> 409 Conflict
	rec = doJSONReq(t, mux, http.MethodPut, "/api/stargen/systems/SOL-CUSTOM-01", map[string]any{
		"expectedVersion": 99,
		"override":        map[string]any{"customNotes": "stale write"},
	}, &alice, nil)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 version conflict on stale PUT, got %d: %s", rec.Code, rec.Body.String())
	}
	var conflictBody map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &conflictBody)
	if conflictBody["currentVersion"] != float64(1) {
		t.Fatalf("expected currentVersion=1 in 409 payload, got %+v", conflictBody)
	}

	// Optimistic locking: PUT with matching expectedVersion=1 -> 200 and version=2, mark isPublic=true
	isPub := true
	rec = doJSONReq(t, mux, http.MethodPut, "/api/stargen/systems/SOL-CUSTOM-01", map[string]any{
		"expectedVersion": 1,
		"isPublic":        isPub,
		"override":        map[string]any{"customNotes": "updated v2"},
	}, &alice, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid PUT, got %d: %s", rec.Code, rec.Body.String())
	}
	var updResp struct {
		System SystemOverride `json:"system"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &updResp)
	if updResp.System.Version != 2 || !updResp.System.IsPublic {
		t.Fatalf("expected version=2 isPublic=true, got %+v", updResp.System)
	}

	// Now Bob and anonymous caller CAN read public system (read-only), but Bob CANNOT update or delete it
	rec = doJSONReq(t, mux, http.MethodGet, "/api/stargen/systems/SOL-CUSTOM-01", nil, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for public GET, got %d", rec.Code)
	}
	rec = doJSONReq(t, mux, http.MethodPut, "/api/stargen/systems/SOL-CUSTOM-01", map[string]any{
		"expectedVersion": 2,
		"override":        map[string]any{"customNotes": "bob hijack"},
	}, &bob, nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for Bob updating Alice's public system, got %d", rec.Code)
	}
	rec = doJSONReq(t, mux, http.MethodDelete, "/api/stargen/systems/SOL-CUSTOM-01", nil, &bob, nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for Bob deleting Alice's public system, got %d", rec.Code)
	}

	// List systems for Alice
	rec = doJSONReq(t, mux, http.MethodGet, "/api/stargen/systems?galaxyId=gal-alpha", nil, &alice, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/stargen/systems status = %d, want 200", rec.Code)
	}
	var listResp struct {
		Systems []SystemOverride `json:"systems"`
		Count   int              `json:"count"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if listResp.Count != 1 {
		t.Fatalf("expected 1 system in list, got %d", listResp.Count)
	}

	// DELETE with stale If-Match -> 409 Conflict
	rec = doJSONReq(t, mux, http.MethodDelete, "/api/stargen/systems/SOL-CUSTOM-01", nil, &alice, map[string]string{"If-Match": `"1"`})
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on stale DELETE If-Match, got %d", rec.Code)
	}

	// DELETE with matching If-Match="2" -> 200
	rec = doJSONReq(t, mux, http.MethodDelete, "/api/stargen/systems/SOL-CUSTOM-01", nil, &alice, map[string]string{"If-Match": `"2"`})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid DELETE, got %d: %s", rec.Code, rec.Body.String())
	}

	eventsMu.Lock()
	eventCount := len(*events)
	eventsMu.Unlock()
	if eventCount != 3 {
		t.Fatalf("expected 3 EventBus events (created, updated, deleted), got %d", eventCount)
	}
}

func TestKeplerAndBlackHolePhysicsRoutes(t *testing.T) {
	mux, _, _, _, _ := setupTestModule(t)

	// POST /api/stargen/kepler
	rec := doJSONReq(t, mux, http.MethodPost, "/api/stargen/kepler", map[string]any{
		"params": map[string]any{
			"sysMass":    1.85,
			"age":        4.6,
			"feh":        0.05,
			"id":         "PARITY-BIN-ALPHA",
			"forcedMult": "2",
		},
		"timeYr": 2.5,
		"eval3d": map[string]any{
			"centerAU":    map[string]any{"x": 0, "y": 0},
			"a":           1.0,
			"e":           0.05,
			"incRad":      0.1,
			"omegaNode":   0.5,
			"argPeri":     0.2,
			"trueAnomaly": 1.0,
		},
	}, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/stargen/kepler status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var kResp KeplerResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &kResp); err != nil {
		t.Fatalf("decode kepler response: %v", err)
	}
	if kResp.Layout == nil || len(kResp.Layout.StarPos) != 2 || kResp.Eval3D == nil || kResp.Eval3D.R <= 0 {
		t.Fatalf("unexpected kepler response: %+v", kResp)
	}

	// POST /api/stargen/black-hole
	rec = doJSONReq(t, mux, http.MethodPost, "/api/stargen/black-hole", map[string]any{
		"distScene":           10.0,
		"visualRadius":        5.0,
		"isSMBH":              true,
		"bhLabel":             "Sagittarius A*",
		"baseSpeedDaysPerSec": 30.0,
	}, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/stargen/black-hole status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var bhResp BlackHoleResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &bhResp); err != nil {
		t.Fatalf("decode black-hole response: %v", err)
	}
	if !bhResp.Dilation.Active || bhResp.Dilation.Factor <= 1.5 || bhResp.EffectiveSpeedDaysPerSec <= 30.0 {
		t.Fatalf("unexpected black-hole response: %+v", bhResp)
	}
}

func TestGalaxyScopedSystemOverrides(t *testing.T) {
	mux, _, _, _, _ := setupTestModule(t)

	alice := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "alice@zook.astro",
		PlatformRole: contracts.RoleUser,
	}
	bob := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "bob@zook.astro",
		PlatformRole: contracts.RoleUser,
	}

	// Same user can create SOL-01 standalone AND in two different galaxies without conflict.
	for _, tc := range []struct {
		galaxyID string
		note     string
	}{
		{"", "standalone-note"},
		{"gal-1", "gal-1-note"},
		{"gal-2", "gal-2-note"},
	} {
		rec := doJSONReq(t, mux, http.MethodPost, "/api/stargen/systems", map[string]any{
			"systemKey": "SOL-01",
			"galaxyId":  tc.galaxyID,
			"seed":      1001,
			"params":    map[string]any{"sysMass": 1.0, "age": 4.6, "forcedMult": "1"},
			"override":  map[string]any{"note": tc.note},
		}, &alice, nil)
		if rec.Code != http.StatusCreated {
			t.Fatalf("POST system (galaxyId=%q) = %d, want 201: %s", tc.galaxyID, rec.Code, rec.Body.String())
		}
	}

	// Duplicate standalone for Alice -> 409.
	if rec := doJSONReq(t, mux, http.MethodPost, "/api/stargen/systems", map[string]any{
		"systemKey": "SOL-01", "galaxyId": "", "seed": 1001,
	}, &alice, nil); rec.Code != http.StatusConflict {
		t.Fatalf("duplicate standalone = %d, want 409", rec.Code)
	}

	// Duplicate (gal-1, SOL-01) even by Bob -> 409 (galaxy-scoped partial unique index).
	if rec := doJSONReq(t, mux, http.MethodPost, "/api/stargen/systems", map[string]any{
		"systemKey": "SOL-01", "galaxyId": "gal-1", "seed": 1001,
	}, &bob, nil); rec.Code != http.StatusConflict {
		t.Fatalf("duplicate galaxy-scoped = %d, want 409", rec.Code)
	}

	// GET without galaxyId prefers standalone; GET with galaxyId scopes strictly.
	checkNote := func(path, wantNote string) {
		t.Helper()
		rec := doJSONReq(t, mux, http.MethodGet, path, nil, &alice, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s = %d: %s", path, rec.Code, rec.Body.String())
		}
		var resolved ResolvedSystemResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resolved); err != nil {
			t.Fatalf("decode %s: %v", path, err)
		}
		if resolved.System["note"] != wantNote {
			t.Fatalf("GET %s note = %v, want %q", path, resolved.System["note"], wantNote)
		}
	}
	checkNote("/api/stargen/systems/SOL-01", "standalone-note")
	checkNote("/api/stargen/systems/SOL-01?galaxyId=gal-1", "gal-1-note")
	checkNote("/api/stargen/systems/SOL-01?galaxyId=gal-2", "gal-2-note")
	if rec := doJSONReq(t, mux, http.MethodGet, "/api/stargen/systems/SOL-01?galaxyId=gal-missing", nil, &alice, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("GET missing galaxyId = %d, want 404", rec.Code)
	}

	// PUT scoped to gal-1 updates only gal-1.
	updRec := doJSONReq(t, mux, http.MethodPut, "/api/stargen/systems/SOL-01?galaxyId=gal-1", map[string]any{
		"expectedVersion": 1,
		"override":        map[string]any{"note": "gal-1-v2"},
	}, &alice, nil)
	if updRec.Code != http.StatusOK {
		t.Fatalf("PUT gal-1 = %d: %s", updRec.Code, updRec.Body.String())
	}
	checkNote("/api/stargen/systems/SOL-01?galaxyId=gal-1", "gal-1-v2")
	checkNote("/api/stargen/systems/SOL-01", "standalone-note")
	checkNote("/api/stargen/systems/SOL-01?galaxyId=gal-2", "gal-2-note")

	// DELETE scoped to gal-1 removes only gal-1.
	delRec := doJSONReq(t, mux, http.MethodDelete, "/api/stargen/systems/SOL-01?galaxyId=gal-1", nil, &alice, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE gal-1 = %d: %s", delRec.Code, delRec.Body.String())
	}
	if rec := doJSONReq(t, mux, http.MethodGet, "/api/stargen/systems/SOL-01?galaxyId=gal-1", nil, &alice, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("GET deleted gal-1 = %d, want 404", rec.Code)
	}
	checkNote("/api/stargen/systems/SOL-01", "standalone-note")
	checkNote("/api/stargen/systems/SOL-01?galaxyId=gal-2", "gal-2-note")
}

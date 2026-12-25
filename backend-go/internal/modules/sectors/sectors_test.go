package sectors_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/modules/sectors"
)

func setupSectorsTestHandler(t *testing.T) (http.Handler, *eventbus.Bus, *sectors.Module) {
	t.Helper()
	bus := eventbus.New()
	mod := sectors.NewMemoryModule()
	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register sectors module: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg.KillSwitchMiddleware(rootMux), bus, mod
}

func doJSONReq(t *testing.T, h http.Handler, p *contracts.Principal, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if p != nil {
		req = req.WithContext(contracts.WithPrincipal(req.Context(), *p))
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSectorsCRUDRenameMergedDeltasAndEvents(t *testing.T) {
	h, bus, mod := setupSectorsTestHandler(t)
	if mod.ID() != "sectors" {
		t.Fatalf("ID() = %q, want sectors", mod.ID())
	}

	var mu sync.Mutex
	seen := map[string]int{}
	bus.Subscribe("**", func(_ context.Context, evt eventbus.Event) {
		mu.Lock()
		seen[evt.Type]++
		mu.Unlock()
	})

	userA := contracts.Principal{UserID: uuid.NewString(), Email: "a@zook.test", PlatformRole: contracts.RoleUser}
	userB := contracts.Principal{UserID: uuid.NewString(), Email: "b@zook.test", PlatformRole: contracts.RoleUser}
	galaxyID := uuid.NewString()

	// Create sector at galaxy coord 2525.
	rec := doJSONReq(t, h, &userA, http.MethodPost, "/api/sectors", map[string]any{
		"galaxyId":   galaxyID,
		"coord":      "2525",
		"seed":       4289,
		"customName": "Orion Cygnus Spur",
		"config":     map[string]any{"columns": 10, "rows": 10, "density": 0.38},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/sectors = %d: %s", rec.Code, rec.Body.String())
	}
	var createResp struct {
		Sector sectors.SectorConfig `json:"sector"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createResp)
	secID := createResp.Sector.ID

	// Duplicate (galaxyId, coord) returns 409 Conflict.
	dupRec := doJSONReq(t, h, &userA, http.MethodPost, "/api/sectors", map[string]any{
		"galaxyId": galaxyID,
		"coord":    "2525",
		"seed":     4289,
	})
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("duplicate galaxy+coord = %d, want 409", dupRec.Code)
	}

	// Cross-tenant isolation: userB cannot see userA's sector.
	if rec := doJSONReq(t, h, &userB, http.MethodGet, "/api/sectors/"+secID, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("userB GET private sector = %d, want 404", rec.Code)
	}

	// Rename sector.
	renRec := doJSONReq(t, h, &userA, http.MethodPut, "/api/sectors/"+secID+"/rename", map[string]any{
		"customName": "Vela Frontier",
	})
	if renRec.Code != http.StatusOK {
		t.Fatalf("PUT rename = %d: %s", renRec.Code, renRec.Body.String())
	}

	// Apply sparse deltas (system_add, hyperlane_add, system_edit).
	d1Rec := doJSONReq(t, h, &userA, http.MethodPost, "/api/sectors/"+secID+"/deltas", map[string]any{
		"deltaType":       sectors.DeltaSystemAdd,
		"targetKey":       "sys_0407",
		"expectedVersion": 0,
		"payload":         map[string]any{"name": "New Sol", "primaryClass": "G2V"},
	})
	if d1Rec.Code != http.StatusCreated {
		t.Fatalf("POST delta1 = %d: %s", d1Rec.Code, d1Rec.Body.String())
	}
	var d1Resp struct {
		Delta sectors.SectorDelta `json:"delta"`
	}
	_ = json.Unmarshal(d1Rec.Body.Bytes(), &d1Resp)
	if d1Resp.Delta.Version != 1 {
		t.Fatalf("delta1 version = %d, want 1", d1Resp.Delta.Version)
	}

	// Update delta1 with matching expectedVersion=1 -> version 2.
	d1Upd := doJSONReq(t, h, &userA, http.MethodPost, "/api/sectors/"+secID+"/deltas", map[string]any{
		"deltaId":         d1Resp.Delta.ID,
		"deltaType":       sectors.DeltaSystemAdd,
		"targetKey":       "sys_0407",
		"expectedVersion": 1,
		"payload":         map[string]any{"name": "New Sol Prime", "primaryClass": "G2V"},
	})
	if d1Upd.Code != http.StatusOK {
		t.Fatalf("POST delta1 v2 = %d: %s", d1Upd.Code, d1Upd.Body.String())
	}

	// Stale expectedVersion=1 now triggers 409 Conflict with currentVersion=2!
	staleRec := doJSONReq(t, h, &userA, http.MethodPost, "/api/sectors/"+secID+"/deltas", map[string]any{
		"deltaType":       sectors.DeltaSystemAdd,
		"targetKey":       "sys_0407",
		"expectedVersion": 1,
		"payload":         map[string]any{"name": "Stale Overwrite"},
	})
	if staleRec.Code != http.StatusConflict {
		t.Fatalf("stale delta write = %d, want 409: %s", staleRec.Code, staleRec.Body.String())
	}
	var conflictResp struct {
		CurrentVersion int                  `json:"currentVersion"`
		CurrentDelta   *sectors.SectorDelta `json:"currentDelta"`
	}
	_ = json.Unmarshal(staleRec.Body.Bytes(), &conflictResp)
	if conflictResp.CurrentVersion != 2 || conflictResp.CurrentDelta == nil {
		t.Fatalf("unexpected conflict response: %+v", conflictResp)
	}

	// Fetch GET /api/galaxies/{galaxyId}/sectors/{coord} and verify merged deltas.
	bundleRec := doJSONReq(t, h, &userA, http.MethodGet, "/api/galaxies/"+galaxyID+"/sectors/2525", nil)
	if bundleRec.Code != http.StatusOK {
		t.Fatalf("GET galaxy sector coord = %d: %s", bundleRec.Code, bundleRec.Body.String())
	}
	var bundle sectors.SectorWithDeltas
	if err := json.Unmarshal(bundleRec.Body.Bytes(), &bundle); err != nil {
		t.Fatalf("decode bundle: %v", err)
	}
	if bundle.Merged.EffectiveName != "Vela Frontier" {
		t.Fatalf("effectiveName = %q, want Vela Frontier", bundle.Merged.EffectiveName)
	}
	if bundle.Merged.SystemsAdded["sys_0407"]["name"] != "New Sol Prime" {
		t.Fatalf("merged system add mismatch: %+v", bundle.Merged.SystemsAdded)
	}

	// Delete delta with mismatched expectedVersion -> 409; matching version -> 200.
	badDel := doJSONReq(t, h, &userA, http.MethodDelete, "/api/sectors/"+secID+"/deltas/"+d1Resp.Delta.ID+"?expectedVersion=1", nil)
	if badDel.Code != http.StatusConflict {
		t.Fatalf("stale DELETE delta = %d, want 409", badDel.Code)
	}
	okDel := doJSONReq(t, h, &userA, http.MethodDelete, "/api/sectors/"+secID+"/deltas/"+d1Resp.Delta.ID+"?expectedVersion=2", nil)
	if okDel.Code != http.StatusOK {
		t.Fatalf("DELETE delta = %d: %s", okDel.Code, okDel.Body.String())
	}

	mu.Lock()
	defer mu.Unlock()
	if seen[sectors.EventSectorRenamed] != 1 {
		t.Fatalf("sector.renamed = %d, want 1", seen[sectors.EventSectorRenamed])
	}
	if seen[sectors.EventSectorDeltaApplied] != 2 {
		t.Fatalf("sector.delta_applied = %d, want 2", seen[sectors.EventSectorDeltaApplied])
	}
	if seen[sectors.EventSectorDeltaDeleted] != 1 {
		t.Fatalf("sector.delta_deleted = %d, want 1", seen[sectors.EventSectorDeltaDeleted])
	}
}

func TestSectorsDeltaOptimisticConcurrencyRace(t *testing.T) {
	h, _, _ := setupSectorsTestHandler(t)
	owner := contracts.Principal{UserID: uuid.NewString(), Email: "race@zook.test", PlatformRole: contracts.RoleUser}

	secRec := doJSONReq(t, h, &owner, http.MethodPost, "/api/sectors", map[string]any{
		"seed": 777, "coord": "1010", "customName": "Race Sector",
	})
	var secResp struct {
		Sector sectors.SectorConfig `json:"sector"`
	}
	_ = json.Unmarshal(secRec.Body.Bytes(), &secResp)
	secID := secResp.Sector.ID

	// Seed version 1.
	first := doJSONReq(t, h, &owner, http.MethodPost, "/api/sectors/"+secID+"/deltas", map[string]any{
		"deltaType":       sectors.DeltaNebulaEdit,
		"targetKey":       "nebula_main",
		"expectedVersion": 0,
		"payload":         map[string]any{"opacity": 0.5},
	})
	if first.Code != http.StatusCreated {
		t.Fatalf("seed delta = %d", first.Code)
	}

	// Launch 8 concurrent writers all claiming expectedVersion=1: strictly 1 wins, 7 get 409!
	const writers = 8
	var wins, conflicts atomic.Int32
	var wg sync.WaitGroup
	wg.Add(writers)
	for i := 0; i < writers; i++ {
		go func(idx int) {
			defer wg.Done()
			r := doJSONReq(t, h, &owner, http.MethodPost, "/api/sectors/"+secID+"/deltas", map[string]any{
				"deltaType":       sectors.DeltaNebulaEdit,
				"targetKey":       "nebula_main",
				"expectedVersion": 1,
				"payload":         map[string]any{"writer": idx},
			})
			switch r.Code {
			case http.StatusOK:
				wins.Add(1)
			case http.StatusConflict:
				conflicts.Add(1)
			default:
				t.Errorf("unexpected status %d: %s", r.Code, r.Body.String())
			}
		}(i)
	}
	wg.Wait()

	if wins.Load() != 1 || conflicts.Load() != writers-1 {
		t.Fatalf("optimistic concurrency race: wins=%d conflicts=%d, want 1 and %d", wins.Load(), conflicts.Load(), writers-1)
	}
}

func TestSectors3DPresetsCRUD(t *testing.T) {
	h, _, _ := setupSectorsTestHandler(t)
	user := contracts.Principal{UserID: uuid.NewString(), Email: "3d@zook.test", PlatformRole: contracts.RoleUser}

	c1 := doJSONReq(t, h, &user, http.MethodPost, "/api/sectors/presets-3d", map[string]any{
		"name": "Dense Globular Core",
		"config": map[string]any{
			"starCount":   1200,
			"morphology":  "cluster",
			"meanAgeGyr":  10.5,
			"radiusLy":    30,
			"seed":        1337,
		},
	})
	if c1.Code != http.StatusCreated {
		t.Fatalf("POST presets-3d = %d: %s", c1.Code, c1.Body.String())
	}
	var p1 struct {
		Preset sectors.Sector3DPreset `json:"preset"`
	}
	_ = json.Unmarshal(c1.Body.Bytes(), &p1)

	listRec := doJSONReq(t, h, &user, http.MethodGet, "/api/sectors/presets-3d", nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET presets-3d = %d", listRec.Code)
	}
	var listResp struct {
		Presets []sectors.Sector3DPreset `json:"presets"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Presets) != 1 || listResp.Presets[0].Name != "Dense Globular Core" {
		t.Fatalf("unexpected presets list: %+v", listResp.Presets)
	}

	// Delete via query param on /api/sectors/presets-3d works too.
	delRec := doJSONReq(t, h, &user, http.MethodDelete, "/api/sectors/presets-3d?id="+p1.Preset.ID, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE presets-3d = %d: %s", delRec.Code, delRec.Body.String())
	}
}

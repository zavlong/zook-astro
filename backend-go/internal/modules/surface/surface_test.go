package surface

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
	"github.com/zookastro/backend-go/internal/engines/surface_model"
)

func setupTestServer(t *testing.T) (http.Handler, *eventbus.Bus) {
	t.Helper()
	bus := eventbus.New()
	reg := core.NewModuleRegistry()
	mod := NewMemoryModule()
	if mod.ID() != "surface" {
		t.Fatalf("module ID = %q, want surface", mod.ID())
	}
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register surface: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg.KillSwitchMiddleware(rootMux), bus
}

func doReq(handler http.Handler, p *contracts.Principal, method, path string, body any) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if p != nil {
		req = req.WithContext(contracts.WithPrincipal(req.Context(), *p))
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func sampleTerrestrialPlanet() surface_model.PlanetInput {
	rock := 1.0
	ice := 0.0
	pBar := 1.2
	tilt := 23.4
	return surface_model.PlanetInput{
		Kind:          "planet",
		A:             1.0,
		MassEarth:     1.0,
		RadiusEarth:   1.0,
		DensityGcm3:   5.51,
		GravityG:      1.0,
		RockFrac:      &rock,
		IceFrac:       &ice,
		GasFrac:       0,
		TEq:           255,
		SurfaceTempK:  288,
		Albedo:        0.3,
		PressureBar:   &pBar,
		PlanetClass:   "Temperate Aquatic Terrestrial World",
		Gases:         map[string]float64{"N2": 0.78, "O2": 0.21, "H2O": 0.01},
		RotationHours: 24,
		SpinState:     "Free Prograde Rotation",
		AxialTiltDeg:  &tilt,
		HostStarTeff:  5778,
		Hydrosphere: &surface_model.HydrosphereInput{
			Solvent:     "H2O",
			CoveragePct: 68,
			Biosphere:   "Complex multicellular terrestrial & marine biosphere",
		},
	}
}

func TestSurfaceComputeEndpoints(t *testing.T) {
	handler, _ := setupTestServer(t)
	planet := sampleTerrestrialPlanet()

	// 1. POST /api/surface/model
	rec := doReq(handler, nil, http.MethodPost, "/api/surface/model", SurfaceModelRequest{
		Planet:       planet,
		IconFastMode: true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/surface/model: status %d body=%s", rec.Code, rec.Body.String())
	}
	var modelResp SurfaceModelResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &modelResp); err != nil {
		t.Fatalf("unmarshal model resp: %v", err)
	}
	if modelResp.Telemetry.Seed == 0 || !modelResp.Telemetry.HasBiosphere || !modelResp.Telemetry.HasLiquid {
		t.Fatalf("unexpected model telemetry: %+v", modelResp.Telemetry)
	}
	if modelResp.GridSummaries.Hypsometry.Length != 64800 || len(modelResp.Biomes) == 0 {
		t.Fatalf("unexpected grid summaries or biomes count")
	}

	// 2. POST /api/surface/sample (batch points)
	sRec := doReq(handler, nil, http.MethodPost, "/api/surface/sample", SurfaceSampleRequest{
		Planet:       planet,
		IconFastMode: true,
		Points: []SampleCoord{
			{Lat: 0, Lon: 0},
			{Lat: 45, Lon: -90},
			{Lat: -70, Lon: 120},
		},
	})
	if sRec.Code != http.StatusOK {
		t.Fatalf("POST /api/surface/sample: status %d body=%s", sRec.Code, sRec.Body.String())
	}
	var sampleResp SurfaceSampleResponse
	if err := json.Unmarshal(sRec.Body.Bytes(), &sampleResp); err != nil {
		t.Fatalf("unmarshal sample resp: %v", err)
	}
	if len(sampleResp.Samples) != 3 || sampleResp.Seed != modelResp.Telemetry.Seed {
		t.Fatalf("unexpected sample response: %+v", sampleResp)
	}

	// Missing coordinates rejected with 400
	badSample := doReq(handler, nil, http.MethodPost, "/api/surface/sample", SurfaceSampleRequest{Planet: planet})
	if badSample.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing sample coords, got %d", badSample.Code)
	}

	// 3. POST /api/surface/xenobiology
	teff := 5778.0
	g := 1.0
	pBar := 1.2
	tempK := 288.0
	cov := 65.0
	hasLiq := true
	hasLand := true
	xRec := doReq(handler, nil, http.MethodPost, "/api/surface/xenobiology", XenobiologyRequest{
		Seed:                 424242,
		HasBiosphere:         true,
		BiosphereDescription: "Complex multicellular biosphere",
		StarTeff:             &teff,
		GravityG:             &g,
		PressureBar:          &pBar,
		SolventKey:           "H2O",
		HasLiquid:            &hasLiq,
		HasLand:              &hasLand,
		CoveragePct:          &cov,
		SurfaceTempK:         &tempK,
	})
	if xRec.Code != http.StatusOK {
		t.Fatalf("POST /api/surface/xenobiology: status %d body=%s", xRec.Code, xRec.Body.String())
	}
	var xResp XenobiologyResponse
	if err := json.Unmarshal(xRec.Body.Bytes(), &xResp); err != nil {
		t.Fatalf("unmarshal xeno resp: %v", err)
	}
	if !xResp.Flora.HasPlantLife || xResp.Flora.TotalSpeciesCount < 5 || !xResp.Fungi.HasFungi || xResp.Fungi.TotalSpeciesCount < 5 {
		t.Fatalf("unexpected xenobiology response: flora=%d fungi=%d", xResp.Flora.TotalSpeciesCount, xResp.Fungi.TotalSpeciesCount)
	}
}

func TestBookmarksColoniesAndDiscoveriesTenantIsolation(t *testing.T) {
	handler, bus := setupTestServer(t)

	var evMu sync.Mutex
	events := make([]string, 0)
	bus.Subscribe("*", func(_ context.Context, e eventbus.Event) {
		evMu.Lock()
		events = append(events, e.Type)
		evMu.Unlock()
	})

	orgID := uuid.NewString()
	alice := contracts.Principal{UserID: uuid.NewString(), OrgID: orgID, Email: "alice@zook.astro", PlatformRole: contracts.RoleUser}
	bob := contracts.Principal{UserID: uuid.NewString(), Email: "bob@zook.astro", PlatformRole: contracts.RoleUser}
	teammate := contracts.Principal{UserID: uuid.NewString(), OrgID: orgID, Email: "carol@zook.astro", PlatformRole: contracts.RoleUser}

	// Unauthenticated CRUD rejected with 401
	if r := doReq(handler, nil, http.MethodGet, "/api/surface/bookmarks", nil); r.Code != http.StatusUnauthorized {
		t.Fatalf("unauth GET bookmarks: got %d, want 401", r.Code)
	}

	// --- Bookmarks ---
	bCreate := doReq(handler, &alice, http.MethodPost, "/api/surface/bookmarks", BookmarkInput{
		GalaxyID:  "gal-1",
		PlanetKey: "sol-3",
		Lat:       12.5,
		Lon:       -44.2,
		Label:     "Rift Caldera Overlook",
		Notes:     "High geothermal signature",
	})
	if bCreate.Code != http.StatusCreated {
		t.Fatalf("create bookmark: %d %s", bCreate.Code, bCreate.Body.String())
	}
	var bmWrap struct {
		Bookmark BookmarkRecord `json:"bookmark"`
	}
	_ = json.Unmarshal(bCreate.Body.Bytes(), &bmWrap)

	// Invalid lat/lon rejected
	if r := doReq(handler, &alice, http.MethodPost, "/api/surface/bookmarks", BookmarkInput{
		PlanetKey: "sol-3", Lat: 95, Lon: 0, Label: "Bad",
	}); r.Code != http.StatusBadRequest {
		t.Fatalf("invalid lat bookmark: got %d, want 400", r.Code)
	}

	// Bob cannot read or delete Alice's bookmark; teammate in same org can read, cannot delete.
	if r := doReq(handler, &bob, http.MethodGet, "/api/surface/bookmarks/"+bmWrap.Bookmark.ID, nil); r.Code != http.StatusNotFound {
		t.Fatalf("bob get bookmark: got %d, want 404", r.Code)
	}
	if r := doReq(handler, &teammate, http.MethodGet, "/api/surface/bookmarks/"+bmWrap.Bookmark.ID, nil); r.Code != http.StatusOK {
		t.Fatalf("org teammate get bookmark: got %d, want 200", r.Code)
	}
	if r := doReq(handler, &teammate, http.MethodDelete, "/api/surface/bookmarks/"+bmWrap.Bookmark.ID, nil); r.Code != http.StatusForbidden {
		t.Fatalf("org teammate delete bookmark: got %d, want 403", r.Code)
	}
	if r := doReq(handler, &alice, http.MethodDelete, "/api/surface/bookmarks/"+bmWrap.Bookmark.ID, nil); r.Code != http.StatusOK {
		t.Fatalf("alice delete bookmark: got %d, want 200", r.Code)
	}

	// --- Colonies ---
	cCreate := doReq(handler, &alice, http.MethodPost, "/api/surface/colonies", ColonyInput{
		GalaxyID:    "gal-1",
		PlanetKey:   "sol-3",
		CityName:    "New Aethelgard",
		Designation: "Orbital Elevator Hub",
		Coords:      map[string]any{"lat": 4.2, "lon": 18.7},
		Metrics:     map[string]any{"population": 420000, "tier": 3},
	})
	if cCreate.Code != http.StatusCreated {
		t.Fatalf("create colony: %d %s", cCreate.Code, cCreate.Body.String())
	}
	var colWrap struct {
		Colony ColonyRecord `json:"colony"`
	}
	_ = json.Unmarshal(cCreate.Body.Bytes(), &colWrap)

	cUpdate := doReq(handler, &alice, http.MethodPut, "/api/surface/colonies/"+colWrap.Colony.ID, ColonyInput{
		CityName:    "New Aethelgard Prime",
		Designation: "Capital Arcology",
		Metrics:     map[string]any{"population": 850000, "tier": 4},
	})
	if cUpdate.Code != http.StatusOK {
		t.Fatalf("update colony: %d %s", cUpdate.Code, cUpdate.Body.String())
	}
	if r := doReq(handler, &bob, http.MethodPut, "/api/surface/colonies/"+colWrap.Colony.ID, ColonyInput{CityName: "Hijack"}); r.Code != http.StatusNotFound {
		t.Fatalf("bob update colony: got %d, want 404", r.Code)
	}
	if r := doReq(handler, &alice, http.MethodDelete, "/api/surface/colonies/"+colWrap.Colony.ID, nil); r.Code != http.StatusOK {
		t.Fatalf("alice delete colony: got %d, want 200", r.Code)
	}

	// --- Discoveries ---
	dPub := doReq(handler, &alice, http.MethodPost, "/api/surface/discoveries", DiscoveryInput{
		GalaxyID:     "gal-1",
		PlanetKey:    "sol-3",
		SpeciesKey:   "flora_1810944019_0",
		Kingdom:      "Flora",
		BinomialName: "Chlorosphaera volcanica",
		CommonName:   "Volcanic Emerald Globe-Succulent",
		Species:      map[string]any{"formCategory": "Cushion"},
		IsPublic:     true,
	})
	if dPub.Code != http.StatusCreated {
		t.Fatalf("create public discovery: %d %s", dPub.Code, dPub.Body.String())
	}
	var discWrap struct {
		Discovery DiscoveryRecord `json:"discovery"`
	}
	_ = json.Unmarshal(dPub.Body.Bytes(), &discWrap)

	// Bob CAN read Alice's public discovery, CANNOT delete it (403)
	if r := doReq(handler, &bob, http.MethodGet, "/api/surface/discoveries/"+discWrap.Discovery.ID, nil); r.Code != http.StatusOK {
		t.Fatalf("bob read public discovery: got %d, want 200", r.Code)
	}
	if r := doReq(handler, &bob, http.MethodDelete, "/api/surface/discoveries/"+discWrap.Discovery.ID, nil); r.Code != http.StatusForbidden {
		t.Fatalf("bob delete public discovery: got %d, want 403", r.Code)
	}
	listRec := doReq(handler, &bob, http.MethodGet, "/api/surface/discoveries?scope=public&kingdom=flora&q=volcanica", nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("bob list public discoveries: got %d", listRec.Code)
	}
	var listWrap struct {
		Discoveries []DiscoveryRecord `json:"discoveries"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listWrap)
	if len(listWrap.Discoveries) != 1 {
		t.Fatalf("expected 1 public discovery, got %d", len(listWrap.Discoveries))
	}
	if r := doReq(handler, &alice, http.MethodDelete, "/api/surface/discoveries/"+discWrap.Discovery.ID, nil); r.Code != http.StatusOK {
		t.Fatalf("alice delete discovery: got %d, want 200", r.Code)
	}

	evMu.Lock()
	defer evMu.Unlock()
	if len(events) < 6 {
		t.Fatalf("expected at least 6 EventBus events published, got %v", events)
	}
}

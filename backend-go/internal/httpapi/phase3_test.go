package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/sector"
)

func TestPhase3ModulesPublicGenerateAndFailClosedAuth(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	// Verify all 9 Phase 2 + Phase 3 vertical modules are registered.
	for _, id := range []string{
		"galaxies", "sectors", "realtime", "empires", "celldesigner", "architect", "ai_media",
		"stargen", "surface",
	} {
		if _, ok := srv.Registry.Get(id); !ok {
			t.Fatalf("expected module %q to be registered", id)
		}
	}

	// Verify all Phase 3 persistence/mutation endpoints fail closed with 401 when unauthenticated.
	privateRoutes := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/stargen/systems"},
		{http.MethodPost, "/api/stargen/systems"},
		{http.MethodGet, "/api/stargen/systems/SYS-001"},
		{http.MethodPut, "/api/stargen/systems/SYS-001"},
		{http.MethodDelete, "/api/stargen/systems/SYS-001"},
		{http.MethodGet, "/api/surface/bookmarks"},
		{http.MethodPost, "/api/surface/bookmarks"},
		{http.MethodGet, "/api/surface/bookmarks/bm-1"},
		{http.MethodDelete, "/api/surface/bookmarks/bm-1"},
		{http.MethodGet, "/api/surface/colonies"},
		{http.MethodPost, "/api/surface/colonies"},
		{http.MethodGet, "/api/surface/colonies/col-1"},
		{http.MethodPut, "/api/surface/colonies/col-1"},
		{http.MethodDelete, "/api/surface/colonies/col-1"},
		{http.MethodGet, "/api/surface/discoveries"},
		{http.MethodPost, "/api/surface/discoveries"},
		{http.MethodGet, "/api/surface/discoveries/disc-1"},
		{http.MethodDelete, "/api/surface/discoveries/disc-1"},
	}
	for _, tc := range privateRoutes {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauth %s %s = %d, want 401 (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// Verify all 13 stateless deterministic generate/physics endpoints are accessible unauthenticated.
	planetPayload := `{"planet":{"planetClass":"Temperate Aquatic Terrestrial World","surfaceTempK":288,"gravityG":1.0,"pressureBar":1.013,"radiusEarth":1.0,"massEarth":1.0,"albedo":0.3,"axialTiltDeg":23.4,"rotationHours":24,"hydrosphere":{"state":"Liquid Oceans & Continents","solvent":"H2O","coveragePct":71,"biosphere":"Multicellular Terrestrial Flora & Fauna"}}}`
	samplePayload := `{"planet":{"planetClass":"Temperate Aquatic Terrestrial World","surfaceTempK":288,"gravityG":1.0,"pressureBar":1.013,"radiusEarth":1.0,"massEarth":1.0,"albedo":0.3,"axialTiltDeg":23.4,"rotationHours":24,"hydrosphere":{"state":"Liquid Oceans & Continents","solvent":"H2O","coveragePct":71,"biosphere":"Multicellular Terrestrial Flora & Fauna"}},"points":[{"lat":15,"lon":30}]}`
	xenoPayload := `{"seed":4289,"hasBiosphere":true,"biosphereDescription":"Multicellular Terrestrial Flora & Fauna","systemAgeGyr":4.6,"starTeff":5778,"gravityG":1.0,"pressureBar":1.013,"solventKey":"H2O","hasLiquid":true,"hasLand":true,"coveragePct":71,"surfaceTempK":288}`

	publicCalls := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodPost, "/api/galaxies/generate", `{"seed":4289,"columns":10,"rows":10}`},
		{http.MethodPost, "/api/galaxies/generate-compact", `{"seed":4289,"columns":10,"rows":10}`},
		{http.MethodPost, "/api/sectors/generate", `{"seed":4289,"columns":8,"rows":8}`},
		{http.MethodPost, "/api/sectors/generate-3d", `{"seed":4289,"starCount":12}`},
		{http.MethodPost, "/api/sectors/generate-empires", `{"sectorConfig":{"seed":4289,"columns":8,"rows":8}}`},
		{http.MethodPost, "/api/sectors/recompute-system", `{"mode":"greenhouse","pressureBar":1.013,"gases":{"N2":78,"O2":21,"CO2":0.04},"teq":255,"grav":1.0}`},
		{http.MethodPost, "/api/stargen/generate", `{"sysMass":1.0,"age":4.6,"feh":0.0,"forcedMult":"1","seed":4289}`},
		{http.MethodGet, "/api/stargen/presets", ``},
		{http.MethodPost, "/api/stargen/kepler", `{"params":{"sysMass":1.0,"age":4.6,"feh":0.0,"forcedMult":"1","seed":4289},"timeYr":0.5}`},
		{http.MethodPost, "/api/stargen/black-hole", `{"distScene":10.0,"visualRadius":2.0,"isSMBH":false,"bhLabel":"Cygnus X-1"}`},
		{http.MethodPost, "/api/surface/model", planetPayload},
		{http.MethodPost, "/api/surface/sample", samplePayload},
		{http.MethodPost, "/api/surface/xenobiology", xenoPayload},
	}
	for _, tc := range publicCalls {
		var bodyReader *strings.Reader
		if tc.body != "" {
			bodyReader = strings.NewReader(tc.body)
		} else {
			bodyReader = strings.NewReader("")
		}
		req := httptest.NewRequest(tc.method, tc.path, bodyReader)
		if tc.body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("public %s %s = %d, want 200 (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}
}

func TestPhase3AuthenticatedOverridesConcurrencyAndSurfaceCRUD(t *testing.T) {
	srv, err := New(context.Background(), testDevConfig(), WithSkipMigrations())
	if err != nil {
		t.Fatalf("httpapi.New failed: %v", err)
	}
	defer srv.Close()

	cookie := demoSessionCookie(t, srv, "astro@zook.localhost")

	// 1. Create a StarGen system override (201, version 1).
	req := httptest.NewRequest(http.MethodPost, "/api/stargen/systems", strings.NewReader(`{
		"systemKey": "SYS-SOL-TEST",
		"seed": 4289,
		"params": {"sysMass": 1.0, "age": 4.6, "feh": 0.0, "forcedMult": "1"},
		"override": {"name": "Sol Prime"}
	}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/stargen/systems = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}

	// 2. Update with expectedVersion=1 succeeds (200 -> version 2).
	req = httptest.NewRequest(http.MethodPut, "/api/stargen/systems/SYS-SOL-TEST", strings.NewReader(`{
		"expectedVersion": 1,
		"override": {"name": "Sol Prime II"}
	}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/stargen/systems/SYS-SOL-TEST (v1) = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}

	// 3. Stale update with expectedVersion=1 returns 409 Conflict.
	req = httptest.NewRequest(http.MethodPut, "/api/stargen/systems/SYS-SOL-TEST", strings.NewReader(`{
		"expectedVersion": 1,
		"override": {"name": "Stale Edit"}
	}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("stale PUT /api/stargen/systems/SYS-SOL-TEST = %d, want 409 (body=%s)", rec.Code, rec.Body.String())
	}

	// 4. Create surface survey bookmark (201).
	req = httptest.NewRequest(http.MethodPost, "/api/surface/bookmarks", strings.NewReader(`{
		"galaxyId": "gal-1",
		"planetKey": "SYS-SOL-TEST::z0-p2",
		"lat": 22.5,
		"lon": -45.2,
		"label": "Equatorial Reef",
		"notes": "Bioluminescent coast"
	}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/surface/bookmarks = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}

	// 5. Create xenobiology discovery (201).
	req = httptest.NewRequest(http.MethodPost, "/api/surface/discoveries", strings.NewReader(`{
		"galaxyId": "gal-1",
		"planetKey": "SYS-SOL-TEST::z0-p2",
		"speciesKey": "sp-flora-1",
		"kingdom": "Flora",
		"binomialName": "Aurelia solis",
		"commonName": "Sun Spire Fern",
		"species": {"heightMeters": 4.2},
		"isPublic": true
	}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://zook.localhost:18180")
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/surface/discoveries = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}
}

func TestWiredStarGenEmpiresAutoParity(t *testing.T) {
	wireDefaultStarGen()

	raw, err := os.ReadFile(filepath.Join("..", "parity", "fixtures", "empires_auto.json"))
	if err != nil {
		t.Fatalf("read empires_auto.json: %v", err)
	}
	var fx struct {
		SectorConfig       sector.SectorHexConfig `json:"sectorConfig"`
		SectorStats        sector.SectorStats     `json:"sectorStats"`
		HabitableSystemIDs []struct {
			ID             string   `json:"id"`
			Name           string   `json:"name"`
			Coord          string   `json:"coord"`
			HabitableTypes []string `json:"habitableTypes"`
		} `json:"habitableSystemIds"`
		Cases []struct {
			ID                     string                `json:"id"`
			TerrestrialSpawnChance float64               `json:"terrestrialSpawnChance"`
			OceanSpawnChance       float64               `json:"oceanSpawnChance"`
			Empires                []sector.SectorEmpire `json:"empires"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatalf("unmarshal empires_auto.json: %v", err)
	}

	grid := sector.GenerateSectorHexGrid(fx.SectorConfig)
	if os.Getenv("UPDATE_EMPIRES_GOLDEN") == "1" {
		fx.SectorStats = grid.Stats
		fx.HabitableSystemIDs = nil
		for _, s := range grid.Systems {
			if len(s.HabitableTypes) > 0 {
				fx.HabitableSystemIDs = append(fx.HabitableSystemIDs, struct {
					ID             string   `json:"id"`
					Name           string   `json:"name"`
					Coord          string   `json:"coord"`
					HabitableTypes []string `json:"habitableTypes"`
				}{
					ID:             s.ID,
					Name:           s.Name,
					Coord:          s.Coord,
					HabitableTypes: s.HabitableTypes,
				})
			}
		}
		for i, tc := range fx.Cases {
			fx.Cases[i].Empires = sector.AutoGenerateCivilizationsForSector(
				grid.Systems,
				grid.Hyperlanes,
				fx.SectorConfig.Seed,
				tc.TerrestrialSpawnChance,
				tc.OceanSpawnChance,
			)
		}
		out, err := json.MarshalIndent(fx, "", "  ")
		if err != nil {
			t.Fatalf("marshal updated empires_auto.json: %v", err)
		}
		out = append(out, '\n')
		if err := os.WriteFile(filepath.Join("..", "parity", "fixtures", "empires_auto.json"), out, 0o644); err != nil {
			t.Fatalf("write updated empires_auto.json: %v", err)
		}
		t.Logf("updated empires_auto.json (habitableCount=%d)", fx.SectorStats.HabitableCount)
		return
	}
	if grid.Stats != fx.SectorStats {
		t.Fatalf("sectorStats mismatch with wired stargen:\n got=%+v\nwant=%+v", grid.Stats, fx.SectorStats)
	}

	for _, tc := range fx.Cases {
		t.Run(tc.ID, func(t *testing.T) {
			got := sector.AutoGenerateCivilizationsForSector(
				grid.Systems,
				grid.Hyperlanes,
				fx.SectorConfig.Seed,
				tc.TerrestrialSpawnChance,
				tc.OceanSpawnChance,
			)
			if len(got) != len(tc.Empires) {
				t.Fatalf("empires len = %d, want %d", len(got), len(tc.Empires))
			}
			for i, wantEmp := range tc.Empires {
				ge := got[i]
				if ge.ID != wantEmp.ID || ge.Name != wantEmp.Name || ge.Color != wantEmp.Color ||
					ge.HomeworldSystemID != wantEmp.HomeworldSystemID ||
					ge.HomeworldName != wantEmp.HomeworldName ||
					ge.HomeworldCoord != wantEmp.HomeworldCoord ||
					ge.HomeworldPlanetKey != wantEmp.HomeworldPlanetKey ||
					ge.Phenotype.ID != wantEmp.Phenotype.ID ||
					ge.Government.ID != wantEmp.Government.ID ||
					ge.CreatedAt != wantEmp.CreatedAt ||
					!reflect.DeepEqual(ge.Ethics, wantEmp.Ethics) {
					t.Fatalf("empire[%d] mismatch:\n got=(%s,%q,%s,%s,%s,%s,%d)\nwant=(%s,%q,%s,%s,%s,%s,%d)",
						i, ge.ID, ge.Name, ge.Color, ge.Phenotype.ID, ge.Government.ID, ge.HomeworldPlanetKey, ge.CreatedAt,
						wantEmp.ID, wantEmp.Name, wantEmp.Color, wantEmp.Phenotype.ID, wantEmp.Government.ID, wantEmp.HomeworldPlanetKey, wantEmp.CreatedAt)
				}
			}
		})
	}
}

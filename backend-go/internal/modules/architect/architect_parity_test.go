package architect

import (
	"bytes"
	"context"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

type exportsParityFixture struct {
	SystemExports struct {
		SpaceEngineSc                 string `json:"spaceEngineSc"`
		StellarisInitializerTxt       string `json:"stellarisInitializerTxt"`
		BinaryStellarisInitializerTxt string `json:"binaryStellarisInitializerTxt"`
	} `json:"systemExports"`
	StellarisSystemRoundTrip struct {
		ParsedInitializer                 ParsedStellarisInitializer `json:"parsedInitializer"`
		ReconstructedDefaultConfig        RealisticStarSystemResult  `json:"reconstructedDefaultConfig"`
		ReconstructedWithCommentTelemetry RealisticStarSystemResult  `json:"reconstructedWithCommentTelemetry"`
	} `json:"stellarisSystemRoundTrip"`
	SectorExportsAndRoundTrip struct {
		EmpiresCount              int    `json:"empiresCount"`
		StellarisStaticGalaxyTxt  string `json:"stellarisStaticGalaxyTxt"`
		SpaceEngineSectorSc       string `json:"spaceEngineSectorSc"`
		StellarisRoundTripSummary struct {
			SystemCount    int `json:"systemCount"`
			HyperlaneCount int `json:"hyperlaneCount"`
		} `json:"stellarisStaticGalaxyRoundTripSummary"`
	} `json:"sectorExportsAndRoundTrip"`
}

type stargenCasesFixture struct {
	Cases []struct {
		Output RealisticStarSystemResult `json:"output"`
	} `json:"cases"`
}

func loadFixture[T any](t *testing.T, name string) T {
	t.Helper()
	path := filepath.Join("..", "..", "parity", "fixtures", name)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read fixture %s: %v", path, err)
	}
	var out T
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("unmarshal fixture %s: %v", path, err)
	}
	return out
}

func assertLineParity(t *testing.T, label, got, want string) int {
	t.Helper()
	gotLines := strings.Split(got, "\n")
	wantLines := strings.Split(want, "\n")
	if len(gotLines) != len(wantLines) {
		t.Fatalf("%s: line count mismatch: got %d, want %d", label, len(gotLines), len(wantLines))
	}
	floatTieDeltas := 0
	structuralMismatches := 0
	for i := range wantLines {
		if gotLines[i] == wantLines[i] {
			continue
		}
		if isSingleULPFloatTieLine(gotLines[i], wantLines[i]) {
			floatTieDeltas++
			continue
		}
		if structuralMismatches < 10 {
			t.Errorf("%s line %d structural mismatch:\n  got : %q\n  want: %q", label, i+1, gotLines[i], wantLines[i])
		}
		structuralMismatches++
	}
	if structuralMismatches > 0 {
		t.Fatalf("%s: %d structural mismatches out of %d lines", label, structuralMismatches, len(wantLines))
	}
	t.Logf("%s: %d/%d lines exact match (%d half-way/FMA 1-ULP float tie deltas)", label, len(wantLines)-floatTieDeltas, len(wantLines), floatTieDeltas)
	return floatTieDeltas
}

func isSingleULPFloatTieLine(a, b string) bool {
	af := strings.Fields(a)
	bf := strings.Fields(b)
	if len(af) != len(bf) {
		return false
	}
	diffCount := 0
	for i := range af {
		if af[i] == bf[i] {
			continue
		}
		va, errA := strconv.ParseFloat(af[i], 64)
		vb, errB := strconv.ParseFloat(bf[i], 64)
		if errA != nil || errB != nil {
			return false
		}
		// Allow 1-ULP rounding difference in the last printed decimal digit
		decimals := 0
		if dot := strings.IndexByte(bf[i], '.'); dot >= 0 {
			decimals = len(bf[i]) - dot - 1
		}
		tol := 1.05 * math.Pow(10, -float64(decimals))
		if math.Abs(va-vb) > tol {
			return false
		}
		diffCount++
	}
	return diffCount > 0
}

func TestGoldenParitySystemExports(t *testing.T) {
	expFix := loadFixture[exportsParityFixture](t, "exports_stellaris_spaceengine.json")
	unaryFix := loadFixture[stargenCasesFixture](t, "stargen_unary.json")
	binaryFix := loadFixture[stargenCasesFixture](t, "stargen_binary.json")

	unarySys := unaryFix.Cases[0].Output
	binarySys := binaryFix.Cases[0].Output

	gotSE := ExportSystemAsSpaceEngineSc(unarySys)
	gotStellaris := ExportSystemAsStellarisInitializer(unarySys)
	gotBinStellaris := ExportSystemAsStellarisInitializer(binarySys)

	if os.Getenv("UPDATE_ARCHITECT_GOLDEN") == "1" {
		expFix.SystemExports.SpaceEngineSc = gotSE
		expFix.SystemExports.StellarisInitializerTxt = gotStellaris
		expFix.SystemExports.BinaryStellarisInitializerTxt = gotBinStellaris
		parsedList := ParseStellarisInitializerScript(gotStellaris)
		if len(parsedList) != 1 {
			t.Fatalf("expected 1 parsed initializer when updating fixture, got %d", len(parsedList))
		}
		expFix.StellarisSystemRoundTrip.ParsedInitializer = parsedList[0]
		expFix.StellarisSystemRoundTrip.ReconstructedDefaultConfig = ConvertStellarisInitializerToRealisticSystem(parsedList[0], DefaultStellarisImportConfig())
		telCfg := DefaultStellarisImportConfig()
		telCfg.PreferCommentedStargenTelemetry = true
		expFix.StellarisSystemRoundTrip.ReconstructedWithCommentTelemetry = ConvertStellarisInitializerToRealisticSystem(parsedList[0], telCfg)
		out, err := json.MarshalIndent(expFix, "", "  ")
		if err != nil {
			t.Fatalf("marshal updated exports_stellaris_spaceengine.json: %v", err)
		}
		out = append(out, '\n')
		if err := os.WriteFile(filepath.Join("..", "..", "parity", "fixtures", "exports_stellaris_spaceengine.json"), out, 0o644); err != nil {
			t.Fatalf("write updated exports_stellaris_spaceengine.json: %v", err)
		}
		t.Logf("updated exports_stellaris_spaceengine.json")
		return
	}

	assertLineParity(t, "SpaceEngine (.sc) Unary Export", gotSE, expFix.SystemExports.SpaceEngineSc)
	assertLineParity(t, "Stellaris Initializer Unary Export", gotStellaris, expFix.SystemExports.StellarisInitializerTxt)
	assertLineParity(t, "Stellaris Initializer Binary Export", gotBinStellaris, expFix.SystemExports.BinaryStellarisInitializerTxt)
}

func TestGoldenParityStellarisImporterRoundTrip(t *testing.T) {
	expFix := loadFixture[exportsParityFixture](t, "exports_stellaris_spaceengine.json")

	parsedList := ParseStellarisInitializerScript(expFix.SystemExports.StellarisInitializerTxt)
	if len(parsedList) != 1 {
		t.Fatalf("expected 1 parsed initializer, got %d", len(parsedList))
	}
	gotParsed := parsedList[0]
	wantParsed := expFix.StellarisSystemRoundTrip.ParsedInitializer

	if gotParsed.ID != wantParsed.ID || gotParsed.Name != wantParsed.Name || gotParsed.SystemClass != wantParsed.SystemClass {
		t.Fatalf("parsed header mismatch: got (%q, %q, %q), want (%q, %q, %q)",
			gotParsed.ID, gotParsed.Name, gotParsed.SystemClass, wantParsed.ID, wantParsed.Name, wantParsed.SystemClass)
	}
	if len(gotParsed.Belts) != len(wantParsed.Belts) {
		t.Fatalf("belts len mismatch: got %d, want %d", len(gotParsed.Belts), len(wantParsed.Belts))
	}
	if len(gotParsed.Planets) != len(wantParsed.Planets) {
		t.Fatalf("planets len mismatch: got %d, want %d", len(gotParsed.Planets), len(wantParsed.Planets))
	}
	for i := range wantParsed.Planets {
		gp, wp := gotParsed.Planets[i], wantParsed.Planets[i]
		if gp.Name != wp.Name || gp.StellarisClass != wp.StellarisClass || gp.Size != wp.Size || gp.OrbitDistance != wp.OrbitDistance || gp.HasRing != wp.HasRing || len(gp.Moons) != len(wp.Moons) {
			t.Errorf("planet[%d] mismatch:\n  got : %+v\n  want: %+v", i, gp, wp)
		}
	}

	// Reconstruct with default config
	gotDef := ConvertStellarisInitializerToRealisticSystem(gotParsed, DefaultStellarisImportConfig())
	wantDef := expFix.StellarisSystemRoundTrip.ReconstructedDefaultConfig
	if gotDef.Roll != wantDef.Roll || len(gotDef.Zones) != len(wantDef.Zones) {
		t.Fatalf("reconstructed default mismatch: roll=%d/%d zones=%d/%d", gotDef.Roll, wantDef.Roll, len(gotDef.Zones), len(wantDef.Zones))
	}
	if len(gotDef.Zones[0].Bodies) != len(wantDef.Zones[0].Bodies) {
		t.Fatalf("reconstructed default bodies count mismatch: got %d, want %d", len(gotDef.Zones[0].Bodies), len(wantDef.Zones[0].Bodies))
	}
	for i, wb := range wantDef.Zones[0].Bodies {
		gb := gotDef.Zones[0].Bodies[i]
		if gb.Kind != wb.Kind || math.Abs(gb.A-wb.A) > 1e-4 || math.Abs(gb.SurfaceTempK-wb.SurfaceTempK) > 0.2 || gb.PlanetClass != wb.PlanetClass {
			t.Errorf("default body[%d] mismatch: got (%s, a=%.4f, T=%.1f, %q), want (%s, a=%.4f, T=%.1f, %q)",
				i, gb.Kind, gb.A, gb.SurfaceTempK, gb.PlanetClass, wb.Kind, wb.A, wb.SurfaceTempK, wb.PlanetClass)
		}
	}

	// Reconstruct with preferCommentedStargenTelemetry = true
	telCfg := DefaultStellarisImportConfig()
	telCfg.PreferCommentedStargenTelemetry = true
	gotTel := ConvertStellarisInitializerToRealisticSystem(gotParsed, telCfg)
	wantTel := expFix.StellarisSystemRoundTrip.ReconstructedWithCommentTelemetry
	if len(gotTel.Zones[0].Bodies) != len(wantTel.Zones[0].Bodies) {
		t.Fatalf("reconstructed telemetry bodies count mismatch: got %d, want %d", len(gotTel.Zones[0].Bodies), len(wantTel.Zones[0].Bodies))
	}
	for i, wb := range wantTel.Zones[0].Bodies {
		gb := gotTel.Zones[0].Bodies[i]
		if gb.Kind != wb.Kind || math.Abs(gb.A-wb.A) > 1e-4 || math.Abs(gb.RadiusEarth-wb.RadiusEarth) > 1e-3 {
			t.Errorf("telemetry body[%d] mismatch: got (%s, a=%.4f, R=%.3f), want (%s, a=%.4f, R=%.3f)",
				i, gb.Kind, gb.A, gb.RadiusEarth, wb.Kind, wb.A, wb.RadiusEarth)
		}
	}
}

func TestGoldenParitySectorRoundTrip(t *testing.T) {
	expFix := loadFixture[exportsParityFixture](t, "exports_stellaris_spaceengine.json")

	parsed, err := ParseImportedSectorData(expFix.SectorExportsAndRoundTrip.StellarisStaticGalaxyTxt)
	if err != nil {
		t.Fatalf("ParseImportedSectorData failed: %v", err)
	}
	if parsed.SourceFormat != "stellaris-static-galaxy" {
		t.Fatalf("unexpected sourceFormat: %q", parsed.SourceFormat)
	}
	wantSys := expFix.SectorExportsAndRoundTrip.StellarisRoundTripSummary.SystemCount
	wantHL := expFix.SectorExportsAndRoundTrip.StellarisRoundTripSummary.HyperlaneCount
	if len(parsed.GridData.Systems) != wantSys {
		t.Fatalf("parsed sector systems count = %d, want %d", len(parsed.GridData.Systems), wantSys)
	}
	if len(parsed.GridData.Hyperlanes) != wantHL {
		t.Fatalf("parsed sector hyperlanes count = %d, want %d", len(parsed.GridData.Hyperlanes), wantHL)
	}

	// Re-export sector as Zook JSON and parse back
	jsonOut, err := ExportSectorAsZookJSON(parsed.GridData, nil, nil)
	if err != nil {
		t.Fatalf("ExportSectorAsZookJSON failed: %v", err)
	}
	rtJSON, err := ParseImportedSectorData(jsonOut)
	if err != nil {
		t.Fatalf("round-trip JSON parse failed: %v", err)
	}
	if rtJSON.SourceFormat != "stargen-sector" || len(rtJSON.GridData.Systems) != wantSys {
		t.Fatalf("JSON round-trip mismatch: format=%q systems=%d", rtJSON.SourceFormat, len(rtJSON.GridData.Systems))
	}

	// Re-export sector as Stellaris static galaxy and SpaceEngine sector .sc
	reExportTxt := ExportSectorAsStellarisStaticGalaxy(parsed.GridData, nil, false)
	if !strings.Contains(reExportTxt, "static_galaxy_scenario = {") || !strings.Contains(reExportTxt, "add_hyperlane = {") {
		t.Fatalf("re-exported static galaxy missing expected blocks")
	}
	reExportSc := ExportSectorAsSpaceEngineSc(parsed.GridData)
	if !strings.Contains(reExportSc, "SpaceEngine (.sc) Sector Catalog Export") {
		t.Fatalf("re-exported SpaceEngine sector missing header")
	}
}

func TestArchitectModuleRoutesAndTenantIsolation(t *testing.T) {
	bus := eventbus.New()
	var events []string
	bus.Subscribe("architect.*", func(_ context.Context, evt eventbus.Event) {
		events = append(events, evt.Type)
	})

	mod := NewModule(NewMemoryStore())
	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register architect module: %v", err)
	}
	mux := http.NewServeMux()
	reg.Mount(mux, core.Deps{Bus: bus})

	alice := contracts.Principal{UserID: uuid.NewString(), Email: "alice@zook.astro", PlatformRole: contracts.RoleUser}
	bob := contracts.Principal{UserID: uuid.NewString(), Email: "bob@zook.astro", PlatformRole: contracts.RoleUser}

	// 1. GET /api/architect/presets (public)
	req := httptest.NewRequest(http.MethodGet, "/api/architect/presets", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET presets status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var presets PresetsCatalog
	if err := json.Unmarshal(rec.Body.Bytes(), &presets); err != nil {
		t.Fatalf("decode presets: %v", err)
	}
	if len(presets.Systems) != 12 || len(presets.GalaxySystems) != 16 {
		t.Fatalf("expected 12 preset systems and 16 galaxy nodes, got %d / %d", len(presets.Systems), len(presets.GalaxySystems))
	}

	// 2. POST /api/architect/projects requires auth
	createBody, _ := json.Marshal(CreateProjectInput{
		Name:        "Orion Frontier",
		Description: "Custom 4-tier test galaxy",
		GalaxyNodes: presets.GalaxySystems[:2],
		Hyperlanes:  []Hyperlane{{"sgra", "sol"}},
		Systems:     map[string]ArchitectSystem{"sol": presets.Systems["sol"]},
		IsPublic:    false,
	})
	reqUnauth := httptest.NewRequest(http.MethodPost, "/api/architect/projects", bytes.NewReader(createBody))
	recUnauth := httptest.NewRecorder()
	mux.ServeHTTP(recUnauth, reqUnauth)
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated POST project, got %d", recUnauth.Code)
	}

	// 3. Alice creates a private project
	reqCreate := httptest.NewRequest(http.MethodPost, "/api/architect/projects", bytes.NewReader(createBody))
	reqCreate = reqCreate.WithContext(contracts.WithPrincipal(reqCreate.Context(), alice))
	recCreate := httptest.NewRecorder()
	mux.ServeHTTP(recCreate, reqCreate)
	if recCreate.Code != http.StatusCreated {
		t.Fatalf("POST project status = %d, body = %s", recCreate.Code, recCreate.Body.String())
	}
	var created Project
	if err := json.Unmarshal(recCreate.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode created project: %v", err)
	}

	// 4. Bob cannot read Alice's private project (tenant isolation!)
	reqBobGet := httptest.NewRequest(http.MethodGet, "/api/architect/projects/"+created.ID, nil)
	reqBobGet = reqBobGet.WithContext(contracts.WithPrincipal(reqBobGet.Context(), bob))
	recBobGet := httptest.NewRecorder()
	mux.ServeHTTP(recBobGet, reqBobGet)
	if recBobGet.Code != http.StatusNotFound {
		t.Fatalf("expected 404 when Bob reads Alice private project, got %d", recBobGet.Code)
	}

	// 5. Alice compiles her project
	reqComp := httptest.NewRequest(http.MethodPost, "/api/architect/compile-project/"+created.ID, nil)
	reqComp = reqComp.WithContext(contracts.WithPrincipal(reqComp.Context(), alice))
	recComp := httptest.NewRecorder()
	mux.ServeHTTP(recComp, reqComp)
	if recComp.Code != http.StatusOK {
		t.Fatalf("POST compile-project status = %d, body = %s", recComp.Code, recComp.Body.String())
	}
	var compiled CompileProjectResponse
	if err := json.Unmarshal(recComp.Body.Bytes(), &compiled); err != nil {
		t.Fatalf("decode compile response: %v", err)
	}
	if compiled.SystemCount != 1 || !strings.Contains(compiled.CombinedScript, "sol_system_initializer = {") {
		t.Fatalf("unexpected compiled bundle: systems=%d", compiled.SystemCount)
	}

	// 6. Alice updates and deletes her project
	newName := "Orion Frontier v2"
	updBody, _ := json.Marshal(UpdateProjectInput{Name: &newName})
	reqUpd := httptest.NewRequest(http.MethodPut, "/api/architect/projects/"+created.ID, bytes.NewReader(updBody))
	reqUpd = reqUpd.WithContext(contracts.WithPrincipal(reqUpd.Context(), alice))
	recUpd := httptest.NewRecorder()
	mux.ServeHTTP(recUpd, reqUpd)
	if recUpd.Code != http.StatusOK {
		t.Fatalf("PUT project status = %d, body = %s", recUpd.Code, recUpd.Body.String())
	}

	reqDel := httptest.NewRequest(http.MethodDelete, "/api/architect/projects/"+created.ID, nil)
	reqDel = reqDel.WithContext(contracts.WithPrincipal(reqDel.Context(), alice))
	recDel := httptest.NewRecorder()
	mux.ServeHTTP(recDel, reqDel)
	if recDel.Code != http.StatusOK {
		t.Fatalf("DELETE project status = %d, body = %s", recDel.Code, recDel.Body.String())
	}

	// 7. POST /api/architect/export/system & POST /api/architect/import/stellaris
	expReqBody, _ := json.Marshal(ExportSystemRequest{
		Format:          "architect_stellaris",
		ArchitectSystem: func() *ArchitectSystem { s := presets.Systems["sol"]; return &s }(),
	})
	reqExp := httptest.NewRequest(http.MethodPost, "/api/architect/export/system", bytes.NewReader(expReqBody))
	recExp := httptest.NewRecorder()
	mux.ServeHTTP(recExp, reqExp)
	if recExp.Code != http.StatusOK {
		t.Fatalf("POST export/system status = %d, body = %s", recExp.Code, recExp.Body.String())
	}
	var expRes ExportArtifactResponse
	_ = json.Unmarshal(recExp.Body.Bytes(), &expRes)

	impReqBody, _ := json.Marshal(ImportStellarisRequest{Script: expRes.Content, Mode: "system"})
	reqImp := httptest.NewRequest(http.MethodPost, "/api/architect/import/stellaris", bytes.NewReader(impReqBody))
	recImp := httptest.NewRecorder()
	mux.ServeHTTP(recImp, reqImp)
	if recImp.Code != http.StatusOK {
		t.Fatalf("POST import/stellaris status = %d, body = %s", recImp.Code, recImp.Body.String())
	}
	var impRes ImportStellarisResponse
	_ = json.Unmarshal(recImp.Body.Bytes(), &impRes)
	if len(impRes.Systems) != 1 || len(impRes.Systems[0].Zones[0].Bodies) == 0 {
		t.Fatalf("expected reconstructed system from Stellaris import, got %+v", impRes)
	}

	if len(events) < 4 {
		t.Fatalf("expected 4 architect events (created, compiled, updated, deleted), got %v", events)
	}
}

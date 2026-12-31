package progression_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/modules/progression"
)

func setupUnlockTestHTTP(t *testing.T) (http.Handler, *progression.Service) {
	t.Helper()
	bus := eventbus.New()
	reg := core.NewModuleRegistry()
	mod := progression.NewMemoryModule()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register progression: %v", err)
	}
	mux := http.NewServeMux()
	reg.Mount(mux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg.KillSwitchMiddleware(mux), mod.Service()
}

func doProgReq(handler http.Handler, p *contracts.Principal, method, path string, body any) *httptest.ResponseRecorder {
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

func hasUnlock(list []progression.ExplorerUnlock, uType, uKey string) bool {
	for _, u := range list {
		if u.UnlockType == uType && u.UnlockKey == uKey {
			return true
		}
	}
	return false
}

func TestUnlockEvaluationAndIdempotency(t *testing.T) {
	handler, svc := setupUnlockTestHTTP(t)
	galaxyID := uuid.NewString()
	alice := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "alice@secret.test",
		DisplayName:  "Dr. Alice",
		PlatformRole: contracts.RoleUser,
	}
	bob := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "bob@secret.test",
		DisplayName:  "Capt. Bob",
		PlatformRole: contracts.RoleUser,
	}

	// 1. Exotic ammonia ocean world -> unlocks solvent:ammonia (and antifreeze_glycoprotein if cryo <= 240 K).
	res1, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType:   progression.ScopePlanet,
		ScopeKey:    "SYS-AM:P2",
		SystemID:    "SYS-AM",
		SectorCoord: "1010",
		Title:       "Ammonia Deep",
		Subtitle:    "Cryogenic NH3 Ocean World",
		Rarity:      progression.RarityExotic,
		Summary: map[string]any{
			"solvent":      "ammonia",
			"surfaceTempK": 210.0,
			"pressureAtm":  1.8,
		},
	})
	if err != nil {
		t.Fatalf("ammonia planet scan failed: %v", err)
	}
	if !hasUnlock(res1.NewUnlocks, progression.UnlockTypeSolvent, "ammonia") {
		t.Fatalf("expected solvent:ammonia unlock, got %+v", res1.NewUnlocks)
	}
	if !hasUnlock(res1.NewUnlocks, progression.UnlockTypeBiochemTrait, "antifreeze_glycoprotein") {
		t.Fatalf("expected biochem_trait:antifreeze_glycoprotein unlock, got %+v", res1.NewUnlocks)
	}
	if res1.CodexEntry == nil || res1.NewUnlocks[0].SourceCodexEntryID != res1.CodexEntry.ID {
		t.Fatalf("expected sourceCodexEntryId to link to codex entry, got %+v", res1.NewUnlocks)
	}

	// 2. Idempotency: repeat scan of the same ammonia world must NOT re-grant unlocks.
	resRepeat, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType:   progression.ScopePlanet,
		ScopeKey:    "SYS-AM:P2",
		SystemID:    "SYS-AM",
		SectorCoord: "1010",
		Title:       "Ammonia Deep",
		Subtitle:    "Cryogenic NH3 Ocean World",
		Rarity:      progression.RarityExotic,
		Summary: map[string]any{
			"solvent":      "ammonia",
			"surfaceTempK": 210.0,
			"pressureAtm":  1.8,
		},
	})
	if err != nil {
		t.Fatalf("repeat scan failed: %v", err)
	}
	if len(resRepeat.NewUnlocks) != 0 {
		t.Fatalf("expected 0 newUnlocks on repeat scan, got %+v", resRepeat.NewUnlocks)
	}

	// 3. Hydrothermal vent scan -> unlocks biochem_trait:piezophile_membrane.
	resVent, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType:   progression.ScopeLandmark,
		ScopeKey:    "SYS-AM:P2:VENT-1",
		PlanetKey:   "SYS-AM:P2",
		SystemID:    "SYS-AM",
		SectorCoord: "1010",
		Title:       "Black Smoker Ridge",
		Subtitle:    "Abyssal Hydrothermal Vent",
		Rarity:      progression.RarityRare,
		ProspectedFeature: &contracts.ProspectedFeature{
			FeatureType: "hydrothermal",
			Lat:         -12.5,
			Lon:         44.2,
			BonusTarget: "energy",
			BonusPct:    15,
		},
	})
	if err != nil {
		t.Fatalf("hydrothermal vent scan failed: %v", err)
	}
	if !hasUnlock(resVent.NewUnlocks, progression.UnlockTypeBiochemTrait, "piezophile_membrane") {
		t.Fatalf("expected biochem_trait:piezophile_membrane unlock, got %+v", resVent.NewUnlocks)
	}

	// 4. Common fungi should NOT unlock bioluminescent_vesicle, while rare fungi MUST unlock it.
	resCommonFungi, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeFungi,
		ScopeKey:  "FUNGI-COMMON-1",
		PlanetKey: "SYS-AM:P2",
		Title:     "Dust Cap",
		Subtitle:  "Ordinary Detritivore",
		Rarity:    progression.RarityCommon,
	})
	if err != nil {
		t.Fatalf("common fungi scan failed: %v", err)
	}
	if hasUnlock(resCommonFungi.NewUnlocks, progression.UnlockTypeOrganelle, "bioluminescent_vesicle") {
		t.Fatalf("common fungi must not unlock bioluminescent_vesicle: %+v", resCommonFungi.NewUnlocks)
	}

	resRareFungi, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeFungi,
		ScopeKey:  "FUNGI-RARE-1",
		PlanetKey: "SYS-AM:P2",
		Title:     "Noctiluca Mycelium",
		Subtitle:  "Deep Cavern Xenofungi",
		Rarity:    progression.RarityRare,
	})
	if err != nil {
		t.Fatalf("rare fungi scan failed: %v", err)
	}
	if !hasUnlock(resRareFungi.NewUnlocks, progression.UnlockTypeOrganelle, "bioluminescent_vesicle") {
		t.Fatalf("expected organelle:bioluminescent_vesicle unlock, got %+v", resRareFungi.NewUnlocks)
	}

	// 5. Remaining rules: methane world, flare star radiation, exotic flora.
	resMethane, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopePlanet,
		ScopeKey:  "SYS-CH4:P4",
		Title:     "Titan Analog",
		Summary:   map[string]any{"solvent": "methane", "surfaceTempK": 94.0},
	})
	if err != nil || !hasUnlock(resMethane.NewUnlocks, progression.UnlockTypeSolvent, "methane") {
		t.Fatalf("expected solvent:methane unlock, err=%v unlocks=%+v", err, resMethane.NewUnlocks)
	}

	resRad, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeSystem,
		ScopeKey:  "SYS-FLARE",
		Title:     "Proxima Flare",
		Subtitle:  "Active M-Dwarf Flare Star",
		Summary:   map[string]any{"radiationFlux": 5.5},
	})
	if err != nil || !hasUnlock(resRad.NewUnlocks, progression.UnlockTypeBiochemTrait, "radiotrophic_melanin") {
		t.Fatalf("expected biochem_trait:radiotrophic_melanin unlock, err=%v unlocks=%+v", err, resRad.NewUnlocks)
	}

	resFlora, err := svc.RecordScan(context.Background(), alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeFlora,
		ScopeKey:  "FLORA-EXOTIC-1",
		PlanetKey: "SYS-FLARE:P1",
		Title:     "Crimson Canopy",
		Rarity:    progression.RarityExotic,
	})
	if err != nil || !hasUnlock(resFlora.NewUnlocks, progression.UnlockTypePigment, "infrared_chlorophyll") {
		t.Fatalf("expected pigment:infrared_chlorophyll unlock, err=%v unlocks=%+v", err, resFlora.NewUnlocks)
	}

	// 6. GET /api/progression/profile includes all 7 earned unlocks.
	profRec := doProgReq(handler, &alice, http.MethodGet, "/api/progression/profile", nil)
	if profRec.Code != http.StatusOK {
		t.Fatalf("GET profile = %d %s", profRec.Code, profRec.Body.String())
	}
	var profResp progression.ProfileResponse
	if err := json.Unmarshal(profRec.Body.Bytes(), &profResp); err != nil {
		t.Fatalf("decode profile: %v", err)
	}
	if len(profResp.Unlocks) != 7 {
		t.Fatalf("expected 7 unlocks on alice profile, got %d: %+v", len(profResp.Unlocks), profResp.Unlocks)
	}

	// 7. GET /api/progression/unlocks returns both unlocks and full 7-item catalog.
	unlocksRec := doProgReq(handler, &alice, http.MethodGet, "/api/progression/unlocks", nil)
	if unlocksRec.Code != http.StatusOK {
		t.Fatalf("GET unlocks = %d %s", unlocksRec.Code, unlocksRec.Body.String())
	}
	var unlocksResp progression.UnlocksResponse
	if err := json.Unmarshal(unlocksRec.Body.Bytes(), &unlocksResp); err != nil {
		t.Fatalf("decode unlocks: %v", err)
	}
	if len(unlocksResp.Unlocks) != 7 || len(unlocksResp.Catalog) != 7 {
		t.Fatalf("unlocks=%d catalog=%d, want 7 & 7", len(unlocksResp.Unlocks), len(unlocksResp.Catalog))
	}

	// 8. Cross-tenant isolation: Bob has 0 unlocks, and unauthenticated call fails with 401.
	bobRec := doProgReq(handler, &bob, http.MethodGet, "/api/progression/unlocks", nil)
	if bobRec.Code != http.StatusOK {
		t.Fatalf("GET bob unlocks = %d", bobRec.Code)
	}
	var bobResp progression.UnlocksResponse
	_ = json.Unmarshal(bobRec.Body.Bytes(), &bobResp)
	if len(bobResp.Unlocks) != 0 {
		t.Fatalf("expected 0 unlocks for bob, got %d", len(bobResp.Unlocks))
	}

	unauthRec := doProgReq(handler, nil, http.MethodGet, "/api/progression/unlocks", nil)
	if unauthRec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET unlocks = %d, want 401", unauthRec.Code)
	}
}

func TestUnlockRulesNoFalsePositiveOnSubstringUV(t *testing.T) {
	rules := progression.EvaluateUnlockRules(progression.ScopePlanet, progression.RarityCommon, progression.ScanInput{
		ScopeType: progression.ScopePlanet,
		ScopeKey:  "SYS-1:P1",
		Title:     "Luvina Prime",
		Subtitle:  "Temperate Water World",
		Summary:   map[string]any{"solvent": "water", "surfaceTempK": 290.0, "pressureAtm": 1.0, "radiationFlux": 1.0},
	}, nil)
	if len(rules) != 0 {
		t.Fatalf("expected 0 unlocks on temperate water world 'Luvina Prime', got %+v", rules)
	}
}

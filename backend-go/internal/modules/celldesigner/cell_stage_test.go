package celldesigner

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

func setupCellStageTestServer(t *testing.T) (http.Handler, *Service) {
	t.Helper()
	bus := eventbus.New()
	reg := core.NewModuleRegistry()
	mod := NewMemoryModule()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register celldesigner: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg.KillSwitchMiddleware(rootMux), mod.Service()
}

func TestCellStageSaveCRUDAndCrossTenantIsolation(t *testing.T) {
	handler, _ := setupCellStageTestServer(t)

	orgID := uuid.NewString()
	alice := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "alice-private@zook.astro",
		DisplayName:  "Alice Biologist",
		OrgID:        orgID,
		PlatformRole: contracts.RoleUser,
	}
	orgMate := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "mate@zook.astro",
		DisplayName:  "Lab Partner",
		OrgID:        orgID,
		PlatformRole: contracts.RoleUser,
	}
	bob := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "bob-outsider@zook.astro",
		DisplayName:  "Bob Explorer",
		PlatformRole: contracts.RoleUser,
	}

	// Validation rejections
	if rec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/cell-stage-saves", CellStageSaveInput{
		Name: "   ",
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty name = %d, want 400", rec.Code)
	}
	if rec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/cell-stage-saves", CellStageSaveInput{
		Name:      "Bad Loadout Ref",
		LoadoutID: "not-a-uuid",
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid loadoutId = %d, want 400", rec.Code)
	}
	if rec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/cell-stage-saves", CellStageSaveInput{
		Name:         "Negative Fitness",
		FitnessScore: -5,
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("negative fitnessScore = %d, want 400", rec.Code)
	}

	// Alice creates a private planet-seeded Cell Stage save (scoped to her org) and a public save.
	privCreate := doReq(handler, alice, http.MethodPost, "/api/celldesigner/cell-stage-saves", CellStageSaveInput{
		Name:            "Europa Cryo Colony",
		OriginGalaxyID:  "gal-42",
		OriginPlanetKey: "SYS-9:P4",
		PlanetEnv: map[string]any{
			"solvent":       "ammonia",
			"surfaceTempK":  210,
			"pressureAtm":   6.5,
			"gravityG":      0.85,
			"radiationFlux": 0.4,
		},
		EvolutionState: map[string]any{
			"mutations": []string{"piezophile_membrane"},
		},
		IsPublic: false,
	})
	if privCreate.Code != http.StatusCreated {
		t.Fatalf("create private save = %d %s", privCreate.Code, privCreate.Body.String())
	}
	var privResp struct {
		Save CellStageSaveRecord `json:"save"`
	}
	_ = json.Unmarshal(privCreate.Body.Bytes(), &privResp)
	if privResp.Save.Generation != 1 {
		t.Fatalf("default generation = %d, want 1", privResp.Save.Generation)
	}

	pubCreate := doReq(handler, alice, http.MethodPost, "/api/celldesigner/cell-stage-saves", CellStageSaveInput{
		Name:            "Kepler Public Lineage",
		OriginGalaxyID:  "gal-42",
		OriginPlanetKey: "SYS-1:P3",
		PlanetEnv:       map[string]any{"solvent": "water", "surfaceTempK": 292},
		Generation:      4,
		FitnessScore:    88.5,
		IsPublic:        true,
	})
	if pubCreate.Code != http.StatusCreated {
		t.Fatalf("create public save = %d %s", pubCreate.Code, pubCreate.Body.String())
	}
	var pubResp struct {
		Save CellStageSaveRecord `json:"save"`
	}
	_ = json.Unmarshal(pubCreate.Body.Bytes(), &pubResp)

	// Cross-tenant checks:
	// 1. Bob cannot GET Alice's private save (404), CAN GET public save (200), CANNOT PUT/DELETE public save (403).
	if rec := doReq(handler, bob, http.MethodGet, "/api/celldesigner/cell-stage-saves/"+privResp.Save.ID, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("bob GET private save = %d, want 404", rec.Code)
	}
	if rec := doReq(handler, bob, http.MethodGet, "/api/celldesigner/cell-stage-saves/"+pubResp.Save.ID, nil); rec.Code != http.StatusOK {
		t.Fatalf("bob GET public save = %d, want 200", rec.Code)
	}
	if rec := doReq(handler, bob, http.MethodPut, "/api/celldesigner/cell-stage-saves/"+pubResp.Save.ID, CellStageSaveInput{
		Name: "Hijacked",
	}); rec.Code != http.StatusForbidden {
		t.Fatalf("bob PUT public save = %d, want 403", rec.Code)
	}
	if rec := doReq(handler, bob, http.MethodDelete, "/api/celldesigner/cell-stage-saves/"+pubResp.Save.ID, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("bob DELETE public save = %d, want 403", rec.Code)
	}
	// Default list for Bob returns 0 (mine only).
	bobList := doReq(handler, bob, http.MethodGet, "/api/celldesigner/cell-stage-saves", nil)
	var bobListBody struct {
		Saves []CellStageSaveRecord `json:"saves"`
	}
	_ = json.Unmarshal(bobList.Body.Bytes(), &bobListBody)
	if len(bobListBody.Saves) != 0 {
		t.Fatalf("bob default list = %d saves, want 0", len(bobListBody.Saves))
	}

	// 2. Org mate CAN read Alice's org-scoped private save, CANNOT edit it (403).
	if rec := doReq(handler, orgMate, http.MethodGet, "/api/celldesigner/cell-stage-saves/"+privResp.Save.ID, nil); rec.Code != http.StatusOK {
		t.Fatalf("orgMate GET org save = %d, want 200", rec.Code)
	}
	if rec := doReq(handler, orgMate, http.MethodPut, "/api/celldesigner/cell-stage-saves/"+privResp.Save.ID, CellStageSaveInput{
		Name: "Org Edit",
	}); rec.Code != http.StatusForbidden {
		t.Fatalf("orgMate PUT org save = %d, want 403", rec.Code)
	}

	// 3. Alice updates and deletes her save.
	updRec := doReq(handler, alice, http.MethodPut, "/api/celldesigner/cell-stage-saves/"+privResp.Save.ID, CellStageSaveInput{
		Name:            "Europa Cryo Colony Gen 7",
		OriginGalaxyID:  "gal-42",
		OriginPlanetKey: "SYS-9:P4",
		PlanetEnv:       privResp.Save.PlanetEnv,
		Generation:      7,
		FitnessScore:    94.25,
		EvolutionState:  map[string]any{"stage": "multicellular_proto"},
		IsPublic:        false,
	})
	if updRec.Code != http.StatusOK {
		t.Fatalf("alice PUT save = %d %s", updRec.Code, updRec.Body.String())
	}
	var updResp struct {
		Save CellStageSaveRecord `json:"save"`
	}
	_ = json.Unmarshal(updRec.Body.Bytes(), &updResp)
	if updResp.Save.Generation != 7 || updResp.Save.FitnessScore != 94.25 {
		t.Fatalf("unexpected updated save: %+v", updResp.Save)
	}

	aliceList := doReq(handler, alice, http.MethodGet, "/api/celldesigner/cell-stage-saves", nil)
	var aliceListBody struct {
		Saves []CellStageSaveRecord `json:"saves"`
	}
	_ = json.Unmarshal(aliceList.Body.Bytes(), &aliceListBody)
	if len(aliceListBody.Saves) != 2 {
		t.Fatalf("alice list = %d saves, want 2", len(aliceListBody.Saves))
	}

	delRec := doReq(handler, alice, http.MethodDelete, "/api/celldesigner/cell-stage-saves/"+privResp.Save.ID, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("alice DELETE save = %d %s", delRec.Code, delRec.Body.String())
	}
	if rec := doReq(handler, alice, http.MethodGet, "/api/celldesigner/cell-stage-saves/"+privResp.Save.ID, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("deleted save GET = %d, want 404", rec.Code)
	}
}

func TestCommunityShowcaseFilteringNoEmailAndLoadoutRemix(t *testing.T) {
	handler, svc := setupCellStageTestServer(t)

	alice := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "alice-secret-pii@zook.astro",
		DisplayName:  "Dr. Alice Vega",
		PlatformRole: contracts.RoleUser,
	}
	bob := contracts.Principal{
		UserID:       uuid.NewString(),
		Email:        "bob-secret-pii@zook.astro",
		DisplayName:  "Cmdr. Bob Chen",
		PlatformRole: contracts.RoleUser,
	}

	// Inject mock public Codex provider (planet, flora, fungi).
	now := time.Now().UTC()
	svc.SetPublicCodexProvider(func(_ context.Context, _ contracts.Principal, kind string, _ string) ([]ShowcaseItem, error) {
		all := []ShowcaseItem{
			{
				ID:                 "codex-planet-1",
				ItemType:           "planet",
				Title:              "Thalassa Prime",
				Subtitle:           "Ammonia Super-Earth",
				CreatorDisplayName: "Dr. Alice Vega",
				Rarity:             "exotic",
				IsPublic:           true,
				PublishedAt:        now.Add(-1 * time.Minute),
			},
			{
				ID:                 "codex-flora-1",
				ItemType:           "flora",
				Title:              "Crimson Canopy",
				Subtitle:           "Infrared Reef Flora",
				CreatorDisplayName: "Dr. Alice Vega",
				Rarity:             "exotic",
				IsPublic:           true,
				PublishedAt:        now.Add(-2 * time.Minute),
			},
			{
				ID:                 "codex-fungi-1",
				ItemType:           "fungi",
				Title:              "Noctiluca Spore",
				Subtitle:           "Bioluminescent Mycelium",
				CreatorDisplayName: "Cmdr. Bob Chen",
				Rarity:             "rare",
				IsPublic:           true,
				PublishedAt:        now.Add(-3 * time.Minute),
			},
		}
		if kind == "" || kind == "all" {
			return all, nil
		}
		var out []ShowcaseItem
		for _, it := range all {
			if it.ItemType == kind {
				out = append(out, it)
			}
		}
		return out, nil
	})

	// Alice creates 1 public loadout, 1 private loadout, and 1 public molecule.
	pubLoadoutRec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/loadouts", LoadoutInput{
		Name:     "Abyssal Piezo-Swimmer",
		Solvent:  "ammonia",
		IsPublic: true,
		Config:   map[string]any{"temperatureK": 212, "membrane": "piezophile"},
		Organelles: []map[string]any{
			{"id": "flagellum", "level": 2},
			{"id": "bioluminescent_vesicle", "level": 1},
		},
	})
	if pubLoadoutRec.Code != http.StatusCreated {
		t.Fatalf("create public loadout = %d %s", pubLoadoutRec.Code, pubLoadoutRec.Body.String())
	}
	var pubLoadoutResp struct {
		Loadout LoadoutRecord `json:"loadout"`
	}
	_ = json.Unmarshal(pubLoadoutRec.Body.Bytes(), &pubLoadoutResp)

	privLoadoutRec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/loadouts", LoadoutInput{
		Name:     "Secret Prototype",
		Solvent:  "water",
		IsPublic: false,
	})
	var privLoadoutResp struct {
		Loadout LoadoutRecord `json:"loadout"`
	}
	_ = json.Unmarshal(privLoadoutRec.Body.Bytes(), &privLoadoutResp)

	pubMolRec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/molecules", MoleculeInput{
		Name:     "Cryo-Peptide Alpha",
		Role:     "amino_acid",
		IsPublic: true,
		Atoms:    []Atom{{ID: 1, Element: "C"}, {ID: 2, Element: "N"}, {ID: 3, Element: "O"}},
		Bonds:    []Bond{{ID: 1, A: 1, B: 2, Order: 1}, {ID: 2, A: 2, B: 3, Order: 2}},
	})
	if pubMolRec.Code != http.StatusCreated {
		t.Fatalf("create public molecule = %d %s", pubMolRec.Code, pubMolRec.Body.String())
	}

	// 1. Showcase kind=all aggregates 5 public items (1 loadout + 1 molecule + 3 codex) and NEVER leaks email.
	allRec := doReq(handler, bob, http.MethodGet, "/api/celldesigner/showcase?kind=all", nil)
	if allRec.Code != http.StatusOK {
		t.Fatalf("showcase all = %d %s", allRec.Code, allRec.Body.String())
	}
	rawShowcase := allRec.Body.String()
	if strings.Contains(rawShowcase, "alice-secret-pii@zook.astro") || strings.Contains(rawShowcase, "bob-secret-pii@zook.astro") {
		t.Fatalf("showcase leaked email address in payload: %s", rawShowcase)
	}
	if strings.Contains(rawShowcase, "Secret Prototype") {
		t.Fatalf("showcase leaked private loadout: %s", rawShowcase)
	}
	var allBody struct {
		Items []ShowcaseItem `json:"items"`
	}
	_ = json.Unmarshal(allRec.Body.Bytes(), &allBody)
	if len(allBody.Items) != 5 {
		t.Fatalf("expected 5 showcase items, got %d: %+v", len(allBody.Items), allBody.Items)
	}

	// 2. Filter by kind and query q.
	fungiRec := doReq(handler, bob, http.MethodGet, "/api/celldesigner/showcase?kind=fungi&q=noctiluca", nil)
	if fungiRec.Code != http.StatusOK {
		t.Fatalf("showcase fungi = %d", fungiRec.Code)
	}
	var fungiBody struct {
		Items []ShowcaseItem `json:"items"`
	}
	_ = json.Unmarshal(fungiRec.Body.Bytes(), &fungiBody)
	if len(fungiBody.Items) != 1 || fungiBody.Items[0].ItemType != "fungi" {
		t.Fatalf("expected 1 fungi item, got %+v", fungiBody.Items)
	}

	if badKind := doReq(handler, bob, http.MethodGet, "/api/celldesigner/showcase?kind=invalid_kind", nil); badKind.Code != http.StatusBadRequest {
		t.Fatalf("invalid showcase kind = %d, want 400", badKind.Code)
	}

	// 3. Bob cannot remix Alice's private loadout (404).
	if privRemix := doReq(handler, bob, http.MethodPost, "/api/celldesigner/loadouts/"+privLoadoutResp.Loadout.ID+"/remix", nil); privRemix.Code != http.StatusNotFound {
		t.Fatalf("remix private loadout = %d, want 404", privRemix.Code)
	}

	// 4. Bob remixes Alice's public loadout (empty body -> default "(Remix)" name) -> 201 + attribution + remixCount=1.
	remix1 := doReq(handler, bob, http.MethodPost, "/api/celldesigner/loadouts/"+pubLoadoutResp.Loadout.ID+"/remix", nil)
	if remix1.Code != http.StatusCreated {
		t.Fatalf("remix1 = %d %s", remix1.Code, remix1.Body.String())
	}
	if strings.Contains(remix1.Body.String(), "alice-secret-pii@zook.astro") {
		t.Fatalf("remix response leaked creator email: %s", remix1.Body.String())
	}
	var remixResp struct {
		Loadout          LoadoutRecord `json:"loadout"`
		SourceRemixCount int           `json:"sourceRemixCount"`
	}
	_ = json.Unmarshal(remix1.Body.Bytes(), &remixResp)
	if remixResp.Loadout.OwnerUserID != bob.UserID {
		t.Fatalf("remixed loadout owner = %q, want bob %q", remixResp.Loadout.OwnerUserID, bob.UserID)
	}
	if remixResp.Loadout.Name != "Abyssal Piezo-Swimmer (Remix)" {
		t.Fatalf("remixed loadout name = %q", remixResp.Loadout.Name)
	}
	if remixResp.SourceRemixCount != 1 {
		t.Fatalf("sourceRemixCount = %d, want 1", remixResp.SourceRemixCount)
	}
	remixedFrom, ok := remixResp.Loadout.Config["remixedFrom"].(map[string]any)
	if !ok {
		t.Fatalf("missing config.remixedFrom attribution: %+v", remixResp.Loadout.Config)
	}
	if remixedFrom["loadoutId"] != pubLoadoutResp.Loadout.ID || remixedFrom["creatorDisplayName"] != "Dr. Alice Vega" {
		t.Fatalf("unexpected remixedFrom attribution: %+v", remixedFrom)
	}

	// Second remix with custom name increments source remix_count to 2.
	remix2 := doReq(handler, bob, http.MethodPost, "/api/celldesigner/loadouts/"+pubLoadoutResp.Loadout.ID+"/remix", RemixLoadoutInput{
		Name:     "Bob's Piezo Variant",
		IsPublic: true,
	})
	if remix2.Code != http.StatusCreated {
		t.Fatalf("remix2 = %d %s", remix2.Code, remix2.Body.String())
	}

	// Showcase reflects incremented remixCount == 2 on Alice's source loadout.
	cdShowcase := doReq(handler, bob, http.MethodGet, "/api/celldesigner/showcase?kind=cell_design", nil)
	var cdBody struct {
		Items []ShowcaseItem `json:"items"`
	}
	_ = json.Unmarshal(cdShowcase.Body.Bytes(), &cdBody)
	foundSource := false
	for _, it := range cdBody.Items {
		if it.ID == pubLoadoutResp.Loadout.ID {
			foundSource = true
			if it.RemixCount != 2 {
				t.Fatalf("showcase source remixCount = %d, want 2", it.RemixCount)
			}
			if it.CreatorDisplayName != "Dr. Alice Vega" {
				t.Fatalf("showcase creatorDisplayName = %q, want Dr. Alice Vega", it.CreatorDisplayName)
			}
		}
	}
	if !foundSource {
		t.Fatalf("source loadout missing from cell_design showcase: %+v", cdBody.Items)
	}
}

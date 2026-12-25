package celldesigner

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

func setupTestServer(t *testing.T) http.Handler {
	t.Helper()
	bus := eventbus.New()
	reg := core.NewModuleRegistry()
	if err := reg.Register(NewMemoryModule()); err != nil {
		t.Fatalf("register celldesigner: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg.KillSwitchMiddleware(rootMux)
}

func doReq(handler http.Handler, p contracts.Principal, method, path string, body any) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(contracts.WithPrincipal(req.Context(), p))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestChemicalValidation(t *testing.T) {
	validPhosphate := MoleculeInput{
		Name: "Phosphate (PO4)",
		Role: "backbone",
		Atoms: []Atom{
			{ID: 1, Element: "P", X: 0, Y: 0, Z: 0},
			{ID: 2, Element: "O", X: 1, Y: 0.5, Z: 0.5},
			{ID: 3, Element: "O", X: -1, Y: 0.5, Z: -0.5},
			{ID: 4, Element: "O", X: 0.5, Y: -1, Z: -0.5},
			{ID: 5, Element: "O", X: -0.5, Y: -0.5, Z: 1},
		},
		Bonds: []Bond{
			{ID: 1, A: 1, B: 2, Order: 2},
			{ID: 2, A: 1, B: 3, Order: 1},
			{ID: 3, A: 1, B: 4, Order: 1},
			{ID: 4, A: 1, B: 5, Order: 1},
		},
	}

	_, formula, mw, err := ValidateAndNormalizeMolecule(validPhosphate)
	if err != nil {
		t.Fatalf("expected valid phosphate, got err: %v", err)
	}
	if formula != "O4P" {
		t.Fatalf("formula = %q, want O4P", formula)
	}
	if mw != 95.0 {
		t.Fatalf("mw = %.1f, want 95.0", mw)
	}

	// All 9 supported elements (C, N, O, H, P, S, B, Fe, Cu) must pass.
	allEls := MoleculeInput{
		Name: "Metallo-Bio-Cluster",
		Role: "signaling",
		Atoms: []Atom{
			{ID: 1, Element: "C"}, {ID: 2, Element: "N"}, {ID: 3, Element: "O"},
			{ID: 4, Element: "H"}, {ID: 5, Element: "P"}, {ID: 6, Element: "S"},
			{ID: 7, Element: "B"}, {ID: 8, Element: "Fe"}, {ID: 9, Element: "Cu"},
		},
		Bonds: []Bond{{ID: 10, A: 1, B: 2, Order: 3}},
	}
	if _, formula, _, err := ValidateAndNormalizeMolecule(allEls); err != nil {
		t.Fatalf("expected all 9 valid elements to pass, got %v", err)
	} else if formula != "CHNOPSBFeCu" {
		t.Fatalf("formula = %q, want CHNOPSBFeCu", formula)
	}

	cases := []struct {
		name string
		in   MoleculeInput
	}{
		{
			name: "invalid element symbol",
			in: MoleculeInput{
				Name:  "Uranium Oxide",
				Role:  "signaling",
				Atoms: []Atom{{ID: 1, Element: "U"}},
			},
		},
		{
			name: "bond order 0",
			in: MoleculeInput{
				Name:  "Bad Bond 0",
				Role:  "sugar",
				Atoms: []Atom{{ID: 1, Element: "C"}, {ID: 2, Element: "O"}},
				Bonds: []Bond{{ID: 1, A: 1, B: 2, Order: 0}},
			},
		},
		{
			name: "bond order 4",
			in: MoleculeInput{
				Name:  "Bad Bond 4",
				Role:  "sugar",
				Atoms: []Atom{{ID: 1, Element: "C"}, {ID: 2, Element: "C"}},
				Bonds: []Bond{{ID: 1, A: 1, B: 2, Order: 4}},
			},
		},
		{
			name: "dangling atom index in bond",
			in: MoleculeInput{
				Name:  "Dangling Bond",
				Role:  "nucleobase",
				Atoms: []Atom{{ID: 1, Element: "C"}, {ID: 2, Element: "N"}},
				Bonds: []Bond{{ID: 1, A: 1, B: 99, Order: 1}},
			},
		},
		{
			name: "self bond",
			in: MoleculeInput{
				Name:  "Self Bond",
				Role:  "amino_acid",
				Atoms: []Atom{{ID: 1, Element: "C"}},
				Bonds: []Bond{{ID: 1, A: 1, B: 1, Order: 1}},
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, _, err := ValidateAndNormalizeMolecule(tc.in); err == nil {
				t.Fatalf("expected validation error for %s, got nil", tc.name)
			}
		})
	}
}

func TestMoleculeCRUDCommunitySharingAndImportExport(t *testing.T) {
	handler := setupTestServer(t)

	alice := contracts.Principal{UserID: uuid.NewString(), Email: "alice@zook.astro", PlatformRole: contracts.RoleUser}
	bob := contracts.Principal{UserID: uuid.NewString(), Email: "bob@zook.astro", PlatformRole: contracts.RoleUser}

	// Alice creates a private molecule and a public community molecule
	privRec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/molecules", MoleculeInput{
		Name:     "Alice Private Peptide",
		Role:     "amino_acid",
		IsPublic: false,
		Atoms:    []Atom{{ID: 1, Element: "N"}, {ID: 2, Element: "C"}, {ID: 3, Element: "O"}},
		Bonds:    []Bond{{ID: 1, A: 1, B: 2, Order: 1}, {ID: 2, A: 2, B: 3, Order: 2}},
	})
	if privRec.Code != http.StatusCreated {
		t.Fatalf("create private: %d %s", privRec.Code, privRec.Body.String())
	}
	var privResp struct {
		Molecule MoleculeRecord `json:"molecule"`
	}
	_ = json.Unmarshal(privRec.Body.Bytes(), &privResp)

	pubRec := doReq(handler, alice, http.MethodPost, "/api/celldesigner/molecules", MoleculeInput{
		Name:     "Cryo-Amide Linker",
		Role:     "backbone",
		IsPublic: true,
		Atoms:    []Atom{{ID: 1, Element: "C"}, {ID: 2, Element: "N"}, {ID: 3, Element: "B"}},
		Bonds:    []Bond{{ID: 1, A: 1, B: 2, Order: 1}, {ID: 2, A: 2, B: 3, Order: 1}},
	})
	if pubRec.Code != http.StatusCreated {
		t.Fatalf("create public: %d %s", pubRec.Code, pubRec.Body.String())
	}
	var pubResp struct {
		Molecule MoleculeRecord `json:"molecule"`
	}
	_ = json.Unmarshal(pubRec.Body.Bytes(), &pubResp)

	// Bob cannot read Alice's private molecule (404), CAN read public molecule (200), CANNOT edit public molecule (403).
	if rec := doReq(handler, bob, http.MethodGet, "/api/celldesigner/molecules/"+privResp.Molecule.ID, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("bob reading private molecule: got %d, want 404", rec.Code)
	}
	if rec := doReq(handler, bob, http.MethodGet, "/api/celldesigner/molecules/"+pubResp.Molecule.ID, nil); rec.Code != http.StatusOK {
		t.Fatalf("bob reading public molecule: got %d, want 200", rec.Code)
	}
	if rec := doReq(handler, bob, http.MethodPut, "/api/celldesigner/molecules/"+pubResp.Molecule.ID, MoleculeInput{
		Name: "Hijacked", Role: "backbone", Atoms: []Atom{{ID: 1, Element: "C"}},
	}); rec.Code != http.StatusForbidden {
		t.Fatalf("bob updating alice's public molecule: got %d, want 403", rec.Code)
	}

	// Export Alice's library and import it into Bob's account
	expRec := doReq(handler, alice, http.MethodGet, "/api/celldesigner/molecules/export", nil)
	if expRec.Code != http.StatusOK {
		t.Fatalf("export failed: %d %s", expRec.Code, expRec.Body.String())
	}
	var expBody struct {
		Molecules []MoleculeExportItem `json:"molecules"`
	}
	_ = json.Unmarshal(expRec.Body.Bytes(), &expBody)
	if len(expBody.Molecules) != 2 {
		t.Fatalf("expected 2 exported molecules, got %d", len(expBody.Molecules))
	}

	impRec := doReq(handler, bob, http.MethodPost, "/api/celldesigner/molecules/import", expBody.Molecules)
	if impRec.Code != http.StatusCreated {
		t.Fatalf("import into bob failed: %d %s", impRec.Code, impRec.Body.String())
	}

	// Reject invalid chemical payload via HTTP with 400 Bad Request
	badRec := doReq(handler, bob, http.MethodPost, "/api/celldesigner/molecules", MoleculeInput{
		Name:  "Plutonium Ring",
		Role:  "nucleobase",
		Atoms: []Atom{{ID: 1, Element: "Pu"}},
	})
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid element, got %d %s", badRec.Code, badRec.Body.String())
	}
}

func TestLoadoutCRUDAndValidation(t *testing.T) {
	handler := setupTestServer(t)
	user := contracts.Principal{UserID: uuid.NewString(), Email: "xeno@zook.astro", PlatformRole: contracts.RoleUser}

	// Reject unsupported solvent
	bad := doReq(handler, user, http.MethodPost, "/api/celldesigner/loadouts", LoadoutInput{
		Name: "Methane Cell", Solvent: "methane",
	})
	if bad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid solvent, got %d", bad.Code)
	}

	// Create valid ammonia loadout
	createRec := doReq(handler, user, http.MethodPost, "/api/celldesigner/loadouts", LoadoutInput{
		Name:     "Titan Cryo-Swimmer",
		Solvent:  "ammonia",
		IsPublic: true,
		Config: map[string]any{
			"temperatureK": 215,
			"membrane":     "cryo_lipopeptide",
			"metabolism":   "chemosynthesis",
		},
		Organelles: []map[string]any{
			{"id": "flagellum", "level": 2, "angle": 3.14, "distRatio": 0.7},
			{"id": "chemosensor", "level": 1, "angle": 0.0, "distRatio": 0.5},
		},
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create loadout: %d %s", createRec.Code, createRec.Body.String())
	}
	var created struct {
		Loadout LoadoutRecord `json:"loadout"`
	}
	_ = json.Unmarshal(createRec.Body.Bytes(), &created)

	// Update + Get + List + Delete
	updRec := doReq(handler, user, http.MethodPut, "/api/celldesigner/loadouts/"+created.Loadout.ID, LoadoutInput{
		Name:       "Titan Cryo-Swimmer Mk II",
		Solvent:    "ammonia",
		IsPublic:   true,
		Config:     map[string]any{"temperatureK": 205},
		Organelles: []map[string]any{{"id": "flagellum", "level": 3}},
	})
	if updRec.Code != http.StatusOK {
		t.Fatalf("update loadout: %d %s", updRec.Code, updRec.Body.String())
	}

	listRec := doReq(handler, user, http.MethodGet, "/api/celldesigner/loadouts?solvent=ammonia", nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list loadouts: %d %s", listRec.Code, listRec.Body.String())
	}

	delRec := doReq(handler, user, http.MethodDelete, "/api/celldesigner/loadouts/"+created.Loadout.ID, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("delete loadout: %d %s", delRec.Code, delRec.Body.String())
	}
}

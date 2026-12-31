package galaxies_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/modules/galaxies"
)

func setupGalaxiesTestHandler(t *testing.T) (http.Handler, *eventbus.Bus, *galaxies.Module) {
	t.Helper()
	bus := eventbus.New()
	mod := galaxies.NewMemoryModule()
	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register galaxies module: %v", err)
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
			t.Fatalf("encode request body: %v", err)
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

func TestGalaxiesModuleCRUDAndVisibility(t *testing.T) {
	h, bus, mod := setupGalaxiesTestHandler(t)
	if mod.ID() != "galaxies" {
		t.Fatalf("ID() = %q, want galaxies", mod.ID())
	}

	var mu sync.Mutex
	var events []eventbus.Event
	bus.Subscribe("**", func(_ context.Context, evt eventbus.Event) {
		mu.Lock()
		events = append(events, evt)
		mu.Unlock()
	})

	owner := contracts.Principal{UserID: uuid.NewString(), Email: "host@zook.test", PlatformRole: contracts.RoleUser}
	outsider := contracts.Principal{UserID: uuid.NewString(), Email: "other@zook.test", PlatformRole: contracts.RoleUser}

	// Unauthenticated request rejected.
	if rec := doJSONReq(t, h, nil, http.MethodGet, "/api/galaxies", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /api/galaxies = %d, want 401", rec.Code)
	}

	// Create private galaxy.
	rec := doJSONReq(t, h, &owner, http.MethodPost, "/api/galaxies", map[string]any{
		"name":       "Orion-Perseus",
		"seed":       4289,
		"mode":       "sectors",
		"maxPlayers": 4,
		"config":     map[string]any{"morphology": "spiral", "armCount": 4},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/galaxies = %d: %s", rec.Code, rec.Body.String())
	}
	var createResp struct {
		Galaxy galaxies.Galaxy `json:"galaxy"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &createResp); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	gal := createResp.Galaxy
	if gal.ID == "" || gal.InviteCode == "" || gal.Mode != "sectors" {
		t.Fatalf("unexpected created galaxy: %+v", gal)
	}

	// Outsider cannot read private galaxy.
	if rec := doJSONReq(t, h, &outsider, http.MethodGet, "/api/galaxies/"+gal.ID, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("outsider GET private galaxy = %d, want 404", rec.Code)
	}

	// Owner updates galaxy to public.
	rec = doJSONReq(t, h, &owner, http.MethodPut, "/api/galaxies/"+gal.ID, map[string]any{
		"name":       "Orion-Perseus Prime",
		"isPublic":   true,
		"visibility": "public",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/galaxies/%s = %d: %s", gal.ID, rec.Code, rec.Body.String())
	}

	// Now outsider can read and list it when includePublic=true.
	if rec := doJSONReq(t, h, &outsider, http.MethodGet, "/api/galaxies/"+gal.ID, nil); rec.Code != http.StatusOK {
		t.Fatalf("outsider GET public galaxy = %d, want 200", rec.Code)
	}
	listRec := doJSONReq(t, h, &outsider, http.MethodGet, "/api/galaxies", nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET /api/galaxies = %d", listRec.Code)
	}
	var listResp struct {
		Galaxies []galaxies.Galaxy `json:"galaxies"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Galaxies) != 1 || listResp.Galaxies[0].Name != "Orion-Perseus Prime" {
		t.Fatalf("unexpected public galaxy list: %+v", listResp.Galaxies)
	}

	// Snapshot save + get.
	snapRec := doJSONReq(t, h, &owner, http.MethodPost, "/api/galaxies/"+gal.ID+"/snapshot", map[string]any{
		"config":       map[string]any{"seed": 4289, "columns": 50, "rows": 50},
		"quantizerMap": map[string]any{"2525": "core_override"},
		"snapshotMeta": map[string]any{"cachedSectorCount": 3},
	})
	if snapRec.Code != http.StatusOK {
		t.Fatalf("POST snapshot = %d: %s", snapRec.Code, snapRec.Body.String())
	}
	getSnap := doJSONReq(t, h, &owner, http.MethodGet, "/api/galaxies/"+gal.ID+"/snapshot", nil)
	if getSnap.Code != http.StatusOK {
		t.Fatalf("GET snapshot = %d", getSnap.Code)
	}
	var snapResp struct {
		Snapshot galaxies.GalaxySnapshot `json:"snapshot"`
	}
	_ = json.Unmarshal(getSnap.Body.Bytes(), &snapResp)
	if snapResp.Snapshot.QuantizerMap["2525"] != "core_override" {
		t.Fatalf("snapshot quantizerMap mismatch: %+v", snapResp.Snapshot)
	}

	// Outsider cannot delete; owner can delete.
	if rec := doJSONReq(t, h, &outsider, http.MethodDelete, "/api/galaxies/"+gal.ID, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("outsider DELETE = %d, want 403", rec.Code)
	}
	if rec := doJSONReq(t, h, &owner, http.MethodDelete, "/api/galaxies/"+gal.ID, nil); rec.Code != http.StatusOK {
		t.Fatalf("owner DELETE = %d, want 200", rec.Code)
	}

	// Confirm galaxy.created and galaxy.updated were published.
	mu.Lock()
	defer mu.Unlock()
	seen := map[string]int{}
	for _, e := range events {
		seen[e.Type]++
	}
	if seen[galaxies.EventGalaxyCreated] != 1 || seen[galaxies.EventGalaxyUpdated] < 2 {
		t.Fatalf("unexpected published events: %+v", seen)
	}
}

func TestGalaxiesLobbyJoinMaxPlayersInviteRotateAndRules(t *testing.T) {
	h, bus, _ := setupGalaxiesTestHandler(t)

	var mu sync.Mutex
	seen := map[string]int{}
	bus.Subscribe("**", func(_ context.Context, evt eventbus.Event) {
		mu.Lock()
		seen[evt.Type]++
		mu.Unlock()
	})

	host := contracts.Principal{UserID: uuid.NewString(), Email: "host@zook.test", PlatformRole: contracts.RoleUser}
	p2 := contracts.Principal{UserID: uuid.NewString(), Email: "p2@zook.test", PlatformRole: contracts.RoleUser}
	p3 := contracts.Principal{UserID: uuid.NewString(), Email: "p3@zook.test", PlatformRole: contracts.RoleUser}

	// Create lobby with maxPlayers = 2 (host occupies slot 1).
	rec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies", map[string]any{
		"name":       "Two-Player Duel",
		"seed":       9001,
		"mode":       "compact",
		"maxPlayers": 2,
		"visibility": "lobby",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create lobby = %d: %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Galaxy galaxies.Galaxy `json:"galaxy"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	galID := created.Galaxy.ID
	origCode := created.Galaxy.InviteCode

	// Player 2 joins successfully.
	j2 := doJSONReq(t, h, &p2, http.MethodPost, "/api/galaxies/join", map[string]any{
		"inviteCode": origCode,
		"role":       "player",
	})
	if j2.Code != http.StatusOK {
		t.Fatalf("p2 join = %d: %s", j2.Code, j2.Body.String())
	}

	// Player 2 re-joining is idempotent and does not fail on maxPlayers.
	j2Again := doJSONReq(t, h, &p2, http.MethodPost, "/api/galaxies/join", map[string]any{
		"inviteCode": origCode,
	})
	if j2Again.Code != http.StatusOK {
		t.Fatalf("p2 idempotent rejoin = %d: %s", j2Again.Code, j2Again.Body.String())
	}

	// Player 3 is rejected with 409 Conflict because maxPlayers == 2.
	j3 := doJSONReq(t, h, &p3, http.MethodPost, "/api/galaxies/join", map[string]any{
		"inviteCode": origCode,
	})
	if j3.Code != http.StatusConflict {
		t.Fatalf("p3 join full lobby = %d, want 409: %s", j3.Code, j3.Body.String())
	}

	// Regular player cannot rotate invite code or patch rules.
	if rec := doJSONReq(t, h, &p2, http.MethodPost, "/api/galaxies/"+galID+"/invite/rotate", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("p2 rotate invite = %d, want 403", rec.Code)
	}
	if rec := doJSONReq(t, h, &p2, http.MethodPatch, "/api/galaxies/"+galID+"/rules", map[string]any{
		"ruleset": map[string]any{"pvp": true},
	}); rec.Code != http.StatusForbidden {
		t.Fatalf("p2 patch rules = %d, want 403", rec.Code)
	}

	// Host patches ruleset and increases maxPlayers to 3.
	rulesRec := doJSONReq(t, h, &host, http.MethodPatch, "/api/galaxies/"+galID+"/rules", map[string]any{
		"ruleset":    map[string]any{"pvp": false, "claimCooldownSec": 30},
		"maxPlayers": 3,
	})
	if rulesRec.Code != http.StatusOK {
		t.Fatalf("host patch rules = %d: %s", rulesRec.Code, rulesRec.Body.String())
	}

	// Host rotates invite code; old code stops working, new code lets p3 join.
	rotRec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/"+galID+"/invite/rotate", nil)
	if rotRec.Code != http.StatusOK {
		t.Fatalf("host rotate invite = %d: %s", rotRec.Code, rotRec.Body.String())
	}
	var rotResp struct {
		InviteCode string `json:"inviteCode"`
	}
	_ = json.Unmarshal(rotRec.Body.Bytes(), &rotResp)
	if rotResp.InviteCode == "" || rotResp.InviteCode == origCode {
		t.Fatalf("expected rotated invite code different from %q, got %q", origCode, rotResp.InviteCode)
	}

	if oldJoin := doJSONReq(t, h, &p3, http.MethodPost, "/api/galaxies/join", map[string]any{"inviteCode": origCode}); oldJoin.Code != http.StatusNotFound {
		t.Fatalf("old invite code join = %d, want 404", oldJoin.Code)
	}
	if newJoin := doJSONReq(t, h, &p3, http.MethodPost, "/api/galaxies/join", map[string]any{"inviteCode": strings.ToLower(rotResp.InviteCode), "role": "spectator"}); newJoin.Code != http.StatusOK {
		t.Fatalf("new lowercased invite code join = %d: %s", newJoin.Code, newJoin.Body.String())
	}

	// List members should return 3 members.
	memRec := doJSONReq(t, h, &p2, http.MethodGet, "/api/galaxies/"+galID+"/members", nil)
	if memRec.Code != http.StatusOK {
		t.Fatalf("GET members = %d: %s", memRec.Code, memRec.Body.String())
	}
	var memResp struct {
		Members []galaxies.GalaxyMember `json:"members"`
	}
	_ = json.Unmarshal(memRec.Body.Bytes(), &memResp)
	if len(memResp.Members) != 3 {
		t.Fatalf("member count = %d, want 3", len(memResp.Members))
	}

	mu.Lock()
	defer mu.Unlock()
	if seen[galaxies.EventLobbyMemberJoined] != 2 {
		t.Fatalf("lobby.member_joined count = %d, want 2", seen[galaxies.EventLobbyMemberJoined])
	}
	if seen[galaxies.EventLobbyRulesUpdated] != 1 {
		t.Fatalf("lobby.rules_updated count = %d, want 1", seen[galaxies.EventLobbyRulesUpdated])
	}
}

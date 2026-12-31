package empires

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

func setupTestServer(t *testing.T) (*core.ModuleRegistry, *eventbus.Bus, http.Handler) {
	t.Helper()
	bus := eventbus.New()
	reg := core.NewModuleRegistry()
	mod := NewMemoryModule()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register module: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg, bus, reg.KillSwitchMiddleware(rootMux)
}

func doJSONReq(handler http.Handler, p contracts.Principal, method, path string, body any) *httptest.ResponseRecorder {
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

func TestConcurrentSystemClaimRace_ExactlyOneWinnerNineConflicts(t *testing.T) {
	_, bus, handler := setupTestServer(t)

	var claimedEvents int
	var evMu sync.Mutex
	bus.Subscribe(EventSystemClaimed, func(_ context.Context, _ eventbus.Event) {
		evMu.Lock()
		claimedEvents++
		evMu.Unlock()
	})

	const galaxyID = "seed_4289_50x50"
	const targetSystem = "sys-alpha-centauri"
	const contenders = 10

	type contender struct {
		principal contracts.Principal
		empireID  string
		name      string
	}
	players := make([]contender, contenders)
	for i := 0; i < contenders; i++ {
		p := contracts.Principal{
			UserID:       uuid.NewString(),
			Email:        fmt.Sprintf("player%d@zook.astro", i),
			PlatformRole: contracts.RoleUser,
		}
		name := fmt.Sprintf("Dominion %d", i)
		rec := doJSONReq(handler, p, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{
			"name":           name,
			"colorHex":       "#10b981",
			"governmentType": "autocracy",
		})
		if rec.Code != http.StatusCreated {
			t.Fatalf("create empire %d: status=%d body=%s", i, rec.Code, rec.Body.String())
		}
		var resp struct {
			Empire Empire `json:"empire"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode create empire: %v", err)
		}
		players[i] = contender{principal: p, empireID: resp.Empire.ID, name: name}
	}

	// Fire 10 simultaneous HTTP claims on the exact same (galaxy_id, system_id).
	start := make(chan struct{})
	var wg sync.WaitGroup
	results := make([]*httptest.ResponseRecorder, contenders)

	for i := 0; i < contenders; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			url := fmt.Sprintf("/api/galaxies/%s/empires/%s/systems/%s/claim", galaxyID, players[idx].empireID, targetSystem)
			results[idx] = doJSONReq(handler, players[idx].principal, http.MethodPost, url, map[string]any{
				"sectorCoord": "0412",
			})
		}(i)
	}
	close(start)
	wg.Wait()

	winners := 0
	conflicts := 0
	winnerEmpireID := ""

	for i, rec := range results {
		switch rec.Code {
		case http.StatusCreated, http.StatusOK:
			winners++
			var body struct {
				Claim SystemClaim `json:"claim"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("decode winner %d: %v", i, err)
			}
			winnerEmpireID = body.Claim.EmpireID
		case http.StatusConflict:
			conflicts++
			var body struct {
				Error        map[string]any     `json:"error"`
				CurrentOwner ClaimConflictError `json:"currentOwner"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("decode conflict %d: %v", i, err)
			}
			if body.CurrentOwner.CurrentEmpireID == "" {
				t.Errorf("conflict %d missing currentOwner.currentEmpireId: %s", i, rec.Body.String())
			}
			if body.CurrentOwner.ResourceID != targetSystem {
				t.Errorf("conflict %d resourceId = %q, want %q", i, body.CurrentOwner.ResourceID, targetSystem)
			}
		default:
			t.Errorf("unexpected status for contender %d: %d body=%s", i, rec.Code, rec.Body.String())
		}
	}

	if winners != 1 {
		t.Fatalf("expected exactly 1 winner, got %d", winners)
	}
	if conflicts != contenders-1 {
		t.Fatalf("expected exactly %d 409 Conflicts, got %d", contenders-1, conflicts)
	}
	if winnerEmpireID == "" {
		t.Fatalf("winner empire ID was empty")
	}

	evMu.Lock()
	gotEvents := claimedEvents
	evMu.Unlock()
	if gotEvents != 1 {
		t.Fatalf("expected exactly 1 %s event, got %d", EventSystemClaimed, gotEvents)
	}
}

func TestConcurrentPlanetClaimRaceAndDesignationOptimisticVersion(t *testing.T) {
	_, _, handler := setupTestServer(t)

	const galaxyID = "seed_9001_40x40"
	const planetKey = "sys-vega_z0_p3"
	const contenders = 10

	principals := make([]contracts.Principal, contenders)
	empireIDs := make([]string, contenders)

	for i := 0; i < contenders; i++ {
		p := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}
		rec := doJSONReq(handler, p, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{
			"name": fmt.Sprintf("Vega League %d", i),
		})
		if rec.Code != http.StatusCreated {
			t.Fatalf("create empire: %d %s", rec.Code, rec.Body.String())
		}
		var resp struct {
			Empire Empire `json:"empire"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		principals[i] = p
		empireIDs[i] = resp.Empire.ID
	}

	start := make(chan struct{})
	var wg sync.WaitGroup
	codes := make([]int, contenders)
	winnerIdx := -1
	var winMu sync.Mutex

	for i := 0; i < contenders; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			url := fmt.Sprintf("/api/galaxies/%s/empires/%s/planets/%s/claim", galaxyID, empireIDs[idx], planetKey)
			rec := doJSONReq(handler, principals[idx], http.MethodPost, url, map[string]any{
				"designation": "Research",
			})
			codes[idx] = rec.Code
			if rec.Code == http.StatusCreated {
				winMu.Lock()
				winnerIdx = idx
				winMu.Unlock()
			}
		}(i)
	}
	close(start)
	wg.Wait()

	wins, clashes := 0, 0
	for _, c := range codes {
		if c == http.StatusCreated {
			wins++
		} else if c == http.StatusConflict {
			clashes++
		}
	}
	if wins != 1 || clashes != contenders-1 {
		t.Fatalf("planet race: wins=%d conflicts=%d, want 1 and %d", wins, clashes, contenders-1)
	}

	// Winner updates designation from Research -> Ecumenopolis with optimistic version 1 -> 2.
	desURL := fmt.Sprintf("/api/galaxies/%s/empires/%s/planets/%s/designation", galaxyID, empireIDs[winnerIdx], planetKey)
	rec := doJSONReq(handler, principals[winnerIdx], http.MethodPatch, desURL, map[string]any{
		"designation": "Ecumenopolis",
		"version":     1,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update designation failed: %d %s", rec.Code, rec.Body.String())
	}

	// Stale version 1 must now fail with 409 version_conflict.
	stale := doJSONReq(handler, principals[winnerIdx], http.MethodPatch, desURL, map[string]any{
		"designation": "Fortress",
		"version":     1,
	})
	if stale.Code != http.StatusConflict {
		t.Fatalf("expected 409 on stale designation version, got %d %s", stale.Code, stale.Body.String())
	}
}

func TestAlliancesDiplomacyExportImportAndEvents(t *testing.T) {
	_, bus, handler := setupTestServer(t)

	seenEvents := map[string]int{}
	var evMu sync.Mutex
	bus.Subscribe("empire.*", func(_ context.Context, evt eventbus.Event) {
		evMu.Lock()
		seenEvents[evt.Type]++
		evMu.Unlock()
	})

	const galaxyID = "seed_777_30x30"
	p1 := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}
	p2 := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}

	// Create 2 empires
	r1 := doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{
		"name": "Sol Republic", "colorHex": "#10b981", "governmentType": "democracy",
	})
	r2 := doJSONReq(handler, p2, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{
		"name": "Keldari Synod", "colorHex": "#8b5cf6", "governmentType": "theocracy",
	})
	var e1Resp, e2Resp struct {
		Empire Empire `json:"empire"`
	}
	_ = json.Unmarshal(r1.Body.Bytes(), &e1Resp)
	_ = json.Unmarshal(r2.Body.Bytes(), &e2Resp)
	e1, e2 := e1Resp.Empire, e2Resp.Empire

	// Update empire 1
	upd := doJSONReq(handler, p1, http.MethodPatch, "/api/empires/"+e1.ID, map[string]any{
		"name": "United Sol Republic", "version": 1,
	})
	if upd.Code != http.StatusOK {
		t.Fatalf("update empire failed: %d %s", upd.Code, upd.Body.String())
	}

	// Claim + unclaim system & planet to exercise all event topics
	if rec := doJSONReq(handler, p1, http.MethodPost, "/api/empires/"+e1.ID+"/systems/claim", map[string]any{"systemId": "sys-sol"}); rec.Code != http.StatusCreated {
		t.Fatalf("claim sys: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSONReq(handler, p1, http.MethodPost, "/api/empires/"+e1.ID+"/planets/claim", map[string]any{"planetKey": "sys-sol_z0_p3", "designation": "Capital"}); rec.Code != http.StatusCreated {
		t.Fatalf("claim planet: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSONReq(handler, p1, http.MethodPatch, "/api/empires/"+e1.ID+"/planets/sys-sol_z0_p3/designation", map[string]any{"designation": "Fortress"}); rec.Code != http.StatusOK {
		t.Fatalf("designate planet: %d %s", rec.Code, rec.Body.String())
	}

	// Export backup JSON (matching empireExporter.ts) and import into a new user
	expRec := doJSONReq(handler, p1, http.MethodGet, "/api/empires/export?galaxyId="+galaxyID, nil)
	if expRec.Code != http.StatusOK {
		t.Fatalf("export failed: %d %s", expRec.Code, expRec.Body.String())
	}
	var backup ExportBackup
	if err := json.Unmarshal(expRec.Body.Bytes(), &backup); err != nil {
		t.Fatalf("decode export: %v", err)
	}
	if backup.Version != 1 || len(backup.Sectors[galaxyID]) == 0 {
		t.Fatalf("unexpected export backup: %+v", backup)
	}

	// Import into a fresh galaxy key
	backup.Sectors["seed_imported_10x10"] = backup.Sectors[galaxyID]
	delete(backup.Sectors, galaxyID)
	impRec := doJSONReq(handler, p1, http.MethodPost, "/api/empires/import", backup)
	if impRec.Code != http.StatusCreated {
		t.Fatalf("import failed: %d %s", impRec.Code, impRec.Body.String())
	}

	// Unclaim planet + system
	if rec := doJSONReq(handler, p1, http.MethodDelete, "/api/empires/"+e1.ID+"/planets/sys-sol_z0_p3", nil); rec.Code != http.StatusOK {
		t.Fatalf("unclaim planet: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSONReq(handler, p1, http.MethodDelete, "/api/empires/"+e1.ID+"/systems/sys-sol", nil); rec.Code != http.StatusOK {
		t.Fatalf("unclaim sys: %d %s", rec.Code, rec.Body.String())
	}

	// Alliance creation + HMAC invite + join + promote to officer + leadership transfer
	alRec := doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/alliances", map[string]any{
		"tag": "SOLA", "name": "Solar Accord", "leaderEmpireId": e1.ID, "bannerColor": "#06b6d4",
	})
	if alRec.Code != http.StatusCreated {
		t.Fatalf("create alliance: %d %s", alRec.Code, alRec.Body.String())
	}
	var alResp struct {
		Alliance Alliance `json:"alliance"`
	}
	_ = json.Unmarshal(alRec.Body.Bytes(), &alResp)
	allianceID := alResp.Alliance.ID

	invRec := doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/alliances/"+allianceID+"/invite", map[string]any{
		"actorEmpireId": e1.ID, "assignedRank": "member", "ttlHours": 24,
	})
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite: %d %s", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		InviteToken string `json:"inviteToken"`
	}
	_ = json.Unmarshal(invRec.Body.Bytes(), &invResp)

	joinRec := doJSONReq(handler, p2, http.MethodPost, "/api/galaxies/"+galaxyID+"/alliances/join", map[string]any{
		"empireId": e2.ID, "inviteToken": invResp.InviteToken,
	})
	if joinRec.Code != http.StatusOK {
		t.Fatalf("join alliance: %d %s", joinRec.Code, joinRec.Body.String())
	}

	// Promote e2 to officer
	promoRec := doJSONReq(handler, p1, http.MethodPatch, "/api/galaxies/"+galaxyID+"/alliances/"+allianceID+"/members/"+e2.ID+"/rank", map[string]any{
		"actorEmpireId": e1.ID, "rank": "officer",
	})
	if promoRec.Code != http.StatusOK {
		t.Fatalf("promote officer: %d %s", promoRec.Code, promoRec.Body.String())
	}

	// Bilateral diplomacy: propose defensive_pact -> pending -> accept by e2 -> active
	propRec := doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/propose", map[string]any{
		"fromEmpireId": e1.ID, "toEmpireId": e2.ID, "status": "defensive_pact",
	})
	if propRec.Code != http.StatusOK {
		t.Fatalf("propose diplomacy: %d %s", propRec.Code, propRec.Body.String())
	}
	var propResp struct {
		Treaty DiplomacyTreaty `json:"treaty"`
	}
	_ = json.Unmarshal(propRec.Body.Bytes(), &propResp)
	if propResp.Treaty.ProposalStatus != ProposalPending || propResp.Treaty.ProposedStatus != DiplomacyDefensivePact {
		t.Fatalf("expected pending defensive_pact, got %+v", propResp.Treaty)
	}

	accRec := doJSONReq(handler, p2, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/respond", map[string]any{
		"responderEmpireId": e2.ID, "otherEmpireId": e1.ID, "accept": true,
	})
	if accRec.Code != http.StatusOK {
		t.Fatalf("accept diplomacy: %d %s", accRec.Code, accRec.Body.String())
	}
	var accResp struct {
		Treaty DiplomacyTreaty `json:"treaty"`
	}
	_ = json.Unmarshal(accRec.Body.Bytes(), &accResp)
	if accResp.Treaty.Status != DiplomacyDefensivePact || accResp.Treaty.ProposalStatus != ProposalActive {
		t.Fatalf("expected active defensive_pact, got %+v", accResp.Treaty)
	}

	// Delete empire 2
	if delRec := doJSONReq(handler, p2, http.MethodDelete, "/api/empires/"+e2.ID, nil); delRec.Code != http.StatusOK {
		t.Fatalf("delete empire: %d %s", delRec.Code, delRec.Body.String())
	}

	requiredEvents := []string{
		EventEmpireCreated,
		EventEmpireUpdated,
		EventEmpireDeleted,
		EventSystemClaimed,
		EventSystemUnclaimed,
		EventPlanetClaimed,
		EventPlanetUnclaimed,
		EventPlanetDesignated,
		EventAllianceUpdated,
		EventDiplomacyUpdated,
	}
	evMu.Lock()
	defer evMu.Unlock()
	for _, topic := range requiredEvents {
		if seenEvents[topic] == 0 {
			t.Errorf("expected at least 1 event for topic %q, got 0", topic)
		}
	}
}

func TestNormalizeDesignationIncludesStations(t *testing.T) {
	cases := map[string]string{
		"tourism":         "Tourism Station",
		"Tourism Station": "Tourism Station",
		"trade":           "Trade Station",
		"Trade Station":   "Trade Station",
		"energy":          "Energy Station",
		"Energy Station":  "Energy Station",
	}
	for in, want := range cases {
		got, ok := NormalizeDesignation(in)
		if !ok || got != want {
			t.Fatalf("NormalizeDesignation(%q) = (%q, %v), want (%q, true)", in, got, ok, want)
		}
	}
}

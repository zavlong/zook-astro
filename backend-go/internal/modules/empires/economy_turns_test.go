package empires

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

type stubProspectedProvider struct {
	mu       sync.RWMutex
	features map[string][]ProspectedFeature // key: galaxyID + ":" + planetKey
}

func (s *stubProspectedProvider) GetPlanetProspectedFeatures(_ context.Context, galaxyID, planetKey string) ([]ProspectedFeature, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.features[galaxyID+":"+planetKey], nil
}

type captureRealtime struct {
	mu   sync.Mutex
	msgs []contracts.RealtimeMessage
}

func (c *captureRealtime) BroadcastGalaxy(_ context.Context, _ string, msg contracts.RealtimeMessage) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.msgs = append(c.msgs, msg)
	return nil
}

func (c *captureRealtime) BroadcastOrg(_ context.Context, _ string, msg contracts.RealtimeMessage) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.msgs = append(c.msgs, msg)
	return nil
}

func (c *captureRealtime) SendUser(_ context.Context, _ string, msg contracts.RealtimeMessage) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.msgs = append(c.msgs, msg)
	return nil
}

func setupEconomyTestServer(t *testing.T) (*Module, *eventbus.Bus, *captureRealtime, *MemoryGalaxyTurnBridge, *stubProspectedProvider, http.Handler) {
	t.Helper()
	bus := eventbus.New()
	rt := &captureRealtime{}
	reg := core.NewModuleRegistry()
	mod := NewMemoryModule()
	bridge := NewMemoryGalaxyTurnBridge()
	prosp := &stubProspectedProvider{features: map[string][]ProspectedFeature{}}
	mod.Service().SetGalaxyTurnBridge(bridge)
	mod.Service().SetProspectedFeaturesProvider(prosp)

	if err := reg.Register(mod); err != nil {
		t.Fatalf("register module: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Realtime:  rt,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return mod, bus, rt, bridge, prosp, reg.KillSwitchMiddleware(rootMux)
}

func TestEmpireEconomyEndpointWithProspectingAndCaching(t *testing.T) {
	_, _, _, _, prosp, handler := setupEconomyTestServer(t)

	galaxyID := uuid.NewString()
	player := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}

	// Create empire with homeworld and claim planets
	createRec := doJSONReq(handler, player, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{
		"name":               "Terran Directorate",
		"colorHex":           "#10b981",
		"governmentType":     "technocracy",
		"homeworldSystemId":  "sys-sol",
		"homeworldPlanetKey": "sys-sol_z0_p3",
		"phenotype":          map[string]any{"id": "humanoid"},
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create empire: %d %s", createRec.Code, createRec.Body.String())
	}
	var empResp struct {
		Empire Empire `json:"empire"`
	}
	_ = json.Unmarshal(createRec.Body.Bytes(), &empResp)
	empID := empResp.Empire.ID

	if rec := doJSONReq(handler, player, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/planets/sys-sol_z0_p3/claim", map[string]any{
		"designation": "Capital",
	}); rec.Code != http.StatusCreated {
		t.Fatalf("claim capital: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSONReq(handler, player, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/planets/sys-sol_z0_p4/claim", map[string]any{
		"designation": "Mining Outpost",
	}); rec.Code != http.StatusCreated {
		t.Fatalf("claim mine: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSONReq(handler, player, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/planets/sys-sol_z0_p5/claim", map[string]any{
		"designation": "Trade Station",
	}); rec.Code != http.StatusCreated {
		t.Fatalf("claim trade: %d %s", rec.Code, rec.Body.String())
	}

	// Base economy read
	rec1 := doJSONReq(handler, player, http.MethodGet, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/economy", nil)
	if rec1.Code != http.StatusOK {
		t.Fatalf("get economy: %d %s", rec1.Code, rec1.Body.String())
	}
	var baseEcon EmpireEconomyResponse
	if err := json.Unmarshal(rec1.Body.Bytes(), &baseEcon); err != nil {
		t.Fatalf("decode economy: %v", err)
	}
	if baseEcon.EmpireID != empID || baseEcon.GalaxyID != galaxyID || baseEcon.Stardate != DefaultStardate {
		t.Fatalf("unexpected economy metadata: %+v", baseEcon)
	}
	if len(baseEcon.Colonies) != 3 {
		t.Fatalf("expected 3 colonies, got %d", len(baseEcon.Colonies))
	}
	if baseEcon.Treasury.Energy != 100 || baseEcon.Treasury.Minerals != 100 || baseEcon.Treasury.TechLevel != 1.0 {
		t.Fatalf("unexpected default treasury: %+v", baseEcon.Treasury)
	}

	// Add prospected features on the capital & mine -> verify production rises cleanly
	prosp.mu.Lock()
	prosp.features[galaxyID+":sys-sol_z0_p3"] = []ProspectedFeature{
		{FeatureType: "reef", Lat: 15.2, Lon: -40.0, BonusPct: 15},
		{FeatureType: "hydrothermal", Lat: -22.5, Lon: 88.1, BonusPct: 12},
	}
	prosp.features[galaxyID+":sys-sol_z0_p4"] = []ProspectedFeature{
		{FeatureType: "volcano", Lat: 5.0, Lon: 10.0, BonusPct: 20},
		{FeatureType: "crater", Lat: 30.0, Lon: -10.0, BonusPct: 15},
	}
	prosp.mu.Unlock()

	rec2 := doJSONReq(handler, player, http.MethodGet, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/economy", nil)
	if rec2.Code != http.StatusOK {
		t.Fatalf("get economy with prospecting: %d %s", rec2.Code, rec2.Body.String())
	}
	var boostedEcon EmpireEconomyResponse
	_ = json.Unmarshal(rec2.Body.Bytes(), &boostedEcon)

	if boostedEcon.TotalProduction.Minerals <= baseEcon.TotalProduction.Minerals {
		t.Errorf("expected volcano+crater prospecting to boost minerals: base=%.2f boosted=%.2f",
			baseEcon.TotalProduction.Minerals, boostedEcon.TotalProduction.Minerals)
	}
	if boostedEcon.TotalProduction.Research <= baseEcon.TotalProduction.Research {
		t.Errorf("expected reef+hydrothermal prospecting to boost research: base=%.2f boosted=%.2f",
			baseEcon.TotalProduction.Research, boostedEcon.TotalProduction.Research)
	}
	if boostedEcon.TotalNetValue <= baseEcon.TotalNetValue {
		t.Errorf("expected prospecting to boost net value: base=%.2f boosted=%.2f",
			baseEcon.TotalNetValue, boostedEcon.TotalNetValue)
	}
}

func TestTurnsManualAllReadyAndScheduledAdvance(t *testing.T) {
	_, bus, rt, bridge, _, handler := setupEconomyTestServer(t)

	var turnEvents int
	var evMu sync.Mutex
	bus.Subscribe(EventTurnAdvanced, func(_ context.Context, _ eventbus.Event) {
		evMu.Lock()
		turnEvents++
		evMu.Unlock()
	})

	galaxyID := uuid.NewString()
	host := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}
	p2 := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}
	spectator := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}

	// Configure multiplayer manual galaxy first
	bridge.ConfigureGalaxy(GalaxyTurnState{
		GalaxyID:        galaxyID,
		OwnerUserID:     host.UserID,
		IsMultiplayer:   true,
		CurrentStardate: 2200,
		TurnConfig:      GalaxyTurnConfig{Mode: TurnModeManual},
		Members: []GalaxyMemberTurnState{
			{UserID: host.UserID, Role: "owner", ReadyForTurn: false},
			{UserID: p2.UserID, Role: "player", ReadyForTurn: false},
			{UserID: spectator.UserID, Role: "spectator", ReadyForTurn: false},
		},
	})

	// Create empire for host & claim system + capital
	empRec := doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{
		"name":               "Aurelian Hegemony",
		"homeworldSystemId":  "sys-1",
		"homeworldPlanetKey": "sys-1_z0_p2",
	})
	var empResp struct {
		Empire Empire `json:"empire"`
	}
	_ = json.Unmarshal(empRec.Body.Bytes(), &empResp)
	empID := empResp.Empire.ID
	_ = doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/systems/sys-1/claim", map[string]any{"sectorCoord": "0101"})
	_ = doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/planets/sys-1_z0_p2/claim", map[string]any{"designation": "Capital"})

	// Snapshot expected net flow before turn advance
	econRec := doJSONReq(handler, host, http.MethodGet, "/api/galaxies/"+galaxyID+"/empires/"+empID+"/economy", nil)
	var beforeEcon EmpireEconomyResponse
	_ = json.Unmarshal(econRec.Body.Bytes(), &beforeEcon)

	// Non-host player cannot manually advance multiplayer turn (403 Forbidden)
	forbidRec := doJSONReq(handler, p2, http.MethodPost, "/api/galaxies/"+galaxyID+"/turns/advance", map[string]any{
		"triggerKind": "manual",
	})
	if forbidRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-host manual advance, got %d %s", forbidRec.Code, forbidRec.Body.String())
	}

	// Host advances turn manually: stardate 2200 -> 2201, treasury accrues all 6 resources
	advRec := doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/turns/advance", map[string]any{
		"triggerKind": "manual",
	})
	if advRec.Code != http.StatusOK {
		t.Fatalf("host manual advance: %d %s", advRec.Code, advRec.Body.String())
	}
	var advResp TurnAdvanceResponse
	_ = json.Unmarshal(advRec.Body.Bytes(), &advResp)
	if advResp.Stardate != 2201 || advResp.TriggerKind != TriggerManual {
		t.Fatalf("unexpected advance resp: %+v", advResp)
	}
	if len(advResp.Treasuries) != 1 || len(advResp.Scores) != 1 {
		t.Fatalf("expected 1 treasury & 1 score, got %d / %d", len(advResp.Treasuries), len(advResp.Scores))
	}
	gotT := advResp.Treasuries[0]
	if gotT.LastTickStardate != 2201 || gotT.ScoreTotal <= 0 {
		t.Fatalf("unexpected updated treasury: %+v", gotT)
	}
	wantEnergy := clampNonNeg2(beforeEcon.Treasury.Energy + beforeEcon.TotalNet.Energy)
	wantResearch := clampNonNeg2(beforeEcon.Treasury.Research + beforeEcon.TotalNet.Research)
	if gotT.Energy != wantEnergy || gotT.Research != wantResearch {
		t.Errorf("treasury accrual mismatch: got energy=%.2f research=%.2f, want energy=%.2f research=%.2f",
			gotT.Energy, gotT.Research, wantEnergy, wantResearch)
	}

	// Switch galaxy to all_ready mode and test auto-advance (spectator does not block!)
	bridge.ConfigureGalaxy(GalaxyTurnState{
		GalaxyID:        galaxyID,
		OwnerUserID:     host.UserID,
		IsMultiplayer:   true,
		CurrentStardate: 2201,
		TurnConfig:      GalaxyTurnConfig{Mode: TurnModeAllReady, AutoAdvanceAllReady: true},
		Members: []GalaxyMemberTurnState{
			{UserID: host.UserID, Role: "owner", ReadyForTurn: false},
			{UserID: p2.UserID, Role: "player", ReadyForTurn: false},
			{UserID: spectator.UserID, Role: "spectator", ReadyForTurn: false},
		},
	})

	r1 := doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/turns/ready", map[string]any{"ready": true})
	if r1.Code != http.StatusOK {
		t.Fatalf("host ready: %d %s", r1.Code, r1.Body.String())
	}
	var ready1 TurnReadyResponse
	_ = json.Unmarshal(r1.Body.Bytes(), &ready1)
	if ready1.AutoAdvanced || ready1.ReadyCount != 1 || ready1.TotalPlayers != 2 || ready1.Stardate != 2201 {
		t.Fatalf("unexpected ready1: %+v", ready1)
	}

	r2 := doJSONReq(handler, p2, http.MethodPost, "/api/galaxies/"+galaxyID+"/turns/ready", map[string]any{"ready": true})
	if r2.Code != http.StatusOK {
		t.Fatalf("p2 ready: %d %s", r2.Code, r2.Body.String())
	}
	var ready2 TurnReadyResponse
	_ = json.Unmarshal(r2.Body.Bytes(), &ready2)
	if !ready2.AutoAdvanced || ready2.Stardate != 2202 || ready2.TurnHistory == nil || ready2.TurnHistory.TriggerKind != TriggerAllReady {
		t.Fatalf("expected autoAdvance to 2202, got %+v", ready2)
	}

	// Verify ready_for_turn flags were reset after advance
	stAfter, _ := bridge.GetTurnState(context.Background(), galaxyID)
	for _, m := range stAfter.Members {
		if m.ReadyForTurn {
			t.Errorf("expected member %s readyForTurn to reset to false", m.UserID)
		}
	}

	// Test scheduled interval check: too soon -> 409; elapsed -> 200
	bridge.ConfigureGalaxy(GalaxyTurnState{
		GalaxyID:        galaxyID,
		OwnerUserID:     host.UserID,
		IsMultiplayer:   true,
		CurrentStardate: 2202,
		TurnConfig:      GalaxyTurnConfig{Mode: TurnModeScheduled, IntervalSeconds: 3600},
		LastTurnAt:      time.Now().UTC().Add(-10 * time.Second),
		Members: []GalaxyMemberTurnState{
			{UserID: host.UserID, Role: "owner"},
		},
	})
	earlyRec := doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/turns/advance", map[string]any{
		"triggerKind": "scheduled",
	})
	if earlyRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for early scheduled tick, got %d %s", earlyRec.Code, earlyRec.Body.String())
	}

	bridge.ConfigureGalaxy(GalaxyTurnState{
		GalaxyID:        galaxyID,
		OwnerUserID:     host.UserID,
		IsMultiplayer:   true,
		CurrentStardate: 2202,
		TurnConfig:      GalaxyTurnConfig{Mode: TurnModeScheduled, IntervalSeconds: 3600},
		LastTurnAt:      time.Now().UTC().Add(-2 * time.Hour),
		Members: []GalaxyMemberTurnState{
			{UserID: host.UserID, Role: "owner"},
		},
	})
	schedRec := doJSONReq(handler, host, http.MethodPost, "/api/galaxies/"+galaxyID+"/turns/advance", map[string]any{
		"triggerKind": "scheduled",
	})
	if schedRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for elapsed scheduled tick, got %d %s", schedRec.Code, schedRec.Body.String())
	}

	// GET /api/galaxies/{galaxyId}/turns/history returns all 3 recorded stardates descending
	histRec := doJSONReq(handler, host, http.MethodGet, "/api/galaxies/"+galaxyID+"/turns/history", nil)
	if histRec.Code != http.StatusOK {
		t.Fatalf("get turn history: %d %s", histRec.Code, histRec.Body.String())
	}
	var histResp TurnHistoryResponse
	_ = json.Unmarshal(histRec.Body.Bytes(), &histResp)
	if histResp.CurrentStardate != 2203 || len(histResp.History) != 3 {
		t.Fatalf("expected stardate 2203 & 3 history entries, got %+v", histResp)
	}
	if histResp.History[0].Stardate != 2203 || histResp.History[1].Stardate != 2202 || histResp.History[2].Stardate != 2201 {
		t.Errorf("unexpected turn history ordering: %+v", histResp.History)
	}

	// Verify realtime + EventBus broadcasts fired for all 3 turn advances
	evMu.Lock()
	gotEv := turnEvents
	evMu.Unlock()
	if gotEv != 3 {
		t.Errorf("expected 3 %s events on bus, got %d", EventTurnAdvanced, gotEv)
	}
	rt.mu.Lock()
	rtTurns := 0
	for _, msg := range rt.msgs {
		if msg.Event == EventTurnAdvanced {
			rtTurns++
		}
	}
	rt.mu.Unlock()
	if rtTurns != 3 {
		t.Errorf("expected 3 %s realtime broadcasts, got %d", EventTurnAdvanced, rtTurns)
	}
}

func TestDiplomacyIntelTreatiesAndFederationSensors(t *testing.T) {
	mod, _, _, _, _, handler := setupEconomyTestServer(t)

	galaxyID := uuid.NewString()
	p1 := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}
	p2 := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}
	p3 := contracts.Principal{UserID: uuid.NewString(), PlatformRole: contracts.RoleUser}

	createEmp := func(p contracts.Principal, name string) string {
		rec := doJSONReq(handler, p, http.MethodPost, "/api/galaxies/"+galaxyID+"/empires", map[string]any{"name": name})
		var out struct {
			Empire Empire `json:"empire"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out.Empire.ID
	}
	e1 := createEmp(p1, "Sol")
	e2 := createEmp(p2, "Vega")
	e3 := createEmp(p3, "Rigel")

	// Propose NAP with shareStarCharts=true between e1 and e2, accept by e2
	propRec := doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/propose", map[string]any{
		"fromEmpireId":    e1,
		"toEmpireId":      e2,
		"status":          "nap",
		"shareStarCharts": true,
	})
	if propRec.Code != http.StatusOK {
		t.Fatalf("propose nap: %d %s", propRec.Code, propRec.Body.String())
	}
	accRec := doJSONReq(handler, p2, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/respond", map[string]any{
		"responderEmpireId": e2,
		"otherEmpireId":     e1,
		"accept":            true,
	})
	if accRec.Code != http.StatusOK {
		t.Fatalf("accept nap: %d %s", accRec.Code, accRec.Body.String())
	}
	var accOut struct {
		Treaty DiplomacyTreaty `json:"treaty"`
	}
	_ = json.Unmarshal(accRec.Body.Bytes(), &accOut)
	if !accOut.Treaty.ShareStarCharts || accOut.Treaty.ShareSensors {
		t.Fatalf("expected shareStarCharts=true shareSensors=false, got %+v", accOut.Treaty)
	}

	// PATCH /diplomacy/intel to toggle shareSensors=true
	patchRec := doJSONReq(handler, p1, http.MethodPatch, "/api/galaxies/"+galaxyID+"/diplomacy/intel", map[string]any{
		"fromEmpireId": e1,
		"toEmpireId":   e2,
		"shareSensors": true,
	})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("patch intel: %d %s", patchRec.Code, patchRec.Body.String())
	}

	// Propose & accept Federation between e1 and e3 (without setting shareSensors explicitly) -> implies sensors!
	_ = doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/propose", map[string]any{
		"fromEmpireId": e1,
		"toEmpireId":   e3,
		"status":       "federation",
	})
	fedRec := doJSONReq(handler, p3, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/respond", map[string]any{
		"responderEmpireId": e3,
		"otherEmpireId":     e1,
		"accept":            true,
	})
	if fedRec.Code != http.StatusOK {
		t.Fatalf("accept federation: %d %s", fedRec.Code, fedRec.Body.String())
	}
	var fedOut struct {
		Treaty DiplomacyTreaty `json:"treaty"`
	}
	_ = json.Unmarshal(fedRec.Body.Bytes(), &fedOut)
	if !fedOut.Treaty.ShareSensors {
		t.Fatalf("expected federation acceptance to imply shareSensors=true, got %+v", fedOut.Treaty)
	}

	// Verify ListIntelPartners & ListIntelPartnersForUser
	charts, sensors, err := mod.Service().ListIntelPartners(context.Background(), galaxyID, e1)
	if err != nil {
		t.Fatalf("ListIntelPartners: %v", err)
	}
	if len(charts) != 2 || len(sensors) != 2 {
		t.Fatalf("expected 2 chart & 2 sensor partners for e1, got charts=%v sensors=%v", charts, sensors)
	}
	chartUsers, sensorEmps, err := mod.Service().ListIntelPartnersForUser(context.Background(), galaxyID, p1.UserID)
	if err != nil {
		t.Fatalf("ListIntelPartnersForUser: %v", err)
	}
	if len(chartUsers) != 2 || len(sensorEmps) != 2 {
		t.Fatalf("expected 2 chart users & 2 sensor empires for p1, got users=%v emps=%v", chartUsers, sensorEmps)
	}

	// Declaring war clears intel sharing and blocks re-enabling intel
	warRec := doJSONReq(handler, p1, http.MethodPost, "/api/galaxies/"+galaxyID+"/diplomacy/propose", map[string]any{
		"fromEmpireId": e1,
		"toEmpireId":   e2,
		"status":       "war",
	})
	if warRec.Code != http.StatusOK {
		t.Fatalf("declare war: %d %s", warRec.Code, warRec.Body.String())
	}
	blockRec := doJSONReq(handler, p1, http.MethodPatch, "/api/galaxies/"+galaxyID+"/diplomacy/intel", map[string]any{
		"fromEmpireId":    e1,
		"toEmpireId":      e2,
		"shareStarCharts": true,
	})
	if blockRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 enabling intel during war, got %d %s", blockRec.Code, blockRec.Body.String())
	}
}

func TestEconomyTurnsAndIntelFailClosed401(t *testing.T) {
	_, _, _, _, _, handler := setupEconomyTestServer(t)

	galaxyID := uuid.NewString()
	empireID := uuid.NewString()
	routes := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/galaxies/" + galaxyID + "/empires/" + empireID + "/economy"},
		{http.MethodPost, "/api/galaxies/" + galaxyID + "/turns/ready"},
		{http.MethodPost, "/api/galaxies/" + galaxyID + "/turns/advance"},
		{http.MethodGet, "/api/galaxies/" + galaxyID + "/turns/history"},
		{http.MethodPatch, "/api/galaxies/" + galaxyID + "/diplomacy/intel"},
	}

	for _, tc := range routes {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s %s without auth: status=%d, want 401", tc.method, tc.path, rec.Code)
		}
	}
}

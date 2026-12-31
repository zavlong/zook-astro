package progression_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/modules/celldesigner"
	"github.com/zookastro/backend-go/internal/modules/empires"
	"github.com/zookastro/backend-go/internal/modules/progression"
	"github.com/zookastro/backend-go/internal/modules/realtime"
	"github.com/zookastro/backend-go/internal/modules/sectors"
	"github.com/zookastro/backend-go/internal/modules/stargen"
)

type stubIntelPartners struct {
	mu      sync.RWMutex
	charts  map[string][]string // galaxyID|userID -> partnerUserIDs
	sensors map[string][]string // galaxyID|userID -> partnerEmpireIDs
}

func newStubIntelPartners() *stubIntelPartners {
	return &stubIntelPartners{
		charts:  make(map[string][]string),
		sensors: make(map[string][]string),
	}
}

func (s *stubIntelPartners) SetCharts(galaxyID, userID string, partnerUserIDs ...string) {
	s.mu.Lock()
	s.charts[galaxyID+"|"+userID] = append([]string(nil), partnerUserIDs...)
	s.mu.Unlock()
}

func (s *stubIntelPartners) SetSensors(galaxyID, userID string, partnerEmpireIDs ...string) {
	s.mu.Lock()
	s.sensors[galaxyID+"|"+userID] = append([]string(nil), partnerEmpireIDs...)
	s.mu.Unlock()
}

func (s *stubIntelPartners) ListIntelPartners(_ context.Context, galaxyID, userID string) ([]string, []string, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	k := galaxyID + "|" + userID
	return append([]string(nil), s.charts[k]...), append([]string(nil), s.sensors[k]...), nil
}

func TestRankCurveProgression(t *testing.T) {
	cases := []struct {
		xp        int64
		wantRank  int
		wantTitle string
	}{
		{0, 1, "Cadet"},
		{149, 1, "Cadet"},
		{150, 2, "Scout"},
		{450, 3, "Surveyor"},
		{1000, 4, "Pathfinder"},
		{2000, 5, "Astrogator"},
		{3800, 6, "Xenobiologist"},
		{6500, 7, "Galactic Cartographer"},
		{10500, 8, "Grand Explorer"},
		{15500, 9, "Grand Explorer"},
	}
	for _, tc := range cases {
		rank, title, floor, next := progression.RankForXP(tc.xp)
		if rank != tc.wantRank || title != tc.wantTitle {
			t.Errorf("RankForXP(%d) = (%d, %q), want (%d, %q)", tc.xp, rank, title, tc.wantRank, tc.wantTitle)
		}
		if tc.xp < floor || next <= tc.xp {
			t.Errorf("RankForXP(%d) bounds invalid: floor=%d next=%d", tc.xp, floor, next)
		}
	}
}

func TestAtomicFirstDiscovererConcurrentRace(t *testing.T) {
	svc := progression.NewService(progression.NewMemoryStore())
	galaxyID := uuid.NewString()

	const racers = 24
	actors := make([]contracts.Principal, racers)
	for i := 0; i < racers; i++ {
		actors[i] = contracts.Principal{
			UserID:       uuid.NewString(),
			Email:        fmt.Sprintf("racer%d@secret.example", i),
			DisplayName:  fmt.Sprintf("Explorer-%02d", i),
			PlatformRole: contracts.RoleUser,
		}
	}

	results := make([]progression.ScanResult, racers)
	errs := make([]error, racers)
	start := make(chan struct{})
	var wg sync.WaitGroup

	for i := 0; i < racers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			results[idx], errs[idx] = svc.RecordScan(context.Background(), actors[idx], galaxyID, progression.ScanInput{
				ScopeType:   progression.ScopePlanet,
				ScopeKey:    "SYS-42:P3",
				SystemID:    "SYS-42",
				SectorCoord: "2525",
				Title:       "Kepler Prime",
				Subtitle:    "Temperate Ocean World",
				Rarity:      progression.RarityCommon,
				Summary: map[string]any{
					"solvent":     "water",
					"surfaceTemp": 289.4,
					"pressureAtm": 1.12,
				},
			})
		}(i)
	}

	close(start)
	wg.Wait()

	winners := 0
	winnerIdx := -1
	baseXP := progression.ComputeScanXP(progression.ScopePlanet, progression.RarityCommon, false)
	for i := 0; i < racers; i++ {
		if errs[i] != nil {
			t.Fatalf("racer %d failed: %v", i, errs[i])
		}
		res := results[i]
		if res.IsFirstDiscoverer {
			winners++
			winnerIdx = i
			if res.XPAwarded != baseXP*2 {
				t.Errorf("winner XP = %d, want 2x base (%d)", res.XPAwarded, baseXP*2)
			}
			if res.Profile.Stats.FirstDiscoveries != 1 {
				t.Errorf("winner FirstDiscoveries = %d, want 1", res.Profile.Stats.FirstDiscoveries)
			}
		} else {
			if res.XPAwarded != baseXP {
				t.Errorf("latecomer %d XP = %d, want 1x base (%d)", i, res.XPAwarded, baseXP)
			}
			if res.Profile.Stats.FirstDiscoveries != 0 {
				t.Errorf("latecomer %d FirstDiscoveries = %d, want 0", i, res.Profile.Stats.FirstDiscoveries)
			}
		}
		if res.CodexEntry == nil || res.CodexEntry.Summary["solvent"] != "water" {
			t.Errorf("racer %d missing preserved planet physics summary in codex entry", i)
		}
	}

	if winners != 1 {
		t.Fatalf("expected exactly 1 atomic first discoverer winner, got %d", winners)
	}

	// Verify leaderboard exposes displayName and NEVER leaks email addresses.
	lb, err := svc.GetLeaderboard(context.Background(), actors[0], 50)
	if err != nil {
		t.Fatalf("GetLeaderboard: %v", err)
	}
	if len(lb) != racers {
		t.Fatalf("leaderboard len = %d, want %d", len(lb), racers)
	}
	if lb[0].UserID != actors[winnerIdx].UserID {
		t.Errorf("leaderboard[0] = %s, want winner %s", lb[0].UserID, actors[winnerIdx].UserID)
	}
	rawLB, _ := json.Marshal(lb)
	if strings.Contains(string(rawLB), "@secret.example") || strings.Contains(strings.ToLower(string(rawLB)), "email") {
		t.Fatalf("leaderboard leaked email/PII: %s", string(rawLB))
	}
}

func TestAchievementsProspectingAndCellDesignerCodexSync(t *testing.T) {
	progSvc := progression.NewService(progression.NewMemoryStore())
	cdSvc := celldesigner.NewService(celldesigner.NewMemoryStore())
	cdSvc.SetCodexSyncer(progSvc)

	user := contracts.Principal{
		UserID:       uuid.NewString(),
		DisplayName:  "Dr. Lyra",
		PlatformRole: contracts.RoleUser,
	}
	galaxyID := uuid.NewString()

	// 1. Scan an exotic flora with a prospected hydrothermal feature -> unlocks first_scan, first_discoverer, xenobotanist, geologist, exotic_hunter.
	scanRes, err := progSvc.RecordScan(context.Background(), user, galaxyID, progression.ScanInput{
		ScopeType:   progression.ScopeFlora,
		ScopeKey:    "flora:crimson-spire",
		PlanetKey:   "SYS-7:P2",
		SystemID:    "SYS-7",
		SectorCoord: "1010",
		Title:       "Crimson Spire",
		Subtitle:    "Pyrophilic Xenoflora",
		Rarity:      progression.RarityExotic,
		IsPublic:    true,
		ProspectedFeature: &contracts.ProspectedFeature{
			FeatureType: "volcano",
			Lat:         14.25,
			Lon:         -72.5,
			BonusTarget: "energy",
			BonusPct:    18.5,
		},
	})
	if err != nil {
		t.Fatalf("RecordScan: %v", err)
	}
	gotAch := make(map[string]bool)
	for _, a := range scanRes.NewAchievements {
		gotAch[a.AchievementKey] = true
	}
	for _, want := range []string{"first_scan", "first_discoverer", "xenobotanist", "geologist", "exotic_hunter"} {
		if !gotAch[want] {
			t.Errorf("expected achievement %q to unlock, got %v", want, gotAch)
		}
	}

	// Verify ProspectedFeaturesProvider returns deduplicated features for the planet.
	feats, err := progSvc.GetPlanetProspectedFeatures(context.Background(), galaxyID, "SYS-7:P2")
	if err != nil || len(feats) != 1 || feats[0].FeatureType != "volcano" || feats[0].BonusPct != 18.5 {
		t.Fatalf("GetPlanetProspectedFeatures = %+v, err=%v", feats, err)
	}

	// 2. Create molecule + cell loadout in celldesigner -> auto-syncs into Global Codex + unlocks biochemist.
	mol, err := cdSvc.CreateMolecule(context.Background(), user, celldesigner.MoleculeInput{
		Name: "Cryo-Amine",
		Role: "amino_acid",
		Atoms: []celldesigner.Atom{
			{ID: 1, Element: "C", X: 0, Y: 0, Z: 0},
			{ID: 2, Element: "N", X: 1, Y: 0, Z: 0},
		},
		Bonds:    []celldesigner.Bond{{ID: 1, A: 1, B: 2, Order: 1}},
		IsPublic: true,
	})
	if err != nil {
		t.Fatalf("CreateMolecule: %v", err)
	}
	loadout, err := cdSvc.CreateLoadout(context.Background(), user, celldesigner.LoadoutInput{
		Name:     "Ammonia Extremophile",
		Solvent:  "ammonia",
		Config:   map[string]any{"membrane": "ether"},
		IsPublic: false,
	})
	if err != nil {
		t.Fatalf("CreateLoadout: %v", err)
	}

	entries, err := progSvc.ListCodex(context.Background(), user, progression.CodexFilter{Scope: "mine"})
	if err != nil {
		t.Fatalf("ListCodex: %v", err)
	}
	foundTypes := map[string]bool{}
	for _, e := range entries {
		foundTypes[e.EntryType+":"+e.EntryKey] = true
	}
	if !foundTypes["molecule:"+mol.ID] || !foundTypes["cell_design:"+loadout.ID] {
		t.Fatalf("expected synced celldesigner molecule and cell_design in codex, got %v", foundTypes)
	}

	prof, err := progSvc.GetProfile(context.Background(), user)
	if err != nil {
		t.Fatalf("GetProfile: %v", err)
	}
	hasBiochemist := false
	for _, a := range prof.Achievements {
		if a.AchievementKey == "biochemist" {
			hasBiochemist = true
		}
	}
	if !hasBiochemist {
		t.Errorf("expected biochemist achievement after celldesigner codex sync")
	}
}

func TestStrictFogOfWarNoLeakageAcrossAllModulesAndRealtime(t *testing.T) {
	ctx := context.Background()
	galaxyID := uuid.NewString()

	orgID := uuid.NewString()
	alice := contracts.Principal{UserID: uuid.NewString(), OrgID: orgID, DisplayName: "Cmdr Alice", PlatformRole: contracts.RoleUser}
	bob := contracts.Principal{UserID: uuid.NewString(), OrgID: orgID, DisplayName: "Cmdr Bob", PlatformRole: contracts.RoleUser}

	// Setup progression, realtime, empires, sectors, stargen with fog-of-war enabled on galaxyID.
	progSvc := progression.NewService(progression.NewMemoryStore())
	progSvc.SetFogEnabledLookup(func(_ context.Context, gID string) bool {
		return gID == galaxyID
	})
	intel := newStubIntelPartners()
	progSvc.SetIntelPartnerProvider(intel)

	bus := eventbus.New()
	rtMod := realtime.NewMemoryModule()
	rtMod.Subscribe(bus)
	rtMod.SetFogFilter(progSvc.RealtimeFogFilter)

	empSvc := empires.NewService(empires.NewMemoryStore())
	empSvc.ConfigureDeps(core.Deps{Bus: bus, Publisher: bus, Realtime: rtMod})
	empSvc.SetFogResolver(progSvc)

	adminP := contracts.Principal{UserID: "00000000-0000-0000-0000-000000000000", PlatformRole: contracts.RoleSuperAdmin}
	progSvc.SetEmpireOwnerLookup(func(c context.Context, gID, uID string) []string {
		list, _ := empSvc.ListEmpires(c, adminP, gID)
		var ids []string
		for _, e := range list {
			if e.OwnerUserID == uID {
				ids = append(ids, e.ID)
			}
		}
		return ids
	})

	secSvc := sectors.NewService(sectors.NewMemoryStore(), bus)
	secSvc.SetFogResolver(progSvc)

	sgSvc := stargen.NewService(stargen.NewMemoryStore(), bus)
	sgSvc.SetFogResolver(progSvc)

	// Subscribe Alice and Bob to realtime galaxy stream.
	aliceClient, unsubAlice := rtMod.Hub().SubscribeGalaxy(galaxyID, alice.UserID, "")
	defer unsubAlice()
	bobClient, unsubBob := rtMod.Hub().SubscribeGalaxy(galaxyID, bob.UserID, "")
	defer unsubBob()

	// 1. Alice creates empire & claims secret systems/planets and scans SYS-SECRET & SYS-SHARED.
	aliceEmp, err := empSvc.CreateEmpire(ctx, alice, empires.CreateEmpireInput{
		GalaxyID:           galaxyID,
		Name:               "Solaris Ascendancy",
		HomeworldSystemID:  "SYS-HOME",
		HomeworldName:      "Helios Prime",
		HomeworldCoord:     "9999",
		HomeworldPlanetKey: "SYS-HOME_p1",
	})
	if err != nil {
		t.Fatalf("CreateEmpire: %v", err)
	}
	if _, err := empSvc.ClaimSystem(ctx, alice, galaxyID, aliceEmp.ID, "SYS-SECRET", "9999"); err != nil {
		t.Fatalf("ClaimSystem: %v", err)
	}
	if _, err := empSvc.ClaimPlanet(ctx, alice, galaxyID, aliceEmp.ID, "SYS-SECRET", "SYS-SECRET_p1", "Fortress"); err != nil {
		t.Fatalf("ClaimPlanet: %v", err)
	}
	if _, err := progSvc.RecordScan(ctx, alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeSystem, ScopeKey: "SYS-SECRET", SectorCoord: "9999", Title: "Secret Star",
	}); err != nil {
		t.Fatalf("Alice scan SYS-SECRET: %v", err)
	}
	if _, err := progSvc.RecordScan(ctx, alice, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeSystem, ScopeKey: "SYS-SHARED", SectorCoord: "1234", Title: "Shared Star",
	}); err != nil {
		t.Fatalf("Alice scan SYS-SHARED: %v", err)
	}

	// Verify Realtime live delivery: Alice receives her own events; unscouted Bob receives ZERO fogged events!
	drainCount := func(ch <-chan realtime.StreamEnvelope) int {
		count := 0
		for {
			select {
			case <-ch:
				count++
			case <-time.After(35 * time.Millisecond):
				return count
			}
		}
	}
	if got := drainCount(aliceClient.Events()); got == 0 {
		t.Fatalf("expected Alice to receive her own realtime events, got 0")
	}
	if leaked := drainCount(bobClient.Events()); leaked != 0 {
		t.Fatalf("FOG LEAK: unscouted Bob received %d live realtime events from Alice", leaked)
	}

	// Verify Realtime Last-Event-ID replay NEVER leaks fogged events to Bob!
	replayedBob := rtMod.Hub().ReplayGalaxyForUser(ctx, galaxyID, bob.UserID, "0")
	if len(replayedBob) != 0 {
		t.Fatalf("FOG LEAK: ReplayGalaxyForUser leaked %d fogged events to Bob: %+v", len(replayedBob), replayedBob)
	}

	// 2. Verify Empires read redaction: Bob must NOT see Alice's unscouted claims, homeworld, or designations!
	bobEmps, err := empSvc.ListEmpires(ctx, bob, galaxyID)
	if err != nil || len(bobEmps) != 1 {
		t.Fatalf("ListEmpires for Bob: %+v, err=%v", bobEmps, err)
	}
	gotEmp := bobEmps[0]
	if len(gotEmp.ClaimedSystemIDs) != 0 || len(gotEmp.ClaimedPlanetKeys) != 0 || len(gotEmp.PlanetDesignations) != 0 {
		t.Fatalf("FOG LEAK in ListEmpires: unscouted claims leaked: %+v", gotEmp)
	}
	if gotEmp.HomeworldSystemID != "" || gotEmp.HomeworldName != "" || gotEmp.HomeworldCoord != "" {
		t.Fatalf("FOG LEAK in ListEmpires: unscouted homeworld leaked: %+v", gotEmp)
	}

	// 3. Verify Exploration first-discoveries redaction: Bob has NOT explored SYS-SECRET or SYS-SHARED!
	bobExp, err := progSvc.GetExploration(ctx, bob, galaxyID)
	if err != nil {
		t.Fatalf("GetExploration for Bob: %v", err)
	}
	if !bobExp.FogOfWar {
		t.Errorf("expected FogOfWar=true")
	}
	if len(bobExp.FirstDiscoveries) != 0 {
		t.Fatalf("FOG LEAK in GetExploration: unscouted firstDiscoveries leaked: %+v", bobExp.FirstDiscoveries)
	}

	// 4. Verify Sectors delta redaction: Alice edits a system in sector 9999 -> hidden from unscouted Bob!
	sec, err := secSvc.CreateSector(ctx, alice, sectors.CreateSectorInput{
		GalaxyID: galaxyID, Coord: "9999", Seed: 42,
	})
	if err != nil {
		t.Fatalf("CreateSector: %v", err)
	}
	if _, err := secSvc.ApplyDelta(ctx, alice, sec.ID, sectors.ApplyDeltaInput{
		DeltaType: sectors.DeltaSystemEdit, TargetKey: "SYS-SECRET",
		Payload: map[string]any{"secretBase": true},
	}); err != nil {
		t.Fatalf("ApplyDelta: %v", err)
	}
	bobSecBefore, err := secSvc.GetGalaxySectorWithDeltas(ctx, bob, galaxyID, "9999")
	if err != nil {
		t.Fatalf("GetGalaxySectorWithDeltas for Bob: %v", err)
	}
	if len(bobSecBefore.Deltas) != 0 || len(bobSecBefore.Merged.SystemsEdited) != 0 {
		t.Fatalf("FOG LEAK in sectors.GetGalaxySectorWithDeltas: unscouted delta leaked: %+v", bobSecBefore)
	}
	bobListDeltasBefore, err := secSvc.ListDeltas(ctx, bob, sec.ID)
	if err != nil {
		t.Fatalf("ListDeltas for Bob: %v", err)
	}
	if len(bobListDeltasBefore) != 0 {
		t.Fatalf("FOG LEAK in sectors.ListDeltas: unscouted delta leaked: %+v", bobListDeltasBefore)
	}

	// Test StarGen override redaction directly with isPublic=true so Bob CAN read the row, proving fog redacts it!
	if _, err := sgSvc.CreateOverride(ctx, alice, stargen.CreateOverrideInput{
		GalaxyID:  galaxyID,
		SystemKey: "SYS-SECRET",
		Seed:      1001,
		Override:  map[string]any{"secretCitadel": "Alpha-9"},
		IsPublic:  true,
	}); err != nil {
		t.Fatalf("CreateOverride: %v", err)
	}

	bobSGList, err := sgSvc.ListOverrides(ctx, bob, galaxyID, true)
	if err != nil {
		t.Fatalf("ListOverrides for Bob: %v", err)
	}
	if len(bobSGList) != 0 {
		t.Fatalf("FOG LEAK in stargen.ListOverrides: unscouted rival override leaked: %+v", bobSGList)
	}

	bobSGResolved, err := sgSvc.GetResolvedSystem(ctx, bob, "SYS-SECRET", galaxyID)
	if err != nil {
		t.Fatalf("GetResolvedSystem for Bob: %v", err)
	}
	if bobSGResolved.Visibility != string(contracts.FogVisibilityFogged) || len(bobSGResolved.Override.Override) != 0 {
		t.Fatalf("FOG LEAK in stargen.GetResolvedSystem: got %+v", bobSGResolved)
	}
	if _, leaked := bobSGResolved.System["secretCitadel"]; leaked {
		t.Fatalf("FOG LEAK: secretCitadel leaked in fogged GetResolvedSystem")
	}

	// 5. Bob now scouts SYS-SECRET -> reveals SYS-SECRET claim, designation, StarGen override, and First-Discoverer credit (while SYS-HOME & SYS-SHARED stay hidden!).
	if _, err := progSvc.RecordScan(ctx, bob, galaxyID, progression.ScanInput{
		ScopeType: progression.ScopeSystem, ScopeKey: "SYS-SECRET", SectorCoord: "9999", Title: "Secret Star",
	}); err != nil {
		t.Fatalf("Bob scan SYS-SECRET: %v", err)
	}

	bobEmpAfter, err := empSvc.GetEmpire(ctx, bob, galaxyID, aliceEmp.ID)
	if err != nil {
		t.Fatalf("GetEmpire after scout: %v", err)
	}
	if len(bobEmpAfter.ClaimedSystemIDs) != 1 || bobEmpAfter.ClaimedSystemIDs[0] != "SYS-SECRET" {
		t.Fatalf("expected SYS-SECRET revealed after scan, got %+v", bobEmpAfter.ClaimedSystemIDs)
	}
	if bobEmpAfter.PlanetDesignations["SYS-SECRET_p1"] != "Fortress" {
		t.Fatalf("expected Fortress designation revealed on scouted system, got %+v", bobEmpAfter.PlanetDesignations)
	}
	if bobEmpAfter.HomeworldSystemID != "" {
		t.Fatalf("FOG LEAK: unscouted homeworld should remain hidden, got %q", bobEmpAfter.HomeworldSystemID)
	}

	bobExpAfter, err := progSvc.GetExploration(ctx, bob, galaxyID)
	if err != nil {
		t.Fatalf("GetExploration after scout: %v", err)
	}
	if len(bobExpAfter.FirstDiscoveries) != 1 || bobExpAfter.FirstDiscoveries[0].ScopeKey != "SYS-SECRET" || bobExpAfter.FirstDiscoveries[0].DisplayName != "Cmdr Alice" {
		t.Fatalf("expected only SYS-SECRET first discovery by Cmdr Alice, got %+v", bobExpAfter.FirstDiscoveries)
	}

	bobSGAfter, err := sgSvc.GetResolvedSystem(ctx, bob, "SYS-SECRET", galaxyID)
	if err != nil || bobSGAfter.System["secretCitadel"] != "Alpha-9" {
		t.Fatalf("expected StarGen override unlocked after scanning SYS-SECRET, got %+v err=%v", bobSGAfter.System, err)
	}

	bobSecAfter, err := secSvc.GetGalaxySectorWithDeltas(ctx, bob, galaxyID, "9999")
	if err != nil || len(bobSecAfter.Deltas) != 1 || bobSecAfter.Merged.SystemsEdited["SYS-SECRET"] == nil {
		t.Fatalf("expected sector delta for SYS-SECRET unlocked after scan, got %+v err=%v", bobSecAfter, err)
	}

	// 6. Grant share_star_charts from Alice to Bob -> SYS-SHARED first discovery becomes visible!
	intel.SetCharts(galaxyID, bob.UserID, alice.UserID)
	bobExpShared, err := progSvc.GetExploration(ctx, bob, galaxyID)
	if err != nil {
		t.Fatalf("GetExploration with star charts: %v", err)
	}
	if len(bobExpShared.FirstDiscoveries) != 2 {
		t.Fatalf("expected 2 first discoveries with share_star_charts, got %d: %+v", len(bobExpShared.FirstDiscoveries), bobExpShared.FirstDiscoveries)
	}

	// 7. Grant share_sensors from Alice's empire to Bob -> full live homeworld + live realtime events unlocked!
	intel.SetSensors(galaxyID, bob.UserID, aliceEmp.ID)
	bobEmpLive, err := empSvc.GetEmpire(ctx, bob, galaxyID, aliceEmp.ID)
	if err != nil || bobEmpLive.HomeworldSystemID != "SYS-HOME" {
		t.Fatalf("expected live homeworld visibility with share_sensors, got %+v err=%v", bobEmpLive, err)
	}

	if _, err := empSvc.ClaimSystem(ctx, alice, galaxyID, aliceEmp.ID, "SYS-NEW-LIVE", "8888"); err != nil {
		t.Fatalf("ClaimSystem live: %v", err)
	}
	if got := drainCount(bobClient.Events()); got == 0 {
		t.Fatalf("expected sensor-linked Bob to receive live claim event, got 0")
	}
}

func TestProgressionHTTPRoutesAndFailClosed401(t *testing.T) {
	mod := progression.NewMemoryModule()
	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register progression: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Auth: contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	handler := reg.KillSwitchMiddleware(rootMux)

	// Unauthenticated requests must fail closed with 401.
	for _, tc := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/progression/profile"},
		{http.MethodGet, "/api/progression/codex"},
		{http.MethodGet, "/api/progression/leaderboard"},
		{http.MethodPost, "/api/galaxies/gal-1/scan"},
		{http.MethodGet, "/api/galaxies/gal-1/exploration"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s %s unauthenticated status = %d, want 401", tc.method, tc.path, rec.Code)
		}
	}

	// Authenticated flow: scan -> profile -> codex -> leaderboard -> exploration.
	user := contracts.Principal{UserID: uuid.NewString(), DisplayName: "Capt. Nova", PlatformRole: contracts.RoleUser}
	galaxyID := uuid.NewString()

	scanBody, _ := json.Marshal(progression.ScanInput{
		ScopeType:   progression.ScopePlanet,
		ScopeKey:    "SYS-1:P1",
		SectorCoord: "0101",
		Title:       "Nova Terra",
		Rarity:      progression.RarityRare,
		Summary:     map[string]any{"solvent": "water"},
		IsPublic:    true,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/galaxies/"+galaxyID+"/scan", bytes.NewReader(scanBody))
	req = req.WithContext(contracts.WithPrincipal(req.Context(), user))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST scan status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var scanResp progression.ScanResult
	if err := json.Unmarshal(rec.Body.Bytes(), &scanResp); err != nil {
		t.Fatalf("decode scan response: %v", err)
	}
	if !scanResp.IsFirstDiscoverer || scanResp.XPAwarded <= 0 || scanResp.CodexEntry == nil {
		t.Fatalf("unexpected scan response: %+v", scanResp)
	}

	// Profile endpoint.
	reqProf := httptest.NewRequest(http.MethodGet, "/api/progression/profile", nil)
	reqProf = reqProf.WithContext(contracts.WithPrincipal(reqProf.Context(), user))
	recProf := httptest.NewRecorder()
	handler.ServeHTTP(recProf, reqProf)
	if recProf.Code != http.StatusOK {
		t.Fatalf("GET profile status = %d, body = %s", recProf.Code, recProf.Body.String())
	}

	// Codex filter endpoint.
	reqCodex := httptest.NewRequest(http.MethodGet, "/api/progression/codex?entryType=planet&rarity=rare&q=nova&scope=mine", nil)
	reqCodex = reqCodex.WithContext(contracts.WithPrincipal(reqCodex.Context(), user))
	recCodex := httptest.NewRecorder()
	handler.ServeHTTP(recCodex, reqCodex)
	if recCodex.Code != http.StatusOK {
		t.Fatalf("GET codex status = %d, body = %s", recCodex.Code, recCodex.Body.String())
	}
	var codexResp struct {
		Entries []progression.CodexEntry `json:"entries"`
		Total   int                      `json:"total"`
	}
	_ = json.Unmarshal(recCodex.Body.Bytes(), &codexResp)
	if codexResp.Total != 1 || codexResp.Entries[0].Title != "Nova Terra" {
		t.Fatalf("unexpected codex response: %+v", codexResp)
	}

	// Exploration endpoint.
	reqExp := httptest.NewRequest(http.MethodGet, "/api/galaxies/"+galaxyID+"/exploration", nil)
	reqExp = reqExp.WithContext(contracts.WithPrincipal(reqExp.Context(), user))
	recExp := httptest.NewRecorder()
	handler.ServeHTTP(recExp, reqExp)
	if recExp.Code != http.StatusOK {
		t.Fatalf("GET exploration status = %d, body = %s", recExp.Code, recExp.Body.String())
	}
}

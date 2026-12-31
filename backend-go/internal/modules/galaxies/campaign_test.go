package galaxies_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/modules/galaxies"
)

func TestCampaignFieldsAndResumeState(t *testing.T) {
	h, _, _ := setupGalaxiesTestHandler(t)
	host := contracts.Principal{UserID: uuid.NewString(), Email: "host@zook.test", PlatformRole: contracts.RoleUser}
	player := contracts.Principal{UserID: uuid.NewString(), Email: "p2@zook.test", PlatformRole: contracts.RoleUser}
	outsider := contracts.Principal{UserID: uuid.NewString(), Email: "out@zook.test", PlatformRole: contracts.RoleUser}

	// Reject invalid campaignStage / turnConfig / negative stardate.
	if rec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies", map[string]any{
		"name": "Bad Stage", "seed": 1, "campaignStage": "invalid",
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid campaignStage, got %d", rec.Code)
	}
	if rec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies", map[string]any{
		"name": "Bad Turn", "seed": 1, "turnConfig": map[string]any{"mode": "bogus"},
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid turnConfig, got %d", rec.Code)
	}

	// Create campaign with explicit Phase 1A fields.
	rec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies", map[string]any{
		"name":            "Frontier Odyssey",
		"seed":            7777,
		"mode":            "sectors",
		"campaignStage":   "observatory",
		"isMultiplayer":   false,
		"currentStardate": 2245,
		"turnConfig": map[string]any{
			"mode":                "scheduled",
			"intervalSeconds":     3600,
			"autoAdvanceAllReady": true,
		},
		"isPublic": true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/galaxies = %d: %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Galaxy galaxies.Galaxy `json:"galaxy"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode create: %v", err)
	}
	g := created.Galaxy
	if g.CampaignStage != galaxies.StageObservatory || g.CurrentStardate != 2245 || g.IsMultiplayer || g.TurnConfig.Mode != galaxies.TurnModeScheduled || g.TurnConfig.IntervalSeconds != 3600 || !g.TurnConfig.AutoAdvanceAllReady || g.LastPlayedAt.IsZero() {
		t.Fatalf("unexpected campaign fields: %+v", g)
	}

	// Unauthenticated resume-state -> 401.
	if rec := doJSONReq(t, h, nil, http.MethodPatch, "/api/galaxies/"+g.ID+"/resume-state", map[string]any{"lastScale": "system"}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth resume-state = %d, want 401", rec.Code)
	}

	// Outsider (not a member of public galaxy) cannot patch resume-state -> 403.
	if rec := doJSONReq(t, h, &outsider, http.MethodPatch, "/api/galaxies/"+g.ID+"/resume-state", map[string]any{"lastScale": "system"}); rec.Code != http.StatusForbidden {
		t.Fatalf("outsider resume-state = %d, want 403: %s", rec.Code, rec.Body.String())
	}

	// Host patches resume-state with surface pose.
	rec = doJSONReq(t, h, &host, http.MethodPatch, "/api/galaxies/"+g.ID+"/resume-state", map[string]any{
		"lastScale":       "surface",
		"lastSectorCoord": "2525",
		"lastSystemKey":   "SYS-42",
		"lastPlanetKey":   "SYS-42_P3",
		"lastSurfacePose": map[string]any{"lat": 14.2, "lon": -63.5, "headingDeg": 180.0},
		"readyForTurn":    true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("host resume-state = %d: %s", rec.Code, rec.Body.String())
	}
	var resResp struct {
		Member galaxies.GalaxyMember `json:"member"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resResp); err != nil {
		t.Fatalf("decode resume-state: %v", err)
	}
	if resResp.Member.LastScale != "surface" || resResp.Member.LastSectorCoord != "2525" || resResp.Member.LastPlanetKey != "SYS-42_P3" || !resResp.Member.ReadyForTurn || resResp.Member.LastSurfacePose["lat"] != 14.2 {
		t.Fatalf("unexpected member resume state: %+v", resResp.Member)
	}

	// Joined player can update their own resume state without touching host's.
	if jRec := doJSONReq(t, h, &player, http.MethodPost, "/api/galaxies/join", map[string]any{"inviteCode": g.InviteCode}); jRec.Code != http.StatusOK {
		t.Fatalf("player join = %d: %s", jRec.Code, jRec.Body.String())
	}
	if pRec := doJSONReq(t, h, &player, http.MethodPatch, "/api/galaxies/"+g.ID+"/resume-state", map[string]any{
		"lastScale":       "sector",
		"lastSectorCoord": "1010",
	}); pRec.Code != http.StatusOK {
		t.Fatalf("player resume-state = %d: %s", pRec.Code, pRec.Body.String())
	}

	// ListMembers returns both members with their respective resume states.
	mRec := doJSONReq(t, h, &host, http.MethodGet, "/api/galaxies/"+g.ID+"/members", nil)
	if mRec.Code != http.StatusOK {
		t.Fatalf("GET members = %d", mRec.Code)
	}
	var mResp struct {
		Members []galaxies.GalaxyMember `json:"members"`
	}
	_ = json.Unmarshal(mRec.Body.Bytes(), &mResp)
	if len(mResp.Members) != 2 {
		t.Fatalf("expected 2 members, got %d", len(mResp.Members))
	}
}

func TestCampaignCheckpointsLifecycle(t *testing.T) {
	h, _, _ := setupGalaxiesTestHandler(t)
	host := contracts.Principal{UserID: uuid.NewString(), Email: "host@zook.test", PlatformRole: contracts.RoleUser}
	player := contracts.Principal{UserID: uuid.NewString(), Email: "p2@zook.test", PlatformRole: contracts.RoleUser}

	rec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies", map[string]any{
		"name":            "Checkpoint Alpha",
		"seed":            1234,
		"campaignStage":   "space",
		"currentStardate": 2210,
		"config":          map[string]any{"armCount": 2},
		"ruleset":         map[string]any{"fogOfWar": true},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create = %d: %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Galaxy galaxies.Galaxy `json:"galaxy"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	g := created.Galaxy

	// Join as regular player.
	_ = doJSONReq(t, h, &player, http.MethodPost, "/api/galaxies/join", map[string]any{"inviteCode": g.InviteCode})

	// Regular player cannot create checkpoint -> 403.
	if cpErr := doJSONReq(t, h, &player, http.MethodPost, "/api/galaxies/"+g.ID+"/checkpoints", map[string]any{"label": "Unauthorized"}); cpErr.Code != http.StatusForbidden {
		t.Fatalf("player POST checkpoint = %d, want 403", cpErr.Code)
	}

	// Host creates named checkpoint with linked delta refs.
	cpRec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/"+g.ID+"/checkpoints", map[string]any{
		"label":    "Before First War",
		"snapshot": map[string]any{"sectorDeltaRefs": []string{"2525:system_edit:SYS-1"}},
	})
	if cpRec.Code != http.StatusCreated {
		t.Fatalf("POST checkpoint = %d: %s", cpRec.Code, cpRec.Body.String())
	}
	var cpResp struct {
		Checkpoint galaxies.CampaignCheckpoint `json:"checkpoint"`
	}
	_ = json.Unmarshal(cpRec.Body.Bytes(), &cpResp)
	cp := cpResp.Checkpoint
	if cp.ID == "" || cp.Stardate != 2210 || cp.Label != "Before First War" {
		t.Fatalf("unexpected checkpoint: %+v", cp)
	}

	// Both host and player can list checkpoints.
	listRec := doJSONReq(t, h, &player, http.MethodGet, "/api/galaxies/"+g.ID+"/checkpoints", nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET checkpoints = %d: %s", listRec.Code, listRec.Body.String())
	}
	var listResp struct {
		Checkpoints []galaxies.CampaignCheckpoint `json:"checkpoints"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Checkpoints) != 1 {
		t.Fatalf("expected 1 checkpoint, got %d", len(listResp.Checkpoints))
	}

	// Mutate galaxy state forward.
	updRec := doJSONReq(t, h, &host, http.MethodPut, "/api/galaxies/"+g.ID, map[string]any{
		"currentStardate": 2350,
		"config":          map[string]any{"armCount": 6},
	})
	if updRec.Code != http.StatusOK {
		t.Fatalf("PUT galaxy = %d: %s", updRec.Code, updRec.Body.String())
	}

	// Restore checkpoint rolls stardate and config back to 2210 / armCount=2.
	restRec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/"+g.ID+"/checkpoints/"+cp.ID+"/restore", nil)
	if restRec.Code != http.StatusOK {
		t.Fatalf("POST restore = %d: %s", restRec.Code, restRec.Body.String())
	}
	var restResp struct {
		Galaxy     galaxies.Galaxy             `json:"galaxy"`
		Checkpoint galaxies.CampaignCheckpoint `json:"checkpoint"`
	}
	_ = json.Unmarshal(restRec.Body.Bytes(), &restResp)
	if restResp.Galaxy.CurrentStardate != 2210 || restResp.Galaxy.Config["armCount"] != float64(2) {
		t.Fatalf("restore did not roll back galaxy: %+v", restResp.Galaxy)
	}

	// Delete checkpoint.
	delRec := doJSONReq(t, h, &host, http.MethodDelete, "/api/galaxies/"+g.ID+"/checkpoints/"+cp.ID, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE checkpoint = %d: %s", delRec.Code, delRec.Body.String())
	}
	if restMissing := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/"+g.ID+"/checkpoints/"+cp.ID+"/restore", nil); restMissing.Code != http.StatusNotFound {
		t.Fatalf("restore deleted checkpoint = %d, want 404", restMissing.Code)
	}
}

func TestPromoteLobbyKeepEmpireAndFreshStart(t *testing.T) {
	h, _, _ := setupGalaxiesTestHandler(t)
	host := contracts.Principal{UserID: uuid.NewString(), Email: "host@zook.test", PlatformRole: contracts.RoleUser}
	joiner := contracts.Principal{UserID: uuid.NewString(), Email: "joiner@zook.test", PlatformRole: contracts.RoleUser}

	// Import a solo save with an empire at homeworld coord "2525".
	impRec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/import-sandbox", map[string]any{
		"name":            "Solo Empire",
		"seed":            4289,
		"mode":            "sectors",
		"campaignStage":   "space",
		"currentStardate": 2230,
		"config":          map[string]any{"morphology": "spiral"},
		"quantizerMap":    map[string]any{"2525": "core"},
		"empires": []map[string]any{
			{
				"name":           "Terran Directorate",
				"colorHex":       "#10b981",
				"homeworldCoord": "2525",
				"planetDesignations": map[string]string{
					"SYS-1_P3": "energy station",
					"SYS-1_P4": "tourism station",
					"SYS-1_P5": "trade station",
				},
			},
		},
	})
	if impRec.Code != http.StatusCreated {
		t.Fatalf("import-sandbox = %d: %s", impRec.Code, impRec.Body.String())
	}
	var impResp struct {
		Galaxy galaxies.Galaxy `json:"galaxy"`
	}
	_ = json.Unmarshal(impRec.Body.Bytes(), &impResp)
	solo := impResp.Galaxy

	// 1) fresh_start clones into sibling lobby leaving original solo untouched.
	freshRec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/"+solo.ID+"/promote-lobby", map[string]any{
		"mode":       "fresh_start",
		"maxPlayers": 8,
		"fogOfWar":   true,
	})
	if freshRec.Code != http.StatusOK {
		t.Fatalf("promote fresh_start = %d: %s", freshRec.Code, freshRec.Body.String())
	}
	var freshResp galaxies.PromoteLobbyResult
	_ = json.Unmarshal(freshRec.Body.Bytes(), &freshResp)
	if freshResp.PromotedMode != galaxies.PromoteFreshStart || freshResp.Galaxy.ID == solo.ID || !freshResp.Galaxy.IsMultiplayer || freshResp.Galaxy.Visibility != galaxies.VisibilityLobby || freshResp.Galaxy.Seed != solo.Seed || freshResp.Galaxy.CurrentStardate != galaxies.DefaultStardate || freshResp.InviteCode == solo.InviteCode {
		t.Fatalf("unexpected fresh_start result: %+v", freshResp)
	}
	// Original solo save remains private & single-player.
	origGet := doJSONReq(t, h, &host, http.MethodGet, "/api/galaxies/"+solo.ID, nil)
	var origWrap struct {
		Galaxy galaxies.Galaxy `json:"galaxy"`
	}
	_ = json.Unmarshal(origGet.Body.Bytes(), &origWrap)
	if origWrap.Galaxy.IsMultiplayer || origWrap.Galaxy.Visibility != galaxies.VisibilityPrivate {
		t.Fatalf("fresh_start mutated original solo galaxy: %+v", origWrap.Galaxy)
	}

	// 2) keep_empire promotes solo in-place, rotates invite code, and records spawnExclusionCoords.
	keepRec := doJSONReq(t, h, &host, http.MethodPost, "/api/galaxies/"+solo.ID+"/promote-lobby", map[string]any{
		"mode":       "keep_empire",
		"maxPlayers": 6,
		"turnConfig": map[string]any{"mode": "all_ready", "autoAdvanceAllReady": true},
	})
	if keepRec.Code != http.StatusOK {
		t.Fatalf("promote keep_empire = %d: %s", keepRec.Code, keepRec.Body.String())
	}
	var keepResp galaxies.PromoteLobbyResult
	_ = json.Unmarshal(keepRec.Body.Bytes(), &keepResp)
	if keepResp.PromotedMode != galaxies.PromoteKeepEmpire || keepResp.Galaxy.ID != solo.ID || !keepResp.Galaxy.IsMultiplayer || keepResp.Galaxy.Visibility != galaxies.VisibilityLobby || keepResp.InviteCode == solo.InviteCode {
		t.Fatalf("unexpected keep_empire result: %+v", keepResp)
	}
	excl, ok := keepResp.Galaxy.Ruleset["spawnExclusionCoords"].([]any)
	if !ok || len(excl) != 1 || excl[0] != "2525" {
		t.Fatalf("expected spawnExclusionCoords=['2525'], got %#v", keepResp.Galaxy.Ruleset["spawnExclusionCoords"])
	}

	// Another player can join using the newly rotated invite code.
	if jRec := doJSONReq(t, h, &joiner, http.MethodPost, "/api/galaxies/join", map[string]any{"inviteCode": keepResp.InviteCode}); jRec.Code != http.StatusOK {
		t.Fatalf("joiner join promoted lobby = %d: %s", jRec.Code, jRec.Body.String())
	}
}

func TestImportSandboxAtomicCountsAndValidation(t *testing.T) {
	h, _, _ := setupGalaxiesTestHandler(t)
	user := contracts.Principal{UserID: uuid.NewString(), Email: "builder@zook.test", PlatformRole: contracts.RoleUser}

	// Unauthenticated -> 401.
	if rec := doJSONReq(t, h, nil, http.MethodPost, "/api/galaxies/import-sandbox", map[string]any{"name": "Anon", "seed": 1}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth import-sandbox = %d, want 401", rec.Code)
	}

	// Invalid designation rejects cleanly without creating a galaxy.
	if rec := doJSONReq(t, h, &user, http.MethodPost, "/api/galaxies/import-sandbox", map[string]any{
		"name": "Bad Designation",
		"seed": 42,
		"empires": []map[string]any{
			{"name": "E1", "planetDesignations": map[string]string{"SYS-1_P1": "Not A Real Station"}},
		},
	}); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid designation import = %d, want 400: %s", rec.Code, rec.Body.String())
	}
	listRec := doJSONReq(t, h, &user, http.MethodGet, "/api/galaxies?includePublic=false", nil)
	var listWrap struct {
		Galaxies []galaxies.Galaxy `json:"galaxies"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listWrap)
	if len(listWrap.Galaxies) != 0 {
		t.Fatalf("failed import left partial galaxy behind: %+v", listWrap.Galaxies)
	}

	// Full valid sandbox import.
	rec := doJSONReq(t, h, &user, http.MethodPost, "/api/galaxies/import-sandbox", map[string]any{
		"name":          "Migrated Local Sandbox",
		"seed":          98765,
		"mode":          "sectors",
		"campaignStage": "space",
		"sectorConfigs": []map[string]any{
			{"id": "local-sec-1", "coord": "2525", "seed": 111, "customName": "Core Reach"},
		},
		"sectorDeltas": []map[string]any{
			{"sectorId": "local-sec-1", "deltaType": "sector_rename", "targetKey": "sector", "payload": map[string]any{"name": "Core Reach"}},
			{"sectorCoord": "2526", "deltaType": "system_edit", "targetKey": "SYS-9", "payload": map[string]any{"name": "Vega"}},
		},
		"systemOverrides": []map[string]any{
			{"systemKey": "SYS-9", "seed": 555, "override": map[string]any{"notes": "Capital"}},
		},
		"empires": []map[string]any{
			{
				"name":              "Vega League",
				"color":             "#38bdf8",
				"claimedSystemIds":  []string{"SYS-9"},
				"claimedPlanetKeys": []string{"SYS-9_P2"},
				"planetDesignations": map[string]string{
					"SYS-9_P2": "Energy Station",
				},
			},
		},
		"molecules": []map[string]any{
			{"name": "Xeno-Adenine", "role": "nucleobase", "formula": "C5H5N5"},
		},
		"loadouts": []map[string]any{
			{"name": "Cryo-Ammonia Cell", "solvent": "ammonia"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST import-sandbox = %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Galaxy   galaxies.Galaxy              `json:"galaxy"`
		Imported galaxies.ImportSandboxCounts `json:"imported"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode import response: %v", err)
	}
	if resp.Galaxy.ID == "" || resp.Imported.Sectors != 2 || resp.Imported.Deltas != 2 || resp.Imported.SystemOverrides != 1 || resp.Imported.Empires != 1 || resp.Imported.Molecules != 1 || resp.Imported.Loadouts != 1 {
		t.Fatalf("unexpected import counts: %+v", resp.Imported)
	}
}

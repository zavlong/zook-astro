package orgs

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
)

func setupOrgsMux(nowFn func() time.Time) (*Service, *http.ServeMux) {
	svc := NewService(ServiceConfig{
		Store:       NewMemoryStore(),
		ShareSecret: "test-share-secret-at-least-32-bytes-0001",
		NowFn:       nowFn,
	})
	mux := http.NewServeMux()
	svc.RegisterRoutes(mux, func(r *http.Request) (CallerIdentity, bool) {
		uid := r.Header.Get("X-Test-User")
		if uid == "" {
			return CallerIdentity{}, false
		}
		return CallerIdentity{
			UserID:       uid,
			PlatformRole: r.Header.Get("X-Test-Platform-Role"),
		}, true
	})
	return svc, mux
}

func reqAs(t *testing.T, h http.Handler, userID, platformRole, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if userID != "" {
		req.Header.Set("X-Test-User", userID)
	}
	if platformRole != "" {
		req.Header.Set("X-Test-Platform-Role", platformRole)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	return rr
}

func TestThreeScopeRBACHelpers(t *testing.T) {
	if !IsPlatformAdmin(PlatformRoleSuperAdmin) || !IsPlatformAdmin(PlatformRoleOpsSupport) ||
		!IsPlatformAdmin(PlatformRoleFinanceAnalytics) || !IsPlatformAdmin(PlatformRoleSupportReadonly) {
		t.Fatalf("all 4 platform admin roles must be recognized")
	}
	if IsPlatformAdmin(PlatformRoleUser) || IsPlatformAdmin("") {
		t.Fatalf("normal user must not be platform admin")
	}
	if OrgRoleRank(RoleOwner) <= OrgRoleRank(RoleOfficer) ||
		OrgRoleRank(RoleOfficer) <= OrgRoleRank(RolePlayer) ||
		OrgRoleRank(RolePlayer) <= OrgRoleRank(RoleSpectator) {
		t.Fatalf("org role hierarchy rank broken")
	}
	if !CanManageOrgMembers(RoleOwner) || !CanManageOrgMembers(RoleOfficer) || CanManageOrgMembers(RolePlayer) {
		t.Fatalf("CanManageOrgMembers mismatch")
	}
}

func TestOrgCRUDInviteJoinAndRoleRBAC(t *testing.T) {
	_, mux := setupOrgsMux(nil)
	ownerID := uuid.NewString()
	playerID := uuid.NewString()
	outsiderID := uuid.NewString()

	// 1. Create multiplayer lobby.
	createRR := reqAs(t, mux, ownerID, PlatformRoleUser, "POST", "/api/orgs", map[string]any{
		"name":       "Orion Arm Alliance",
		"kind":       KindLobby,
		"maxMembers": 8,
	})
	if createRR.Code != http.StatusCreated {
		t.Fatalf("create org status = %d body=%s", createRR.Code, createRR.Body.String())
	}
	var created struct {
		Org Org `json:"org"`
	}
	_ = json.Unmarshal(createRR.Body.Bytes(), &created)
	orgID := created.Org.ID

	// 2. Outsider cannot view the org.
	if rr := reqAs(t, mux, outsiderID, PlatformRoleUser, "GET", "/api/orgs/"+orgID, nil); rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for outsider GET org, got %d", rr.Code)
	}

	// 3. Player joins by invite code.
	joinRR := reqAs(t, mux, playerID, PlatformRoleUser, "POST", "/api/orgs/join", map[string]any{
		"inviteCode": created.Org.InviteCode,
		"role":       RoleOwner, // privilege escalation attempt must be ignored and clamped to player!
	})
	if joinRR.Code != http.StatusOK {
		t.Fatalf("join failed: %d %s", joinRR.Code, joinRR.Body.String())
	}
	var joined struct {
		Member OrgMember `json:"member"`
	}
	_ = json.Unmarshal(joinRR.Body.Bytes(), &joined)
	if joined.Member.Role != RolePlayer {
		t.Fatalf("expected self-join role clamped to player, got %q", joined.Member.Role)
	}

	// 4. Player cannot update org or promote themselves.
	if rr := reqAs(t, mux, playerID, PlatformRoleUser, "PATCH", "/api/orgs/"+orgID, map[string]any{"name": "Hijacked"}); rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for player PATCH org, got %d", rr.Code)
	}

	// 5. Owner promotes player -> officer.
	promRR := reqAs(t, mux, ownerID, PlatformRoleUser, "PATCH", "/api/orgs/"+orgID+"/members/"+playerID, map[string]any{"role": RoleOfficer})
	if promRR.Code != http.StatusOK {
		t.Fatalf("owner promote failed: %d %s", promRR.Code, promRR.Body.String())
	}

	// 6. Officer cannot demote owner.
	if rr := reqAs(t, mux, playerID, PlatformRoleUser, "PATCH", "/api/orgs/"+orgID+"/members/"+ownerID, map[string]any{"role": RoleSpectator}); rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for officer demoting owner, got %d", rr.Code)
	}

	// 7. Last owner cannot demote themselves.
	if rr := reqAs(t, mux, ownerID, PlatformRoleUser, "PATCH", "/api/orgs/"+orgID+"/members/"+ownerID, map[string]any{"role": RoleOfficer}); rr.Code != http.StatusConflict {
		t.Fatalf("expected 409 for demoting last owner, got %d", rr.Code)
	}
}

func TestGuestSharesCreateResolveExpiryAndRevoke(t *testing.T) {
	now := time.Date(2026, 12, 25, 15, 0, 0, 0, time.UTC)
	_, mux := setupOrgsMux(func() time.Time { return now })
	ownerID := uuid.NewString()

	createRR := reqAs(t, mux, ownerID, PlatformRoleUser, "POST", "/api/orgs", map[string]any{
		"name": "Spiral Cartographers",
		"kind": KindWorkspace,
	})
	var created struct {
		Org Org `json:"org"`
	}
	_ = json.Unmarshal(createRR.Body.Bytes(), &created)

	// Create signed 2-hour read-only guest share.
	shRR := reqAs(t, mux, ownerID, PlatformRoleUser, "POST", "/api/shares", map[string]any{
		"orgId":        created.Org.ID,
		"resourceType": "galaxy",
		"resourceId":   "gal_andromeda_42",
		"label":        "Public Star Chart",
		"ttlHours":     2,
	})
	if shRR.Code != http.StatusCreated {
		t.Fatalf("create share failed: %d %s", shRR.Code, shRR.Body.String())
	}
	var shResp CreatedGuestShare
	_ = json.Unmarshal(shRR.Body.Bytes(), &shResp)
	if shResp.Token == "" {
		t.Fatalf("expected non-empty signed share token")
	}

	// Public unauthenticated resolve succeeds.
	resRR := reqAs(t, mux, "", "", "GET", "/api/shares/"+shResp.Token, nil)
	if resRR.Code != http.StatusOK {
		t.Fatalf("resolve share failed: %d %s", resRR.Code, resRR.Body.String())
	}

	// Tampered token fails.
	if badRR := reqAs(t, mux, "", "", "GET", "/api/shares/"+shResp.Token+"tamper", nil); badRR.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for tampered share token, got %d", badRR.Code)
	}

	// Revoke share immediately invalidates token.
	revRR := reqAs(t, mux, ownerID, PlatformRoleUser, "DELETE", "/api/shares/"+shResp.Share.ID, nil)
	if revRR.Code != http.StatusOK {
		t.Fatalf("revoke share failed: %d %s", revRR.Code, revRR.Body.String())
	}
	if afterRev := reqAs(t, mux, "", "", "GET", "/api/shares/"+shResp.Token, nil); afterRev.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after share revoke, got %d", afterRev.Code)
	}

	// Create another 1-hour share and advance clock past expiry.
	sh2RR := reqAs(t, mux, ownerID, PlatformRoleUser, "POST", "/api/shares", map[string]any{
		"orgId":        created.Org.ID,
		"resourceType": "system",
		"resourceId":   "sys_kepler_9",
		"ttlHours":     1,
	})
	var sh2 CreatedGuestShare
	_ = json.Unmarshal(sh2RR.Body.Bytes(), &sh2)
	now = now.Add(2 * time.Hour)
	if expRR := reqAs(t, mux, "", "", "GET", "/api/shares/"+sh2.Token, nil); expRR.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after share expiry, got %d", expRR.Code)
	}
}

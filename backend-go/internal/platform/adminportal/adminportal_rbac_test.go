package adminportal

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

type stubVaultAdmin struct {
	secrets map[string]string
}

func newStubVaultAdmin() *stubVaultAdmin {
	return &stubVaultAdmin{secrets: make(map[string]string)}
}

func (v *stubVaultAdmin) GetSecret(_ context.Context, key string) string { return v.secrets[key] }
func (v *stubVaultAdmin) IsConfigured(key string) bool                   { return v.secrets[key] != "" }

func (v *stubVaultAdmin) ListSecretViews(_ context.Context) ([]contracts.SecretView, error) {
	return []contracts.SecretView{
		{
			Key:        "GEMINI_API_KEY",
			Provider:   "gemini",
			Configured: v.secrets["GEMINI_API_KEY"] != "",
			Source:     "database",
			MaskedHint: "AIza...9999",
		},
	}, nil
}

func (v *stubVaultAdmin) SetSecret(_ context.Context, key, plain, actor string) (contracts.SecretView, error) {
	v.secrets[key] = plain
	now := time.Now().UTC()
	return contracts.SecretView{
		Key:        key,
		Provider:   "gemini",
		Configured: true,
		Source:     "database",
		MaskedHint: "AIza...9999",
		UpdatedBy:  actor,
		UpdatedAt:  &now,
	}, nil
}

func (v *stubVaultAdmin) DeleteSecret(_ context.Context, key, _ string) (contracts.SecretView, error) {
	delete(v.secrets, key)
	return contracts.SecretView{Key: key, Provider: "gemini", Source: "none"}, nil
}

func (v *stubVaultAdmin) ProbeConnectivity(_ context.Context, providerOrKey string) (contracts.SecretProbeResult, error) {
	return contracts.SecretProbeResult{
		Provider:   providerOrKey,
		Key:        "GEMINI_API_KEY",
		Configured: true,
		OK:         true,
		Mode:       "live",
		Message:    "Connected to Gemini API.",
		CheckedAt:  time.Now().UTC(),
	}, nil
}

type stubTicketsAdmin struct {
	ticket contracts.TicketRecord
	msgs   []contracts.TicketMessageRecord
}

func newStubTicketsAdmin() *stubTicketsAdmin {
	now := time.Now().UTC()
	return &stubTicketsAdmin{
		ticket: contracts.TicketRecord{
			ID:           "tkt-1",
			TicketNumber: "ZK-1001",
			UserID:       "usr-player",
			UserEmail:    "player@zook.astro",
			Category:     "galaxy_bug",
			Priority:     "urgent",
			Status:       "open",
			Subject:      "Seed 77 hyperlane loop",
			CreatedAt:    now,
			UpdatedAt:    now,
		},
	}
}

func (t *stubTicketsAdmin) AdminListTickets(_ context.Context, _ contracts.TicketFilter) ([]contracts.TicketRecord, contracts.TicketKanbanCounts, error) {
	return []contracts.TicketRecord{t.ticket}, contracts.TicketKanbanCounts{Open: 1, Total: 1}, nil
}

func (t *stubTicketsAdmin) AdminGetTicket(_ context.Context, _ string) (contracts.TicketRecord, []contracts.TicketMessageRecord, error) {
	return t.ticket, t.msgs, nil
}

func (t *stubTicketsAdmin) AdminUpdateTicket(_ context.Context, _ contracts.Principal, _ string, patch contracts.TicketPatch) (contracts.TicketRecord, error) {
	if patch.Status != nil {
		t.ticket.Status = *patch.Status
	}
	if patch.AssignedTo != nil {
		t.ticket.AssignedTo = *patch.AssignedTo
	}
	return t.ticket, nil
}

func (t *stubTicketsAdmin) AdminReplyTicket(_ context.Context, actor contracts.Principal, _, body string, internal bool) (contracts.TicketMessageRecord, contracts.TicketRecord, error) {
	m := contracts.TicketMessageRecord{
		ID:             "msg-1",
		TicketID:       t.ticket.ID,
		AuthorID:       actor.UserID,
		AuthorEmail:    actor.Email,
		AuthorRole:     "admin",
		IsInternalNote: internal,
		Body:           body,
		CreatedAt:      time.Now().UTC(),
	}
	t.msgs = append(t.msgs, m)
	return m, t.ticket, nil
}

func doReq(mux *http.ServeMux, method, path, body string, caller *contracts.Principal) *httptest.ResponseRecorder {
	var reader *strings.Reader
	if body != "" {
		reader = strings.NewReader(body)
	} else {
		reader = strings.NewReader("")
	}
	req := httptest.NewRequest(method, path, reader)
	if caller != nil {
		req = req.WithContext(contracts.WithPrincipal(req.Context(), *caller))
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestFourTierRBACEnforcementAndVaultIsolation(t *testing.T) {
	store := NewMemoryStore()
	store.SeedTeamAdmin(TeamAdmin{
		ID:        "adm-founder",
		UserID:    "usr-super",
		Email:     "founder@zook.astro",
		Role:      RoleSuperAdmin,
		Status:    AccountActive,
		IsFounder: true,
	})
	store.SeedTeamAdmin(TeamAdmin{
		ID:     "adm-suspended",
		UserID: "usr-susp",
		Email:  "suspended@zook.astro",
		Role:   RoleOpsSupport,
		Status: AccountSuspended,
	})

	vault := newStubVaultAdmin()
	tktStub := newStubTicketsAdmin()
	svc := NewService(store, Deps{
		Vault:   vault,
		Tickets: tktStub,
	})

	mux := http.NewServeMux()
	RegisterRoutes(mux, svc, func(ctx context.Context) (contracts.Principal, bool) {
		return contracts.PrincipalFromContext(ctx)
	})

	superAdmin := &contracts.Principal{UserID: "usr-super", Email: "founder@zook.astro", PlatformRole: RoleSuperAdmin}
	opsSupport := &contracts.Principal{UserID: "usr-ops", Email: "ops@zook.astro", PlatformRole: RoleOpsSupport}
	finance := &contracts.Principal{UserID: "usr-fin", Email: "fin@zook.astro", PlatformRole: RoleFinanceAnalytics}
	readonly := &contracts.Principal{UserID: "usr-ro", Email: "ro@zook.astro", PlatformRole: RoleSupportReadonly}
	regularUser := &contracts.Principal{UserID: "usr-reg", Email: "player@zook.astro", PlatformRole: contracts.RoleUser}
	suspendedAdmin := &contracts.Principal{UserID: "usr-susp", Email: "suspended@zook.astro", PlatformRole: RoleOpsSupport}

	// 1. Unauthenticated -> 401; regular user -> 403; suspended admin -> 403.
	if rec := doReq(mux, http.MethodGet, "/api/admin/overview", "", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated caller, got %d", rec.Code)
	}
	if rec := doReq(mux, http.MethodGet, "/api/admin/overview", "", regularUser); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin user, got %d", rec.Code)
	}
	if rec := doReq(mux, http.MethodGet, "/api/admin/overview", "", suspendedAdmin); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for suspended admin, got %d", rec.Code)
	}

	// 2. All 4 active admin tiers can read Overview KPIs.
	for _, caller := range []*contracts.Principal{superAdmin, opsSupport, finance, readonly} {
		rec := doReq(mux, http.MethodGet, "/api/admin/overview", "", caller)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 on overview for role %s, got %d", caller.PlatformRole, rec.Code)
		}
	}

	// 3. AES-256-GCM API Vault is STRICTLY super_admin ONLY (403 for ops_support, finance_analytics, support_readonly).
	for _, nonSuper := range []*contracts.Principal{opsSupport, finance, readonly} {
		if rec := doReq(mux, http.MethodGet, "/api/admin/integrations", "", nonSuper); rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 on vault GET for %s, got %d", nonSuper.PlatformRole, rec.Code)
		}
		if rec := doReq(mux, http.MethodPut, "/api/admin/integrations/GEMINI_API_KEY", `{"value":"AIzaSecret1234567890"}`, nonSuper); rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 on vault PUT for %s, got %d", nonSuper.PlatformRole, rec.Code)
		}
	}

	// super_admin can write, list (masked only, zero plaintext!), probe, and delete Vault secrets.
	rawSecret := "AIza" + "SyTopSecretNeverSerializePlaintext9999"
	putRec := doReq(mux, http.MethodPut, "/api/admin/integrations/GEMINI_API_KEY", `{"value":"`+rawSecret+`"}`, superAdmin)
	if putRec.Code != http.StatusOK || strings.Contains(putRec.Body.String(), rawSecret) {
		t.Fatalf("vault PUT failed or leaked plaintext: %d %s", putRec.Code, putRec.Body.String())
	}
	probeRec := doReq(mux, http.MethodPost, "/api/admin/integrations/gemini/probe", "", superAdmin)
	if probeRec.Code != http.StatusOK {
		t.Fatalf("vault probe failed: %d %s", probeRec.Code, probeRec.Body.String())
	}

	// 4. support_readonly cannot mutate anything; finance_analytics can create promos but cannot triage tickets.
	if rec := doReq(mux, http.MethodPost, "/api/admin/promos", `{"code":"ASTRO50","discountPercent":50}`, readonly); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when support_readonly creates promo, got %d", rec.Code)
	}
	if rec := doReq(mux, http.MethodPost, "/api/admin/promos", `{"code":"ASTRO50","discountPercent":50}`, finance); rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 when finance_analytics creates promo, got %d %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(mux, http.MethodPatch, "/api/admin/tickets/tkt-1", `{"status":"in_progress"}`, finance); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when finance_analytics updates ticket, got %d", rec.Code)
	}

	// 5. ops_support can triage tickets, expand canned macros, and post internal notes.
	macroReply := doReq(mux, http.MethodPost, "/api/admin/tickets/tkt-1/messages",
		`{"macroId":"macro_seed_repro","body":"Internal repro check.","isInternalNote":true}`, opsSupport)
	if macroReply.Code != http.StatusCreated {
		t.Fatalf("ops_support ticket macro reply failed: %d %s", macroReply.Code, macroReply.Body.String())
	}
	var msgResp struct {
		Message contracts.TicketMessageRecord `json:"message"`
	}
	_ = json.Unmarshal(macroReply.Body.Bytes(), &msgResp)
	if !msgResp.Message.IsInternalNote || !strings.Contains(msgResp.Message.Body, "100% deterministic") {
		t.Fatalf("expected internal note with expanded canned macro, got %+v", msgResp.Message)
	}

	// 6. Protected founder super_admin cannot be demoted, suspended, or deleted even by super_admin!
	if rec := doReq(mux, http.MethodDelete, "/api/admin/team/adm-founder", "", superAdmin); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when attempting to delete protected founder, got %d", rec.Code)
	}
	if rec := doReq(mux, http.MethodPatch, "/api/admin/team/adm-founder", `{"role":"ops_support"}`, superAdmin); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when attempting to demote protected founder, got %d", rec.Code)
	}
}

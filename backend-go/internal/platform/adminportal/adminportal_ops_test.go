package adminportal

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

type stubBillingAdmin struct {
	plans map[string]contracts.CatalogPlan
}

func newStubBillingAdmin() *stubBillingAdmin {
	return &stubBillingAdmin{
		plans: map[string]contracts.CatalogPlan{
			"free": {ID: "free", Name: "Explorer Free", Active: true},
			"pro":  {ID: "pro", Name: "Astrophysicist Pro", MonthlyPriceUSD: 14, Active: true},
		},
	}
}

func (b *stubBillingAdmin) ListActivePlans(_ context.Context) ([]contracts.CatalogPlan, error) {
	return b.ListAllPlans(context.Background())
}

func (b *stubBillingAdmin) GetPlan(_ context.Context, id string) (contracts.CatalogPlan, bool, error) {
	p, ok := b.plans[id]
	return p, ok, nil
}

func (b *stubBillingAdmin) ListAllPlans(_ context.Context) ([]contracts.CatalogPlan, error) {
	out := make([]contracts.CatalogPlan, 0, len(b.plans))
	for _, p := range b.plans {
		out = append(out, p)
	}
	return out, nil
}

func (b *stubBillingAdmin) UpsertPlan(_ context.Context, p contracts.CatalogPlan, actor string) (contracts.CatalogPlan, error) {
	p.UpdatedBy = actor
	p.UpdatedAt = time.Now().UTC()
	b.plans[p.ID] = p
	return p, nil
}

func (b *stubBillingAdmin) DeleteOrArchivePlan(_ context.Context, id, _ string) (bool, error) {
	p, ok := b.plans[id]
	if !ok {
		return false, ErrNotFound
	}
	p.Active = false
	p.Archived = true
	b.plans[id] = p
	return true, nil
}

type sampleVerticalModule struct{}

func (sampleVerticalModule) ID() string { return "xenobiology" }
func (sampleVerticalModule) Subscribe(_ *eventbus.Bus) {}
func (sampleVerticalModule) RegisterRoutes(mux *http.ServeMux, _ core.Deps) {
	mux.HandleFunc("GET /api/xenobiology/species", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"species":"flora_aurora"}`))
	})
}

func TestCapabilitiesKillSwitchPlansThemesQACleanupAndImmutableAudit(t *testing.T) {
	store := NewMemoryStore()
	store.SeedUser(AdminUser{ID: "usr-real", Email: "astronomer@zook.astro", DisplayName: "Real Player"})
	store.SeedUser(AdminUser{ID: "usr-qa-1", Email: "bot1@qa.zook.local", DisplayName: "QA Bot 1", IsQA: true})
	store.SeedUser(AdminUser{ID: "usr-qa-2", Email: "ci+qa@zook.astro", DisplayName: "QA Bot 2"})
	store.SeedLobby(LobbySummary{ID: "org-alpha", Name: "Alpha Centauri Lobby", OwnerID: "usr-real", IsMultiplayer: true, QuotaUnits: 50, BudgetCapUSD: 8.0})

	billingStub := newStubBillingAdmin()
	bus := eventbus.New()
	svc := NewService(store, Deps{
		Billing:   billingStub,
		Publisher: bus,
	})

	// Mount both Admin Center HQ routes AND a vertical module governed by svc as CapabilityChecker!
	mux := http.NewServeMux()
	RegisterRoutes(mux, svc, nil)

	reg := core.NewModuleRegistry(svc)
	if err := reg.Register(sampleVerticalModule{}); err != nil {
		t.Fatalf("reg.Register: %v", err)
	}
	reg.Mount(mux, core.Deps{Bus: bus, Capabilities: svc})

	superAdmin := &contracts.Principal{UserID: "usr-super", Email: "founder@zook.astro", PlatformRole: RoleSuperAdmin}
	opsSupport := &contracts.Principal{UserID: "usr-ops", Email: "ops@zook.astro", PlatformRole: RoleOpsSupport}

	// 1. Public unauthenticated capabilities & theme-defaults endpoints succeed.
	if rec := doReq(mux, http.MethodGet, "/api/settings/capabilities", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/settings/capabilities failed: %d", rec.Code)
	}
	if rec := doReq(mux, http.MethodGet, "/api/settings/theme-defaults", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/settings/theme-defaults failed: %d", rec.Code)
	}

	// 2. Live Capability Kill-Switch toggled via Admin HQ immediately blocks vertical module route with 503!
	if rec := doReq(mux, http.MethodGet, "/api/xenobiology/species", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 while xenobiology is GA, got %d", rec.Code)
	}
	// ops_support cannot toggle kill-switch (403).
	if rec := doReq(mux, http.MethodPost, "/api/admin/capabilities/xenobiology/status", `{"status":"DISABLED"}`, opsSupport); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when ops_support toggles kill-switch, got %d", rec.Code)
	}
	// super_admin toggles xenobiology -> DISABLED.
	if rec := doReq(mux, http.MethodPost, "/api/admin/capabilities/xenobiology/status", `{"status":"DISABLED"}`, superAdmin); rec.Code != http.StatusOK {
		t.Fatalf("super_admin kill-switch disable failed: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(mux, http.MethodGet, "/api/xenobiology/species", "", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on disabled vertical module, got %d", rec.Code)
	}
	// Re-enable to BETA -> 200 OK.
	if rec := doReq(mux, http.MethodPost, "/api/admin/capabilities/xenobiology/status", `{"status":"beta"}`, superAdmin); rec.Code != http.StatusOK {
		t.Fatalf("super_admin kill-switch beta failed: %d", rec.Code)
	}
	if rec := doReq(mux, http.MethodGet, "/api/xenobiology/species", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after re-enabling xenobiology to BETA, got %d", rec.Code)
	}

	// 3. Comp account creation, Lobby budget boost, and QA user cleanup hook.
	compRec := doReq(mux, http.MethodPost, "/api/admin/users/comp",
		`{"email":"reviewer@nasa.gov","displayName":"NASA Reviewer","planOverride":"multiplayer_host","compNote":"Press preview"}`, opsSupport)
	if compRec.Code != http.StatusCreated {
		t.Fatalf("comp user creation failed: %d %s", compRec.Code, compRec.Body.String())
	}

	boostRec := doReq(mux, http.MethodPost, "/api/admin/lobbies/org-alpha/budget",
		`{"addUnits":200,"addBudgetUsd":12.50,"reason":"Tournament finals"}`, opsSupport)
	if boostRec.Code != http.StatusOK {
		t.Fatalf("lobby budget boost failed: %d %s", boostRec.Code, boostRec.Body.String())
	}

	qaRec := doReq(mux, http.MethodPost, "/api/admin/qa-cleanup", "", superAdmin)
	if qaRec.Code != http.StatusOK {
		t.Fatalf("QA cleanup failed: %d %s", qaRec.Code, qaRec.Body.String())
	}
	var cleanupOut QACleanupResult
	_ = json.Unmarshal(qaRec.Body.Bytes(), &cleanupOut)
	if cleanupOut.DeletedUsers != 2 {
		t.Fatalf("expected 2 QA users cleaned, got %+v", cleanupOut)
	}

	// 4. Plans CRUD, Theme & Accessibility defaults, Team RBAC matrix, and immutable Audit Logs.
	planRec := doReq(mux, http.MethodPost, "/api/admin/billing/plans",
		`{"id":"enterprise_lab","name":"Research Lab","monthlyPriceUsd":99,"active":true}`, superAdmin)
	if planRec.Code != http.StatusCreated {
		t.Fatalf("POST /api/admin/billing/plans failed: %d %s", planRec.Code, planRec.Body.String())
	}

	themeRec := doReq(mux, http.MethodPut, "/api/admin/theme-defaults",
		`{"appearance":"obsidian_void","visionMode":"okabe_ito","uiScale":1.15,"reducedMotion":true,"highContrastLabels":true}`, superAdmin)
	if themeRec.Code != http.StatusOK {
		t.Fatalf("PUT /api/admin/theme-defaults failed: %d %s", themeRec.Code, themeRec.Body.String())
	}

	teamRec := doReq(mux, http.MethodGet, "/api/admin/team", "", opsSupport)
	if teamRec.Code != http.StatusOK {
		t.Fatalf("GET /api/admin/team failed: %d", teamRec.Code)
	}

	auditRec := doReq(mux, http.MethodGet, "/api/admin/audit-logs?limit=50", "", opsSupport)
	if auditRec.Code != http.StatusOK {
		t.Fatalf("GET /api/admin/audit-logs failed: %d", auditRec.Code)
	}
	var auditPayload struct {
		AuditLogs []contracts.AuditEntry `json:"auditLogs"`
	}
	_ = json.Unmarshal(auditRec.Body.Bytes(), &auditPayload)
	if len(auditPayload.AuditLogs) < 6 {
		t.Fatalf("expected >= 6 immutable audit log entries for all mutations, got %d", len(auditPayload.AuditLogs))
	}
}

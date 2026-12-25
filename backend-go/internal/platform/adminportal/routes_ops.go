package adminportal

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

func registerOpsRoutes(mux *http.ServeMux, svc *Service, extract PrincipalExtractor) {
	// 6. AI Telemetry Spend Breakdown
	mux.HandleFunc("GET /api/admin/ai-telemetry", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		days := 30
		if raw := strings.TrimSpace(r.URL.Query().Get("days")); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n <= 0 {
				writeAdminErr(w, fmt.Errorf("%w: days must be positive", ErrInvalidInput))
				return
			}
			days = n
		}
		rep, err := svc.GetAITelemetry(r.Context(), caller, days)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, rep)
	})

	// 7. Plans & Pricing CRUD
	plansListHandler := func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		plans, err := svc.ListPlans(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"plans": plans})
	}
	mux.HandleFunc("GET /api/admin/billing/catalog", plansListHandler)
	mux.HandleFunc("GET /api/admin/plans", plansListHandler)

	mux.HandleFunc("POST /api/admin/billing/plans", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var pl contracts.CatalogPlan
		if err := decodeJSON(w, r, &pl); err != nil {
			writeAdminErr(w, err)
			return
		}
		saved, err := svc.SavePlan(r.Context(), caller, pl)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"plan": saved})
	})

	mux.HandleFunc("PUT /api/admin/billing/plans/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var pl contracts.CatalogPlan
		if err := decodeJSON(w, r, &pl); err != nil {
			writeAdminErr(w, err)
			return
		}
		pl.ID = r.PathValue("id")
		saved, err := svc.SavePlan(r.Context(), caller, pl)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"plan": saved})
	})

	mux.HandleFunc("DELETE /api/admin/billing/plans/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		archived, err := svc.ArchivePlan(r.Context(), caller, r.PathValue("id"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":       true,
			"id":       r.PathValue("id"),
			"archived": archived,
		})
	})

	// 8. System Health
	mux.HandleFunc("GET /api/admin/system-health", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		snap, err := svc.GetSystemHealth(r.Context(), caller, r.URL.Query().Get("window"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, snap)
	})

	// 9. AES-256-GCM API Vault Routes (STRICTLY super_admin ONLY)
	listVaultHandler := func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		keys, err := svc.ListVaultSecrets(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"keys": keys})
	}
	mux.HandleFunc("GET /api/admin/integrations", listVaultHandler)
	mux.HandleFunc("GET /api/admin/vault", listVaultHandler)

	mux.HandleFunc("PUT /api/admin/integrations/{key}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var payload struct {
			Value string `json:"value"`
		}
		if err := decodeJSON(w, r, &payload); err != nil {
			writeAdminErr(w, err)
			return
		}
		view, err := svc.SetVaultSecret(r.Context(), caller, r.PathValue("key"), payload.Value)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, view)
	})

	mux.HandleFunc("DELETE /api/admin/integrations/{key}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		view, err := svc.DeleteVaultSecret(r.Context(), caller, r.PathValue("key"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, view)
	})

	probeVaultHandler := func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		res, err := svc.ProbeVaultIntegration(r.Context(), caller, r.PathValue("key"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	}
	mux.HandleFunc("POST /api/admin/integrations/{key}/probe", probeVaultHandler)
	mux.HandleFunc("POST /api/admin/integrations/{key}/test", probeVaultHandler)

	// 10. Capability Kill-Switches (`GA` / `BETA` / `DISABLED`)
	mux.HandleFunc("GET /api/admin/capabilities", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		caps, err := svc.ListAdminCapabilities(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"capabilities": caps})
	})

	updateCapHandler := func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var payload struct {
			Status string `json:"status"`
		}
		if err := decodeJSON(w, r, &payload); err != nil {
			writeAdminErr(w, err)
			return
		}
		updated, err := svc.UpdateCapabilityStatus(r.Context(), caller, r.PathValue("id"), payload.Status)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, updated)
	}
	mux.HandleFunc("POST /api/admin/capabilities/{id}/status", updateCapHandler)
	mux.HandleFunc("PATCH /api/admin/capabilities/{id}", updateCapHandler)

	// 11. Team RBAC Summary & Roster Management
	mux.HandleFunc("GET /api/admin/team", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		team, matrix, err := svc.ListTeam(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"team":       team,
			"roleMatrix": matrix,
		})
	})

	mux.HandleFunc("POST /api/admin/team", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var in TeamAdminInput
		if err := decodeJSON(w, r, &in); err != nil {
			writeAdminErr(w, err)
			return
		}
		created, err := svc.CreateTeamMember(r.Context(), caller, in)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"member": created})
	})

	mux.HandleFunc("PATCH /api/admin/team/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var patch TeamAdminPatch
		if err := decodeJSON(w, r, &patch); err != nil {
			writeAdminErr(w, err)
			return
		}
		updated, err := svc.UpdateTeamMember(r.Context(), caller, r.PathValue("id"), patch)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"member": updated})
	})

	mux.HandleFunc("DELETE /api/admin/team/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		if err := svc.DeleteTeamMember(r.Context(), caller, r.PathValue("id")); err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": r.PathValue("id")})
	})

	// 12. Immutable Admin Audit Logs & Theme Defaults
	mux.HandleFunc("GET /api/admin/audit-logs", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		limit := 100
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 {
				limit = n
			}
		}
		logs, err := svc.ListAuditLogs(r.Context(), caller, AuditFilter{
			Action: r.URL.Query().Get("action"),
			Limit:  limit,
		})
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"auditLogs": logs})
	})

	mux.HandleFunc("GET /api/admin/theme-defaults", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		td, err := svc.GetAdminThemeDefaults(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, td)
	})

	mux.HandleFunc("PUT /api/admin/theme-defaults", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var td ThemeDefaults
		if err := decodeJSON(w, r, &td); err != nil {
			writeAdminErr(w, err)
			return
		}
		saved, err := svc.SaveThemeDefaults(r.Context(), caller, td)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, saved)
	})
}

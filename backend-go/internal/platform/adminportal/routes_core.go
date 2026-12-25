package adminportal

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const maxAdminBodyBytes = 1 << 20 // 1 MiB

// RegisterPublicRoutes mounts unauthenticated public settings routes:
//   - GET /api/settings/capabilities
//   - GET /api/settings/theme-defaults
func RegisterPublicRoutes(mux *http.ServeMux, svc *Service) {
	if mux == nil || svc == nil {
		return
	}

	mux.HandleFunc("GET /api/settings/capabilities", func(w http.ResponseWriter, r *http.Request) {
		caps, err := svc.ListPublicCapabilities(r.Context())
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"capabilities": caps,
		})
	})

	mux.HandleFunc("GET /api/settings/theme-defaults", func(w http.ResponseWriter, r *http.Request) {
		td, err := svc.GetPublicThemeDefaults(r.Context())
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, td)
	})
}

// RegisterRoutes mounts all `/api/admin/*` endpoints plus public `/api/settings/*`
// endpoints onto mux using the injectable PrincipalExtractor.
func RegisterRoutes(mux *http.ServeMux, svc *Service, extract PrincipalExtractor) {
	if mux == nil || svc == nil {
		return
	}
	RegisterPublicRoutes(mux, svc)

	// 1. Executive Overview KPIs
	mux.HandleFunc("GET /api/admin/overview", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		kpi, err := svc.GetOverview(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"overview": kpi,
		})
	})

	// 2. Users, Comp Accounts & QA Cleanup
	mux.HandleFunc("GET /api/admin/users", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		users, err := svc.ListUsers(r.Context(), caller, r.URL.Query().Get("q"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"users": users})
	})

	mux.HandleFunc("PATCH /api/admin/users/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var patch UserPatch
		if err := decodeJSON(w, r, &patch); err != nil {
			writeAdminErr(w, err)
			return
		}
		updated, err := svc.UpdateUser(r.Context(), caller, r.PathValue("id"), patch)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"user": updated})
	})

	mux.HandleFunc("POST /api/admin/users/comp", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var in CompUserInput
		if err := decodeJSON(w, r, &in); err != nil {
			writeAdminErr(w, err)
			return
		}
		created, err := svc.CreateCompUser(r.Context(), caller, in)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"user": created})
	})

	mux.HandleFunc("DELETE /api/admin/users/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		if err := svc.DeleteUser(r.Context(), caller, r.PathValue("id")); err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": r.PathValue("id")})
	})

	qaCleanupHandler := func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		res, err := svc.RunQACleanup(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	}
	mux.HandleFunc("POST /api/admin/qa-cleanup", qaCleanupHandler)
	mux.HandleFunc("POST /api/admin/demo-data/cleanup", qaCleanupHandler)

	// 3. Workspaces / Multiplayer Lobbies & Budget Boosts
	lobbiesListHandler := func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		lobbies, err := svc.ListLobbies(r.Context(), caller, r.URL.Query().Get("q"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"lobbies": lobbies})
	}
	mux.HandleFunc("GET /api/admin/lobbies", lobbiesListHandler)
	mux.HandleFunc("GET /api/admin/orgs", lobbiesListHandler)

	mux.HandleFunc("POST /api/admin/lobbies/{id}/budget", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var in LobbyBudgetBoostInput
		if err := decodeJSON(w, r, &in); err != nil {
			writeAdminErr(w, err)
			return
		}
		updated, err := svc.BoostLobbyBudget(r.Context(), caller, r.PathValue("id"), in)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"lobby": updated})
	})

	// 4. Promo Codes CRUD
	mux.HandleFunc("GET /api/admin/promos", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		promos, err := svc.ListPromos(r.Context(), caller)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"promos": promos})
	})

	mux.HandleFunc("POST /api/admin/promos", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var in PromoInput
		if err := decodeJSON(w, r, &in); err != nil {
			writeAdminErr(w, err)
			return
		}
		created, err := svc.CreatePromo(r.Context(), caller, in)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"promo": created})
	})

	mux.HandleFunc("PATCH /api/admin/promos/{code}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var patch PromoPatch
		if err := decodeJSON(w, r, &patch); err != nil {
			writeAdminErr(w, err)
			return
		}
		updated, err := svc.UpdatePromo(r.Context(), caller, r.PathValue("code"), patch)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"promo": updated})
	})

	mux.HandleFunc("DELETE /api/admin/promos/{code}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		if err := svc.DeletePromo(r.Context(), caller, r.PathValue("code")); err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "code": strings.ToUpper(r.PathValue("code"))})
	})

	// 5. Support Tickets Kanban + Canned Macros + Internal Notes
	mux.HandleFunc("GET /api/admin/tickets", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		q := r.URL.Query()
		list, counts, macros, err := svc.ListTickets(r.Context(), caller, contracts.TicketFilter{
			Status:   q.Get("status"),
			Priority: q.Get("priority"),
			Category: q.Get("category"),
			Query:    q.Get("q"),
		})
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"tickets": list,
			"counts":  counts,
			"macros":  macros,
		})
	})

	mux.HandleFunc("GET /api/admin/tickets/macros", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		if _, err := svc.Authorize(r.Context(), caller); err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"macros": DefaultCannedMacros()})
	})

	mux.HandleFunc("GET /api/admin/tickets/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		t, msgs, err := svc.GetTicket(r.Context(), caller, r.PathValue("id"))
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ticket":   t,
			"messages": msgs,
		})
	})

	mux.HandleFunc("PATCH /api/admin/tickets/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var patch contracts.TicketPatch
		if err := decodeJSON(w, r, &patch); err != nil {
			writeAdminErr(w, err)
			return
		}
		updated, err := svc.UpdateTicket(r.Context(), caller, r.PathValue("id"), patch)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ticket": updated})
	})

	mux.HandleFunc("POST /api/admin/tickets/{id}/messages", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := extractCaller(extract, r)
		if !ok {
			writeAdminErr(w, ErrUnauthorized)
			return
		}
		var payload struct {
			Body           string `json:"body"`
			MacroID        string `json:"macroId"`
			IsInternalNote bool   `json:"isInternalNote"`
		}
		if err := decodeJSON(w, r, &payload); err != nil {
			writeAdminErr(w, err)
			return
		}
		msg, updated, err := svc.ReplyTicket(r.Context(), caller, r.PathValue("id"), payload.Body, payload.MacroID, payload.IsInternalNote)
		if err != nil {
			writeAdminErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"message": msg,
			"ticket":  updated,
		})
	})

	registerOpsRoutes(mux, svc, extract)
}

func extractCaller(extract PrincipalExtractor, r *http.Request) (contracts.Principal, bool) {
	if extract != nil {
		p, ok := extract(r.Context())
		return p, ok && p.IsAuthenticated()
	}
	p, ok := contracts.PrincipalFromContext(r.Context())
	return p, ok && p.IsAuthenticated()
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	if r.Body == nil {
		return fmt.Errorf("%w: request body is required", ErrInvalidInput)
	}
	limited := http.MaxBytesReader(w, r.Body, maxAdminBodyBytes)
	defer limited.Close()

	if err := json.NewDecoder(limited).Decode(dst); err != nil {
		return fmt.Errorf("%w: malformed JSON payload", ErrInvalidInput)
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeAdminErr(w http.ResponseWriter, err error) {
	status := http.StatusInternalServerError
	switch {
	case errors.Is(err, ErrUnauthorized):
		status = http.StatusUnauthorized
	case errors.Is(err, ErrForbidden), errors.Is(err, ErrProtectedFounder):
		status = http.StatusForbidden
	case errors.Is(err, ErrNotFound):
		status = http.StatusNotFound
	case errors.Is(err, ErrConflict):
		status = http.StatusConflict
	case errors.Is(err, ErrVaultUnconfigured):
		status = http.StatusServiceUnavailable
	case errors.Is(err, ErrInvalidInput):
		status = http.StatusBadRequest
	}
	writeJSON(w, status, map[string]any{
		"error":  err.Error(),
		"status": status,
	})
}

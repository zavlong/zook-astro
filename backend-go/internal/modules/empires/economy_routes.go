package empires

import (
	"net/http"
	"strconv"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

func (h *routeHandler) registerEconomyRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/empires/{empireId}/economy", h.requireAuth(h.handleGetEmpireEconomy))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/turns/ready", h.requireAuth(h.handleSetTurnReady))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/turns/advance", h.requireAuth(h.handleAdvanceTurn))
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/turns/history", h.requireAuth(h.handleGetTurnHistory))
}

func (h *routeHandler) handleGetEmpireEconomy(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	resp, err := h.svc.GetEmpireEconomy(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *routeHandler) handleSetTurnReady(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		Ready bool `json:"ready"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	resp, err := h.svc.SetTurnReady(r.Context(), p, r.PathValue("galaxyId"), body.Ready)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *routeHandler) handleAdvanceTurn(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		TriggerKind string `json:"triggerKind"`
	}
	_ = decodeOptionalJSON(r, &body)
	resp, err := h.svc.AdvanceTurn(r.Context(), p, r.PathValue("galaxyId"), body.TriggerKind)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *routeHandler) handleGetTurnHistory(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			limit = parsed
		}
	}
	resp, err := h.svc.GetTurnHistory(r.Context(), p, r.PathValue("galaxyId"), limit)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

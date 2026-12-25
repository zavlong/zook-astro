package empires

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

type routeHandler struct {
	svc  *Service
	auth contracts.AuthContext
}

func registerRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	h := &routeHandler{svc: svc, auth: auth}

	// Global / standalone empire routes
	mux.HandleFunc("GET /api/empires", h.requireAuth(h.handleListEmpires))
	mux.HandleFunc("POST /api/empires", h.requireAuth(h.handleCreateEmpire))
	mux.HandleFunc("GET /api/empires/export", h.requireAuth(h.handleExportEmpires))
	mux.HandleFunc("POST /api/empires/import", h.requireAuth(h.handleImportEmpires))
	mux.HandleFunc("GET /api/empires/{empireId}", h.requireAuth(h.handleGetEmpire))
	mux.HandleFunc("PATCH /api/empires/{empireId}", h.requireAuth(h.handleUpdateEmpire))
	mux.HandleFunc("PUT /api/empires/{empireId}", h.requireAuth(h.handleUpdateEmpire))
	mux.HandleFunc("DELETE /api/empires/{empireId}", h.requireAuth(h.handleDeleteEmpire))

	// Empire-scoped territory claim routes
	mux.HandleFunc("POST /api/empires/{empireId}/systems/claim", h.requireAuth(h.handleClaimSystemBody))
	mux.HandleFunc("DELETE /api/empires/{empireId}/systems/{systemId}", h.requireAuth(h.handleUnclaimSystem))
	mux.HandleFunc("POST /api/empires/{empireId}/planets/claim", h.requireAuth(h.handleClaimPlanetBody))
	mux.HandleFunc("PATCH /api/empires/{empireId}/planets/{planetKey}/designation", h.requireAuth(h.handleUpdatePlanetDesignation))
	mux.HandleFunc("DELETE /api/empires/{empireId}/planets/{planetKey}", h.requireAuth(h.handleUnclaimPlanet))

	// Galaxy-scoped empire & claim routes
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/empires", h.requireAuth(h.handleListEmpires))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/empires", h.requireAuth(h.handleCreateEmpire))
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/empires/{empireId}", h.requireAuth(h.handleGetEmpire))
	mux.HandleFunc("PATCH /api/galaxies/{galaxyId}/empires/{empireId}", h.requireAuth(h.handleUpdateEmpire))
	mux.HandleFunc("PUT /api/galaxies/{galaxyId}/empires/{empireId}", h.requireAuth(h.handleUpdateEmpire))
	mux.HandleFunc("DELETE /api/galaxies/{galaxyId}/empires/{empireId}", h.requireAuth(h.handleDeleteEmpire))

	mux.HandleFunc("POST /api/galaxies/{galaxyId}/empires/{empireId}/systems/{systemId}/claim", h.requireAuth(h.handleClaimSystemPath))
	mux.HandleFunc("DELETE /api/galaxies/{galaxyId}/empires/{empireId}/systems/{systemId}/claim", h.requireAuth(h.handleUnclaimSystem))
	mux.HandleFunc("POST /api/galaxies/{galaxyId}/empires/{empireId}/planets/{planetKey}/claim", h.requireAuth(h.handleClaimPlanetPath))
	mux.HandleFunc("PATCH /api/galaxies/{galaxyId}/empires/{empireId}/planets/{planetKey}/designation", h.requireAuth(h.handleUpdatePlanetDesignation))
	mux.HandleFunc("DELETE /api/galaxies/{galaxyId}/empires/{empireId}/planets/{planetKey}/claim", h.requireAuth(h.handleUnclaimPlanet))

	// Galaxy-scoped alliance & diplomacy routes
	h.registerSocialRoutes(mux)
}

func (h *routeHandler) requireAuth(fn func(http.ResponseWriter, *http.Request, contracts.Principal)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok := contracts.ResolvePrincipal(r.Context(), h.auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", ErrUnauthorized.Error())
			return
		}
		fn(w, r, p)
	}
}

func (h *routeHandler) handleListEmpires(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	galaxyID := strings.TrimSpace(r.PathValue("galaxyId"))
	if galaxyID == "" {
		galaxyID = strings.TrimSpace(r.URL.Query().Get("galaxyId"))
	}
	list, err := h.svc.ListEmpires(r.Context(), p, galaxyID)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"empires": list})
}

func (h *routeHandler) handleCreateEmpire(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in CreateEmpireInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	if pathGalaxy := strings.TrimSpace(r.PathValue("galaxyId")); pathGalaxy != "" {
		in.GalaxyID = pathGalaxy
	}
	emp, err := h.svc.CreateEmpire(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"empire": emp})
}

func (h *routeHandler) handleGetEmpire(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	emp, err := h.svc.GetEmpire(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"empire": emp})
}

func (h *routeHandler) handleUpdateEmpire(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in UpdateEmpireInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	emp, err := h.svc.UpdateEmpire(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"), in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"empire": emp})
}

func (h *routeHandler) handleDeleteEmpire(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteEmpire(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleClaimSystemBody(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		GalaxyID    string `json:"galaxyId"`
		SystemID    string `json:"systemId"`
		SectorCoord string `json:"sectorCoord"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	claim, err := h.svc.ClaimSystem(r.Context(), p, body.GalaxyID, r.PathValue("empireId"), body.SystemID, body.SectorCoord)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"claim": claim})
}

func (h *routeHandler) handleClaimSystemPath(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		SectorCoord string `json:"sectorCoord"`
	}
	_ = decodeOptionalJSON(r, &body)
	claim, err := h.svc.ClaimSystem(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"), r.PathValue("systemId"), body.SectorCoord)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"claim": claim})
}

func (h *routeHandler) handleUnclaimSystem(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.UnclaimSystem(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"), r.PathValue("systemId")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleClaimPlanetBody(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		GalaxyID    string `json:"galaxyId"`
		SystemID    string `json:"systemId"`
		PlanetKey   string `json:"planetKey"`
		Designation string `json:"designation"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	claim, err := h.svc.ClaimPlanet(r.Context(), p, body.GalaxyID, r.PathValue("empireId"), body.SystemID, body.PlanetKey, body.Designation)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"claim": claim})
}

func (h *routeHandler) handleClaimPlanetPath(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		SystemID    string `json:"systemId"`
		Designation string `json:"designation"`
	}
	_ = decodeOptionalJSON(r, &body)
	claim, err := h.svc.ClaimPlanet(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"), body.SystemID, r.PathValue("planetKey"), body.Designation)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"claim": claim})
}

func (h *routeHandler) handleUpdatePlanetDesignation(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var body struct {
		Designation string `json:"designation"`
		Version     int    `json:"version"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
		return
	}
	claim, err := h.svc.UpdatePlanetDesignation(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"), r.PathValue("planetKey"), body.Designation, body.Version)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"claim": claim})
}

func (h *routeHandler) handleUnclaimPlanet(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.UnclaimPlanet(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("empireId"), r.PathValue("planetKey")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleExportEmpires(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	backup, err := h.svc.ExportBackup(r.Context(), p, r.URL.Query().Get("galaxyId"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, backup)
}

func (h *routeHandler) handleImportEmpires(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var backup ExportBackup
	if err := decodeJSON(r, &backup); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid backup JSON payload")
		return
	}
	imported, warnings, err := h.svc.ImportBackup(r.Context(), p, backup)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"empires":  imported,
		"imported": len(imported),
		"warnings": warnings,
	})
}

func writeDomainErr(w http.ResponseWriter, err error) {
	var claimConflict *ClaimConflictError
	if errors.As(err, &claimConflict) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": map[string]any{
				"code":    "claim_conflict",
				"message": claimConflict.Error(),
			},
			"currentOwner": claimConflict,
		})
		return
	}
	switch {
	case errors.Is(err, ErrUnauthorized):
		writeErr(w, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrVersionConflict):
		writeErr(w, http.StatusConflict, "version_conflict", err.Error())
	case errors.Is(err, ErrConflict):
		writeErr(w, http.StatusConflict, "conflict", err.Error())
	default:
		writeErr(w, http.StatusBadRequest, "bad_request", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("empty body")
	}
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4<<20)).Decode(dst)
}

func decodeOptionalJSON(r *http.Request, dst any) error {
	if r.Body == nil || r.ContentLength == 0 {
		return nil
	}
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]string{
			"code":    code,
			"message": msg,
		},
	})
}

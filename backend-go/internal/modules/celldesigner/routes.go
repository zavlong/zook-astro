package celldesigner

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

type routeHandler struct {
	svc  *Service
	auth contracts.AuthContext
}

func registerRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	h := &routeHandler{svc: svc, auth: auth}

	// CustomMolecule cloud library & community sharing
	mux.HandleFunc("GET /api/celldesigner/molecules", h.requireAuth(h.handleListMolecules))
	mux.HandleFunc("POST /api/celldesigner/molecules", h.requireAuth(h.handleCreateMolecule))
	mux.HandleFunc("POST /api/celldesigner/molecules/import", h.requireAuth(h.handleImportMolecules))
	mux.HandleFunc("GET /api/celldesigner/molecules/export", h.requireAuth(h.handleExportMolecules))
	mux.HandleFunc("GET /api/celldesigner/molecules/{id}", h.requireAuth(h.handleGetMolecule))
	mux.HandleFunc("PUT /api/celldesigner/molecules/{id}", h.requireAuth(h.handleUpdateMolecule))
	mux.HandleFunc("PATCH /api/celldesigner/molecules/{id}", h.requireAuth(h.handleUpdateMolecule))
	mux.HandleFunc("DELETE /api/celldesigner/molecules/{id}", h.requireAuth(h.handleDeleteMolecule))

	// Saved biochemistry & organelle loadouts
	mux.HandleFunc("GET /api/celldesigner/loadouts", h.requireAuth(h.handleListLoadouts))
	mux.HandleFunc("POST /api/celldesigner/loadouts", h.requireAuth(h.handleCreateLoadout))
	mux.HandleFunc("GET /api/celldesigner/loadouts/{id}", h.requireAuth(h.handleGetLoadout))
	mux.HandleFunc("PUT /api/celldesigner/loadouts/{id}", h.requireAuth(h.handleUpdateLoadout))
	mux.HandleFunc("PATCH /api/celldesigner/loadouts/{id}", h.requireAuth(h.handleUpdateLoadout))
	mux.HandleFunc("DELETE /api/celldesigner/loadouts/{id}", h.requireAuth(h.handleDeleteLoadout))

	// Phase 1D: Cell Stage saves, Community Showcase & Loadout Remix
	registerCellStageRoutes(mux, h)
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

func (h *routeHandler) handleListMolecules(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	list, err := h.svc.ListMolecules(r.Context(), p, ListFilter{
		Scope: q.Get("scope"),
		Role:  q.Get("role"),
		Query: q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"molecules": list})
}

func (h *routeHandler) handleCreateMolecule(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in MoleculeInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid molecule payload")
		return
	}
	rec, err := h.svc.CreateMolecule(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"molecule": rec})
}

func (h *routeHandler) handleGetMolecule(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	rec, err := h.svc.GetMolecule(r.Context(), p, r.PathValue("id"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"molecule": rec})
}

func (h *routeHandler) handleUpdateMolecule(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in MoleculeInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid molecule payload")
		return
	}
	rec, err := h.svc.UpdateMolecule(r.Context(), p, r.PathValue("id"), in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"molecule": rec})
}

func (h *routeHandler) handleDeleteMolecule(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteMolecule(r.Context(), p, r.PathValue("id")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleImportMolecules(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var raw json.RawMessage
	if err := decodeJSON(r, &raw); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid import JSON payload")
		return
	}
	var items []MoleculeInput
	// Support both raw CustomMolecule[] array and wrapped {"molecules": [...]} envelope.
	if err := json.Unmarshal(raw, &items); err != nil {
		var envelope struct {
			Molecules []MoleculeInput `json:"molecules"`
		}
		if envErr := json.Unmarshal(raw, &envelope); envErr != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "expected JSON array or {molecules: [...]}")
			return
		}
		items = envelope.Molecules
	}
	created, err := h.svc.ImportMolecules(r.Context(), p, items)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"molecules": created,
		"imported":  len(created),
	})
}

func (h *routeHandler) handleExportMolecules(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	items, err := h.svc.ExportMolecules(r.Context(), p, ListFilter{
		Scope: q.Get("scope"),
		Role:  q.Get("role"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"version":    1,
		"exportedAt": time.Now().UTC(),
		"molecules":  items,
	})
}

func (h *routeHandler) handleListLoadouts(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	list, err := h.svc.ListLoadouts(r.Context(), p, ListFilter{
		Scope:   q.Get("scope"),
		Solvent: q.Get("solvent"),
		Query:   q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"loadouts": list})
}

func (h *routeHandler) handleCreateLoadout(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in LoadoutInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid loadout payload")
		return
	}
	rec, err := h.svc.CreateLoadout(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"loadout": rec})
}

func (h *routeHandler) handleGetLoadout(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	rec, err := h.svc.GetLoadout(r.Context(), p, r.PathValue("id"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"loadout": rec})
}

func (h *routeHandler) handleUpdateLoadout(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in LoadoutInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid loadout payload")
		return
	}
	rec, err := h.svc.UpdateLoadout(r.Context(), p, r.PathValue("id"), in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"loadout": rec})
}

func (h *routeHandler) handleDeleteLoadout(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteLoadout(r.Context(), p, r.PathValue("id")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func writeDomainErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrUnauthorized):
		writeErr(w, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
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

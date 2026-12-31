package celldesigner

import (
	"errors"
	"io"
	"net/http"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

func registerCellStageRoutes(mux *http.ServeMux, h *routeHandler) {
	// Cell Stage saves (planet-seeded separate Cell Stage game mode)
	mux.HandleFunc("GET /api/celldesigner/cell-stage-saves", h.requireAuth(h.handleListCellStageSaves))
	mux.HandleFunc("POST /api/celldesigner/cell-stage-saves", h.requireAuth(h.handleCreateCellStageSave))
	mux.HandleFunc("GET /api/celldesigner/cell-stage-saves/{id}", h.requireAuth(h.handleGetCellStageSave))
	mux.HandleFunc("PUT /api/celldesigner/cell-stage-saves/{id}", h.requireAuth(h.handleUpdateCellStageSave))
	mux.HandleFunc("PATCH /api/celldesigner/cell-stage-saves/{id}", h.requireAuth(h.handleUpdateCellStageSave))
	mux.HandleFunc("DELETE /api/celldesigner/cell-stage-saves/{id}", h.requireAuth(h.handleDeleteCellStageSave))

	// Community Showcase & Loadout Remix
	mux.HandleFunc("GET /api/celldesigner/showcase", h.requireAuth(h.handleListShowcase))
	mux.HandleFunc("POST /api/celldesigner/loadouts/{id}/remix", h.requireAuth(h.handleRemixLoadout))
}

func (h *routeHandler) handleListCellStageSaves(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	list, err := h.svc.ListCellStageSaves(r.Context(), p, CellStageListFilter{
		Scope: q.Get("scope"),
		Query: q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"saves": list})
}

func (h *routeHandler) handleCreateCellStageSave(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in CellStageSaveInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid cell stage save payload")
		return
	}
	rec, err := h.svc.CreateCellStageSave(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"save": rec})
}

func (h *routeHandler) handleGetCellStageSave(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	rec, err := h.svc.GetCellStageSave(r.Context(), p, r.PathValue("id"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"save": rec})
}

func (h *routeHandler) handleUpdateCellStageSave(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in CellStageSaveInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid cell stage save payload")
		return
	}
	rec, err := h.svc.UpdateCellStageSave(r.Context(), p, r.PathValue("id"), in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"save": rec})
}

func (h *routeHandler) handleDeleteCellStageSave(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteCellStageSave(r.Context(), p, r.PathValue("id")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleListShowcase(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	items, err := h.svc.ListShowcase(r.Context(), p, ShowcaseFilter{
		Kind:   q.Get("kind"),
		Rarity: q.Get("rarity"),
		Query:  q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": items,
		"total": len(items),
	})
}

func (h *routeHandler) handleRemixLoadout(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in RemixLoadoutInput
	if r.Body != nil {
		err := decodeJSON(r, &in)
		if err != nil && !errors.Is(err, io.EOF) {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid remix payload")
			return
		}
	}
	cloned, remixCount, err := h.svc.RemixLoadout(r.Context(), p, r.PathValue("id"), in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"loadout":          cloned,
		"sourceRemixCount": remixCount,
	})
}

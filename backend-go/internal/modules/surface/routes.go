package surface

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

type routeHandler struct {
	svc  *Service
	auth contracts.AuthContext
}

func registerRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	h := &routeHandler{svc: svc, auth: auth}

	// Pure computational surface & xenobiology engines
	mux.HandleFunc("POST /api/surface/model", h.handleComputeModel)
	mux.HandleFunc("POST /api/surface/sample", h.handleSamplePoints)
	mux.HandleFunc("POST /api/surface/xenobiology", h.handleComputeXenobiology)

	// Surface survey bookmarks
	mux.HandleFunc("GET /api/surface/bookmarks", h.requireAuth(h.handleListBookmarks))
	mux.HandleFunc("POST /api/surface/bookmarks", h.requireAuth(h.handleCreateBookmark))
	mux.HandleFunc("GET /api/surface/bookmarks/{id}", h.requireAuth(h.handleGetBookmark))
	mux.HandleFunc("DELETE /api/surface/bookmarks/{id}", h.requireAuth(h.handleDeleteBookmark))

	// Surface colony cityscapes
	mux.HandleFunc("GET /api/surface/colonies", h.requireAuth(h.handleListColonies))
	mux.HandleFunc("POST /api/surface/colonies", h.requireAuth(h.handleCreateColony))
	mux.HandleFunc("GET /api/surface/colonies/{id}", h.requireAuth(h.handleGetColony))
	mux.HandleFunc("PUT /api/surface/colonies/{id}", h.requireAuth(h.handleUpdateColony))
	mux.HandleFunc("PATCH /api/surface/colonies/{id}", h.requireAuth(h.handleUpdateColony))
	mux.HandleFunc("DELETE /api/surface/colonies/{id}", h.requireAuth(h.handleDeleteColony))

	// Shared/catalogued xenobiology discovery log
	mux.HandleFunc("GET /api/surface/discoveries", h.requireAuth(h.handleListDiscoveries))
	mux.HandleFunc("POST /api/surface/discoveries", h.requireAuth(h.handleCreateDiscovery))
	mux.HandleFunc("GET /api/surface/discoveries/{id}", h.requireAuth(h.handleGetDiscovery))
	mux.HandleFunc("DELETE /api/surface/discoveries/{id}", h.requireAuth(h.handleDeleteDiscovery))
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

func (h *routeHandler) handleComputeModel(w http.ResponseWriter, r *http.Request) {
	var req SurfaceModelRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid surface model request")
		return
	}
	res := h.svc.ComputeSurfaceModel(req)
	writeJSON(w, http.StatusOK, res)
}

func (h *routeHandler) handleSamplePoints(w http.ResponseWriter, r *http.Request) {
	var req SurfaceSampleRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid surface sample request")
		return
	}
	res, err := h.svc.SampleSurfacePoints(req)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *routeHandler) handleComputeXenobiology(w http.ResponseWriter, r *http.Request) {
	var req XenobiologyRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid xenobiology request")
		return
	}
	res := h.svc.ComputeXenobiology(req)
	writeJSON(w, http.StatusOK, res)
}

func (h *routeHandler) handleListBookmarks(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	list, err := h.svc.ListBookmarks(r.Context(), p, ListFilter{
		GalaxyID:  q.Get("galaxyId"),
		PlanetKey: q.Get("planetKey"),
		Query:     q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmarks": list})
}

func (h *routeHandler) handleCreateBookmark(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in BookmarkInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid bookmark payload")
		return
	}
	rec, err := h.svc.CreateBookmark(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"bookmark": rec})
}

func (h *routeHandler) handleGetBookmark(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	rec, err := h.svc.GetBookmark(r.Context(), p, r.PathValue("id"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmark": rec})
}

func (h *routeHandler) handleDeleteBookmark(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteBookmark(r.Context(), p, r.PathValue("id")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleListColonies(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	list, err := h.svc.ListColonies(r.Context(), p, ListFilter{
		GalaxyID:  q.Get("galaxyId"),
		PlanetKey: q.Get("planetKey"),
		Query:     q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"colonies": list})
}

func (h *routeHandler) handleCreateColony(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in ColonyInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid colony payload")
		return
	}
	rec, err := h.svc.CreateColony(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"colony": rec})
}

func (h *routeHandler) handleGetColony(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	rec, err := h.svc.GetColony(r.Context(), p, r.PathValue("id"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"colony": rec})
}

func (h *routeHandler) handleUpdateColony(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in ColonyInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid colony payload")
		return
	}
	rec, err := h.svc.UpdateColony(r.Context(), p, r.PathValue("id"), in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"colony": rec})
}

func (h *routeHandler) handleDeleteColony(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteColony(r.Context(), p, r.PathValue("id")); err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *routeHandler) handleListDiscoveries(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	q := r.URL.Query()
	list, err := h.svc.ListDiscoveries(r.Context(), p, ListFilter{
		Scope:     q.Get("scope"),
		GalaxyID:  q.Get("galaxyId"),
		PlanetKey: q.Get("planetKey"),
		Kingdom:   q.Get("kingdom"),
		Query:     q.Get("q"),
	})
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"discoveries": list})
}

func (h *routeHandler) handleCreateDiscovery(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	var in DiscoveryInput
	if err := decodeJSON(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "invalid discovery payload")
		return
	}
	rec, err := h.svc.CreateDiscovery(r.Context(), p, in)
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"discovery": rec})
}

func (h *routeHandler) handleGetDiscovery(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	rec, err := h.svc.GetDiscovery(r.Context(), p, r.PathValue("id"))
	if err != nil {
		writeDomainErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"discovery": rec})
}

func (h *routeHandler) handleDeleteDiscovery(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
	if err := h.svc.DeleteDiscovery(r.Context(), p, r.PathValue("id")); err != nil {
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

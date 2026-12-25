package sectors

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// RegisterRoutes mounts sector config, sparse delta, and 3D preset HTTP routes onto mux.
func RegisterRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	RegisterGenerateRoutes(mux)

	requireAuth := func(fn func(http.ResponseWriter, *http.Request, contracts.Principal)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			p, ok := contracts.ResolvePrincipal(r.Context(), auth)
			if !ok || !p.IsAuthenticated() {
				writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			fn(w, r, p)
		}
	}

	// 3D Sector Presets (registered before /api/sectors/{id}; Go 1.22+ ServeMux prioritizes literal paths).
	mux.HandleFunc("GET /api/sectors/presets-3d", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		list, err := svc.List3DPresets(r.Context(), p)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"presets": list})
	}))

	mux.HandleFunc("POST /api/sectors/presets-3d", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in Create3DPresetInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		created, err := svc.Create3DPreset(r.Context(), p, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"preset": created})
	}))

	mux.HandleFunc("DELETE /api/sectors/presets-3d/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		if err := svc.Delete3DPreset(r.Context(), p, r.PathValue("id")); err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))

	mux.HandleFunc("DELETE /api/sectors/presets-3d", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		presetID := strings.TrimSpace(r.URL.Query().Get("id"))
		if presetID == "" && r.Body != nil {
			var body struct {
				ID string `json:"id"`
			}
			if err := decodeJSON(r, &body); err == nil {
				presetID = strings.TrimSpace(body.ID)
			}
		}
		if err := svc.Delete3DPreset(r.Context(), p, presetID); err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))

	// Canonical Sector Config CRUD.
	mux.HandleFunc("GET /api/sectors", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		galaxyID := strings.TrimSpace(r.URL.Query().Get("galaxyId"))
		list, err := svc.ListSectors(r.Context(), p, galaxyID)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"sectors": list})
	}))

	mux.HandleFunc("POST /api/sectors", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in CreateSectorInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		created, err := svc.CreateSector(r.Context(), p, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"sector": created})
	}))

	mux.HandleFunc("GET /api/sectors/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		sec, err := svc.GetSector(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"sector": sec})
	}))

	mux.HandleFunc("PUT /api/sectors/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in UpdateSectorInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		updated, err := svc.UpdateSector(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"sector": updated})
	}))

	mux.HandleFunc("DELETE /api/sectors/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		if err := svc.DeleteSector(r.Context(), p, r.PathValue("id")); err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))

	// Galaxy coordinate lookup with merged sparse deltas.
	mux.HandleFunc("GET /api/galaxies/{galaxyId}/sectors/{coord}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		bundle, err := svc.GetGalaxySectorWithDeltas(r.Context(), p, r.PathValue("galaxyId"), r.PathValue("coord"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, bundle)
	}))

	// Rename sector.
	mux.HandleFunc("PUT /api/sectors/{id}/rename", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in RenameSectorInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		updated, err := svc.RenameSector(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"sector": updated})
	}))

	// Sparse Deltas (optimistic version concurrency -> 409 Conflict).
	mux.HandleFunc("GET /api/sectors/{id}/deltas", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		deltas, err := svc.ListDeltas(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deltas": deltas})
	}))

	mux.HandleFunc("POST /api/sectors/{id}/deltas", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in ApplyDeltaInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		applied, err := svc.ApplyDelta(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		status := http.StatusOK
		if applied.Version == 1 {
			status = http.StatusCreated
		}
		writeJSON(w, status, map[string]any{"delta": applied})
	}))

	mux.HandleFunc("DELETE /api/sectors/{id}/deltas/{deltaId}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var expVer *int
		rawVer := strings.TrimSpace(r.URL.Query().Get("expectedVersion"))
		if rawVer == "" {
			rawVer = strings.TrimSpace(r.Header.Get("If-Match"))
		}
		if rawVer != "" {
			parsed, err := strconv.Atoi(strings.Trim(rawVer, `"`))
			if err != nil || parsed < 1 {
				writeErr(w, http.StatusBadRequest, "invalid_version", "expectedVersion must be a positive integer")
				return
			}
			expVer = &parsed
		}
		if err := svc.DeleteDelta(r.Context(), p, r.PathValue("id"), r.PathValue("deltaId"), expVer); err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))
}

func writeDomainErr(w http.ResponseWriter, err error) {
	var vcErr *VersionConflictError
	if errors.As(err, &vcErr) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": map[string]string{
				"code":    "version_conflict",
				"message": vcErr.Error(),
			},
			"expectedVersion": vcErr.ExpectedVersion,
			"currentVersion":  vcErr.CurrentVersion,
			"currentDelta":    vcErr.CurrentDelta,
		})
		return
	}

	switch {
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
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
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2<<20)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

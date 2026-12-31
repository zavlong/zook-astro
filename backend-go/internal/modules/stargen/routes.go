package stargen

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// RegisterRoutes mounts all StarGen generation, preset, override CRUD, and physics routes onto mux.
func RegisterRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	requireAuth := func(fn func(http.ResponseWriter, *http.Request, contracts.Principal)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			p, ok := contracts.ResolvePrincipal(r.Context(), auth)
			if !ok || (!p.IsAuthenticated() && !p.IsPlatformAdmin()) {
				writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			fn(w, r, p)
		}
	}

	// Stateless/deterministic system generation from StarGenParams.
	mux.HandleFunc("POST /api/stargen/generate", func(w http.ResponseWriter, r *http.Request) {
		var req GenerateRequest
		if err := decodeJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		res, err := svc.Generate(req)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	// Benchmark calibration presets.
	mux.HandleFunc("GET /api/stargen/presets", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, svc.ListPresets())
	})

	// Physics helpers: Kepler 2D/3D layout & Black Hole time dilation.
	mux.HandleFunc("POST /api/stargen/kepler", func(w http.ResponseWriter, r *http.Request) {
		var req KeplerRequest
		if err := decodeJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		resp, err := svc.ComputeKepler(req)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("POST /api/stargen/black-hole", func(w http.ResponseWriter, r *http.Request) {
		var req BlackHoleRequest
		if err := decodeJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		resp, err := svc.ComputeBlackHole(req)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	})

	// List saved user/org/public system overrides.
	mux.HandleFunc("GET /api/stargen/systems", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		galaxyID := strings.TrimSpace(r.URL.Query().Get("galaxyId"))
		includePublic := strings.EqualFold(r.URL.Query().Get("includePublic"), "true")
		items, err := svc.ListOverrides(r.Context(), p, galaxyID, includePublic)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"systems": items, "count": len(items)})
	}))

	// Save a new system override (Seed + Delta).
	mux.HandleFunc("POST /api/stargen/systems", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in CreateOverrideInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		created, err := svc.CreateOverride(r.Context(), p, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"system": created})
	}))

	// Load seed + regenerate + apply saved override (permits public read if is_public = true).
	mux.HandleFunc("GET /api/stargen/systems/{key}", func(w http.ResponseWriter, r *http.Request) {
		p, _ := contracts.ResolvePrincipal(r.Context(), auth)
		galaxyID := strings.TrimSpace(r.URL.Query().Get("galaxyId"))
		resolved, err := svc.GetResolvedSystem(r.Context(), p, r.PathValue("key"), galaxyID)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, resolved)
	})

	// Update override with optimistic concurrency (409 Conflict on version mismatch).
	mux.HandleFunc("PUT /api/stargen/systems/{key}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in UpdateOverrideInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		if in.ExpectedVersion == nil && in.Version == nil {
			if rawIfMatch := strings.TrimSpace(r.Header.Get("If-Match")); rawIfMatch != "" {
				parsed, err := strconv.Atoi(strings.Trim(rawIfMatch, `"`))
				if err != nil || parsed < 1 {
					writeErr(w, http.StatusBadRequest, "invalid_version", "If-Match must be a positive integer version")
					return
				}
				in.ExpectedVersion = &parsed
			}
		}
		galaxyID := strings.TrimSpace(r.URL.Query().Get("galaxyId"))
		updated, err := svc.UpdateOverride(r.Context(), p, r.PathValue("key"), galaxyID, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"system": updated})
	}))

	// Delete override (supports optional galaxyId and expectedVersion query params or If-Match header).
	mux.HandleFunc("DELETE /api/stargen/systems/{key}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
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
		galaxyID := strings.TrimSpace(r.URL.Query().Get("galaxyId"))
		if err := svc.DeleteOverride(r.Context(), p, r.PathValue("key"), galaxyID, expVer); err != nil {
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
			"currentOverride": vcErr.CurrentOverride,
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
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4<<20)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

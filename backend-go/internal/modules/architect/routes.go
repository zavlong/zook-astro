package architect

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const maxArchitectBodyBytes = 16 << 20 // 16 MiB for large multi-system sectors

func registerRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	mux.HandleFunc("GET /api/architect/presets", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, svc.GetPresets())
	})

	mux.HandleFunc("GET /api/architect/projects", func(w http.ResponseWriter, r *http.Request) {
		principal, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		includePublic := strings.EqualFold(r.URL.Query().Get("includePublic"), "true")
		items, err := svc.ListProjects(r.Context(), principal, includePublic)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"projects": items, "count": len(items)})
	})

	mux.HandleFunc("POST /api/architect/projects", func(w http.ResponseWriter, r *http.Request) {
		principal, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var in CreateProjectInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", err.Error())
			return
		}
		created, err := svc.CreateProject(r.Context(), principal, in)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, created)
	})

	mux.HandleFunc("GET /api/architect/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		principal, _ := contracts.ResolvePrincipal(r.Context(), auth)
		id := r.PathValue("id")
		proj, err := svc.GetProject(r.Context(), principal, id)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, proj)
	})

	mux.HandleFunc("PUT /api/architect/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		principal, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var in UpdateProjectInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", err.Error())
			return
		}
		updated, err := svc.UpdateProject(r.Context(), principal, r.PathValue("id"), in)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, updated)
	})

	mux.HandleFunc("DELETE /api/architect/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		principal, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		if err := svc.DeleteProject(r.Context(), principal, r.PathValue("id")); err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": r.PathValue("id")})
	})

	mux.HandleFunc("POST /api/architect/export/system", func(w http.ResponseWriter, r *http.Request) {
		var req ExportSystemRequest
		if err := decodeJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", err.Error())
			return
		}
		res, err := svc.ExportSystem(req)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/architect/export/sector", func(w http.ResponseWriter, r *http.Request) {
		var req ExportSectorRequest
		if err := decodeJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", err.Error())
			return
		}
		res, err := svc.ExportSector(req)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/architect/import/stellaris", func(w http.ResponseWriter, r *http.Request) {
		var req ImportStellarisRequest
		if err := decodeJSON(r, &req); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", err.Error())
			return
		}
		res, err := svc.ImportStellaris(req)
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/architect/compile-project/{id}", func(w http.ResponseWriter, r *http.Request) {
		principal, _ := contracts.ResolvePrincipal(r.Context(), auth)
		res, err := svc.CompileProject(r.Context(), principal, r.PathValue("id"))
		if err != nil {
			handleServiceErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})
}

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("request body is empty")
	}
	defer r.Body.Close()
	lim := io.LimitReader(r.Body, maxArchitectBodyBytes)
	dec := json.NewDecoder(lim)
	if err := dec.Decode(dst); err != nil {
		return err
	}
	return nil
}

func handleServiceErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrUnauthorized):
		writeErr(w, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrInvalidInput):
		writeErr(w, http.StatusBadRequest, "invalid_input", err.Error())
	default:
		writeErr(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{
		"error":   code,
		"message": msg,
		"status":  status,
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

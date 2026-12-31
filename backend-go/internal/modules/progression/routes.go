package progression

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

func registerRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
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

	mux.HandleFunc("GET /api/progression/profile", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		resp, err := svc.GetProfile(r.Context(), p)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	}))

	mux.HandleFunc("GET /api/progression/unlocks", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		resp, err := svc.ListUnlocks(r.Context(), p)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	}))

	mux.HandleFunc("GET /api/progression/codex", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		q := r.URL.Query()
		entries, err := svc.ListCodex(r.Context(), p, CodexFilter{
			EntryType: strings.TrimSpace(q.Get("entryType")),
			Rarity:    strings.TrimSpace(q.Get("rarity")),
			Query:     strings.TrimSpace(q.Get("q")),
			Scope:     strings.TrimSpace(q.Get("scope")),
		})
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"entries": entries,
			"total":   len(entries),
		})
	}))

	mux.HandleFunc("GET /api/progression/leaderboard", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		limit := 50
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			parsed, err := strconv.Atoi(raw)
			if err != nil || parsed <= 0 {
				writeErr(w, http.StatusBadRequest, "invalid_limit", "limit must be a positive integer")
				return
			}
			limit = parsed
		}
		entries, err := svc.GetLeaderboard(r.Context(), p, limit)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"leaderboard": entries,
		})
	}))

	mux.HandleFunc("POST /api/galaxies/{id}/scan", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in ScanInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		res, err := svc.RecordScan(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	}))

	mux.HandleFunc("GET /api/galaxies/{id}/exploration", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		resp, err := svc.GetExploration(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	}))
}

func writeDomainErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrUnauthorized):
		writeErr(w, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrBadRequest):
		writeErr(w, http.StatusBadRequest, "bad_request", err.Error())
	default:
		writeErr(w, http.StatusInternalServerError, "internal_error", "progression operation failed")
	}
}

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("empty body")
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

package galaxies

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// RegisterRoutes mounts the galaxies & multiplayer lobby HTTP endpoints onto mux.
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

	mux.HandleFunc("GET /api/galaxies", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		includePublic := !strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("includePublic")), "false")
		list, err := svc.ListGalaxies(r.Context(), p, includePublic)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"galaxies": list})
	}))

	mux.HandleFunc("POST /api/galaxies", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in CreateGalaxyInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		created, err := svc.CreateGalaxy(r.Context(), p, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"galaxy": created})
	}))

	mux.HandleFunc("POST /api/galaxies/import-sandbox", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in ImportSandboxInput
		if err := decodeJSONLimit(r, &in, 8<<20); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		gal, counts, err := svc.ImportSandbox(r.Context(), p, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"galaxy":   gal,
			"imported": counts,
		})
	}))

	mux.HandleFunc("POST /api/galaxies/join", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in JoinGalaxyInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		gal, mem, err := svc.JoinLobby(r.Context(), p, in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"galaxy": gal, "member": mem})
	}))

	mux.HandleFunc("GET /api/galaxies/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		gal, err := svc.GetGalaxy(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"galaxy": gal})
	}))

	mux.HandleFunc("PUT /api/galaxies/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in UpdateGalaxyInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		updated, err := svc.UpdateGalaxy(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"galaxy": updated})
	}))

	mux.HandleFunc("DELETE /api/galaxies/{id}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		if err := svc.DeleteGalaxy(r.Context(), p, r.PathValue("id")); err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))

	mux.HandleFunc("POST /api/galaxies/{id}/snapshot", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in SaveSnapshotInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		snap, err := svc.SaveSnapshot(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"snapshot": snap})
	}))

	mux.HandleFunc("GET /api/galaxies/{id}/snapshot", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		snap, err := svc.GetSnapshot(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"snapshot": snap})
	}))

	mux.HandleFunc("GET /api/galaxies/{id}/members", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		members, err := svc.ListMembers(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"members": members})
	}))

	mux.HandleFunc("POST /api/galaxies/{id}/invite/rotate", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		gal, err := svc.RotateInviteCode(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"galaxyId":   gal.ID,
			"inviteCode": gal.InviteCode,
		})
	}))

	mux.HandleFunc("PATCH /api/galaxies/{id}/rules", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in UpdateRulesInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		updated, err := svc.UpdateRules(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"galaxy": updated})
	}))

	mux.HandleFunc("PATCH /api/galaxies/{id}/resume-state", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in UpdateResumeStateInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		mem, err := svc.UpdateResumeState(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"member": mem})
	}))

	mux.HandleFunc("GET /api/galaxies/{id}/checkpoints", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		list, err := svc.ListCheckpoints(r.Context(), p, r.PathValue("id"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"checkpoints": list})
	}))

	mux.HandleFunc("POST /api/galaxies/{id}/checkpoints", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in CreateCheckpointInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		cp, err := svc.CreateCheckpoint(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"checkpoint": cp})
	}))

	mux.HandleFunc("POST /api/galaxies/{id}/checkpoints/{cpId}/restore", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		gal, cp, err := svc.RestoreCheckpoint(r.Context(), p, r.PathValue("id"), r.PathValue("cpId"))
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"galaxy":     gal,
			"checkpoint": cp,
		})
	}))

	mux.HandleFunc("DELETE /api/galaxies/{id}/checkpoints/{cpId}", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		if err := svc.DeleteCheckpoint(r.Context(), p, r.PathValue("id"), r.PathValue("cpId")); err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))

	mux.HandleFunc("POST /api/galaxies/{id}/promote-lobby", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		var in PromoteLobbyInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		res, err := svc.PromoteLobby(r.Context(), p, r.PathValue("id"), in)
		if err != nil {
			writeDomainErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	}))
}

func writeDomainErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrLobbyFull):
		writeErr(w, http.StatusConflict, "lobby_full", err.Error())
	case errors.Is(err, ErrConflict):
		writeErr(w, http.StatusConflict, "conflict", err.Error())
	default:
		writeErr(w, http.StatusBadRequest, "bad_request", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	return decodeJSONLimit(r, dst, 2<<20)
}

func decodeJSONLimit(r *http.Request, dst any, maxBytes int64) error {
	if r.Body == nil {
		return errors.New("empty body")
	}
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, maxBytes)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

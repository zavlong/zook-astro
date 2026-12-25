package tickets

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const maxTicketBodyBytes = 1 << 20 // 1 MiB

// RegisterRoutes mounts user-facing support ticket endpoints (`/api/tickets/*`)
// onto mux. User serializers strictly strip `is_internal_note=true` messages.
func RegisterRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	if mux == nil || svc == nil {
		return
	}

	mux.HandleFunc("GET /api/tickets", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok || !caller.IsAuthenticated() {
			writeTicketErr(w, ErrUnauthorized)
			return
		}
		list, err := svc.ListUserTickets(r.Context(), caller)
		if err != nil {
			writeTicketErr(w, err)
			return
		}
		if list == nil {
			list = []Ticket{}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"tickets": list,
		})
	})

	mux.HandleFunc("POST /api/tickets", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok || !caller.IsAuthenticated() {
			writeTicketErr(w, ErrUnauthorized)
			return
		}
		var payload struct {
			OrgID       string         `json:"orgId"`
			Category    string         `json:"category"`
			Priority    string         `json:"priority"`
			Subject     string         `json:"subject"`
			Description string         `json:"description"`
			Context     map[string]any `json:"context"`
		}
		if err := decodeJSON(w, r, &payload); err != nil {
			writeTicketErr(w, err)
			return
		}
		created, err := svc.CreateUserTicket(r.Context(), caller, CreateInput{
			OrgID:       payload.OrgID,
			Category:    payload.Category,
			Priority:    payload.Priority,
			Subject:     payload.Subject,
			Description: payload.Description,
			Context:     payload.Context,
		})
		if err != nil {
			writeTicketErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"ticket": created,
		})
	})

	mux.HandleFunc("GET /api/tickets/{id}", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok || !caller.IsAuthenticated() {
			writeTicketErr(w, ErrUnauthorized)
			return
		}
		t, publicMsgs, err := svc.GetUserTicket(r.Context(), caller, r.PathValue("id"))
		if err != nil {
			writeTicketErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ticket":   t,
			"messages": publicMsgs,
		})
	})

	mux.HandleFunc("POST /api/tickets/{id}/messages", func(w http.ResponseWriter, r *http.Request) {
		caller, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok || !caller.IsAuthenticated() {
			writeTicketErr(w, ErrUnauthorized)
			return
		}
		// Even if a malicious client sends `"isInternalNote": true` in JSON, we do not decode
		// or honor it on user-facing endpoints.
		var payload struct {
			Body string `json:"body"`
		}
		if err := decodeJSON(w, r, &payload); err != nil {
			writeTicketErr(w, err)
			return
		}
		msg, updated, err := svc.ReplyAsUser(r.Context(), caller, r.PathValue("id"), payload.Body)
		if err != nil {
			writeTicketErr(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"message": msg,
			"ticket":  updated,
		})
	})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	if r.Body == nil {
		return fmt.Errorf("%w: request body is required", ErrInvalidInput)
	}
	limited := http.MaxBytesReader(w, r.Body, maxTicketBodyBytes)
	defer limited.Close()

	if err := json.NewDecoder(limited).Decode(dst); err != nil {
		return fmt.Errorf("%w: invalid JSON payload", ErrInvalidInput)
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeTicketErr(w http.ResponseWriter, err error) {
	status := http.StatusInternalServerError
	switch {
	case errors.Is(err, ErrUnauthorized):
		status = http.StatusUnauthorized
	case errors.Is(err, ErrForbidden):
		status = http.StatusForbidden
	case errors.Is(err, ErrNotFound):
		status = http.StatusNotFound
	case errors.Is(err, ErrInvalidInput), errors.Is(err, ErrTicketClosed):
		status = http.StatusBadRequest
	}
	writeJSON(w, status, map[string]any{
		"error":  err.Error(),
		"status": status,
	})
}

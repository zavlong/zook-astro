package ai_media

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const maxAIMediaBodyBytes = 1 << 20 // 1 MiB

var forbiddenClientKeyFields = map[string]bool{
	"apikey":               true,
	"api_key":              true,
	"fluxapikey":           true,
	"flux_api_key":         true,
	"geminiapikey":         true,
	"gemini_api_key":       true,
	"togetherapikey":       true,
	"together_api_key":     true,
	"pollinationsapikey":   true,
	"pollinations_api_key": true,
}

func registerRoutes(mux *http.ServeMux, svc *Service, auth contracts.AuthContext) {
	mux.HandleFunc("GET /api/ai-media/config", func(w http.ResponseWriter, r *http.Request) {
		principal, _ := contracts.ResolvePrincipal(r.Context(), auth)
		writeJSON(w, http.StatusOK, svc.GetConfig(r.Context(), principal))
	})

	mux.HandleFunc("POST /api/ai-media/prompt-preview", func(w http.ResponseWriter, r *http.Request) {
		var req PromptPreviewRequest
		if err := decodeStrictJSON(r, &req, false); err != nil {
			handleErr(w, err)
			return
		}
		res, err := svc.PreviewPrompt(req)
		if err != nil {
			handleErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/ai-media/generate", func(w http.ResponseWriter, r *http.Request) {
		principal, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req GenerateRequest
		if err := decodeStrictJSON(r, &req, true); err != nil {
			handleErr(w, err)
			return
		}
		res, err := svc.Generate(r.Context(), principal, req)
		if err != nil {
			handleErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/ai-media/history", func(w http.ResponseWriter, r *http.Request) {
		principal, ok := contracts.ResolvePrincipal(r.Context(), auth)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		limit := 25
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 {
				limit = n
			}
		}
		res, err := svc.ListHistory(r.Context(), principal, limit)
		if err != nil {
			handleErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
	})
}

func decodeStrictJSON(r *http.Request, dst any, forbidAPIKeys bool) error {
	if r.Body == nil {
		return ErrInvalidInput
	}
	defer r.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxAIMediaBodyBytes))
	if err != nil {
		return ErrInvalidInput
	}
	if forbidAPIKeys {
		var top map[string]json.RawMessage
		if err := json.Unmarshal(raw, &top); err == nil {
			for k := range top {
				if forbiddenClientKeyFields[strings.ToLower(strings.TrimSpace(k))] {
					return ErrClientKeysForbidden
				}
			}
		}
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return errors.Join(ErrInvalidInput, err)
	}
	return nil
}

func handleErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrUnauthorized):
		writeErr(w, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrClientKeysForbidden):
		writeErr(w, http.StatusBadRequest, "client_api_keys_forbidden", err.Error())
	case errors.Is(err, ErrInvalidInput):
		writeErr(w, http.StatusBadRequest, "invalid_input", err.Error())
	case errors.Is(err, ErrQuotaExceeded):
		writeErr(w, http.StatusTooManyRequests, "quota_exceeded", err.Error())
	case errors.Is(err, ErrProviderFailed):
		writeErr(w, http.StatusBadGateway, "provider_error", err.Error())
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

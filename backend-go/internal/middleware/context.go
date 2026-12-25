package middleware

import (
	"context"
	"encoding/json"
	"net/http"
)

type ctxKey string

const (
	ctxKeyPrincipal ctxKey = "zook.principal"
	ctxKeyOrg       ctxKey = "zook.org"
	ctxKeyRequestID ctxKey = "zook.request_id"
)

// Principal represents the authenticated caller verified by auth middleware.
type Principal struct {
	UserID         string
	Email          string
	DisplayName    string
	PlatformRole   string
	OrgID          string
	OrgRole        string
	SessionVersion int
	AuthMethod     string // session | dev_bypass | guest_share
}

// OrgContext represents the resolved active workspace/lobby/alliance scope.
type OrgContext struct {
	OrgID             string
	OrgName           string
	OrgKind           string
	Role              string
	IsGuestShare      bool
	ShareResourceType string
	ShareResourceID   string
}

// WithPrincipal attaches Principal to ctx.
func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, ctxKeyPrincipal, p)
}

// PrincipalFromContext retrieves Principal from ctx.
func PrincipalFromContext(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(ctxKeyPrincipal).(Principal)
	return p, ok
}

// WithOrgContext attaches OrgContext to ctx.
func WithOrgContext(ctx context.Context, oc OrgContext) context.Context {
	return context.WithValue(ctx, ctxKeyOrg, oc)
}

// OrgFromContext retrieves OrgContext from ctx.
func OrgFromContext(ctx context.Context) (OrgContext, bool) {
	oc, ok := ctx.Value(ctxKeyOrg).(OrgContext)
	return oc, ok
}

// WithRequestID attaches a correlation request ID to ctx.
func WithRequestID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, ctxKeyRequestID, id)
}

// RequestIDFromContext returns the correlation request ID if present.
func RequestIDFromContext(ctx context.Context) string {
	id, _ := ctx.Value(ctxKeyRequestID).(string)
	return id
}

// WriteJSON writes a JSON response with status code.
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// WriteError writes a standardized JSON error envelope.
func WriteError(w http.ResponseWriter, status int, code, message string) {
	WriteJSON(w, status, map[string]any{
		"error": map[string]string{
			"code":    code,
			"message": message,
		},
	})
}

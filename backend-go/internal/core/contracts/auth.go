package contracts

import (
	"context"
	"strings"
)

// Platform-level RBAC role identifiers.
const (
	RoleUser             = "user"
	RoleSuperAdmin       = "super_admin"
	RoleOpsSupport       = "ops_support"
	RoleFinanceAnalytics = "finance_analytics"
	RoleSupportReadonly  = "support_readonly"
)

// Organization / multiplayer lobby RBAC role identifiers.
const (
	OrgRoleOwner     = "owner"
	OrgRoleOfficer   = "officer"
	OrgRolePlayer    = "player"
	OrgRoleSpectator = "spectator"
)

// Principal represents the authenticated caller identity extracted from an HTTP
// session, bearer token, or signed guest share without coupling modules to
// concrete platform/auth or platform/db types.
type Principal struct {
	UserID         string `json:"userId"`
	Email          string `json:"email"`
	DisplayName    string `json:"displayName,omitempty"`
	PlatformRole   string `json:"platformRole"`
	OrgID          string `json:"orgId,omitempty"`
	OrgRole        string `json:"orgRole,omitempty"`
	PlanTier       string `json:"planTier,omitempty"`
	SessionVersion int    `json:"sessionVersion,omitempty"`
	IsGuestShare   bool   `json:"isGuestShare,omitempty"`
	ShareResource  string `json:"shareResource,omitempty"`
}

// IsAuthenticated reports whether the principal represents a signed-in user.
func (p Principal) IsAuthenticated() bool {
	return strings.TrimSpace(p.UserID) != "" && !p.IsGuestShare
}

// EffectiveSubjectID returns OrgID when present and falls back to UserID for
// personal workspaces and quota accounting.
func (p Principal) EffectiveSubjectID() string {
	if org := strings.TrimSpace(p.OrgID); org != "" {
		return org
	}
	return strings.TrimSpace(p.UserID)
}

// IsPlatformAdmin reports whether the principal holds one of the 4 Admin HQ roles.
func (p Principal) IsPlatformAdmin() bool {
	switch strings.ToLower(strings.TrimSpace(p.PlatformRole)) {
	case RoleSuperAdmin, RoleOpsSupport, RoleFinanceAnalytics, RoleSupportReadonly:
		return true
	default:
		return false
	}
}

// HasPlatformRole reports whether p.PlatformRole matches any of the allowed roles.
func (p Principal) HasPlatformRole(allowed ...string) bool {
	actual := strings.ToLower(strings.TrimSpace(p.PlatformRole))
	if actual == "" {
		return false
	}
	for _, r := range allowed {
		if actual == strings.ToLower(strings.TrimSpace(r)) {
			return true
		}
	}
	return false
}

// HasOrgRole reports whether p.OrgRole matches any of the allowed org/lobby roles.
func (p Principal) HasOrgRole(allowed ...string) bool {
	actual := strings.ToLower(strings.TrimSpace(p.OrgRole))
	if actual == "" {
		return false
	}
	for _, r := range allowed {
		if actual == strings.ToLower(strings.TrimSpace(r)) {
			return true
		}
	}
	return false
}

// AuthContext extracts an authenticated Principal from a request context.
type AuthContext interface {
	PrincipalFromContext(ctx context.Context) (Principal, bool)
}

// PrincipalExtractorFunc adapts a function into an AuthContext reader.
type PrincipalExtractorFunc func(ctx context.Context) (Principal, bool)

// PrincipalFromContext implements AuthContext.
func (f PrincipalExtractorFunc) PrincipalFromContext(ctx context.Context) (Principal, bool) {
	if f == nil {
		return PrincipalFromContext(ctx)
	}
	return f(ctx)
}

type principalContextKey struct{}

// WithPrincipal attaches a Principal to ctx using the shared dependency-free key.
func WithPrincipal(ctx context.Context, p Principal) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, principalContextKey{}, p)
}

// PrincipalFromContext reads a Principal attached via WithPrincipal.
func PrincipalFromContext(ctx context.Context) (Principal, bool) {
	if ctx == nil {
		return Principal{}, false
	}
	p, ok := ctx.Value(principalContextKey{}).(Principal)
	if !ok || (strings.TrimSpace(p.UserID) == "" && !p.IsGuestShare) {
		return Principal{}, false
	}
	return p, true
}

// ResolvePrincipal extracts a Principal using auth (when non-nil) and falls back
// to contracts.PrincipalFromContext.
func ResolvePrincipal(ctx context.Context, auth AuthContext) (Principal, bool) {
	if auth != nil {
		if p, ok := auth.PrincipalFromContext(ctx); ok {
			return p, true
		}
	}
	return PrincipalFromContext(ctx)
}

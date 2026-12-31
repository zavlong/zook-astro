package middleware

import (
	"context"
	"net/http"
	"net/url"
	"strings"
)

// Authenticator verifies request credentials and returns the authenticated Principal.
type Authenticator interface {
	AuthenticateRequest(ctx context.Context, r *http.Request) (Principal, error)
}

// AuthenticatorFunc adapts a function to Authenticator.
type AuthenticatorFunc func(ctx context.Context, r *http.Request) (Principal, error)

func (f AuthenticatorFunc) AuthenticateRequest(ctx context.Context, r *http.Request) (Principal, error) {
	return f(ctx, r)
}

// OrgResolver resolves an authenticated caller's membership and role in an org/lobby.
type OrgResolver interface {
	ResolveOrg(ctx context.Context, principal Principal, requestedOrgID string) (OrgContext, error)
}

// OrgResolverFunc adapts a function to OrgResolver.
type OrgResolverFunc func(ctx context.Context, principal Principal, requestedOrgID string) (OrgContext, error)

func (f OrgResolverFunc) ResolveOrg(ctx context.Context, principal Principal, requestedOrgID string) (OrgContext, error) {
	return f(ctx, principal, requestedOrgID)
}

// AuthPrefixGuardConfig configures the fail-closed prefix guard.
type AuthPrefixGuardConfig struct {
	Authenticator    Authenticator
	ProtectedPrefix  string   // defaults to "/api/"
	PublicExactPaths []string // exact paths exempt from authentication
	PublicPrefixes   []string // path prefixes exempt from authentication (e.g. "/api/shares/")
	AllowedOrigins   []string // allowed CSRF origins for cookie-authenticated mutating calls
	BaseDomain       string   // optional base domain for single-label subdomain CSRF origin matching
	SessionCookie    string   // primary session cookie name (defaults to "__session" when unset alongside SessionCookies)
	SessionCookies   []string // additional legacy/secondary session cookie names checked for CSRF protection
}

var defaultPublicExactPaths = []string{
	"/api/health",
	"/api/auth/signup",
	"/api/auth/login",
	"/api/auth/logout",
	"/api/auth/verify-email/confirm",
	"/api/auth/password-reset/request",
	"/api/auth/password-reset/confirm",
	"/api/auth/mfa/verify",
	"/api/auth/providers",
	"/api/auth/google/start",
	"/api/auth/google/callback",
	"/api/auth/google/firebase",
	"/api/auth/google/dev-login",
	"/api/auth/demo-session",
	"/api/billing/catalog",
	"/api/webhooks/stripe",
	"/api/settings/capabilities",
	"/api/settings/theme-defaults",
}

var defaultPublicPrefixes = []string{
	"/api/shares/",
}

// AuthPrefixGuard fails closed on every request under ProtectedPrefix (default `/api/`)
// unless explicitly allowlisted as public. Also verifies CSRF Origin/Referer on
// cookie-authenticated mutating requests when AllowedOrigins is configured.
func AuthPrefixGuard(cfg AuthPrefixGuardConfig, next http.Handler) http.Handler {
	prefix := cfg.ProtectedPrefix
	if prefix == "" {
		prefix = "/api/"
	}
	var cookieNames []string
	if strings.TrimSpace(cfg.SessionCookie) == "" && len(cfg.SessionCookies) == 0 {
		cookieNames = []string{"__session", "zook_session"}
	} else {
		if c := strings.TrimSpace(cfg.SessionCookie); c != "" {
			cookieNames = append(cookieNames, c)
		}
		for _, c := range cfg.SessionCookies {
			if t := strings.TrimSpace(c); t != "" {
				cookieNames = append(cookieNames, t)
			}
		}
	}
	normBase := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(cfg.BaseDomain), "."))

	exactSet := make(map[string]struct{}, len(defaultPublicExactPaths)+len(cfg.PublicExactPaths))
	for _, p := range defaultPublicExactPaths {
		exactSet[p] = struct{}{}
	}
	for _, p := range cfg.PublicExactPaths {
		exactSet[p] = struct{}{}
	}

	pubPrefixes := append([]string(nil), defaultPublicPrefixes...)
	pubPrefixes = append(pubPrefixes, cfg.PublicPrefixes...)

	originSet := make(map[string]struct{}, len(cfg.AllowedOrigins))
	for _, o := range cfg.AllowedOrigins {
		if t := strings.TrimRight(strings.TrimSpace(o), "/"); t != "" {
			originSet[t] = struct{}{}
		}
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if !strings.HasPrefix(path, prefix) {
			next.ServeHTTP(w, r)
			return
		}

		// CSRF origin check for cookie-only mutating requests.
		if (len(originSet) > 0 || normBase != "") && isMutating(r.Method) && hasCookieWithoutBearer(r, cookieNames) {
			if !isAllowedOriginOrReferer(r, originSet, normBase) {
				WriteError(w, http.StatusForbidden, "csrf_origin_denied", "cross-origin cookie request rejected")
				return
			}
		}

		if isPublicPath(path, exactSet, pubPrefixes) {
			next.ServeHTTP(w, r)
			return
		}

		// Fail closed if Authenticator is missing or rejects credentials.
		if cfg.Authenticator == nil {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		principal, err := cfg.Authenticator.AuthenticateRequest(r.Context(), r)
		if err != nil || strings.TrimSpace(principal.UserID) == "" {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		next.ServeHTTP(w, r.WithContext(WithPrincipal(r.Context(), principal)))
	})
}

// RequireAuth ensures a valid Principal is present (authenticating if not yet attached).
func RequireAuth(auth Authenticator) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if p, ok := PrincipalFromContext(r.Context()); ok && strings.TrimSpace(p.UserID) != "" {
				next.ServeHTTP(w, r)
				return
			}
			if auth == nil {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			p, err := auth.AuthenticateRequest(r.Context(), r)
			if err != nil || strings.TrimSpace(p.UserID) == "" {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			next.ServeHTTP(w, r.WithContext(WithPrincipal(r.Context(), p)))
		})
	}
}

// RequirePlatformRole enforces Scope 1 Platform Admin RBAC roles (fails closed on missing/unmatched role).
func RequirePlatformRole(roles ...string) func(http.Handler) http.Handler {
	allowed := make(map[string]struct{}, len(roles))
	for _, role := range roles {
		if r := strings.ToLower(strings.TrimSpace(role)); r != "" {
			allowed[r] = struct{}{}
		}
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := PrincipalFromContext(r.Context())
			if !ok || strings.TrimSpace(p.UserID) == "" {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			role := strings.ToLower(strings.TrimSpace(p.PlatformRole))
			if role == "" || len(allowed) == 0 {
				WriteError(w, http.StatusForbidden, "platform_role_required", "insufficient platform permissions")
				return
			}
			if _, ok := allowed[role]; !ok {
				WriteError(w, http.StatusForbidden, "platform_role_required", "insufficient platform permissions")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireOrgRole enforces Scope 2 Org/Lobby RBAC roles (`owner`, `officer`, `player`, `spectator`).
// If OrgContext is not yet in ctx, it resolves it via resolver using `{orgId}` path param,
// `X-Org-ID` header, or `principal.OrgID`.
func RequireOrgRole(resolver OrgResolver, roles ...string) func(http.Handler) http.Handler {
	allowed := make(map[string]struct{}, len(roles))
	for _, role := range roles {
		if r := strings.ToLower(strings.TrimSpace(role)); r != "" {
			allowed[r] = struct{}{}
		}
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := PrincipalFromContext(r.Context())
			if !ok || strings.TrimSpace(p.UserID) == "" {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			oc, hasOrg := OrgFromContext(r.Context())
			if !hasOrg {
				if resolver == nil {
					WriteError(w, http.StatusForbidden, "org_context_required", "organization context required")
					return
				}
				pathOrg := strings.TrimSpace(r.PathValue("orgId"))
				headerOrg := strings.TrimSpace(r.Header.Get("X-Org-ID"))
				if pathOrg != "" && headerOrg != "" && pathOrg != headerOrg {
					WriteError(w, http.StatusForbidden, "org_mismatch", "URL orgId does not match X-Org-ID header")
					return
				}
				requestedOrg := headerOrg
				if requestedOrg == "" {
					requestedOrg = pathOrg
				}
				if requestedOrg == "" {
					requestedOrg = strings.TrimSpace(p.OrgID)
				}
				if requestedOrg == "" {
					WriteError(w, http.StatusForbidden, "org_context_required", "organization ID required")
					return
				}
				var err error
				oc, err = resolver.ResolveOrg(r.Context(), p, requestedOrg)
				if err != nil {
					WriteError(w, http.StatusForbidden, "org_access_denied", err.Error())
					return
				}
				r = r.WithContext(WithOrgContext(r.Context(), oc))
			}

			role := strings.ToLower(strings.TrimSpace(oc.Role))
			if len(allowed) == 0 {
				WriteError(w, http.StatusForbidden, "insufficient_org_role", "insufficient organization role")
				return
			}
			if _, ok := allowed[role]; !ok {
				WriteError(w, http.StatusForbidden, "insufficient_org_role", "insufficient organization role")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func isPublicPath(path string, exact map[string]struct{}, prefixes []string) bool {
	if _, ok := exact[path]; ok {
		return true
	}
	for _, pref := range prefixes {
		if strings.HasPrefix(path, pref) {
			return true
		}
	}
	return false
}

func isMutating(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

func hasCookieWithoutBearer(r *http.Request, cookieNames []string) bool {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Authorization"))), "bearer ") {
		return false
	}
	for _, name := range cookieNames {
		if c, err := r.Cookie(name); err == nil && strings.TrimSpace(c.Value) != "" {
			return true
		}
	}
	return false
}

func isAllowedOriginOrReferer(r *http.Request, allowed map[string]struct{}, normBase string) bool {
	origin := strings.TrimRight(strings.TrimSpace(r.Header.Get("Origin")), "/")
	if origin != "" {
		if _, ok := allowed[origin]; ok {
			return true
		}
		return normBase != "" && matchesBaseDomainOrigin(origin, normBase)
	}
	ref := strings.TrimSpace(r.Header.Get("Referer"))
	if ref == "" {
		return false
	}
	u, err := url.Parse(ref)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return false
	}
	refOrigin := u.Scheme + "://" + u.Host
	if _, ok := allowed[refOrigin]; ok {
		return true
	}
	return normBase != "" && matchesBaseDomainOrigin(refOrigin, normBase)
}

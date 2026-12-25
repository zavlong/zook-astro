package middleware

import (
	"net/http"
	"net/url"
	"strings"
)

// DefaultDevOrigins are the standard Zook Astro local development origins.
var DefaultDevOrigins = []string{
	"http://zook.localhost:18180",
	"http://admin.zook.localhost:18180",
	"http://localhost:3000",
	"http://localhost:5173",
}

// CORS enforces a strict credentialed origin allowlist (never `*` with credentials).
func CORS(allowedOrigins []string, next http.Handler) http.Handler {
	return CORSWithBaseDomain(allowedOrigins, "", next)
}

// CORSWithBaseDomain enforces strict origin allowlisting plus optional single-label
// subdomain matching against `*.<baseDomain>`.
func CORSWithBaseDomain(allowedOrigins []string, baseDomain string, next http.Handler) http.Handler {
	allowed := make(map[string]struct{}, len(allowedOrigins))
	for _, o := range allowedOrigins {
		if trimmed := strings.TrimRight(strings.TrimSpace(o), "/"); trimmed != "" {
			allowed[trimmed] = struct{}{}
		}
	}
	normBase := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(baseDomain), "."))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := strings.TrimRight(strings.TrimSpace(r.Header.Get("Origin")), "/")
		originAllowed := false
		if origin != "" {
			_, originAllowed = allowed[origin]
			if !originAllowed && normBase != "" {
				originAllowed = matchesBaseDomainOrigin(origin, normBase)
			}
			if originAllowed {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Add("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Org-ID, X-Request-ID, Idempotency-Key")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Max-Age", "600")
			}
		}

		if r.Method == http.MethodOptions {
			if origin != "" && !originAllowed {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func matchesBaseDomainOrigin(origin, baseDomain string) bool {
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return false
	}
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if host == "" {
		return false
	}
	if host == baseDomain {
		return true
	}
	suffix := "." + baseDomain
	if !strings.HasSuffix(host, suffix) {
		return false
	}
	sub := strings.TrimSuffix(host, suffix)
	return isValidSubdomainLabel(sub)
}

func isValidSubdomainLabel(label string) bool {
	if len(label) == 0 || len(label) > 63 {
		return false
	}
	if label[0] == '-' || label[len(label)-1] == '-' {
		return false
	}
	for i := 0; i < len(label); i++ {
		c := label[i]
		if !((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-') {
			return false
		}
	}
	return true
}

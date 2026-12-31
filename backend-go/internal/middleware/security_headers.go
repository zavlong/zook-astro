package middleware

import (
	"net/http"
	"strings"
)

// SecurityHeaders attaches baseline browser hardening headers to every response
// and strictly emits `X-Robots-Tag: noindex, nofollow, noarchive` on `/api/admin`
// and `/admin` routes.
func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

		if isAPIPath(r.URL.Path) {
			h.Set("Cache-Control", "private, no-store, no-cache, must-revalidate")
			h.Add("Vary", "Cookie")
			h.Add("Vary", "Authorization")
		}

		if isAdminPath(r.URL.Path) {
			h.Set("X-Robots-Tag", "noindex, nofollow, noarchive")
			h.Set("Cache-Control", "private, no-store, no-cache, must-revalidate")
		}

		next.ServeHTTP(w, r)
	})
}

func isAPIPath(path string) bool {
	p := strings.ToLower(strings.TrimSpace(path))
	return p == "/api" || strings.HasPrefix(p, "/api/")
}

func isAdminPath(path string) bool {
	p := strings.ToLower(strings.TrimSpace(path))
	return p == "/api/admin" || strings.HasPrefix(p, "/api/admin/") ||
		p == "/admin" || strings.HasPrefix(p, "/admin/")
}

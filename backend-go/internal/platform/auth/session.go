package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

// SignSessionToken signs a stateless HMAC-SHA256 session token carrying
// user_id, email, platform_role, org_id, session_version, and exp.
func (s *Service) SignSessionToken(u User, orgID string) (string, SessionClaims, error) {
	now := s.now()
	sv := u.SessionVersion
	if sv < 1 {
		sv = 1
	}
	role := u.PlatformRole
	if role == "" {
		role = PlatformRoleUser
	}
	claims := SessionClaims{
		TokenType:      "session",
		UserID:         u.ID,
		Email:          u.Email,
		PlatformRole:   role,
		OrgID:          strings.TrimSpace(orgID),
		SessionVersion: sv,
		IssuedAt:       now,
		ExpiresAt:      now.Add(s.sessionTTL),
	}
	raw, err := json.Marshal(claims)
	if err != nil {
		return "", SessionClaims{}, errors.New("unable to create session token")
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	return payload + "." + s.signPayload(payload), claims, nil
}

// ParseSessionToken verifies the HMAC-SHA256 signature, structure, and expiration.
func (s *Service) ParseSessionToken(rawToken string) (SessionClaims, error) {
	parts := strings.Split(strings.TrimSpace(rawToken), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return SessionClaims{}, ErrUnauthorized
	}
	expectedSig := s.signPayload(parts[0])
	if subtle.ConstantTimeCompare([]byte(parts[1]), []byte(expectedSig)) != 1 {
		return SessionClaims{}, ErrUnauthorized
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return SessionClaims{}, ErrUnauthorized
	}
	var claims SessionClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return SessionClaims{}, ErrUnauthorized
	}
	if claims.TokenType != "" && claims.TokenType != "session" {
		return SessionClaims{}, ErrUnauthorized
	}
	if strings.TrimSpace(claims.UserID) == "" || claims.SessionVersion < 1 {
		return SessionClaims{}, ErrUnauthorized
	}
	if !claims.ExpiresAt.After(s.now()) {
		return SessionClaims{}, ErrUnauthorized
	}
	return claims, nil
}

// AuthenticateRequest validates the `__session` (or legacy `zook_session`) HttpOnly cookie
// (or Bearer token), enforcing HMAC signature, expiry, `status == "active"`, AND live
// `session_version` equality against the backing store so logout-all, password reset, and
// suspension revoke sessions immediately across all backend replicas.
func (s *Service) AuthenticateRequest(ctx context.Context, r *http.Request) (*User, SessionClaims, error) {
	rawToken := ExtractRequestSessionToken(r)
	if rawToken == "" {
		return nil, SessionClaims{}, ErrUnauthorized
	}
	claims, err := s.ParseSessionToken(rawToken)
	if err != nil {
		return nil, SessionClaims{}, ErrUnauthorized
	}
	u, found, err := s.store.GetUserByID(ctx, claims.UserID)
	if err != nil || !found {
		return nil, SessionClaims{}, ErrUnauthorized
	}
	status := strings.ToLower(strings.TrimSpace(u.Status))
	if status == "" {
		status = AccountStatusActive
	}
	if status != AccountStatusActive {
		return nil, SessionClaims{}, ErrAccountSuspended
	}
	liveSV := u.SessionVersion
	if liveSV < 1 {
		liveSV = 1
	}
	if claims.SessionVersion != liveSV {
		return nil, SessionClaims{}, ErrUnauthorized
	}
	// Refresh platform_role from live store in case admin role was changed/revoked.
	claims.PlatformRole = u.PlatformRole
	cp := cloneUser(u)
	return &cp, claims, nil
}

// ExtractRequestSessionToken extracts a session token from the `__session` cookie
// (falling back to the legacy `zook_session` cookie) or an `Authorization: Bearer <token>` header.
func ExtractRequestSessionToken(r *http.Request) string {
	if r == nil {
		return ""
	}
	if c, err := r.Cookie(SessionCookieName); err == nil {
		if v := strings.TrimSpace(c.Value); v != "" {
			return v
		}
	}
	if c, err := r.Cookie(LegacySessionCookieName); err == nil {
		if v := strings.TrimSpace(c.Value); v != "" {
			return v
		}
	}
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	return ""
}

// SetSessionCookie writes the HttpOnly `__session` cookie (SameSite=Lax, Secure outside dev).
func (s *Service) SetSessionCookie(w http.ResponseWriter, r *http.Request, token string) {
	maxAge := int(s.sessionTTL.Seconds())
	if maxAge <= 0 {
		maxAge = int(DefaultSessionTTL.Seconds())
	}
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     "/",
		Domain:   s.cookieDomain,
		HttpOnly: true,
		Secure:   shouldUseSecureCookie(s.appEnv, r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   maxAge,
		Expires:  s.now().Add(time.Duration(maxAge) * time.Second),
	})
}

// ClearSessionCookie expires both the `__session` cookie and the legacy `zook_session` cookie.
func (s *Service) ClearSessionCookie(w http.ResponseWriter, r *http.Request) {
	secure := shouldUseSecureCookie(s.appEnv, r)
	for _, name := range []string{SessionCookieName, LegacySessionCookieName} {
		http.SetCookie(w, &http.Cookie{
			Name:     name,
			Value:    "",
			Path:     "/",
			Domain:   s.cookieDomain,
			HttpOnly: true,
			Secure:   secure,
			SameSite: http.SameSiteLaxMode,
			MaxAge:   -1,
			Expires:  time.Unix(0, 0).UTC(),
		})
	}
}

func shouldUseSecureCookie(appEnv string, r *http.Request) bool {
	if strings.ToLower(strings.TrimSpace(appEnv)) != "development" {
		return true
	}
	if r == nil {
		return false
	}
	if r.TLS != nil {
		return true
	}
	proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto"))
	if idx := strings.IndexByte(proto, ','); idx >= 0 {
		proto = strings.TrimSpace(proto[:idx])
	}
	return strings.EqualFold(proto, "https")
}

func (s *Service) signPayload(payload string) string {
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

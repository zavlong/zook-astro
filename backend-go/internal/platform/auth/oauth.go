package auth

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	defaultGoogleAuthURL     = "https://accounts.google.com/o/oauth2/v2/auth"
	defaultGoogleTokenURL    = "https://oauth2.googleapis.com/token"
	defaultGoogleUserInfoURL = "https://openidconnect.googleapis.com/v1/userinfo"
	oauthStateTTL            = 10 * time.Minute
)

// GoogleOAuthConfig enables optional Google OAuth sign-in using stdlib net/http.
type GoogleOAuthConfig struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string
	AuthURL      string
	TokenURL     string
	UserInfoURL  string
	HTTPClient   *http.Client
}

type oauthStateClaims struct {
	Nonce     string    `json:"nonce"`
	NextPath  string    `json:"next,omitempty"`
	IssuedAt  time.Time `json:"iat"`
	ExpiresAt time.Time `json:"exp"`
}

func (c GoogleOAuthConfig) isConfigured() bool {
	return strings.TrimSpace(c.ClientID) != "" &&
		strings.TrimSpace(c.ClientSecret) != "" &&
		strings.TrimSpace(c.RedirectURL) != ""
}

// StartGoogleOAuth returns the Google OAuth consent URL with an HMAC-signed stateless CSRF state.
func (s *Service) StartGoogleOAuth(nextPath string) (string, string, error) {
	if !s.googleOAuth.isConfigured() {
		return "", "", ErrOAuthNotConfigured
	}
	nonce, _, err := GenerateRandomToken(16)
	if err != nil {
		return "", "", err
	}
	now := s.now()
	claims := oauthStateClaims{
		Nonce:     nonce,
		NextPath:  sanitizeNextPath(nextPath),
		IssuedAt:  now,
		ExpiresAt: now.Add(oauthStateTTL),
	}
	raw, err := json.Marshal(claims)
	if err != nil {
		return "", "", err
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	state := payload + "." + s.signPayload(payload)

	authBase := s.googleOAuth.AuthURL
	if authBase == "" {
		authBase = defaultGoogleAuthURL
	}
	q := url.Values{}
	q.Set("client_id", s.googleOAuth.ClientID)
	q.Set("redirect_uri", s.googleOAuth.RedirectURL)
	q.Set("response_type", "code")
	q.Set("scope", "openid email profile")
	q.Set("state", state)
	q.Set("prompt", "select_account")

	return authBase + "?" + q.Encode(), state, nil
}

// HandleGoogleOAuthCallback verifies state, exchanges the authorization code, links/creates the user, and returns a session.
func (s *Service) HandleGoogleOAuthCallback(ctx context.Context, code, state string) (AuthResult, string, error) {
	if !s.googleOAuth.isConfigured() {
		return AuthResult{}, "", ErrOAuthNotConfigured
	}
	claims, err := s.verifyOAuthState(state)
	if err != nil {
		return AuthResult{}, "", ErrInvalidToken
	}
	if strings.TrimSpace(code) == "" {
		return AuthResult{}, "", errors.New("missing authorization code")
	}

	accessToken, err := s.exchangeGoogleCode(ctx, code)
	if err != nil {
		return AuthResult{}, "", err
	}
	profile, err := s.fetchGoogleProfile(ctx, accessToken)
	if err != nil {
		return AuthResult{}, "", err
	}
	if profile.Sub == "" || profile.Email == "" {
		return AuthResult{}, "", errors.New("incomplete Google OAuth profile")
	}

	u, err := s.resolveOrCreateGoogleUser(ctx, profile)
	if err != nil {
		return AuthResult{}, "", err
	}
	if strings.ToLower(u.Status) == AccountStatusSuspended {
		return AuthResult{}, "", ErrAccountSuspended
	}

	tok, _, err := s.SignSessionToken(u, "")
	if err != nil {
		return AuthResult{}, "", err
	}
	return AuthResult{User: &u, SessionToken: tok}, claims.NextPath, nil
}

func (s *Service) verifyOAuthState(state string) (oauthStateClaims, error) {
	parts := strings.Split(strings.TrimSpace(state), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return oauthStateClaims{}, ErrInvalidToken
	}
	if subtle.ConstantTimeCompare([]byte(parts[1]), []byte(s.signPayload(parts[0]))) != 1 {
		return oauthStateClaims{}, ErrInvalidToken
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return oauthStateClaims{}, ErrInvalidToken
	}
	var claims oauthStateClaims
	if err := json.Unmarshal(raw, &claims); err != nil {
		return oauthStateClaims{}, ErrInvalidToken
	}
	if !claims.ExpiresAt.After(s.now()) {
		return oauthStateClaims{}, ErrInvalidToken
	}
	return claims, nil
}

type googleUserProfile struct {
	Sub     string `json:"sub"`
	Email   string `json:"email"`
	Name    string `json:"name"`
	Picture string `json:"picture"`
}

func (s *Service) exchangeGoogleCode(ctx context.Context, code string) (string, error) {
	tokenURL := s.googleOAuth.TokenURL
	if tokenURL == "" {
		tokenURL = defaultGoogleTokenURL
	}
	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", s.googleOAuth.ClientID)
	form.Set("client_secret", s.googleOAuth.ClientSecret)
	form.Set("redirect_uri", s.googleOAuth.RedirectURL)
	form.Set("grant_type", "authorization_code")

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("oauth token exchange failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("oauth token endpoint returned %d", resp.StatusCode)
	}
	var payload struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.AccessToken == "" {
		return "", errors.New("invalid token response from Google")
	}
	return payload.AccessToken, nil
}

func (s *Service) fetchGoogleProfile(ctx context.Context, accessToken string) (googleUserProfile, error) {
	infoURL := s.googleOAuth.UserInfoURL
	if infoURL == "" {
		infoURL = defaultGoogleUserInfoURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, infoURL, nil)
	if err != nil {
		return googleUserProfile{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return googleUserProfile{}, fmt.Errorf("oauth userinfo failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return googleUserProfile{}, fmt.Errorf("oauth userinfo returned %d", resp.StatusCode)
	}
	var prof googleUserProfile
	if err := json.NewDecoder(resp.Body).Decode(&prof); err != nil {
		return googleUserProfile{}, err
	}
	prof.Email = NormalizeEmail(prof.Email)
	return prof, nil
}

func (s *Service) resolveOrCreateGoogleUser(ctx context.Context, prof googleUserProfile) (User, error) {
	if link, found, err := s.store.GetOAuthIdentity(ctx, "google", prof.Sub); err != nil {
		return User{}, err
	} else if found {
		u, ok, err := s.store.GetUserByID(ctx, link.UserID)
		if err == nil && ok {
			return u, nil
		}
	}

	u, found, err := s.store.GetUserByEmail(ctx, prof.Email)
	if err != nil {
		return User{}, err
	}
	if !found {
		name := strings.TrimSpace(prof.Name)
		if name == "" {
			name = strings.Split(prof.Email, "@")[0]
		}
		u, err = s.store.CreateUser(ctx, User{
			ID:             uuid.NewString(),
			Email:          prof.Email,
			DisplayName:    name,
			AvatarURL:      prof.Picture,
			PlatformRole:   PlatformRoleUser,
			Status:         AccountStatusActive,
			EmailVerified:  true,
			MFAMethod:      MFAMethodEmailOTP,
			SessionVersion: 1,
		})
		if err != nil {
			return User{}, err
		}
	}

	_ = s.store.UpsertOAuthIdentity(ctx, OAuthIdentity{
		ID:             uuid.NewString(),
		UserID:         u.ID,
		Provider:       "google",
		ProviderUserID: prof.Sub,
		Email:          prof.Email,
		DisplayName:    prof.Name,
	})
	return u, nil
}

func sanitizeNextPath(raw string) string {
	p := strings.TrimSpace(raw)
	if p == "" || !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") {
		return "/"
	}
	return p
}

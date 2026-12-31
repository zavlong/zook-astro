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
	oauthStateCookieName     = "zook_oauth_state"

	GoogleModeOAuth        = "oauth"
	GoogleModeFirebase     = "firebase"
	GoogleModeDevSimulator = "dev_simulator"
	GoogleModeDisabled     = "disabled"
)

// GoogleOAuthConfig enables Google OAuth 2.0, zero-secret Firebase Google Sign-In,
// and optional local development Google Sign-In simulator endpoints.
type GoogleOAuthConfig struct {
	ClientID          string
	ClientSecret      string
	KeyLookup         func(string) string
	RedirectURL       string
	FirebaseProjectID string
	FirebaseVerifier  *FirebaseTokenVerifier
	AllowDevSimulator bool
	AuthURL           string
	TokenURL          string
	UserInfoURL       string
	HTTPClient        *http.Client
}

type oauthStateClaims struct {
	Nonce     string    `json:"nonce"`
	NextPath  string    `json:"next,omitempty"`
	IssuedAt  time.Time `json:"iat"`
	ExpiresAt time.Time `json:"exp"`
}

func (c GoogleOAuthConfig) resolveCredentials() (clientID, clientSecret string) {
	clientID = strings.TrimSpace(c.ClientID)
	clientSecret = strings.TrimSpace(c.ClientSecret)
	if c.KeyLookup != nil {
		if v := strings.TrimSpace(c.KeyLookup("GOOGLE_OAUTH_CLIENT_ID")); v != "" {
			clientID = v
		}
		if v := strings.TrimSpace(c.KeyLookup("GOOGLE_OAUTH_CLIENT_SECRET")); v != "" {
			clientSecret = v
		}
	}
	return clientID, clientSecret
}

func (c GoogleOAuthConfig) isLiveOAuthConfigured() bool {
	cid, sec := c.resolveCredentials()
	return cid != "" && sec != ""
}

func (c GoogleOAuthConfig) isConfigured() bool {
	return c.isLiveOAuthConfigured() && strings.TrimSpace(c.RedirectURL) != ""
}

func (c GoogleOAuthConfig) resolveRedirectURL(fallback string) string {
	if r := strings.TrimSpace(c.RedirectURL); r != "" {
		return r
	}
	return strings.TrimSpace(fallback)
}

// AuthProviders returns the active authentication capabilities for client UIs.
// Real Google auth (OAuth 2.0 or Firebase Google Sign-In) always takes precedence
// over the local development simulator so clicking Google opens the real account picker.
func (s *Service) AuthProviders() AuthProvidersResponse {
	mode := GoogleModeDisabled
	if s.googleOAuth.isLiveOAuthConfigured() {
		mode = GoogleModeOAuth
	} else if s.googleOAuth.FirebaseVerifier != nil {
		mode = GoogleModeFirebase
	} else if s.isDevelopment() && s.googleOAuth.AllowDevSimulator {
		mode = GoogleModeDevSimulator
	}
	return AuthProvidersResponse{
		PasswordEnabled:     true,
		GoogleEnabled:       mode != GoogleModeDisabled,
		GoogleMode:          mode,
		DemoAccountsEnabled: s.isDevelopment(),
	}
}

// StartGoogleOAuth returns the Google OAuth consent URL with an HMAC-signed stateless CSRF state.
func (s *Service) StartGoogleOAuth(nextPath string) (string, string, error) {
	return s.StartGoogleOAuthWithRedirect(nextPath, "")
}

// StartGoogleOAuthWithRedirect returns the Google OAuth consent URL using RedirectURL or fallbackRedirectURL.
func (s *Service) StartGoogleOAuthWithRedirect(nextPath, fallbackRedirectURL string) (string, string, error) {
	clientID, clientSecret := s.googleOAuth.resolveCredentials()
	redirectURL := s.googleOAuth.resolveRedirectURL(fallbackRedirectURL)
	if clientID == "" || clientSecret == "" || redirectURL == "" {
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
	q.Set("client_id", clientID)
	q.Set("redirect_uri", redirectURL)
	q.Set("response_type", "code")
	q.Set("scope", "openid email profile")
	q.Set("state", state)
	q.Set("prompt", "select_account")

	return authBase + "?" + q.Encode(), state, nil
}

// HandleGoogleOAuthCallback verifies state, exchanges the authorization code, links/creates the user, and returns a session.
func (s *Service) HandleGoogleOAuthCallback(ctx context.Context, code, state string) (AuthResult, string, error) {
	return s.HandleGoogleOAuthCallbackWithRedirect(ctx, code, state, "")
}

// HandleGoogleOAuthCallbackWithRedirect mirrors HandleGoogleOAuthCallback with a request-derived redirect fallback.
func (s *Service) HandleGoogleOAuthCallbackWithRedirect(ctx context.Context, code, state, fallbackRedirectURL string) (AuthResult, string, error) {
	clientID, clientSecret := s.googleOAuth.resolveCredentials()
	redirectURL := s.googleOAuth.resolveRedirectURL(fallbackRedirectURL)
	if clientID == "" || clientSecret == "" || redirectURL == "" {
		return AuthResult{}, "", ErrOAuthNotConfigured
	}
	claims, err := s.verifyOAuthState(state)
	if err != nil {
		return AuthResult{}, "", ErrInvalidToken
	}
	if strings.TrimSpace(code) == "" {
		return AuthResult{}, "", errors.New("missing authorization code")
	}

	accessToken, err := s.exchangeGoogleCode(ctx, code, clientID, clientSecret, redirectURL)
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
	if !profile.EmailVerified {
		return AuthResult{}, "", errors.New("Google account email must be verified")
	}

	res, err := s.CompleteGoogleLogin(ctx, profile)
	if err != nil {
		return AuthResult{}, "", err
	}
	return res, claims.NextPath, nil
}

// LoginWithFirebaseGoogle verifies a Firebase Auth RS256 ID token and completes Zook Astro sign-in/signup.
func (s *Service) LoginWithFirebaseGoogle(ctx context.Context, idToken string) (AuthResult, error) {
	if s.googleOAuth.FirebaseVerifier == nil {
		return AuthResult{}, errors.New("Firebase Google Sign-In is not configured")
	}
	fbID, err := s.googleOAuth.FirebaseVerifier.Verify(ctx, idToken)
	if err != nil {
		return AuthResult{}, err
	}
	return s.CompleteGoogleLogin(ctx, googleUserProfile{
		Sub:           fbID.UID,
		Email:         NormalizeEmail(fbID.Email),
		Name:          fbID.DisplayName,
		Picture:       fbID.Picture,
		EmailVerified: fbID.EmailVerified,
	})
}

// LoginWithGoogleDev signs in/creates a user via the local development Google simulator (strictly dev-only).
func (s *Service) LoginWithGoogleDev(ctx context.Context, email, displayName string) (AuthResult, error) {
	if !s.isDevelopment() || !s.googleOAuth.AllowDevSimulator {
		return AuthResult{}, ErrForbiddenInProd
	}
	norm := NormalizeEmail(email)
	if norm == "" || !strings.Contains(norm, "@") {
		return AuthResult{}, errors.New("valid email address is required")
	}
	name := strings.TrimSpace(displayName)
	if name == "" {
		name = strings.Split(norm, "@")[0]
	}
	return s.CompleteGoogleLogin(ctx, googleUserProfile{
		Sub:           "dev-google:" + norm,
		Email:         norm,
		Name:          name,
		EmailVerified: true,
	})
}

// CompleteGoogleLogin enforces verified email, unverified-password conflict protection,
// suspension checks, MFA challenges, and issues a Zook Astro session token.
func (s *Service) CompleteGoogleLogin(ctx context.Context, profile googleUserProfile) (AuthResult, error) {
	profile.Email = NormalizeEmail(profile.Email)
	if profile.Email == "" || !strings.Contains(profile.Email, "@") {
		return AuthResult{}, errors.New("valid email address is required")
	}
	if !profile.EmailVerified {
		return AuthResult{}, errors.New("Google account email must be verified")
	}

	u, err := s.resolveOrCreateGoogleUser(ctx, profile)
	if err != nil {
		return AuthResult{}, err
	}
	if strings.ToLower(u.Status) == AccountStatusSuspended {
		return AuthResult{}, ErrAccountSuspended
	}
	if u.MFAEnabled {
		if _, err := s.issueOTPChallenge(ctx, u); err != nil {
			return AuthResult{}, err
		}
		chTok, err := s.IssueMFAChallengeToken(u, "login")
		if err != nil {
			return AuthResult{}, err
		}
		return AuthResult{
			MFARequired:       true,
			MFAChallengeToken: chTok,
			MaskedEmail:       MaskEmail(u.Email),
		}, nil
	}

	tok, _, err := s.SignSessionToken(u, "")
	if err != nil {
		return AuthResult{}, err
	}
	return AuthResult{User: &u, SessionToken: tok}, nil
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
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
	EmailVerified bool   `json:"email_verified"`
}

func (s *Service) exchangeGoogleCode(ctx context.Context, code, clientID, clientSecret, redirectURL string) (string, error) {
	tokenURL := s.googleOAuth.TokenURL
	if tokenURL == "" {
		tokenURL = defaultGoogleTokenURL
	}
	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", clientID)
	form.Set("client_secret", clientSecret)
	form.Set("redirect_uri", redirectURL)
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
	sub := strings.TrimSpace(prof.Sub)
	if sub != "" {
		if link, found, err := s.store.GetOAuthIdentity(ctx, "google", sub); err != nil {
			return User{}, err
		} else if found {
			u, ok, err := s.store.GetUserByID(ctx, link.UserID)
			if err == nil && ok {
				return s.backfillGoogleUserFields(ctx, u, prof)
			}
		}
	}

	u, found, err := s.store.GetUserByEmail(ctx, prof.Email)
	if err != nil {
		return User{}, err
	}
	if found {
		if !u.EmailVerified && strings.TrimSpace(u.PasswordHash) != "" {
			return User{}, ErrAccountConflictUnverified
		}
		u, err = s.backfillGoogleUserFields(ctx, u, prof)
		if err != nil {
			return User{}, err
		}
	} else {
		name := strings.TrimSpace(prof.Name)
		if name == "" {
			name = strings.Split(prof.Email, "@")[0]
		}
		u, err = s.store.CreateUser(ctx, User{
			ID:             uuid.NewString(),
			Email:          prof.Email,
			DisplayName:    name,
			AvatarURL:      strings.TrimSpace(prof.Picture),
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

	if sub != "" {
		_ = s.store.UpsertOAuthIdentity(ctx, OAuthIdentity{
			ID:             uuid.NewString(),
			UserID:         u.ID,
			Provider:       "google",
			ProviderUserID: sub,
			Email:          prof.Email,
			DisplayName:    strings.TrimSpace(prof.Name),
		})
	}
	return u, nil
}

func (s *Service) backfillGoogleUserFields(ctx context.Context, u User, prof googleUserProfile) (User, error) {
	changed := false
	if !u.EmailVerified {
		u.EmailVerified = true
		changed = true
	}
	if strings.TrimSpace(u.DisplayName) == "" && strings.TrimSpace(prof.Name) != "" {
		u.DisplayName = strings.TrimSpace(prof.Name)
		changed = true
	}
	if strings.TrimSpace(u.AvatarURL) == "" && strings.TrimSpace(prof.Picture) != "" {
		u.AvatarURL = strings.TrimSpace(prof.Picture)
		changed = true
	}
	if !changed {
		return u, nil
	}
	return s.store.UpdateUser(ctx, u)
}

func sanitizeNextPath(raw string) string {
	p := strings.TrimSpace(raw)
	if p == "" || !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") || strings.ContainsAny(p, "\r\n\\") {
		return "/"
	}
	return p
}

package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// ServiceConfig configures the Zook Astro auth service.
type ServiceConfig struct {
	Store             Store
	AppEnv            string
	SessionSecret     string
	CookieDomain      string
	SessionTTL        time.Duration
	DemoLoginPassword string
	GoogleOAuth       GoogleOAuthConfig
	NowFn             func() time.Time
	OnDevDelivery     func(DevDelivery)
}

// Service implements Zook Astro identity, sessions, lockout, MFA, OAuth, and bootstrap.
type Service struct {
	store             Store
	appEnv            string
	secret            []byte
	cookieDomain      string
	sessionTTL        time.Duration
	demoLoginPassword string
	googleOAuth       GoogleOAuthConfig
	httpClient        *http.Client
	nowFn             func() time.Time
	onDevDelivery     func(DevDelivery)

	devMu     sync.Mutex
	devOutbox []DevDelivery
}

// NewService creates an auth Service with safe defaults.
func NewService(cfg ServiceConfig) *Service {
	ttl := cfg.SessionTTL
	if ttl <= 0 {
		ttl = DefaultSessionTTL
	}
	appEnv := strings.ToLower(strings.TrimSpace(cfg.AppEnv))
	if appEnv == "" {
		appEnv = "development"
	}
	nowFn := cfg.NowFn
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	client := cfg.GoogleOAuth.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	googleOAuth := cfg.GoogleOAuth
	if googleOAuth.FirebaseVerifier == nil && strings.TrimSpace(googleOAuth.FirebaseProjectID) != "" {
		googleOAuth.FirebaseVerifier = NewFirebaseTokenVerifier(strings.TrimSpace(googleOAuth.FirebaseProjectID), client)
	}
	return &Service{
		store:             cfg.Store,
		appEnv:            appEnv,
		secret:            []byte(cfg.SessionSecret),
		cookieDomain:      strings.TrimSpace(cfg.CookieDomain),
		sessionTTL:        ttl,
		demoLoginPassword: cfg.DemoLoginPassword,
		googleOAuth:       googleOAuth,
		httpClient:        client,
		nowFn:             nowFn,
		onDevDelivery:     cfg.OnDevDelivery,
	}
}

func (s *Service) now() time.Time {
	return s.nowFn().UTC()
}

func (s *Service) isDevelopment() bool {
	return s.appEnv == "development"
}

func (s *Service) emitDevDelivery(kind, email, code string) {
	ev := DevDelivery{Kind: kind, Email: email, Code: code, IssuedAt: s.now()}
	s.devMu.Lock()
	s.devOutbox = append(s.devOutbox, ev)
	if len(s.devOutbox) > 50 {
		s.devOutbox = s.devOutbox[len(s.devOutbox)-50:]
	}
	s.devMu.Unlock()
	if s.onDevDelivery != nil {
		s.onDevDelivery(ev)
	}
}

// LastDevDelivery returns the most recent delivery matching kind and email (dev/tests only).
func (s *Service) LastDevDelivery(kind, email string) (DevDelivery, bool) {
	norm := NormalizeEmail(email)
	s.devMu.Lock()
	defer s.devMu.Unlock()
	for i := len(s.devOutbox) - 1; i >= 0; i-- {
		d := s.devOutbox[i]
		if d.Kind == kind && NormalizeEmail(d.Email) == norm {
			return d, true
		}
	}
	return DevDelivery{}, false
}

// Signup registers a new user with PBKDF2-HMAC-SHA256 hashing and signs a session.
func (s *Service) Signup(ctx context.Context, email, password, displayName string) (AuthResult, error) {
	norm := NormalizeEmail(email)
	if norm == "" || !strings.Contains(norm, "@") {
		return AuthResult{}, errors.New("valid email address is required")
	}
	hash, err := HashPassword(password)
	if err != nil {
		return AuthResult{}, err
	}
	name := strings.TrimSpace(displayName)
	if name == "" {
		name = strings.Split(norm, "@")[0]
	}

	u, err := s.store.CreateUser(ctx, User{
		ID:             uuid.NewString(),
		Email:          norm,
		DisplayName:    name,
		PasswordHash:   hash,
		PlatformRole:   PlatformRoleUser,
		Status:         AccountStatusActive,
		MFAMethod:      MFAMethodEmailOTP,
		SessionVersion: 1,
	})
	if err != nil {
		return AuthResult{}, err
	}
	_, _ = s.RequestEmailVerification(ctx, u.ID)

	tok, _, err := s.SignSessionToken(u, "")
	if err != nil {
		return AuthResult{}, err
	}
	return AuthResult{User: &u, SessionToken: tok}, nil
}

// Login authenticates email + password with 5-attempt / 15-minute lockout and MFA support.
func (s *Service) Login(ctx context.Context, email, password string) (AuthResult, error) {
	norm := NormalizeEmail(email)
	u, found, err := s.store.GetUserByEmail(ctx, norm)
	if err != nil {
		return AuthResult{}, err
	}
	if !found {
		equalizeMissingAccountTiming(password)
		return AuthResult{}, ErrInvalidCredentials
	}
	if strings.ToLower(u.Status) == AccountStatusSuspended {
		return AuthResult{}, ErrAccountSuspended
	}
	now := s.now()
	if u.LockedUntil != nil && u.LockedUntil.After(now) {
		return AuthResult{}, ErrAccountLocked
	}

	ok, err := VerifyPassword(password, u.PasswordHash)
	if err != nil || !ok {
		attempts := u.FailedAttempts + 1
		var lockUntil *time.Time
		if attempts >= MaxFailedLoginAttempts {
			t := now.Add(LockoutDuration)
			lockUntil = &t
		}
		_ = s.store.RecordFailedLogin(ctx, u.ID, attempts, lockUntil)
		if lockUntil != nil {
			return AuthResult{}, ErrAccountLocked
		}
		return AuthResult{}, ErrInvalidCredentials
	}

	if u.FailedAttempts > 0 || u.LockedUntil != nil {
		_ = s.store.ResetFailedLogin(ctx, u.ID)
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

// LogoutAll bumps session_version, revoking every active session cookie immediately.
func (s *Service) LogoutAll(ctx context.Context, userID string) (int, error) {
	return s.store.IncrementSessionVersion(ctx, userID)
}

// RequestEmailVerification creates a hashed 24-hour verification token.
func (s *Service) RequestEmailVerification(ctx context.Context, userID string) (string, error) {
	u, found, err := s.store.GetUserByID(ctx, userID)
	if err != nil || !found {
		return "", ErrNotFound
	}
	raw, hash, err := GenerateRandomToken(24)
	if err != nil {
		return "", err
	}
	now := s.now()
	if err := s.store.CreateEmailVerification(ctx, VerificationToken{
		ID:        uuid.NewString(),
		UserID:    u.ID,
		TokenHash: hash,
		ExpiresAt: now.Add(EmailVerifyTTL),
		CreatedAt: now,
	}); err != nil {
		return "", err
	}
	s.emitDevDelivery("email_verify", u.Email, raw)
	return raw, nil
}

// ConfirmEmailVerification consumes a verification token and marks the user verified.
func (s *Service) ConfirmEmailVerification(ctx context.Context, rawToken string) error {
	tok, ok, err := s.store.ConsumeEmailVerification(ctx, HashTokenSHA256(rawToken), s.now())
	if err != nil {
		return err
	}
	if !ok {
		return ErrInvalidToken
	}
	u, found, err := s.store.GetUserByID(ctx, tok.UserID)
	if err != nil || !found {
		return ErrNotFound
	}
	u.EmailVerified = true
	_, err = s.store.UpdateUser(ctx, u)
	return err
}

// RequestPasswordReset issues a hashed 1-hour password reset token (silently succeeds if email missing).
func (s *Service) RequestPasswordReset(ctx context.Context, email string) error {
	u, found, err := s.store.GetUserByEmail(ctx, email)
	if err != nil || !found {
		return nil
	}
	raw, hash, err := GenerateRandomToken(24)
	if err != nil {
		return err
	}
	now := s.now()
	if err := s.store.CreatePasswordReset(ctx, VerificationToken{
		ID:        uuid.NewString(),
		UserID:    u.ID,
		TokenHash: hash,
		ExpiresAt: now.Add(PasswordResetTTL),
		CreatedAt: now,
	}); err != nil {
		return err
	}
	s.emitDevDelivery("password_reset", u.Email, raw)
	return nil
}

// ConfirmPasswordReset validates the reset token, updates password, clears lockout, and bumps session_version.
func (s *Service) ConfirmPasswordReset(ctx context.Context, rawToken, newPassword string) error {
	hash, err := HashPassword(newPassword)
	if err != nil {
		return err
	}
	tok, ok, err := s.store.ConsumePasswordReset(ctx, HashTokenSHA256(rawToken), s.now())
	if err != nil {
		return err
	}
	if !ok {
		return ErrInvalidToken
	}
	u, found, err := s.store.GetUserByID(ctx, tok.UserID)
	if err != nil || !found {
		return ErrNotFound
	}
	u.PasswordHash = hash
	u.SessionVersion++
	u.FailedAttempts = 0
	u.LockedUntil = nil
	_, err = s.store.UpdateUser(ctx, u)
	return err
}

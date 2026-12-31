package auth

import (
	"errors"
	"strings"
	"time"
)

const (
	// SessionCookieName is "__session" because Firebase Hosting rewrites to Cloud Run
	// strip every incoming cookie except "__session" on CDN-proxied requests.
	SessionCookieName       = "__session"
	LegacySessionCookieName = "zook_session"

	PlatformRoleUser             = "user"
	PlatformRoleSuperAdmin       = "super_admin"
	PlatformRoleOpsSupport       = "ops_support"
	PlatformRoleFinanceAnalytics = "finance_analytics"
	PlatformRoleSupportReadonly  = "support_readonly"

	AccountStatusActive    = "active"
	AccountStatusSuspended = "suspended"

	MFAMethodEmailOTP = "email_otp"

	MaxFailedLoginAttempts = 5
	LockoutDuration        = 15 * time.Minute
	DefaultSessionTTL      = 7 * 24 * time.Hour
	EmailVerifyTTL         = 24 * time.Hour
	PasswordResetTTL       = 1 * time.Hour
	MFAChallengeTTL        = 10 * time.Minute
	MFAMaxAttempts         = 5
	RecoveryCodeCount      = 8
)

var (
	ErrUnauthorized       = errors.New("authentication required")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrAccountLocked      = errors.New("account temporarily locked due to too many failed sign-in attempts")
	ErrAccountSuspended   = errors.New("account is suspended")
	ErrEmailExists        = errors.New("an account with this email already exists")
	ErrNotFound           = errors.New("not found")
	ErrInvalidToken       = errors.New("token is invalid or has expired")
	ErrMFARequired        = errors.New("multi-factor verification required")
	ErrForbiddenInProd           = errors.New("this endpoint is disabled outside development")
	ErrOAuthNotConfigured        = errors.New("Google OAuth is not configured")
	ErrAccountConflictUnverified = errors.New("an unverified password account already exists for this email; please sign in with your password and verify your email first")
)

// AuthProvidersResponse describes active authentication modes for the client UI.
type AuthProvidersResponse struct {
	PasswordEnabled     bool   `json:"passwordEnabled"`
	GoogleEnabled       bool   `json:"googleEnabled"`
	GoogleMode          string `json:"googleMode"`
	DemoAccountsEnabled bool   `json:"demoAccountsEnabled"`
}

// User represents a Zook Astro account persisted in `users`.
type User struct {
	ID             string     `json:"id"`
	Email          string     `json:"email"`
	DisplayName    string     `json:"displayName"`
	AvatarURL      string     `json:"avatarUrl,omitempty"`
	PasswordHash   string     `json:"-"`
	PlatformRole   string     `json:"platformRole"`
	Status         string     `json:"status"`
	EmailVerified  bool       `json:"emailVerified"`
	MFAEnabled     bool       `json:"mfaEnabled"`
	MFAMethod      string     `json:"mfaMethod"`
	SessionVersion int        `json:"sessionVersion"`
	FailedAttempts int        `json:"-"`
	LockedUntil    *time.Time `json:"lockedUntil,omitempty"`
	CreatedAt      time.Time  `json:"createdAt"`
	UpdatedAt      time.Time  `json:"updatedAt"`
}

// SessionClaims is the HMAC-SHA256 signed payload stored in the `__session` HttpOnly cookie.
type SessionClaims struct {
	TokenType      string    `json:"typ"`
	UserID         string    `json:"user_id"`
	Email          string    `json:"email"`
	PlatformRole   string    `json:"platform_role"`
	OrgID          string    `json:"org_id,omitempty"`
	SessionVersion int       `json:"session_version"`
	IssuedAt       time.Time `json:"iat"`
	ExpiresAt      time.Time `json:"exp"`
}

// VerificationToken represents a hashed email verification or password reset token.
type VerificationToken struct {
	ID         string
	UserID     string
	TokenHash  string
	ExpiresAt  time.Time
	ConsumedAt *time.Time
	CreatedAt  time.Time
}

// MFAChallenge represents an Email-OTP challenge row in `mfa_challenges`.
type MFAChallenge struct {
	ID          string
	UserID      string
	CodeHash    string
	Attempts    int
	MaxAttempts int
	ExpiresAt   time.Time
	ConsumedAt  *time.Time
	CreatedAt   time.Time
}

// RecoveryCode represents a single-use SHA-256 hashed recovery code.
type RecoveryCode struct {
	ID        string
	UserID    string
	CodeHash  string
	UsedAt    *time.Time
	CreatedAt time.Time
}

// OAuthIdentity links an external OAuth provider account to a Zook Astro user.
type OAuthIdentity struct {
	ID             string
	UserID         string
	Provider       string
	ProviderUserID string
	Email          string
	DisplayName    string
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// AuthResult is returned by signup/login/mfa/oauth/demo-session operations.
type AuthResult struct {
	User              *User  `json:"user,omitempty"`
	SessionToken      string `json:"-"`
	MFARequired       bool   `json:"mfaRequired,omitempty"`
	MFAChallengeToken string `json:"mfaChallengeToken,omitempty"`
	MaskedEmail       string `json:"maskedEmail,omitempty"`
}

// DevDelivery captures outgoing verification/reset/OTP codes when running in dev or tests.
type DevDelivery struct {
	Kind      string    `json:"kind"`
	Email     string    `json:"email"`
	Code      string    `json:"code"`
	IssuedAt  time.Time `json:"issuedAt"`
}

// NormalizeEmail lowercases and trims an email address.
func NormalizeEmail(raw string) string {
	return strings.ToLower(strings.TrimSpace(raw))
}

// IsValidPlatformRole checks whether a platform role is part of the 5-value enum.
func IsValidPlatformRole(role string) bool {
	switch role {
	case PlatformRoleUser,
		PlatformRoleSuperAdmin,
		PlatformRoleOpsSupport,
		PlatformRoleFinanceAnalytics,
		PlatformRoleSupportReadonly:
		return true
	default:
		return false
	}
}

func cloneUser(u User) User {
	cp := u
	if u.LockedUntil != nil {
		t := *u.LockedUntil
		cp.LockedUntil = &t
	}
	return cp
}

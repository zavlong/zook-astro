package auth

import (
	"context"
	"time"
)

// Store defines the persistence contract implemented identically by MemoryStore
// (offline/unit testing) and PGStore (PostgreSQL 16 + FORCE RLS).
type Store interface {
	CreateUser(ctx context.Context, u User) (User, error)
	GetUserByID(ctx context.Context, id string) (User, bool, error)
	GetUserByEmail(ctx context.Context, email string) (User, bool, error)
	UpdateUser(ctx context.Context, u User) (User, error)
	IncrementSessionVersion(ctx context.Context, userID string) (int, error)
	RecordFailedLogin(ctx context.Context, userID string, attempts int, lockedUntil *time.Time) error
	ResetFailedLogin(ctx context.Context, userID string) error

	CreateEmailVerification(ctx context.Context, tok VerificationToken) error
	ConsumeEmailVerification(ctx context.Context, tokenHash string, now time.Time) (VerificationToken, bool, error)

	CreatePasswordReset(ctx context.Context, tok VerificationToken) error
	ConsumePasswordReset(ctx context.Context, tokenHash string, now time.Time) (VerificationToken, bool, error)

	CreateMFAChallenge(ctx context.Context, ch MFAChallenge) error
	GetLatestActiveMFAChallenge(ctx context.Context, userID string, now time.Time) (MFAChallenge, bool, error)
	IncrementMFAChallengeAttempts(ctx context.Context, challengeID string) (int, error)
	ConsumeMFAChallenge(ctx context.Context, challengeID string, now time.Time) error

	ReplaceRecoveryCodes(ctx context.Context, userID string, codes []RecoveryCode) error
	ConsumeRecoveryCode(ctx context.Context, userID, codeHash string, now time.Time) (bool, error)

	UpsertOAuthIdentity(ctx context.Context, id OAuthIdentity) error
	GetOAuthIdentity(ctx context.Context, provider, providerUserID string) (OAuthIdentity, bool, error)
}

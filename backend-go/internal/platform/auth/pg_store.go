package auth

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/platform/db"
)

// PGStore is the PostgreSQL 16 + FORCE RLS twin of MemoryStore.
type PGStore struct {
	pool *pgxpool.Pool
}

// NewPGStore creates a PostgreSQL-backed auth store.
func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

const userSelectCols = `
	id, email, display_name, avatar_url, password_hash, platform_role, status,
	email_verified, mfa_enabled, mfa_method, session_version, failed_attempts,
	locked_until, created_at, updated_at
`

func scanUser(row pgx.Row) (User, error) {
	var u User
	err := row.Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL, &u.PasswordHash,
		&u.PlatformRole, &u.Status, &u.EmailVerified, &u.MFAEnabled,
		&u.MFAMethod, &u.SessionVersion, &u.FailedAttempts, &u.LockedUntil,
		&u.CreatedAt, &u.UpdatedAt,
	)
	return u, err
}

func (p *PGStore) CreateUser(ctx context.Context, u User) (User, error) {
	if u.ID == "" {
		u.ID = uuid.NewString()
	}
	u.Email = NormalizeEmail(u.Email)
	if u.PlatformRole == "" {
		u.PlatformRole = PlatformRoleUser
	}
	if u.Status == "" {
		u.Status = AccountStatusActive
	}
	if u.MFAMethod == "" {
		u.MFAMethod = MFAMethodEmailOTP
	}
	if u.SessionVersion < 1 {
		u.SessionVersion = 1
	}

	var out User
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_signup_allowed": "true",
		"app.auth_lookup_email":   u.Email,
		"app.auth_lookup_user_id": u.ID,
	}, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			INSERT INTO users (
				id, email, display_name, avatar_url, password_hash, platform_role,
				status, email_verified, mfa_enabled, mfa_method, session_version
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
			RETURNING `+userSelectCols,
			u.ID, u.Email, u.DisplayName, u.AvatarURL, u.PasswordHash, u.PlatformRole,
			u.Status, u.EmailVerified, u.MFAEnabled, u.MFAMethod, u.SessionVersion,
		)
		var scanErr error
		out, scanErr = scanUser(row)
		return scanErr
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return User{}, ErrEmailExists
		}
		return User{}, err
	}
	return out, nil
}

func (p *PGStore) GetUserByID(ctx context.Context, id string) (User, bool, error) {
	var out User
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": strings.TrimSpace(id),
	}, func(tx pgx.Tx) error {
		u, err := scanUser(tx.QueryRow(ctx, `SELECT `+userSelectCols+` FROM users WHERE id = $1`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = u
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) GetUserByEmail(ctx context.Context, email string) (User, bool, error) {
	norm := NormalizeEmail(email)
	var out User
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_email": norm,
	}, func(tx pgx.Tx) error {
		u, err := scanUser(tx.QueryRow(ctx, `SELECT `+userSelectCols+` FROM users WHERE LOWER(email) = LOWER($1)`, norm))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = u
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) UpdateUser(ctx context.Context, u User) (User, error) {
	u.Email = NormalizeEmail(u.Email)
	var out User
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": u.ID,
		"app.auth_lookup_email":   u.Email,
	}, func(tx pgx.Tx) error {
		row := tx.QueryRow(ctx, `
			UPDATE users SET
				email = $2, display_name = $3, avatar_url = $4, password_hash = $5,
				platform_role = $6, status = $7, email_verified = $8, mfa_enabled = $9,
				mfa_method = $10, session_version = $11, failed_attempts = $12,
				locked_until = $13, updated_at = now()
			WHERE id = $1
			RETURNING `+userSelectCols,
			u.ID, u.Email, u.DisplayName, u.AvatarURL, u.PasswordHash,
			u.PlatformRole, u.Status, u.EmailVerified, u.MFAEnabled,
			u.MFAMethod, u.SessionVersion, u.FailedAttempts, u.LockedUntil,
		)
		var scanErr error
		out, scanErr = scanUser(row)
		if errors.Is(scanErr, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return scanErr
	})
	return out, err
}

func (p *PGStore) IncrementSessionVersion(ctx context.Context, userID string) (int, error) {
	var sv int
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": userID,
	}, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			UPDATE users SET session_version = session_version + 1, updated_at = now()
			WHERE id = $1 RETURNING session_version
		`, userID).Scan(&sv)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return sv, err
}

func (p *PGStore) RecordFailedLogin(ctx context.Context, userID string, attempts int, lockedUntil *time.Time) error {
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": userID,
	}, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			UPDATE users SET failed_attempts = $2, locked_until = $3, updated_at = now()
			WHERE id = $1
		`, userID, attempts, lockedUntil)
		return err
	})
}

func (p *PGStore) ResetFailedLogin(ctx context.Context, userID string) error {
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": userID,
	}, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = now()
			WHERE id = $1
		`, userID)
		return err
	})
}

func (p *PGStore) CreateEmailVerification(ctx context.Context, tok VerificationToken) error {
	if tok.ID == "" {
		tok.ID = uuid.NewString()
	}
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": tok.UserID,
	}, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO email_verifications (id, user_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4)
		`, tok.ID, tok.UserID, tok.TokenHash, tok.ExpiresAt)
		return err
	})
}

func (p *PGStore) ConsumeEmailVerification(ctx context.Context, tokenHash string, now time.Time) (VerificationToken, bool, error) {
	return p.consumeToken(ctx, "email_verifications", tokenHash, now)
}

func (p *PGStore) CreatePasswordReset(ctx context.Context, tok VerificationToken) error {
	if tok.ID == "" {
		tok.ID = uuid.NewString()
	}
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": tok.UserID,
	}, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO password_resets (id, user_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4)
		`, tok.ID, tok.UserID, tok.TokenHash, tok.ExpiresAt)
		return err
	})
}

func (p *PGStore) ConsumePasswordReset(ctx context.Context, tokenHash string, now time.Time) (VerificationToken, bool, error) {
	return p.consumeToken(ctx, "password_resets", tokenHash, now)
}

func (p *PGStore) consumeToken(ctx context.Context, table, tokenHash string, now time.Time) (VerificationToken, bool, error) {
	var out VerificationToken
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_token_hash": tokenHash,
	}, func(tx pgx.Tx) error {
		q := `UPDATE ` + table + `
			SET consumed_at = $2
			WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > $2
			RETURNING id, user_id, token_hash, expires_at, consumed_at, created_at`
		err := tx.QueryRow(ctx, q, tokenHash, now).Scan(
			&out.ID, &out.UserID, &out.TokenHash, &out.ExpiresAt, &out.ConsumedAt, &out.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) CreateMFAChallenge(ctx context.Context, ch MFAChallenge) error {
	if ch.ID == "" {
		ch.ID = uuid.NewString()
	}
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": ch.UserID,
	}, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO mfa_challenges (id, user_id, code_hash, attempts, max_attempts, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, ch.ID, ch.UserID, ch.CodeHash, ch.Attempts, ch.MaxAttempts, ch.ExpiresAt)
		return err
	})
}

func (p *PGStore) GetLatestActiveMFAChallenge(ctx context.Context, userID string, now time.Time) (MFAChallenge, bool, error) {
	var out MFAChallenge
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": userID,
	}, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, user_id, code_hash, attempts, max_attempts, expires_at, consumed_at, created_at
			FROM mfa_challenges
			WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > $2
			ORDER BY created_at DESC LIMIT 1
		`, userID, now).Scan(
			&out.ID, &out.UserID, &out.CodeHash, &out.Attempts,
			&out.MaxAttempts, &out.ExpiresAt, &out.ConsumedAt, &out.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) IncrementMFAChallengeAttempts(ctx context.Context, challengeID string) (int, error) {
	var attempts int
	err := db.WithTenantContext(ctx, p.pool, "", "", true, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts
		`, challengeID).Scan(&attempts)
	})
	return attempts, err
}

func (p *PGStore) ConsumeMFAChallenge(ctx context.Context, challengeID string, now time.Time) error {
	return db.WithTenantContext(ctx, p.pool, "", "", true, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `UPDATE mfa_challenges SET consumed_at = $2 WHERE id = $1`, challengeID, now)
		return err
	})
}

func (p *PGStore) ReplaceRecoveryCodes(ctx context.Context, userID string, codes []RecoveryCode) error {
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": userID,
	}, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM mfa_recovery_codes WHERE user_id = $1`, userID); err != nil {
			return err
		}
		for _, c := range codes {
			id := c.ID
			if id == "" {
				id = uuid.NewString()
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO mfa_recovery_codes (id, user_id, code_hash) VALUES ($1, $2, $3)
			`, id, userID, c.CodeHash); err != nil {
				return err
			}
		}
		return nil
	})
}

func (p *PGStore) ConsumeRecoveryCode(ctx context.Context, userID, codeHash string, now time.Time) (bool, error) {
	var used bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id": userID,
	}, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE mfa_recovery_codes SET used_at = $3
			WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
		`, userID, codeHash, now)
		if err != nil {
			return err
		}
		used = tag.RowsAffected() > 0
		return nil
	})
	return used, err
}

func (p *PGStore) UpsertOAuthIdentity(ctx context.Context, id OAuthIdentity) error {
	if id.ID == "" {
		id.ID = uuid.NewString()
	}
	return db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_user_id":        id.UserID,
		"app.auth_lookup_oauth_provider": id.Provider,
		"app.auth_lookup_oauth_sub":      id.ProviderUserID,
	}, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO oauth_identities (id, user_id, provider, provider_user_id, email, display_name)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (provider, provider_user_id) DO UPDATE SET
				email = EXCLUDED.email, display_name = EXCLUDED.display_name, updated_at = now()
		`, id.ID, id.UserID, id.Provider, id.ProviderUserID, id.Email, id.DisplayName)
		return err
	})
}

func (p *PGStore) GetOAuthIdentity(ctx context.Context, provider, providerUserID string) (OAuthIdentity, bool, error) {
	var out OAuthIdentity
	var found bool
	err := db.WithScopedGUCs(ctx, p.pool, map[string]string{
		"app.auth_lookup_oauth_provider": provider,
		"app.auth_lookup_oauth_sub":      providerUserID,
	}, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, user_id, provider, provider_user_id, email, display_name, created_at, updated_at
			FROM oauth_identities WHERE provider = $1 AND provider_user_id = $2
		`, provider, providerUserID).Scan(
			&out.ID, &out.UserID, &out.Provider, &out.ProviderUserID,
			&out.Email, &out.DisplayName, &out.CreatedAt, &out.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	return out, found, err
}

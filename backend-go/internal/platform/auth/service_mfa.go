package auth

import (
	"context"
	"crypto/subtle"
	"errors"
	"strings"

	"github.com/google/uuid"
)

func (s *Service) issueOTPChallenge(ctx context.Context, u User) (string, error) {
	code, hash, err := GenerateSixDigitOTP()
	if err != nil {
		return "", err
	}
	now := s.now()
	err = s.store.CreateMFAChallenge(ctx, MFAChallenge{
		ID:          uuid.NewString(),
		UserID:      u.ID,
		CodeHash:    hash,
		Attempts:    0,
		MaxAttempts: MFAMaxAttempts,
		ExpiresAt:   now.Add(MFAChallengeTTL),
		CreatedAt:   now,
	})
	if err != nil {
		return "", err
	}
	s.emitDevDelivery("mfa_otp", u.Email, code)
	return code, nil
}

// SetupEmailMFA sends a verification OTP so the authenticated user can confirm enabling MFA.
func (s *Service) SetupEmailMFA(ctx context.Context, userID string) (string, error) {
	u, found, err := s.store.GetUserByID(ctx, userID)
	if err != nil || !found {
		return "", ErrNotFound
	}
	if _, err := s.issueOTPChallenge(ctx, u); err != nil {
		return "", err
	}
	return MaskEmail(u.Email), nil
}

// EnableEmailMFA verifies the 6-digit OTP, enables MFA, and returns 8 single-use recovery codes.
func (s *Service) EnableEmailMFA(ctx context.Context, userID, otpCode string) ([]string, error) {
	u, found, err := s.store.GetUserByID(ctx, userID)
	if err != nil || !found {
		return nil, ErrNotFound
	}
	if err := s.verifyLatestOTP(ctx, u.ID, otpCode); err != nil {
		return nil, err
	}
	now := s.now()
	plainCodes, records, err := GenerateRecoveryCodes(u.ID, RecoveryCodeCount, now)
	if err != nil {
		return nil, err
	}
	if err := s.store.ReplaceRecoveryCodes(ctx, u.ID, records); err != nil {
		return nil, err
	}
	u.MFAEnabled = true
	u.MFAMethod = MFAMethodEmailOTP
	if _, err := s.store.UpdateUser(ctx, u); err != nil {
		return nil, err
	}
	return plainCodes, nil
}

// VerifyMFA completes login MFA using either a 6-digit Email-OTP or a single-use recovery code.
func (s *Service) VerifyMFA(ctx context.Context, challengeToken, code string) (AuthResult, error) {
	claims, err := s.VerifyMFAChallengeToken(challengeToken)
	if err != nil {
		return AuthResult{}, ErrInvalidToken
	}
	u, found, err := s.store.GetUserByID(ctx, claims.UserID)
	if err != nil || !found {
		return AuthResult{}, ErrUnauthorized
	}
	if strings.ToLower(u.Status) == AccountStatusSuspended {
		return AuthResult{}, ErrAccountSuspended
	}
	if claims.SessionVersion != u.SessionVersion {
		return AuthResult{}, ErrInvalidToken
	}

	if IsSixDigitOTP(code) {
		if err := s.verifyLatestOTP(ctx, u.ID, code); err != nil {
			return AuthResult{}, err
		}
	} else {
		normHash := HashTokenSHA256(NormalizeRecoveryCode(code))
		used, err := s.store.ConsumeRecoveryCode(ctx, u.ID, normHash, s.now())
		if err != nil {
			return AuthResult{}, err
		}
		if !used {
			return AuthResult{}, ErrInvalidToken
		}
	}

	tok, _, err := s.SignSessionToken(u, "")
	if err != nil {
		return AuthResult{}, err
	}
	return AuthResult{User: &u, SessionToken: tok}, nil
}

// DisableEmailMFA disables MFA for an authenticated user after verifying current password.
func (s *Service) DisableEmailMFA(ctx context.Context, userID, password string) error {
	u, found, err := s.store.GetUserByID(ctx, userID)
	if err != nil || !found {
		return ErrNotFound
	}
	ok, err := VerifyPassword(password, u.PasswordHash)
	if err != nil || !ok {
		return ErrInvalidCredentials
	}
	u.MFAEnabled = false
	if _, err := s.store.UpdateUser(ctx, u); err != nil {
		return err
	}
	return s.store.ReplaceRecoveryCodes(ctx, u.ID, nil)
}

func (s *Service) verifyLatestOTP(ctx context.Context, userID, otpCode string) error {
	if !IsSixDigitOTP(otpCode) {
		return ErrInvalidToken
	}
	now := s.now()
	ch, found, err := s.store.GetLatestActiveMFAChallenge(ctx, userID, now)
	if err != nil || !found {
		return ErrInvalidToken
	}
	if ch.Attempts >= ch.MaxAttempts {
		return ErrInvalidToken
	}
	gotHash := HashTokenSHA256(otpCode)
	if subtle.ConstantTimeCompare([]byte(gotHash), []byte(ch.CodeHash)) != 1 {
		_, _ = s.store.IncrementMFAChallengeAttempts(ctx, ch.ID)
		return ErrInvalidToken
	}
	return s.store.ConsumeMFAChallenge(ctx, ch.ID, now)
}

// BootstrapSuperAdmin idempotently creates or upgrades a super_admin user from startup env.
func (s *Service) BootstrapSuperAdmin(ctx context.Context, email, password, name string) (User, error) {
	norm := NormalizeEmail(email)
	if norm == "" || strings.TrimSpace(password) == "" {
		return User{}, errors.New("bootstrap super admin requires email and password")
	}
	if existing, found, err := s.store.GetUserByEmail(ctx, norm); err != nil {
		return User{}, err
	} else if found {
		changed := false
		if existing.PlatformRole != PlatformRoleSuperAdmin {
			existing.PlatformRole = PlatformRoleSuperAdmin
			changed = true
		}
		if existing.Status != AccountStatusActive {
			existing.Status = AccountStatusActive
			changed = true
		}
		if !existing.EmailVerified {
			existing.EmailVerified = true
			changed = true
		}
		if changed {
			return s.store.UpdateUser(ctx, existing)
		}
		return existing, nil
	}

	hash, err := HashPassword(password)
	if err != nil {
		return User{}, err
	}
	display := strings.TrimSpace(name)
	if display == "" {
		display = "Zook Astro Admin"
	}
	return s.store.CreateUser(ctx, User{
		ID:             uuid.NewString(),
		Email:          norm,
		DisplayName:    display,
		PasswordHash:   hash,
		PlatformRole:   PlatformRoleSuperAdmin,
		Status:         AccountStatusActive,
		EmailVerified:  true,
		MFAMethod:      MFAMethodEmailOTP,
		SessionVersion: 1,
	})
}

// CreateDemoSession issues a local development demo session; strictly forbidden outside dev.
func (s *Service) CreateDemoSession(ctx context.Context, email, role string) (AuthResult, error) {
	if !s.isDevelopment() {
		return AuthResult{}, ErrForbiddenInProd
	}
	norm := NormalizeEmail(email)
	if norm == "" {
		norm = "explorer@zook.localhost"
	}
	if !IsValidPlatformRole(role) {
		role = PlatformRoleUser
	}
	u, found, err := s.store.GetUserByEmail(ctx, norm)
	if err != nil {
		return AuthResult{}, err
	}
	if !found {
		pw := s.demoLoginPassword
		if len(pw) < minPasswordRunes {
			pw = "ZookAstroDemo123!"
		}
		hash, err := HashPassword(pw)
		if err != nil {
			return AuthResult{}, err
		}
		u, err = s.store.CreateUser(ctx, User{
			ID:             uuid.NewString(),
			Email:          norm,
			DisplayName:    "Demo Explorer",
			PasswordHash:   hash,
			PlatformRole:   role,
			Status:         AccountStatusActive,
			EmailVerified:  true,
			MFAMethod:      MFAMethodEmailOTP,
			SessionVersion: 1,
		})
		if err != nil {
			return AuthResult{}, err
		}
	}
	tok, _, err := s.SignSessionToken(u, "")
	if err != nil {
		return AuthResult{}, err
	}
	return AuthResult{User: &u, SessionToken: tok}, nil
}

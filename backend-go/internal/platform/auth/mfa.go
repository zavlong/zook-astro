package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/google/uuid"
)

const recoveryCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

type mfaChallengeClaims struct {
	TokenType      string    `json:"typ"`
	UserID         string    `json:"user_id"`
	Email          string    `json:"email"`
	SessionVersion int       `json:"session_version"`
	Purpose        string    `json:"purpose"` // "login" or "enable"
	IssuedAt       time.Time `json:"iat"`
	ExpiresAt      time.Time `json:"exp"`
}

// GenerateSixDigitOTP produces a cryptographically random 6-digit OTP and its SHA-256 hex digest.
func GenerateSixDigitOTP() (code string, hash string, err error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", "", errors.New("unable to generate OTP code")
	}
	code = fmt.Sprintf("%06d", n.Int64())
	return code, HashTokenSHA256(code), nil
}

// IsSixDigitOTP reports whether raw (trimmed) is strictly 6 ASCII digits.
func IsSixDigitOTP(raw string) bool {
	s := strings.TrimSpace(raw)
	if len(s) != 6 {
		return false
	}
	for i := 0; i < 6; i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

// NormalizeRecoveryCode uppercases and strips hyphens/spaces prior to hashing.
func NormalizeRecoveryCode(raw string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(strings.TrimSpace(raw)) {
		if r == '-' || r == ' ' {
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

// GenerateRecoveryCodes creates `count` single-use XXXX-XXXX codes and their hashed DB records.
func GenerateRecoveryCodes(userID string, count int, now time.Time) ([]string, []RecoveryCode, error) {
	if count <= 0 {
		count = RecoveryCodeCount
	}
	plain := make([]string, 0, count)
	records := make([]RecoveryCode, 0, count)
	alphaLen := big.NewInt(int64(len(recoveryCodeAlphabet)))

	for i := 0; i < count; i++ {
		var chars [8]byte
		for j := 0; j < 8; j++ {
			idx, err := rand.Int(rand.Reader, alphaLen)
			if err != nil {
				return nil, nil, errors.New("unable to generate recovery codes")
			}
			chars[j] = recoveryCodeAlphabet[idx.Int64()]
		}
		formatted := string(chars[:4]) + "-" + string(chars[4:])
		plain = append(plain, formatted)
		records = append(records, RecoveryCode{
			ID:        uuid.NewString(),
			UserID:    userID,
			CodeHash:  HashTokenSHA256(NormalizeRecoveryCode(formatted)),
			CreatedAt: now,
		})
	}
	return plain, records, nil
}

// MaskEmail redacts the local part of an email for MFA prompts.
func MaskEmail(emailAddr string) string {
	trimmed := strings.TrimSpace(emailAddr)
	at := strings.IndexByte(trimmed, '@')
	if at <= 0 {
		return "***"
	}
	local := trimmed[:at]
	domain := trimmed[at:]
	if len(local) <= 2 {
		return local[:1] + "***" + domain
	}
	return local[:1] + "***" + local[len(local)-1:] + domain
}

// IssueMFAChallengeToken creates a stateless 10-minute HMAC-SHA256 signed MFA challenge token.
func (s *Service) IssueMFAChallengeToken(u User, purpose string) (string, error) {
	now := s.now()
	sv := u.SessionVersion
	if sv < 1 {
		sv = 1
	}
	claims := mfaChallengeClaims{
		TokenType:      "mfa_challenge",
		UserID:         u.ID,
		Email:          u.Email,
		SessionVersion: sv,
		Purpose:        purpose,
		IssuedAt:       now,
		ExpiresAt:      now.Add(MFAChallengeTTL),
	}
	raw, err := json.Marshal(claims)
	if err != nil {
		return "", errors.New("unable to issue MFA challenge")
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	return payload + "." + s.signPayload(payload), nil
}

// VerifyMFAChallengeToken verifies signature, token type, and expiry of an MFA challenge token.
func (s *Service) VerifyMFAChallengeToken(token string) (mfaChallengeClaims, error) {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return mfaChallengeClaims{}, ErrInvalidToken
	}
	expected := s.signPayload(parts[0])
	if subtle.ConstantTimeCompare([]byte(parts[1]), []byte(expected)) != 1 {
		return mfaChallengeClaims{}, ErrInvalidToken
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return mfaChallengeClaims{}, ErrInvalidToken
	}
	var claims mfaChallengeClaims
	if err := json.Unmarshal(raw, &claims); err != nil {
		return mfaChallengeClaims{}, ErrInvalidToken
	}
	if claims.TokenType != "mfa_challenge" || strings.TrimSpace(claims.UserID) == "" {
		return mfaChallengeClaims{}, ErrInvalidToken
	}
	if !claims.ExpiresAt.After(s.now()) {
		return mfaChallengeClaims{}, ErrInvalidToken
	}
	return claims, nil
}

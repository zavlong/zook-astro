package auth

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"
)

const (
	pbkdf2Scheme     = "pbkdf2-sha256"
	PBKDF2Iterations = 210000
	pbkdf2SaltBytes  = 16
	pbkdf2KeyBytes   = 32
	minPasswordRunes = 8
	maxPasswordRunes = 128
	maxPBKDF2Iters   = 5_000_000
)

var (
	dummyHashOnce sync.Once
	dummyHashVal  string
)

// ValidatePassword enforces minimum 8-character and maximum 128-character passwords.
func ValidatePassword(plain string) error {
	n := utf8.RuneCountInString(plain)
	if n < minPasswordRunes {
		return errors.New("password must be at least 8 characters long")
	}
	if n > maxPasswordRunes {
		return errors.New("password cannot exceed 128 characters")
	}
	if strings.TrimSpace(plain) == "" {
		return errors.New("password cannot consist only of whitespace")
	}
	return nil
}

// HashPassword derives a PBKDF2-HMAC-SHA256 hash using Go 1.24 stdlib crypto/pbkdf2
// (210,000 iterations, 16-byte cryptographic random salt) encoded as:
// pbkdf2-sha256$<iters>$<salt_b64>$<hash_b64>
func HashPassword(plain string) (string, error) {
	if err := ValidatePassword(plain); err != nil {
		return "", err
	}
	salt := make([]byte, pbkdf2SaltBytes)
	if _, err := rand.Read(salt); err != nil {
		return "", errors.New("unable to secure password")
	}
	dk, err := pbkdf2.Key(sha256.New, plain, salt, PBKDF2Iterations, pbkdf2KeyBytes)
	if err != nil {
		return "", errors.New("unable to secure password")
	}
	return fmt.Sprintf(
		"%s$%d$%s$%s",
		pbkdf2Scheme,
		PBKDF2Iterations,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(dk),
	), nil
}

// VerifyPassword verifies plain against an encoded PBKDF2-HMAC-SHA256 hash in constant time.
func VerifyPassword(plain, encodedHash string) (bool, error) {
	trimmed := strings.TrimSpace(encodedHash)
	if trimmed == "" || plain == "" {
		return false, nil
	}
	parts := strings.Split(trimmed, "$")
	if len(parts) != 4 || parts[0] != pbkdf2Scheme {
		return false, errors.New("unsupported password hash format")
	}
	iters, err := strconv.Atoi(parts[1])
	if err != nil || iters < 1 || iters > maxPBKDF2Iters {
		return false, errors.New("invalid password hash iterations")
	}
	salt, err := decodeBase64Flexible(parts[2])
	if err != nil || len(salt) == 0 {
		return false, errors.New("invalid password hash salt")
	}
	expected, err := decodeBase64Flexible(parts[3])
	if err != nil || len(expected) == 0 {
		return false, errors.New("invalid password hash digest")
	}
	computed, err := pbkdf2.Key(sha256.New, plain, salt, iters, len(expected))
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(computed, expected) == 1, nil
}

// equalizeMissingAccountTiming burns one full PBKDF2 derivation when a login email
// does not exist so timing side-channels cannot enumerate accounts.
func equalizeMissingAccountTiming(plain string) {
	dummyHashOnce.Do(func() {
		salt := []byte("zookastro-timing")
		dk, err := pbkdf2.Key(sha256.New, "dummy-timing-equalizer-password", salt, PBKDF2Iterations, pbkdf2KeyBytes)
		if err == nil {
			dummyHashVal = fmt.Sprintf(
				"%s$%d$%s$%s",
				pbkdf2Scheme,
				PBKDF2Iterations,
				base64.RawStdEncoding.EncodeToString(salt),
				base64.RawStdEncoding.EncodeToString(dk),
			)
		}
	})
	if dummyHashVal != "" {
		pw := plain
		if pw == "" {
			pw = "empty-password-placeholder"
		}
		_, _ = VerifyPassword(pw, dummyHashVal)
	}
}

func decodeBase64Flexible(s string) ([]byte, error) {
	clean := strings.TrimRight(strings.TrimSpace(s), "=")
	if b, err := base64.RawStdEncoding.DecodeString(clean); err == nil {
		return b, nil
	}
	return base64.RawURLEncoding.DecodeString(clean)
}

// HashTokenSHA256 returns the lowercase SHA-256 hex digest of a trimmed token or code.
func HashTokenSHA256(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

// GenerateRandomToken produces a URL-safe cryptographic random token and its SHA-256 hex digest.
func GenerateRandomToken(numBytes int) (raw string, hash string, err error) {
	if numBytes < 16 {
		numBytes = 24
	}
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", "", errors.New("unable to generate random token")
	}
	raw = base64.RawURLEncoding.EncodeToString(buf)
	return raw, HashTokenSHA256(raw), nil
}

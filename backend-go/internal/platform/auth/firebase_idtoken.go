package auth

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const defaultFirebaseCertsURL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"

// FirebaseIdentity represents the verified claims from a Firebase Auth ID token.
type FirebaseIdentity struct {
	UID           string
	Email         string
	DisplayName   string
	Picture       string
	EmailVerified bool
}

// FirebaseTokenVerifier verifies Firebase Authentication RS256 ID tokens against Google's
// public securetoken X.509 certificates using the Go standard library (zero static secrets).
type FirebaseTokenVerifier struct {
	projectID  string
	certsURL   string
	httpClient *http.Client
	nowFn      func() time.Time

	mu        sync.RWMutex
	keys      map[string]*rsa.PublicKey
	fetchedAt time.Time
	expiresAt time.Time
}

// NewFirebaseTokenVerifier constructs a verifier scoped to a specific GCP / Firebase project ID.
func NewFirebaseTokenVerifier(projectID string, httpClient *http.Client) *FirebaseTokenVerifier {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return &FirebaseTokenVerifier{
		projectID:  strings.TrimSpace(projectID),
		certsURL:   defaultFirebaseCertsURL,
		httpClient: httpClient,
		nowFn:      time.Now,
		keys:       make(map[string]*rsa.PublicKey),
	}
}

type firebaseJWTHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
}

type firebaseJWTClaims struct {
	Aud           string `json:"aud"`
	Iss           string `json:"iss"`
	Sub           string `json:"sub"`
	Exp           int64  `json:"exp"`
	Iat           int64  `json:"iat"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
}

// Verify validates the JWT signature, key ID, issuer, audience, timestamps, and verified email.
func (v *FirebaseTokenVerifier) Verify(ctx context.Context, rawToken string) (FirebaseIdentity, error) {
	if v == nil || v.projectID == "" {
		return FirebaseIdentity{}, errors.New("firebase project id not configured")
	}
	parts := strings.Split(strings.TrimSpace(rawToken), ".")
	if len(parts) != 3 {
		return FirebaseIdentity{}, errors.New("malformed firebase id token")
	}

	hdrBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return FirebaseIdentity{}, errors.New("invalid firebase token header encoding")
	}
	var hdr firebaseJWTHeader
	if err := json.Unmarshal(hdrBytes, &hdr); err != nil {
		return FirebaseIdentity{}, errors.New("invalid firebase token header json")
	}
	if hdr.Alg != "RS256" || strings.TrimSpace(hdr.Kid) == "" {
		return FirebaseIdentity{}, errors.New("unsupported firebase token signing algorithm or missing kid")
	}

	pubKey, err := v.getPublicKey(ctx, hdr.Kid)
	if err != nil {
		return FirebaseIdentity{}, err
	}

	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return FirebaseIdentity{}, errors.New("invalid firebase token signature encoding")
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if err := rsa.VerifyPKCS1v15(pubKey, crypto.SHA256, digest[:], sigBytes); err != nil {
		return FirebaseIdentity{}, errors.New("invalid firebase token signature")
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return FirebaseIdentity{}, errors.New("invalid firebase token payload encoding")
	}
	var claims firebaseJWTClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return FirebaseIdentity{}, errors.New("invalid firebase token claims json")
	}

	now := v.nowFn().Unix()
	expectedIss := "https://securetoken.google.com/" + v.projectID
	if claims.Aud != v.projectID {
		return FirebaseIdentity{}, errors.New("firebase token audience mismatch")
	}
	if claims.Iss != expectedIss {
		return FirebaseIdentity{}, errors.New("firebase token issuer mismatch")
	}
	if strings.TrimSpace(claims.Sub) == "" {
		return FirebaseIdentity{}, errors.New("firebase token missing subject")
	}
	if now >= claims.Exp {
		return FirebaseIdentity{}, errors.New("firebase token expired")
	}
	if claims.Iat > now+60 {
		return FirebaseIdentity{}, errors.New("firebase token issued in the future")
	}
	email := strings.TrimSpace(claims.Email)
	if email == "" || !claims.EmailVerified {
		return FirebaseIdentity{}, errors.New("firebase account email must be verified")
	}

	return FirebaseIdentity{
		UID:           claims.Sub,
		Email:         email,
		DisplayName:   strings.TrimSpace(claims.Name),
		Picture:       strings.TrimSpace(claims.Picture),
		EmailVerified: claims.EmailVerified,
	}, nil
}

func (v *FirebaseTokenVerifier) getPublicKey(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	now := v.nowFn()
	v.mu.RLock()
	if now.Before(v.expiresAt) {
		if k, ok := v.keys[kid]; ok {
			v.mu.RUnlock()
			return k, nil
		}
	}
	canForceRefresh := now.Sub(v.fetchedAt) >= 10*time.Second
	v.mu.RUnlock()

	if !canForceRefresh && now.Before(v.expiresAt) {
		return nil, fmt.Errorf("unknown firebase signing key %q", kid)
	}
	if err := v.refreshKeys(ctx); err != nil {
		return nil, err
	}

	v.mu.RLock()
	defer v.mu.RUnlock()
	k, ok := v.keys[kid]
	if !ok {
		return nil, fmt.Errorf("unknown firebase signing key %q", kid)
	}
	return k, nil
}

func (v *FirebaseTokenVerifier) refreshKeys(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.certsURL, nil)
	if err != nil {
		return err
	}
	resp, err := v.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("fetch firebase public certs: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("firebase public certs returned %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}

	var certPEMs map[string]string
	if err := json.Unmarshal(raw, &certPEMs); err != nil {
		return fmt.Errorf("decode firebase public certs: %w", err)
	}
	parsed := make(map[string]*rsa.PublicKey, len(certPEMs))
	for kid, pemStr := range certPEMs {
		block, _ := pem.Decode([]byte(pemStr))
		if block == nil {
			continue
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			continue
		}
		if rsaKey, ok := cert.PublicKey.(*rsa.PublicKey); ok {
			parsed[kid] = rsaKey
		}
	}
	if len(parsed) == 0 {
		return errors.New("no valid RSA certificates returned by firebase securetoken endpoint")
	}

	ttl := parseCacheMaxAge(resp.Header.Get("Cache-Control"))
	now := v.nowFn()
	v.mu.Lock()
	v.keys = parsed
	v.fetchedAt = now
	v.expiresAt = now.Add(ttl)
	v.mu.Unlock()
	return nil
}

func parseCacheMaxAge(cacheControl string) time.Duration {
	const defaultTTL = time.Hour
	for _, part := range strings.Split(cacheControl, ",") {
		part = strings.TrimSpace(strings.ToLower(part))
		if strings.HasPrefix(part, "max-age=") {
			secs, err := strconv.Atoi(strings.TrimPrefix(part, "max-age="))
			if err == nil && secs > 0 {
				return time.Duration(secs) * time.Second
			}
		}
	}
	return defaultTTL
}

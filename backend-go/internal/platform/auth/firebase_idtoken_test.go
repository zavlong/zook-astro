package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func generateTestCertAndKey(t *testing.T) (*rsa.PrivateKey, string) {
	t.Helper()
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	now := time.Now().Add(-time.Hour)
	tmpl := x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "securetoken.system.gserviceaccount.com"},
		NotBefore:    now,
		NotAfter:     now.Add(24 * time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
	}
	der, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatalf("create test cert: %v", err)
	}
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	return priv, string(pemBytes)
}

func signTestJWT(t *testing.T, priv *rsa.PrivateKey, kid string, claims firebaseJWTClaims) string {
	t.Helper()
	hdrJSON, _ := json.Marshal(firebaseJWTHeader{Alg: "RS256", Kid: kid})
	claimsJSON, _ := json.Marshal(claims)
	signingInput := base64.RawURLEncoding.EncodeToString(hdrJSON) + "." + base64.RawURLEncoding.EncodeToString(claimsJSON)
	sum := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func newTestFirebaseSetup(t *testing.T, appEnv string) (*Service, *MemoryStore, *http.ServeMux, *rsa.PrivateKey, time.Time) {
	t.Helper()
	priv, certPEM := generateTestCertAndKey(t)
	certServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "public, max-age=3600")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"kid-test-1": certPEM,
		})
	}))
	t.Cleanup(certServer.Close)

	fixedNow := time.Date(2026, 12, 31, 5, 0, 0, 0, time.UTC)
	verifier := NewFirebaseTokenVerifier("zook-astro", certServer.Client())
	verifier.certsURL = certServer.URL
	verifier.nowFn = func() time.Time { return fixedNow }

	store := NewMemoryStore()
	svc := NewService(ServiceConfig{
		Store:         store,
		AppEnv:        appEnv,
		SessionSecret: "test-secret-at-least-32-bytes-long-0003",
		NowFn:         func() time.Time { return fixedNow },
		GoogleOAuth: GoogleOAuthConfig{
			FirebaseProjectID: "zook-astro",
			FirebaseVerifier:  verifier,
		},
	})
	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)
	return svc, store, mux, priv, fixedNow
}

func TestFirebaseGoogleSignInProvisioningAndRepeatLogin(t *testing.T) {
	_, store, mux, priv, fixedNow := newTestFirebaseSetup(t, "production")

	token := signTestJWT(t, priv, "kid-test-1", firebaseJWTClaims{
		Aud:           "zook-astro",
		Iss:           "https://securetoken.google.com/zook-astro",
		Sub:           "fb-uid-123",
		Exp:           fixedNow.Add(time.Hour).Unix(),
		Iat:           fixedNow.Add(-time.Minute).Unix(),
		Email:         "Pilot@Zook.Astro",
		EmailVerified: true,
		Name:          "Pilot Vega",
		Picture:       "https://lh3.googleusercontent.com/a/pilot.png",
	})

	// First login provisions account and sets HttpOnly zook_session cookie.
	rr := doJSON(t, mux, "POST", "/api/auth/google/firebase", map[string]string{"idToken": token})
	if rr.Code != http.StatusOK {
		t.Fatalf("firebase login = %d, want 200 (body=%s)", rr.Code, rr.Body.String())
	}
	var res1 AuthResult
	if err := json.Unmarshal(rr.Body.Bytes(), &res1); err != nil {
		t.Fatalf("decode res1: %v", err)
	}
	if res1.User == nil || res1.User.Email != "pilot@zook.astro" || res1.User.AvatarURL != "https://lh3.googleusercontent.com/a/pilot.png" || !res1.User.EmailVerified {
		t.Fatalf("unexpected user1: %+v", res1.User)
	}
	cookies := rr.Result().Cookies()
	if len(cookies) == 0 || cookies[0].Name != SessionCookieName || !cookies[0].HttpOnly {
		t.Fatalf("expected HttpOnly %s cookie, got %+v", SessionCookieName, cookies)
	}

	// Repeat login returns same user ID (idempotent).
	rr2 := doJSON(t, mux, "POST", "/api/auth/google/firebase", map[string]string{"idToken": token})
	if rr2.Code != http.StatusOK {
		t.Fatalf("repeat firebase login = %d, want 200", rr2.Code)
	}
	var res2 AuthResult
	_ = json.Unmarshal(rr2.Body.Bytes(), &res2)
	if res2.User == nil || res2.User.ID != res1.User.ID {
		t.Fatalf("expected same user ID on repeat login: %+v vs %+v", res1.User, res2.User)
	}

	// Verify oauth_identities link was stored.
	link, found, err := store.GetOAuthIdentity(context.Background(), "google", "fb-uid-123")
	if err != nil || !found || link.UserID != res1.User.ID {
		t.Fatalf("expected oauth identity link, found=%v err=%v link=%+v", found, err, link)
	}
}

func TestFirebaseTokenRejectsInvalidClaims(t *testing.T) {
	_, _, mux, priv, fixedNow := newTestFirebaseSetup(t, "production")
	otherPriv, _ := generateTestCertAndKey(t)

	cases := []struct {
		name  string
		token string
	}{
		{
			name:  "wrong signature key",
			token: signTestJWT(t, otherPriv, "kid-test-1", firebaseJWTClaims{Aud: "zook-astro", Iss: "https://securetoken.google.com/zook-astro", Sub: "u1", Exp: fixedNow.Add(time.Hour).Unix(), Iat: fixedNow.Unix(), Email: "a@b.com", EmailVerified: true}),
		},
		{
			name:  "wrong audience",
			token: signTestJWT(t, priv, "kid-test-1", firebaseJWTClaims{Aud: "other-project", Iss: "https://securetoken.google.com/zook-astro", Sub: "u1", Exp: fixedNow.Add(time.Hour).Unix(), Iat: fixedNow.Unix(), Email: "a@b.com", EmailVerified: true}),
		},
		{
			name:  "wrong issuer",
			token: signTestJWT(t, priv, "kid-test-1", firebaseJWTClaims{Aud: "zook-astro", Iss: "https://evil.example/zook-astro", Sub: "u1", Exp: fixedNow.Add(time.Hour).Unix(), Iat: fixedNow.Unix(), Email: "a@b.com", EmailVerified: true}),
		},
		{
			name:  "expired token",
			token: signTestJWT(t, priv, "kid-test-1", firebaseJWTClaims{Aud: "zook-astro", Iss: "https://securetoken.google.com/zook-astro", Sub: "u1", Exp: fixedNow.Add(-time.Minute).Unix(), Iat: fixedNow.Add(-time.Hour).Unix(), Email: "a@b.com", EmailVerified: true}),
		},
		{
			name:  "unverified email",
			token: signTestJWT(t, priv, "kid-test-1", firebaseJWTClaims{Aud: "zook-astro", Iss: "https://securetoken.google.com/zook-astro", Sub: "u1", Exp: fixedNow.Add(time.Hour).Unix(), Iat: fixedNow.Unix(), Email: "a@b.com", EmailVerified: false}),
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rr := doJSON(t, mux, "POST", "/api/auth/google/firebase", map[string]string{"idToken": tc.token})
			if rr.Code != http.StatusUnauthorized {
				t.Fatalf("%s: status = %d, want 401 (body=%s)", tc.name, rr.Code, rr.Body.String())
			}
		})
	}
}

func TestFirebaseGoogleConflictMFAAndSuspended(t *testing.T) {
	svc, store, mux, priv, fixedNow := newTestFirebaseSetup(t, "production")
	ctx := context.Background()

	makeToken := func(sub, email string) string {
		return signTestJWT(t, priv, "kid-test-1", firebaseJWTClaims{
			Aud:           "zook-astro",
			Iss:           "https://securetoken.google.com/zook-astro",
			Sub:           sub,
			Exp:           fixedNow.Add(time.Hour).Unix(),
			Iat:           fixedNow.Add(-time.Minute).Unix(),
			Email:         email,
			EmailVerified: true,
			Name:          "Test User",
		})
	}

	// 1. Unverified password account conflict -> 409.
	if _, err := svc.Signup(ctx, "conflict@zook.astro", "StrongPass#2026", "Unverified"); err != nil {
		t.Fatalf("signup conflict user: %v", err)
	}
	conflictRR := doJSON(t, mux, "POST", "/api/auth/google/firebase", map[string]string{
		"idToken": makeToken("sub-conflict", "conflict@zook.astro"),
	})
	if conflictRR.Code != http.StatusConflict {
		t.Fatalf("unverified password conflict = %d, want 409 (body=%s)", conflictRR.Code, conflictRR.Body.String())
	}

	// 2. Verified account with MFA enabled -> returns mfaRequired without session cookie.
	u, err := store.CreateUser(ctx, User{
		ID:             "u-mfa-1",
		Email:          "mfa-google@zook.astro",
		DisplayName:    "MFA Pilot",
		EmailVerified:  true,
		MFAEnabled:     true,
		MFAMethod:      MFAMethodEmailOTP,
		Status:         AccountStatusActive,
		SessionVersion: 1,
	})
	if err != nil {
		t.Fatalf("create mfa user: %v", err)
	}
	mfaRR := doJSON(t, mux, "POST", "/api/auth/google/firebase", map[string]string{
		"idToken": makeToken("sub-mfa", u.Email),
	})
	if mfaRR.Code != http.StatusOK {
		t.Fatalf("mfa firebase login = %d, want 200 (body=%s)", mfaRR.Code, mfaRR.Body.String())
	}
	var mfaRes AuthResult
	_ = json.Unmarshal(mfaRR.Body.Bytes(), &mfaRes)
	if !mfaRes.MFARequired || mfaRes.MFAChallengeToken == "" {
		t.Fatalf("expected MFARequired response, got %+v", mfaRes)
	}
	if len(mfaRR.Result().Cookies()) != 0 {
		t.Fatalf("expected no session cookie before MFA verify")
	}

	// 3. Suspended account -> 403.
	u.Status = AccountStatusSuspended
	if _, err := store.UpdateUser(ctx, u); err != nil {
		t.Fatalf("suspend user: %v", err)
	}
	suspRR := doJSON(t, mux, "POST", "/api/auth/google/firebase", map[string]string{
		"idToken": makeToken("sub-mfa", u.Email),
	})
	if suspRR.Code != http.StatusForbidden {
		t.Fatalf("suspended firebase login = %d, want 403 (body=%s)", suspRR.Code, suspRR.Body.String())
	}
}

package secrets

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestVaultAES256GCMPrecedenceMaskingAndZeroLeak(t *testing.T) {
	ctx := context.Background()
	store := NewMemoryStore()

	envSecret := "sk" + "_test_ENVFALLBACK9999"
	dbSecret := "sk" + "_live_SUPERSECRET1234"
	togetherSecret := "tgp" + "_v1_abcdef0123456789xyz9876"

	envMap := map[string]string{
		KeyStripeSecret: envSecret,
	}

	vault := NewVault(store, Config{
		MasterKey: "zook-astro-passphrase-derived-via-sha256",
		EnvLookup: func(k string) string { return envMap[k] },
	})

	// 1. Before DB write, env fallback resolves cleanly.
	if got := vault.GetSecret(ctx, KeyStripeSecret); got != envSecret {
		t.Fatalf("expected env fallback %q, got %q", envSecret, got)
	}

	// 2. DB write overrides env fallback and produces masked hint without plaintext leak.
	view, err := vault.SetSecret(ctx, KeyStripeSecret, dbSecret, "founder@zook.astro")
	if err != nil {
		t.Fatalf("SetSecret stripe: %v", err)
	}
	if view.Source != "database" || !view.Configured || view.MaskedHint != "sk" + "_live_...1234" {
		t.Fatalf("unexpected masked view: %+v", view)
	}
	if got := vault.GetSecret(ctx, KeyStripeSecret); got != dbSecret {
		t.Fatalf("expected DB precedence %q, got %q", dbSecret, got)
	}

	if _, err := vault.SetSecret(ctx, KeyTogetherAPI, togetherSecret, "founder@zook.astro"); err != nil {
		t.Fatalf("SetSecret together: %v", err)
	}

	// 3. Verify stored ciphertext in MemoryStore is NOT plaintext and JSON serialization never leaks plaintext or raw bytes.
	rec, ok, err := store.Get(ctx, KeyStripeSecret)
	if err != nil || !ok {
		t.Fatalf("expected persisted record, ok=%v err=%v", ok, err)
	}
	if bytes.Contains(rec.EncryptedValue, []byte(dbSecret)) {
		t.Fatalf("stored ciphertext must never contain plaintext!")
	}
	rawRecJSON, _ := json.Marshal(rec)
	if strings.Contains(string(rawRecJSON), dbSecret) || strings.Contains(string(rawRecJSON), "EncryptedValue") {
		t.Fatalf("Record JSON leaked secret or raw bytes: %s", string(rawRecJSON))
	}

	views, err := vault.ListSecretViews(ctx)
	if err != nil {
		t.Fatalf("ListSecretViews: %v", err)
	}
	viewsJSON, _ := json.Marshal(views)
	if strings.Contains(string(viewsJSON), dbSecret) || strings.Contains(string(viewsJSON), envSecret) || strings.Contains(string(viewsJSON), togetherSecret) {
		t.Fatalf("ListSecretViews JSON leaked plaintext secret: %s", string(viewsJSON))
	}

	// 4. Cold-boot second vault instance with same passphrase and Load() from store.
	vault2 := NewVault(store, Config{
		MasterKey: "zook-astro-passphrase-derived-via-sha256",
		EnvLookup: func(k string) string { return envMap[k] },
	})
	if err := vault2.Load(ctx); err != nil {
		t.Fatalf("vault2.Load: %v", err)
	}
	if got := vault2.Get(KeyTogetherAPI); got != togetherSecret {
		t.Fatalf("cold-boot decrypt mismatch: got %q", got)
	}

	// 5. Tampering with ciphertext must fail closed with ErrCiphertextTampered.
	tampered := append([]byte(nil), rec.EncryptedValue...)
	tampered[0] ^= 0xFF
	if _, err := vault.Decrypt(rec.Nonce, tampered); !errors.Is(err, ErrCiphertextTampered) {
		t.Fatalf("expected ErrCiphertextTampered on tampered ciphertext, got %v", err)
	}

	// 6. Deleting DB secret restores env fallback immediately.
	afterDel, err := vault.DeleteSecret(ctx, KeyStripeSecret, "founder@zook.astro")
	if err != nil {
		t.Fatalf("DeleteSecret: %v", err)
	}
	if afterDel.Source != "env" || vault.Get(KeyStripeSecret) != envSecret {
		t.Fatalf("expected env fallback after delete, got view=%+v val=%q", afterDel, vault.Get(KeyStripeSecret))
	}

	// 7. MaskSecret sk-...xxxx check.
	if hint := MaskSecret(true, "sk-proj1234567890abcd"); hint != "sk-...abcd" {
		t.Fatalf("expected sk-...abcd, got %q", hint)
	}
}

func TestVaultMissingMasterKeyFailsClosed(t *testing.T) {
	vault := NewVault(NewMemoryStore(), Config{MasterKey: ""})
	if _, err := vault.SetSecret(context.Background(), KeyGeminiAPI, "AIza" + "SyA123456789012345678", "admin"); !errors.Is(err, ErrMasterKeyMissing) {
		t.Fatalf("expected ErrMasterKeyMissing, got %v", err)
	}
}

func TestLiveConnectivityProbesAllProvidersAndLeakScrubbing(t *testing.T) {
	ctx := context.Background()

	togetherKey := "tgp" + "_v1_live_secret_token_9999"
	geminiKey := "AIza" + "SyLiveGeminiSecretToken8888"
	stripeKey := "sk" + "_test_LiveStripeProbeToken7777"
	googleID := "123456789-astro.apps.googleusercontent.com"
	googleSecret := "GOCSPX" + "-GoogleOAuthSecret6666"

	var failGemini bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/models":
			if r.Header.Get("Authorization") != "Bearer "+togetherKey {
				http.Error(w, `{"error":{"message":"bad bearer"}}`, http.StatusUnauthorized)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"data":[]}`))
		case "/v1beta/models":
			if failGemini {
				// Deliberately echo secret back in upstream error to verify vault redacts it!
				http.Error(w, `{"error":{"message":"invalid key `+geminiKey+` rejected"}}`, http.StatusUnauthorized)
				return
			}
			if r.Header.Get("x-goog-api-key") != geminiKey {
				http.Error(w, `{"error":{"message":"missing x-goog-api-key"}}`, http.StatusUnauthorized)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"models":[]}`))
		case "/v1/balance":
			if r.Header.Get("Authorization") != "Bearer "+stripeKey {
				http.Error(w, `{"error":{"message":"unauthorized"}}`, http.StatusUnauthorized)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"object":"balance"}`))
		case "/.well-known/openid-configuration":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"issuer":"https://accounts.google.com"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	vault := NewVault(NewMemoryStore(), Config{
		MasterKey:  "0123456789abcdef0123456789abcdef",
		LiveProbes: true,
		HTTPClient: srv.Client(),
		ProbeBaseURLs: map[string]string{
			ProviderTogether:    srv.URL,
			ProviderGemini:      srv.URL,
			ProviderStripe:      srv.URL,
			ProviderGoogleOAuth: srv.URL,
		},
	})

	_, _ = vault.SetSecret(ctx, KeyTogetherAPI, togetherKey, "admin")
	_, _ = vault.SetSecret(ctx, KeyGeminiAPI, geminiKey, "admin")
	_, _ = vault.SetSecret(ctx, KeyStripeSecret, stripeKey, "admin")
	_, _ = vault.SetSecret(ctx, KeyGoogleClientID, googleID, "admin")
	_, _ = vault.SetSecret(ctx, KeyGoogleClientSecret, googleSecret, "admin")

	for _, target := range []string{ProviderTogether, ProviderGemini, ProviderStripe, ProviderGoogleOAuth} {
		res, err := vault.ProbeConnectivity(ctx, target)
		if err != nil || !res.OK {
			t.Fatalf("expected live probe %s to succeed, got res=%+v err=%v", target, res, err)
		}
	}

	// Verify secret leak scrubbing when upstream echoes secret in error payload.
	failGemini = true
	res, err := vault.ProbeConnectivity(ctx, KeyGeminiAPI)
	if err != nil {
		t.Fatalf("unexpected error return on HTTP 401 probe: %v", err)
	}
	if res.OK || strings.Contains(res.Message, geminiKey) || !strings.Contains(res.Message, "[REDACTED]") {
		t.Fatalf("expected failed probe with redacted secret, got: %+v", res)
	}
}

type fakeSecretsQuerier struct {
	lastSQL string
	rec     Record
	hasRow  bool
}

type fakeSecretRow struct {
	rec    Record
	hasRow bool
}

func (r fakeSecretRow) Scan(dest ...any) error {
	if !r.hasRow {
		return pgx.ErrNoRows
	}
	*(dest[0].(*string)) = r.rec.KeyName
	*(dest[1].(*[]byte)) = r.rec.EncryptedValue
	*(dest[2].(*[]byte)) = r.rec.Nonce
	*(dest[3].(*string)) = r.rec.MaskedHint
	*(dest[4].(*string)) = r.rec.UpdatedBy
	*(dest[5].(*time.Time)) = r.rec.UpdatedAt
	return nil
}

func (f *fakeSecretsQuerier) Exec(_ context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	f.lastSQL = sql
	if strings.Contains(sql, "INSERT INTO integration_secrets") {
		f.rec = Record{
			KeyName:        args[0].(string),
			EncryptedValue: args[1].([]byte),
			Nonce:          args[2].([]byte),
			MaskedHint:     args[3].(string),
			UpdatedBy:      args[4].(string),
			UpdatedAt:      args[5].(time.Time),
		}
		f.hasRow = true
		return pgconn.NewCommandTag("INSERT 0 1"), nil
	}
	if strings.Contains(sql, "DELETE FROM integration_secrets") {
		f.hasRow = false
		return pgconn.NewCommandTag("DELETE 1"), nil
	}
	return pgconn.NewCommandTag(""), nil
}

func (f *fakeSecretsQuerier) Query(_ context.Context, _ string, _ ...any) (pgx.Rows, error) {
	return nil, nil
}

func (f *fakeSecretsQuerier) QueryRow(_ context.Context, sql string, _ ...any) pgx.Row {
	f.lastSQL = sql
	return fakeSecretRow{rec: f.rec, hasRow: f.hasRow}
}

func TestPGStoreQueries(t *testing.T) {
	ctx := context.Background()
	fq := &fakeSecretsQuerier{}
	pg := NewPGStore(fq)

	now := time.Now().UTC()
	err := pg.Upsert(ctx, Record{
		KeyName:        KeyGeminiAPI,
		EncryptedValue: []byte{1, 2, 3},
		Nonce:          []byte{4, 5, 6},
		MaskedHint:     "AIza...8888",
		UpdatedBy:      "admin",
		UpdatedAt:      now,
	})
	if err != nil {
		t.Fatalf("PGStore.Upsert: %v", err)
	}
	got, ok, err := pg.Get(ctx, KeyGeminiAPI)
	if err != nil || !ok || got.MaskedHint != "AIza...8888" {
		t.Fatalf("PGStore.Get mismatch: ok=%v err=%v got=%+v", ok, err, got)
	}
	deleted, err := pg.Delete(ctx, KeyGeminiAPI)
	if err != nil || !deleted {
		t.Fatalf("PGStore.Delete failed: deleted=%v err=%v", deleted, err)
	}
}

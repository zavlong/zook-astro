package secrets

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

var (
	// ErrMasterKeyMissing indicates encrypted DB writes were attempted without INTEGRATION_MASTER_KEY.
	ErrMasterKeyMissing = errors.New("secrets: INTEGRATION_MASTER_KEY is required for encrypted vault writes")
	// ErrUnknownKey indicates an unrecognized integration key or provider.
	ErrUnknownKey = errors.New("secrets: unknown integration key")
	// ErrEmptySecret indicates an empty secret value was supplied to SetSecret.
	ErrEmptySecret = errors.New("secrets: secret value cannot be empty")
	// ErrCiphertextTampered indicates AES-256-GCM authentication failed.
	ErrCiphertextTampered = errors.New("secrets: AES-256-GCM ciphertext authentication failed")
)

type cachedSecret struct {
	plaintext  string
	maskedHint string
	updatedBy  string
	updatedAt  time.Time
}

func (c cachedSecret) String() string { return "[REDACTED_VAULT_ENTRY]" }

// Config configures the AES-256-GCM Integration API Vault.
type Config struct {
	MasterKey     string
	EnvLookup     func(string) string
	HTTPClient    *http.Client
	LiveProbes    bool
	ProbeBaseURLs map[string]string
}

// Vault manages AES-256-GCM encrypted integration keys with DB-over-env
// precedence, masked hints, zero plaintext serialization, and live probes.
type Vault struct {
	store      Store
	masterKey  [32]byte
	hasMaster  bool
	envLookup  func(string) string
	httpClient *http.Client
	liveProbes bool
	baseURLs   map[string]string

	mu    sync.RWMutex
	cache map[string]cachedSecret
}

var _ contracts.SecretProvider = (*Vault)(nil)
var _ contracts.SecretVaultAdmin = (*Vault)(nil)

// DeriveMasterKey derives a 32-byte AES-256 key from INTEGRATION_MASTER_KEY.
// A 64-character hex string decodes directly to 32 bytes; a 32-byte raw key is
// used directly; any other non-empty passphrase is hashed with SHA-256.
func DeriveMasterKey(raw string) ([32]byte, bool) {
	var out [32]byte
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return out, false
	}
	if len(trimmed) == 64 {
		if decoded, err := hex.DecodeString(trimmed); err == nil && len(decoded) == 32 {
			copy(out[:], decoded)
			return out, true
		}
	}
	if len(trimmed) == 32 {
		copy(out[:], []byte(trimmed))
		return out, true
	}
	return sha256.Sum256([]byte(trimmed)), true
}

// NewVault creates an AES-256-GCM Integration API Vault.
func NewVault(store Store, cfg Config) *Vault {
	if store == nil {
		store = NewMemoryStore()
	}
	envFn := cfg.EnvLookup
	if envFn == nil {
		envFn = os.Getenv
	}
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: defaultProbeTimeout}
	}
	urls := make(map[string]string, len(cfg.ProbeBaseURLs))
	for k, v := range cfg.ProbeBaseURLs {
		urls[strings.ToLower(strings.TrimSpace(k))] = strings.TrimRight(strings.TrimSpace(v), "/")
	}
	key, hasKey := DeriveMasterKey(cfg.MasterKey)
	return &Vault{
		store:      store,
		masterKey:  key,
		hasMaster:  hasKey,
		envLookup:  envFn,
		httpClient: client,
		liveProbes: cfg.LiveProbes,
		baseURLs:   urls,
		cache:      make(map[string]cachedSecret),
	}
}

// HasMasterKey reports whether INTEGRATION_MASTER_KEY is configured.
func (v *Vault) HasMasterKey() bool {
	return v != nil && v.hasMaster
}

// Load decrypts all persisted records from Store into the hot-reload cache.
func (v *Vault) Load(ctx context.Context) error {
	if v == nil {
		return nil
	}
	recs, err := v.store.List(ctx)
	if err != nil {
		return err
	}
	next := make(map[string]cachedSecret, len(recs))
	for _, r := range recs {
		if !v.hasMaster {
			continue
		}
		plain, err := v.Decrypt(r.Nonce, r.EncryptedValue)
		if err != nil {
			return fmt.Errorf("secrets: decrypt %s: %w", r.KeyName, err)
		}
		def, ok := LookupDefinition(r.KeyName)
		isSec := !ok || def.IsSecret
		next[r.KeyName] = cachedSecret{
			plaintext:  plain,
			maskedHint: MaskSecret(isSec, plain),
			updatedBy:  r.UpdatedBy,
			updatedAt:  r.UpdatedAt,
		}
	}
	v.mu.Lock()
	v.cache = next
	v.mu.Unlock()
	return nil
}

// Get returns the plaintext value with strict DB-over-env precedence.
func (v *Vault) Get(key string) string {
	return v.GetSecret(context.Background(), key)
}

// GetSecret implements contracts.SecretProvider with DB-over-env precedence.
func (v *Vault) GetSecret(ctx context.Context, key string) string {
	if v == nil {
		return ""
	}
	norm := strings.ToUpper(strings.TrimSpace(key))
	if norm == "" {
		return ""
	}
	v.mu.RLock()
	entry, ok := v.cache[norm]
	v.mu.RUnlock()
	if ok && entry.plaintext != "" {
		return entry.plaintext
	}
	if v.hasMaster && ctx != nil {
		if rec, found, err := v.store.Get(ctx, norm); err == nil && found {
			if plain, decErr := v.Decrypt(rec.Nonce, rec.EncryptedValue); decErr == nil && plain != "" {
				def, hasDef := LookupDefinition(norm)
				isSec := !hasDef || def.IsSecret
				v.mu.Lock()
				v.cache[norm] = cachedSecret{
					plaintext:  plain,
					maskedHint: MaskSecret(isSec, plain),
					updatedBy:  rec.UpdatedBy,
					updatedAt:  rec.UpdatedAt,
				}
				v.mu.Unlock()
				return plain
			}
		}
	}
	if v.envLookup != nil {
		return strings.TrimSpace(v.envLookup(norm))
	}
	return ""
}

// IsConfigured reports whether key is non-empty in either the DB vault or env fallback.
func (v *Vault) IsConfigured(key string) bool {
	return v.Get(key) != ""
}

// SetSecret encrypts plaintext with AES-256-GCM, persists it to Store, updates
// the hot-reload cache, and returns a masked SecretView (zero plaintext).
func (v *Vault) SetSecret(ctx context.Context, key, plaintext, actor string) (contracts.SecretView, error) {
	def, ok := LookupDefinition(key)
	if !ok {
		return contracts.SecretView{}, fmt.Errorf("%w: %s", ErrUnknownKey, strings.TrimSpace(key))
	}
	if !v.hasMaster {
		return contracts.SecretView{}, ErrMasterKeyMissing
	}
	cleanVal := strings.TrimSpace(plaintext)
	if cleanVal == "" {
		return contracts.SecretView{}, ErrEmptySecret
	}
	nonce, ciphertext, err := v.Encrypt(cleanVal)
	if err != nil {
		return contracts.SecretView{}, err
	}
	now := time.Now().UTC()
	updatedBy := strings.TrimSpace(actor)
	if updatedBy == "" {
		updatedBy = "super_admin"
	}
	masked := MaskSecret(def.IsSecret, cleanVal)
	rec := Record{
		KeyName:        def.Key,
		EncryptedValue: ciphertext,
		Nonce:          nonce,
		MaskedHint:     masked,
		UpdatedBy:      updatedBy,
		UpdatedAt:      now,
	}
	if err := v.store.Upsert(ctx, rec); err != nil {
		return contracts.SecretView{}, err
	}
	v.mu.Lock()
	v.cache[def.Key] = cachedSecret{
		plaintext:  cleanVal,
		maskedHint: masked,
		updatedBy:  updatedBy,
		updatedAt:  now,
	}
	v.mu.Unlock()
	return v.viewForDefinition(def), nil
}

// DeleteSecret removes the DB vault entry for key, restoring env fallback if present.
func (v *Vault) DeleteSecret(ctx context.Context, key, _ string) (contracts.SecretView, error) {
	def, ok := LookupDefinition(key)
	if !ok {
		return contracts.SecretView{}, fmt.Errorf("%w: %s", ErrUnknownKey, strings.TrimSpace(key))
	}
	if _, err := v.store.Delete(ctx, def.Key); err != nil {
		return contracts.SecretView{}, err
	}
	v.mu.Lock()
	delete(v.cache, def.Key)
	v.mu.Unlock()
	return v.viewForDefinition(def), nil
}

// ListSecretViews returns masked metadata for every integration in the catalog.
func (v *Vault) ListSecretViews(ctx context.Context) ([]contracts.SecretView, error) {
	defs := Catalog()
	out := make([]contracts.SecretView, 0, len(defs))
	for _, d := range defs {
		_ = v.GetSecret(ctx, d.Key) // Ensure lazy DB load if not cached yet.
		out = append(out, v.viewForDefinition(d))
	}
	return out, nil
}

func (v *Vault) viewForDefinition(def Definition) contracts.SecretView {
	v.mu.RLock()
	entry, inDB := v.cache[def.Key]
	v.mu.RUnlock()

	view := contracts.SecretView{
		Key:         def.Key,
		Provider:    def.Provider,
		Label:       def.Label,
		Description: def.Description,
		IsSecret:    def.IsSecret,
		Source:      "none",
	}
	if inDB && entry.plaintext != "" {
		view.Configured = true
		view.Source = "database"
		view.MaskedHint = entry.maskedHint
		view.UpdatedBy = entry.updatedBy
		ts := entry.updatedAt
		view.UpdatedAt = &ts
		return view
	}
	if v.envLookup != nil {
		if envVal := strings.TrimSpace(v.envLookup(def.Key)); envVal != "" {
			view.Configured = true
			view.Source = "env"
			view.MaskedHint = MaskSecret(def.IsSecret, envVal)
			return view
		}
	}
	return view
}

// Encrypt encrypts plaintext using AES-256-GCM with a fresh CSPRNG 12-byte nonce.
func (v *Vault) Encrypt(plaintext string) (nonce, ciphertext []byte, err error) {
	if !v.hasMaster {
		return nil, nil, ErrMasterKeyMissing
	}
	block, err := aes.NewCipher(v.masterKey[:])
	if err != nil {
		return nil, nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, nil, err
	}
	nonce = make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, nil, err
	}
	ciphertext = gcm.Seal(nil, nonce, []byte(plaintext), nil)
	return nonce, ciphertext, nil
}

// Decrypt authenticates and decrypts AES-256-GCM ciphertext.
func (v *Vault) Decrypt(nonce, ciphertext []byte) (string, error) {
	if !v.hasMaster {
		return "", ErrMasterKeyMissing
	}
	block, err := aes.NewCipher(v.masterKey[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(nonce) != gcm.NonceSize() {
		return "", ErrCiphertextTampered
	}
	plain, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", ErrCiphertextTampered
	}
	return string(plain), nil
}

package secrets

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"
)

// Record represents a persisted AES-256-GCM encrypted integration secret row.
// EncryptedValue and Nonce carry `json:"-"` tags so accidental JSON marshaling
// never emits raw cryptographic bytes.
type Record struct {
	KeyName        string    `json:"keyName"`
	EncryptedValue []byte    `json:"-"`
	Nonce          []byte    `json:"-"`
	MaskedHint     string    `json:"maskedHint"`
	UpdatedBy      string    `json:"updatedBy"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

// String implements fmt.Stringer with strict secret redaction.
func (r Record) String() string {
	return "secrets.Record{KeyName:" + r.KeyName + ", MaskedHint:" + r.MaskedHint + "}"
}

// Store abstracts persistence for encrypted integration secrets.
type Store interface {
	List(ctx context.Context) ([]Record, error)
	Get(ctx context.Context, keyName string) (Record, bool, error)
	Upsert(ctx context.Context, rec Record) error
	Delete(ctx context.Context, keyName string) (bool, error)
}

// MemoryStore is an offline-testable in-memory implementation of Store.
type MemoryStore struct {
	mu      sync.RWMutex
	records map[string]Record
}

// NewMemoryStore returns an initialized in-memory secret store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		records: make(map[string]Record),
	}
}

func cloneRecord(r Record) Record {
	cp := r
	if r.EncryptedValue != nil {
		cp.EncryptedValue = append([]byte(nil), r.EncryptedValue...)
	}
	if r.Nonce != nil {
		cp.Nonce = append([]byte(nil), r.Nonce...)
	}
	return cp
}

// List returns all stored encrypted records sorted deterministically by KeyName.
func (m *MemoryStore) List(_ context.Context) ([]Record, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Record, 0, len(m.records))
	for _, r := range m.records {
		out = append(out, cloneRecord(r))
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].KeyName < out[j].KeyName
	})
	return out, nil
}

// Get fetches a single encrypted Record by KeyName.
func (m *MemoryStore) Get(_ context.Context, keyName string) (Record, bool, error) {
	norm := strings.ToUpper(strings.TrimSpace(keyName))
	m.mu.RLock()
	rec, ok := m.records[norm]
	m.mu.RUnlock()
	if !ok {
		return Record{}, false, nil
	}
	return cloneRecord(rec), true, nil
}

// Upsert inserts or replaces an encrypted Record.
func (m *MemoryStore) Upsert(_ context.Context, rec Record) error {
	norm := strings.ToUpper(strings.TrimSpace(rec.KeyName))
	rec.KeyName = norm
	m.mu.Lock()
	m.records[norm] = cloneRecord(rec)
	m.mu.Unlock()
	return nil
}

// Delete removes an encrypted Record by KeyName.
func (m *MemoryStore) Delete(_ context.Context, keyName string) (bool, error) {
	norm := strings.ToUpper(strings.TrimSpace(keyName))
	m.mu.Lock()
	_, existed := m.records[norm]
	delete(m.records, norm)
	m.mu.Unlock()
	return existed, nil
}

package ai_media

import (
	"context"
	"sort"
	"strings"
	"sync"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore provides a thread-safe in-memory cache store enforcing the same
// tenant isolation semantics as PostgreSQL FORCE RLS on `ai_media_cache`.
type MemoryStore struct {
	mu      sync.RWMutex
	entries map[string]CacheEntry // keyed by cache_key
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore creates an empty in-memory AI media cache store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		entries: make(map[string]CacheEntry),
	}
}

func canAccessCacheEntry(p contracts.Principal, e CacheEntry) bool {
	if p.IsPlatformAdmin() {
		return true
	}
	if p.UserID != "" && e.OwnerUserID == p.UserID {
		return true
	}
	if p.OrgID != "" && e.OrgID != "" && e.OrgID == p.OrgID {
		return true
	}
	return false
}

func (m *MemoryStore) GetByCacheKey(_ context.Context, principal contracts.Principal, cacheKey string) (CacheEntry, bool, error) {
	key := strings.TrimSpace(cacheKey)
	if key == "" {
		return CacheEntry{}, false, nil
	}
	m.mu.RLock()
	entry, ok := m.entries[key]
	m.mu.RUnlock()
	if !ok || !canAccessCacheEntry(principal, entry) {
		return CacheEntry{}, false, nil
	}
	return entry, true, nil
}

func (m *MemoryStore) Put(_ context.Context, _ contracts.Principal, entry CacheEntry) (CacheEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if existing, ok := m.entries[entry.CacheKey]; ok {
		return existing, nil
	}
	m.entries[entry.CacheKey] = entry
	return entry, nil
}

func (m *MemoryStore) ListHistory(_ context.Context, principal contracts.Principal, limit int) ([]CacheEntry, error) {
	if limit <= 0 {
		limit = 25
	}
	if limit > 100 {
		limit = 100
	}
	m.mu.RLock()
	out := make([]CacheEntry, 0, len(m.entries))
	for _, e := range m.entries {
		if canAccessCacheEntry(principal, e) {
			out = append(out, e)
		}
	}
	m.mu.RUnlock()

	sort.Slice(out, func(i, j int) bool {
		if !out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].ID < out[j].ID
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

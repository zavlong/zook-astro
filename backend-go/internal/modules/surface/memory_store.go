package surface

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is a thread-safe in-memory Store enforcing owner/org/public/admin visibility.
type MemoryStore struct {
	mu          sync.RWMutex
	bookmarks   map[string]BookmarkRecord
	colonies    map[string]ColonyRecord
	discoveries map[string]DiscoveryRecord
}

// NewMemoryStore constructs an empty MemoryStore.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		bookmarks:   make(map[string]BookmarkRecord),
		colonies:    make(map[string]ColonyRecord),
		discoveries: make(map[string]DiscoveryRecord),
	}
}

func canReadTenant(scope TenantScope, ownerUserID, orgID string, isPublic bool) bool {
	if scope.IsAdmin {
		return true
	}
	if ownerUserID != "" && ownerUserID == scope.UserID {
		return true
	}
	if orgID != "" && scope.OrgID != "" && orgID == scope.OrgID {
		return true
	}
	return isPublic
}

func cloneMap(src map[string]any) map[string]any {
	if src == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

func cloneColony(c ColonyRecord) ColonyRecord {
	cp := c
	cp.Coords = cloneMap(c.Coords)
	cp.Metrics = cloneMap(c.Metrics)
	return cp
}

func cloneDiscovery(d DiscoveryRecord) DiscoveryRecord {
	cp := d
	cp.Species = cloneMap(d.Species)
	return cp
}

func (m *MemoryStore) CreateBookmark(_ context.Context, _ TenantScope, rec BookmarkRecord) (BookmarkRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now().UTC()
	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	if rec.CreatedAt.IsZero() {
		rec.CreatedAt = now
	}
	rec.UpdatedAt = now
	m.bookmarks[rec.ID] = rec
	return rec, nil
}

func (m *MemoryStore) GetBookmark(_ context.Context, scope TenantScope, id string) (BookmarkRecord, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	rec, ok := m.bookmarks[id]
	if !ok || !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, false) {
		return BookmarkRecord{}, false, nil
	}
	return rec, true, nil
}

func (m *MemoryStore) ListBookmarks(_ context.Context, scope TenantScope, filter ListFilter) ([]BookmarkRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	gal := strings.TrimSpace(filter.GalaxyID)
	pl := strings.TrimSpace(filter.PlanetKey)
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	out := make([]BookmarkRecord, 0)
	for _, rec := range m.bookmarks {
		if !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, false) {
			continue
		}
		if gal != "" && rec.GalaxyID != gal {
			continue
		}
		if pl != "" && rec.PlanetKey != pl {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(rec.Label), q) && !strings.Contains(strings.ToLower(rec.Notes), q) {
			continue
		}
		out = append(out, rec)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

func (m *MemoryStore) DeleteBookmark(_ context.Context, scope TenantScope, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, ok := m.bookmarks[id]
	if !ok || !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, false) {
		return ErrNotFound
	}
	delete(m.bookmarks, id)
	return nil
}

func (m *MemoryStore) CreateColony(_ context.Context, _ TenantScope, rec ColonyRecord) (ColonyRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now().UTC()
	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	if rec.CreatedAt.IsZero() {
		rec.CreatedAt = now
	}
	rec.UpdatedAt = now
	cp := cloneColony(rec)
	m.colonies[rec.ID] = cp
	return cloneColony(cp), nil
}

func (m *MemoryStore) GetColony(_ context.Context, scope TenantScope, id string) (ColonyRecord, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	rec, ok := m.colonies[id]
	if !ok || !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, false) {
		return ColonyRecord{}, false, nil
	}
	return cloneColony(rec), true, nil
}

func (m *MemoryStore) ListColonies(_ context.Context, scope TenantScope, filter ListFilter) ([]ColonyRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	gal := strings.TrimSpace(filter.GalaxyID)
	pl := strings.TrimSpace(filter.PlanetKey)
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	out := make([]ColonyRecord, 0)
	for _, rec := range m.colonies {
		if !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, false) {
			continue
		}
		if gal != "" && rec.GalaxyID != gal {
			continue
		}
		if pl != "" && rec.PlanetKey != pl {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(rec.CityName), q) && !strings.Contains(strings.ToLower(rec.Designation), q) {
			continue
		}
		out = append(out, cloneColony(rec))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

func (m *MemoryStore) UpdateColony(_ context.Context, scope TenantScope, rec ColonyRecord) (ColonyRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.colonies[rec.ID]
	if !ok || !canReadTenant(scope, cur.OwnerUserID, cur.OrgID, false) {
		return ColonyRecord{}, ErrNotFound
	}
	rec.CreatedAt = cur.CreatedAt
	rec.UpdatedAt = time.Now().UTC()
	cp := cloneColony(rec)
	m.colonies[rec.ID] = cp
	return cloneColony(cp), nil
}

func (m *MemoryStore) DeleteColony(_ context.Context, scope TenantScope, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, ok := m.colonies[id]
	if !ok || !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, false) {
		return ErrNotFound
	}
	delete(m.colonies, id)
	return nil
}

func (m *MemoryStore) CreateDiscovery(_ context.Context, _ TenantScope, rec DiscoveryRecord) (DiscoveryRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	if rec.DiscoveredAt.IsZero() {
		rec.DiscoveredAt = time.Now().UTC()
	}
	cp := cloneDiscovery(rec)
	m.discoveries[rec.ID] = cp
	return cloneDiscovery(cp), nil
}

func (m *MemoryStore) GetDiscovery(_ context.Context, scope TenantScope, id string) (DiscoveryRecord, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	rec, ok := m.discoveries[id]
	if !ok || !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, rec.IsPublic) {
		return DiscoveryRecord{}, false, nil
	}
	return cloneDiscovery(rec), true, nil
}

func (m *MemoryStore) ListDiscoveries(_ context.Context, scope TenantScope, filter ListFilter) ([]DiscoveryRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	gal := strings.TrimSpace(filter.GalaxyID)
	pl := strings.TrimSpace(filter.PlanetKey)
	king := strings.ToLower(strings.TrimSpace(filter.Kingdom))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	out := make([]DiscoveryRecord, 0)
	for _, rec := range m.discoveries {
		if !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, rec.IsPublic) {
			continue
		}
		switch listScope {
		case "mine":
			if rec.OwnerUserID != scope.UserID {
				continue
			}
		case "public":
			if !rec.IsPublic {
				continue
			}
		}
		if gal != "" && rec.GalaxyID != gal {
			continue
		}
		if pl != "" && rec.PlanetKey != pl {
			continue
		}
		if king != "" && strings.ToLower(rec.Kingdom) != king {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(rec.BinomialName), q) && !strings.Contains(strings.ToLower(rec.CommonName), q) {
			continue
		}
		out = append(out, cloneDiscovery(rec))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DiscoveredAt.After(out[j].DiscoveredAt) })
	return out, nil
}

func (m *MemoryStore) DeleteDiscovery(_ context.Context, scope TenantScope, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, ok := m.discoveries[id]
	if !ok || !canReadTenant(scope, rec.OwnerUserID, rec.OrgID, rec.IsPublic) {
		return ErrNotFound
	}
	delete(m.discoveries, id)
	return nil
}

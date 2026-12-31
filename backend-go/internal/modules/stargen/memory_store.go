package stargen

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore is the thread-safe offline/test twin of PGStore.
type MemoryStore struct {
	mu    sync.RWMutex
	items map[string]SystemOverride // keyed by ID
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore constructs an empty in-memory stargen overrides store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		items: make(map[string]SystemOverride),
	}
}

func canReadOverride(actor contracts.Principal, rec SystemOverride, allowPublic bool) bool {
	if actor.IsPlatformAdmin() {
		return true
	}
	if actor.IsAuthenticated() && rec.OwnerUserID == actor.UserID {
		return true
	}
	if actor.IsAuthenticated() && rec.OrgID != "" && actor.OrgID != "" && rec.OrgID == actor.OrgID {
		return true
	}
	return allowPublic && rec.IsPublic
}

func canWriteOverride(actor contracts.Principal, rec SystemOverride) bool {
	if actor.IsPlatformAdmin() {
		return true
	}
	if !actor.IsAuthenticated() {
		return false
	}
	if rec.OwnerUserID == actor.UserID {
		return true
	}
	return rec.OrgID != "" && actor.OrgID != "" && rec.OrgID == actor.OrgID
}

func canDeleteOverride(actor contracts.Principal, rec SystemOverride) bool {
	if actor.IsPlatformAdmin() {
		return true
	}
	return actor.IsAuthenticated() && rec.OwnerUserID == actor.UserID
}

func cloneOverride(rec SystemOverride) SystemOverride {
	out := rec
	out.Params = deepCloneMap(rec.Params)
	out.Override = deepCloneMap(rec.Override)
	return out
}

func deepCloneMap(src map[string]any) map[string]any {
	if len(src) == 0 {
		return map[string]any{}
	}
	raw, err := json.Marshal(src)
	if err != nil {
		return map[string]any{}
	}
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	return out
}

func (m *MemoryStore) List(_ context.Context, actor contracts.Principal, galaxyID string, includePublic bool) ([]SystemOverride, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	gFilter := strings.TrimSpace(galaxyID)
	out := make([]SystemOverride, 0)
	for _, rec := range m.items {
		if !canReadOverride(actor, rec, includePublic) {
			continue
		}
		if gFilter != "" && rec.GalaxyID != gFilter {
			continue
		}
		out = append(out, cloneOverride(rec))
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].UpdatedAt.After(out[j].UpdatedAt)
		}
		return out[i].SystemKey < out[j].SystemKey
	})
	return out, nil
}

func (m *MemoryStore) findReadableMatchLocked(actor contracts.Principal, key, galaxyID string, requireGalaxy bool) (SystemOverride, bool) {
	var ownerCand, orgCand, pubCand *SystemOverride
	pickBetter := func(cur *SystemOverride, cand SystemOverride) *SystemOverride {
		if cur == nil || cand.UpdatedAt.After(cur.UpdatedAt) {
			cp := cand
			return &cp
		}
		return cur
	}
	for _, rec := range m.items {
		if rec.SystemKey != key {
			continue
		}
		if requireGalaxy && rec.GalaxyID != galaxyID {
			continue
		}
		if actor.IsAuthenticated() && rec.OwnerUserID == actor.UserID {
			ownerCand = pickBetter(ownerCand, rec)
			continue
		}
		if actor.IsAuthenticated() && rec.OrgID != "" && actor.OrgID != "" && rec.OrgID == actor.OrgID {
			orgCand = pickBetter(orgCand, rec)
			continue
		}
		if actor.IsPlatformAdmin() || rec.IsPublic {
			pubCand = pickBetter(pubCand, rec)
		}
	}
	if ownerCand != nil {
		return *ownerCand, true
	}
	if orgCand != nil {
		return *orgCand, true
	}
	if pubCand != nil {
		return *pubCand, true
	}
	return SystemOverride{}, false
}

func (m *MemoryStore) findReadableByKeyLocked(actor contracts.Principal, key, galaxyID string) (SystemOverride, bool) {
	gID := strings.TrimSpace(galaxyID)
	if gID != "" {
		return m.findReadableMatchLocked(actor, key, gID, true)
	}
	// Prefer standalone (galaxy_id == "") first, then fall back to any readable record for key.
	if rec, ok := m.findReadableMatchLocked(actor, key, "", true); ok {
		return rec, true
	}
	return m.findReadableMatchLocked(actor, key, "", false)
}

func (m *MemoryStore) hasConflictLocked(ignoreID, ownerUserID, galaxyID, systemKey string) bool {
	for id, existing := range m.items {
		if id == ignoreID || existing.SystemKey != systemKey {
			continue
		}
		if galaxyID != "" {
			if existing.GalaxyID == galaxyID {
				return true
			}
		} else {
			if existing.GalaxyID == "" && existing.OwnerUserID == ownerUserID {
				return true
			}
		}
	}
	return false
}

func (m *MemoryStore) GetByKey(_ context.Context, actor contracts.Principal, systemKey, galaxyID string) (SystemOverride, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	rec, ok := m.findReadableByKeyLocked(actor, strings.TrimSpace(systemKey), galaxyID)
	if !ok {
		return SystemOverride{}, false, nil
	}
	return cloneOverride(rec), true, nil
}

func (m *MemoryStore) Create(_ context.Context, actor contracts.Principal, rec SystemOverride) (SystemOverride, error) {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return SystemOverride{}, ErrForbidden
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	rec.GalaxyID = strings.TrimSpace(rec.GalaxyID)
	rec.SystemKey = strings.TrimSpace(rec.SystemKey)
	if m.hasConflictLocked("", rec.OwnerUserID, rec.GalaxyID, rec.SystemKey) {
		return SystemOverride{}, ErrConflict
	}

	now := time.Now().UTC()
	if strings.TrimSpace(rec.ID) == "" {
		rec.ID = uuid.NewString()
	}
	rec.Version = 1
	rec.CreatedAt = now
	rec.UpdatedAt = now
	rec.Params = deepCloneMap(rec.Params)
	rec.Override = deepCloneMap(rec.Override)
	m.items[rec.ID] = rec
	return cloneOverride(rec), nil
}

func (m *MemoryStore) Update(
	_ context.Context,
	actor contracts.Principal,
	systemKey string,
	scopeGalaxyID string,
	expectedVersion int,
	patch SystemOverride,
	updateGalaxy, updateSeed, updateParams, updateOverride, updatePublic bool,
) (SystemOverride, error) {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return SystemOverride{}, ErrForbidden
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	key := strings.TrimSpace(systemKey)
	gScope := strings.TrimSpace(scopeGalaxyID)
	var (
		existing SystemOverride
		ok       bool
	)
	if gScope != "" {
		existing, ok = m.findReadableByKeyLocked(actor, key, gScope)
	} else if updateGalaxy && strings.TrimSpace(patch.GalaxyID) != "" {
		if cand, found := m.findReadableByKeyLocked(actor, key, strings.TrimSpace(patch.GalaxyID)); found {
			existing, ok = cand, true
		} else {
			existing, ok = m.findReadableByKeyLocked(actor, key, "")
		}
	} else {
		existing, ok = m.findReadableByKeyLocked(actor, key, "")
	}
	if !ok {
		return SystemOverride{}, ErrNotFound
	}
	if !canWriteOverride(actor, existing) {
		return SystemOverride{}, ErrForbidden
	}
	if expectedVersion != existing.Version {
		cp := cloneOverride(existing)
		return SystemOverride{}, &VersionConflictError{
			ExpectedVersion: expectedVersion,
			CurrentVersion:  existing.Version,
			CurrentOverride: &cp,
		}
	}

	if updateGalaxy {
		nextGalaxy := strings.TrimSpace(patch.GalaxyID)
		if nextGalaxy != existing.GalaxyID && m.hasConflictLocked(existing.ID, existing.OwnerUserID, nextGalaxy, existing.SystemKey) {
			return SystemOverride{}, ErrConflict
		}
		existing.GalaxyID = nextGalaxy
	}
	if updateSeed {
		existing.Seed = patch.Seed
	}
	if updateParams {
		existing.Params = deepCloneMap(patch.Params)
	}
	if updateOverride {
		existing.Override = deepCloneMap(patch.Override)
	}
	if updatePublic {
		existing.IsPublic = patch.IsPublic
	}
	existing.Version++
	existing.UpdatedAt = time.Now().UTC()
	m.items[existing.ID] = existing
	return cloneOverride(existing), nil
}

func (m *MemoryStore) Delete(_ context.Context, actor contracts.Principal, systemKey, galaxyID string, expectedVersion *int) (SystemOverride, error) {
	if !actor.IsAuthenticated() && !actor.IsPlatformAdmin() {
		return SystemOverride{}, ErrForbidden
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	key := strings.TrimSpace(systemKey)
	existing, ok := m.findReadableByKeyLocked(actor, key, galaxyID)
	if !ok {
		return SystemOverride{}, ErrNotFound
	}
	if !canDeleteOverride(actor, existing) {
		return SystemOverride{}, ErrForbidden
	}
	if expectedVersion != nil && *expectedVersion != existing.Version {
		cp := cloneOverride(existing)
		return SystemOverride{}, &VersionConflictError{
			ExpectedVersion: *expectedVersion,
			CurrentVersion:  existing.Version,
			CurrentOverride: &cp,
		}
	}

	delete(m.items, existing.ID)
	return cloneOverride(existing), nil
}

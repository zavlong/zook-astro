package celldesigner

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
)

// RememberUserDisplay caches a non-PII display name in MemoryStore (never stores email).
func (m *MemoryStore) RememberUserDisplay(userID, displayName string) {
	uid := strings.TrimSpace(userID)
	name := strings.TrimSpace(displayName)
	if uid == "" || name == "" {
		return
	}
	m.mu.Lock()
	m.displays[uid] = name
	m.mu.Unlock()
}

// GetUserDisplayName resolves a safe non-PII display name for userID (defaults to "Explorer").
func (m *MemoryStore) GetUserDisplayName(_ context.Context, _ TenantScope, userID string) (string, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if name := strings.TrimSpace(m.displays[strings.TrimSpace(userID)]); name != "" {
		return name, nil
	}
	return "Explorer", nil
}

// IncrementLoadoutRemixCount atomically increments remix_count on a public or owned loadout.
func (m *MemoryStore) IncrementLoadoutRemixCount(_ context.Context, scope TenantScope, id string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	l, ok := m.loadouts[id]
	if !ok {
		return 0, ErrNotFound
	}
	if !l.IsPublic && !scope.IsAdmin && l.OwnerUserID != scope.UserID {
		return 0, ErrForbidden
	}
	l.RemixCount++
	m.loadouts[id] = l
	return l.RemixCount, nil
}

// CreateCellStageSave stores a new Cell Stage save in MemoryStore.
func (m *MemoryStore) CreateCellStageSave(_ context.Context, _ TenantScope, save CellStageSaveRecord) (CellStageSaveRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now().UTC()
	if save.ID == "" {
		save.ID = uuid.NewString()
	}
	if save.CreatedAt.IsZero() {
		save.CreatedAt = now
	}
	save.UpdatedAt = now
	m.cellStageSaves[save.ID] = cloneCellStageSave(save)
	return cloneCellStageSave(save), nil
}

// GetCellStageSave retrieves a Cell Stage save visible to scope.
func (m *MemoryStore) GetCellStageSave(_ context.Context, scope TenantScope, id string) (CellStageSaveRecord, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	rec, ok := m.cellStageSaves[id]
	if !ok || !canReadRecord(scope, rec.OwnerUserID, rec.OrgID, rec.IsPublic) {
		return CellStageSaveRecord{}, false, nil
	}
	return cloneCellStageSave(rec), true, nil
}

// ListCellStageSaves lists Cell Stage saves filtered by scope (default "mine") and query.
func (m *MemoryStore) ListCellStageSaves(_ context.Context, scope TenantScope, filter CellStageListFilter) ([]CellStageSaveRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	if listScope == "" {
		listScope = "mine"
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	out := make([]CellStageSaveRecord, 0)
	for _, rec := range m.cellStageSaves {
		if !canReadRecord(scope, rec.OwnerUserID, rec.OrgID, rec.IsPublic) {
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
		if q != "" &&
			!strings.Contains(strings.ToLower(rec.Name), q) &&
			!strings.Contains(strings.ToLower(rec.OriginPlanetKey), q) &&
			!strings.Contains(strings.ToLower(rec.OriginGalaxyID), q) {
			continue
		}
		out = append(out, cloneCellStageSave(rec))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

// UpdateCellStageSave updates an existing Cell Stage save in MemoryStore.
func (m *MemoryStore) UpdateCellStageSave(_ context.Context, _ TenantScope, save CellStageSaveRecord) (CellStageSaveRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.cellStageSaves[save.ID]
	if !ok {
		return CellStageSaveRecord{}, ErrNotFound
	}
	save.CreatedAt = cur.CreatedAt
	save.UpdatedAt = time.Now().UTC()
	m.cellStageSaves[save.ID] = cloneCellStageSave(save)
	return cloneCellStageSave(save), nil
}

// DeleteCellStageSave deletes a Cell Stage save from MemoryStore.
func (m *MemoryStore) DeleteCellStageSave(_ context.Context, _ TenantScope, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.cellStageSaves[id]; !ok {
		return ErrNotFound
	}
	delete(m.cellStageSaves, id)
	return nil
}

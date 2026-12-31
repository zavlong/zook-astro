package empires

import (
	"context"
	"fmt"
	"sort"
	"time"

	"github.com/google/uuid"
)

var _ EconomyStore = (*MemoryStore)(nil)

func (m *MemoryStore) ensureEconomyMapsLocked() {
	if m.treasuries == nil {
		m.treasuries = make(map[string]EmpireTreasury)
	}
	if m.colonyLedger == nil {
		m.colonyLedger = make(map[string]ColonyLedgerEntry)
	}
	if m.turnHistory == nil {
		m.turnHistory = make(map[string][]GalaxyTurnHistoryEntry)
	}
}

func (m *MemoryStore) GetTreasury(_ context.Context, _ TenantScope, empireID string) (EmpireTreasury, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.treasuries == nil {
		return EmpireTreasury{}, false, nil
	}
	t, ok := m.treasuries[empireID]
	return t, ok, nil
}

func (m *MemoryStore) UpsertTreasury(_ context.Context, _ TenantScope, treasury EmpireTreasury) (EmpireTreasury, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.ensureEconomyMapsLocked()

	if _, ok := m.empires[treasury.EmpireID]; !ok {
		return EmpireTreasury{}, ErrNotFound
	}
	if treasury.TechLevel < 1.0 {
		treasury.TechLevel = 1.0
	} else if treasury.TechLevel > 10.0 {
		treasury.TechLevel = 10.0
	}
	treasury.UpdatedAt = time.Now().UTC()
	m.treasuries[treasury.EmpireID] = treasury
	return treasury, nil
}

func (m *MemoryStore) ListTreasuries(_ context.Context, _ TenantScope, galaxyID string) ([]EmpireTreasury, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]EmpireTreasury, 0)
	for _, t := range m.treasuries {
		if galaxyID == "" || t.GalaxyID == galaxyID {
			out = append(out, t)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].ScoreTotal != out[j].ScoreTotal {
			return out[i].ScoreTotal > out[j].ScoreTotal
		}
		return out[i].EmpireID < out[j].EmpireID
	})
	return out, nil
}

func (m *MemoryStore) UpsertColonyLedger(_ context.Context, _ TenantScope, entry ColonyLedgerEntry) (ColonyLedgerEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.ensureEconomyMapsLocked()

	key := claimKey(entry.GalaxyID, entry.PlanetKey)
	if existing, ok := m.colonyLedger[key]; ok && entry.ID == "" {
		entry.ID = existing.ID
	}
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	entry.UpdatedAt = time.Now().UTC()
	m.colonyLedger[key] = entry
	return entry, nil
}

func (m *MemoryStore) ListColonyLedger(_ context.Context, _ TenantScope, galaxyID, empireID string) ([]ColonyLedgerEntry, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]ColonyLedgerEntry, 0)
	for _, c := range m.colonyLedger {
		if galaxyID != "" && c.GalaxyID != galaxyID {
			continue
		}
		if empireID != "" && c.EmpireID != empireID {
			continue
		}
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].PlanetKey < out[j].PlanetKey })
	return out, nil
}

func (m *MemoryStore) InsertTurnHistory(_ context.Context, _ TenantScope, entry GalaxyTurnHistoryEntry) (GalaxyTurnHistoryEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.ensureEconomyMapsLocked()

	existing := m.turnHistory[entry.GalaxyID]
	for _, h := range existing {
		if h.Stardate == entry.Stardate {
			return GalaxyTurnHistoryEntry{}, fmt.Errorf("%w: stardate %d already recorded for galaxy %s", ErrConflict, entry.Stardate, entry.GalaxyID)
		}
	}
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now().UTC()
	}
	cp := entry
	if entry.Scores != nil {
		cp.Scores = make([]EmpireScoreSnapshot, len(entry.Scores))
		copy(cp.Scores, entry.Scores)
	} else {
		cp.Scores = []EmpireScoreSnapshot{}
	}
	m.turnHistory[entry.GalaxyID] = append(existing, cp)
	return cp, nil
}

func (m *MemoryStore) ListTurnHistory(_ context.Context, _ TenantScope, galaxyID string, limit int) ([]GalaxyTurnHistoryEntry, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	src := m.turnHistory[galaxyID]
	out := make([]GalaxyTurnHistoryEntry, len(src))
	copy(out, src)
	sort.Slice(out, func(i, j int) bool { return out[i].Stardate > out[j].Stardate })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

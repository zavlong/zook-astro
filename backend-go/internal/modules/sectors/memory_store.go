package sectors

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore is a thread-safe in-memory Store enforcing tenant isolation and
// atomic optimistic version conflict checks for sector_deltas.
type MemoryStore struct {
	mu             sync.RWMutex
	sectors        map[string]SectorConfig
	byGalaxyCoord  map[string]string                // "galaxyId::coord" -> sectorID
	deltasBySector map[string]map[string]SectorDelta // sectorID -> deltaID -> delta
	presets        map[string]Sector3DPreset
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore constructs an empty in-memory sectors store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		sectors:        make(map[string]SectorConfig),
		byGalaxyCoord:  make(map[string]string),
		deltasBySector: make(map[string]map[string]SectorDelta),
		presets:        make(map[string]Sector3DPreset),
	}
}

func (m *MemoryStore) CreateSector(_ context.Context, actor contracts.Principal, s SectorConfig) (SectorConfig, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if s.ID == "" {
		s.ID = uuid.NewString()
	}
	if _, exists := m.sectors[s.ID]; exists {
		return SectorConfig{}, ErrConflict
	}
	if s.GalaxyID != "" && s.Coord != "" {
		gcKey := galaxyCoordKey(s.GalaxyID, s.Coord)
		if _, exists := m.byGalaxyCoord[gcKey]; exists {
			return SectorConfig{}, ErrConflict
		}
		m.byGalaxyCoord[gcKey] = s.ID
	}

	now := time.Now().UTC()
	s.CreatedAt = now
	s.UpdatedAt = now
	s.Config = cloneMap(s.Config)
	if s.OwnerUserID == "" {
		s.OwnerUserID = actor.UserID
	}
	m.sectors[s.ID] = s
	return cloneSector(s), nil
}

func (m *MemoryStore) GetSectorByID(_ context.Context, actor contracts.Principal, sectorID string) (SectorConfig, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	s, ok := m.sectors[strings.TrimSpace(sectorID)]
	if !ok || !canAccessSector(actor, s) {
		return SectorConfig{}, false, nil
	}
	return cloneSector(s), true, nil
}

func (m *MemoryStore) GetSectorByGalaxyCoord(_ context.Context, actor contracts.Principal, galaxyID, coord string) (SectorConfig, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	id, ok := m.byGalaxyCoord[galaxyCoordKey(galaxyID, coord)]
	if !ok {
		return SectorConfig{}, false, nil
	}
	s, ok := m.sectors[id]
	if !ok || !canAccessSector(actor, s) {
		return SectorConfig{}, false, nil
	}
	return cloneSector(s), true, nil
}

func (m *MemoryStore) ListSectors(_ context.Context, actor contracts.Principal, galaxyID string) ([]SectorConfig, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	filterGal := strings.TrimSpace(galaxyID)
	out := make([]SectorConfig, 0, len(m.sectors))
	for _, s := range m.sectors {
		if !canAccessSector(actor, s) {
			continue
		}
		if filterGal != "" && s.GalaxyID != filterGal {
			continue
		}
		out = append(out, cloneSector(s))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

func (m *MemoryStore) UpdateSector(_ context.Context, actor contracts.Principal, updated SectorConfig) (SectorConfig, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	existing, ok := m.sectors[updated.ID]
	if !ok {
		return SectorConfig{}, ErrNotFound
	}
	if !canAccessSector(actor, existing) {
		return SectorConfig{}, ErrForbidden
	}

	if existing.GalaxyID != "" && (existing.Coord != updated.Coord) {
		if updated.Coord != "" {
			newKey := galaxyCoordKey(existing.GalaxyID, updated.Coord)
			if otherID, taken := m.byGalaxyCoord[newKey]; taken && otherID != existing.ID {
				return SectorConfig{}, ErrConflict
			}
			m.byGalaxyCoord[newKey] = existing.ID
		}
		if existing.Coord != "" {
			delete(m.byGalaxyCoord, galaxyCoordKey(existing.GalaxyID, existing.Coord))
		}
	}

	updated.OwnerUserID = existing.OwnerUserID
	updated.GalaxyID = existing.GalaxyID
	updated.OrgID = existing.OrgID
	updated.CreatedAt = existing.CreatedAt
	updated.UpdatedAt = time.Now().UTC()
	updated.Config = cloneMap(updated.Config)

	m.sectors[updated.ID] = updated
	return cloneSector(updated), nil
}

func (m *MemoryStore) RenameSector(_ context.Context, actor contracts.Principal, sectorID, customName string) (SectorConfig, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	existing, ok := m.sectors[strings.TrimSpace(sectorID)]
	if !ok {
		return SectorConfig{}, ErrNotFound
	}
	if !canAccessSector(actor, existing) {
		return SectorConfig{}, ErrForbidden
	}
	existing.CustomName = customName
	existing.UpdatedAt = time.Now().UTC()
	m.sectors[existing.ID] = existing
	return cloneSector(existing), nil
}

func (m *MemoryStore) DeleteSector(_ context.Context, actor contracts.Principal, sectorID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	existing, ok := m.sectors[strings.TrimSpace(sectorID)]
	if !ok {
		return ErrNotFound
	}
	if !canAccessSector(actor, existing) {
		return ErrForbidden
	}
	if existing.GalaxyID != "" && existing.Coord != "" {
		delete(m.byGalaxyCoord, galaxyCoordKey(existing.GalaxyID, existing.Coord))
	}
	delete(m.sectors, existing.ID)
	delete(m.deltasBySector, existing.ID)
	return nil
}

func (m *MemoryStore) ListDeltas(_ context.Context, actor contracts.Principal, sectorID string) ([]SectorDelta, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	sec, ok := m.sectors[strings.TrimSpace(sectorID)]
	if !ok {
		return nil, ErrNotFound
	}
	if !canAccessSector(actor, sec) {
		return nil, ErrForbidden
	}
	dMap := m.deltasBySector[sec.ID]
	out := make([]SectorDelta, 0, len(dMap))
	for _, d := range dMap {
		out = append(out, cloneDelta(d))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].UpdatedAt.Before(out[j].UpdatedAt)
	})
	return out, nil
}

func (m *MemoryStore) ApplyDelta(_ context.Context, actor contracts.Principal, delta SectorDelta, expectedVersion int) (SectorDelta, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	sec, ok := m.sectors[strings.TrimSpace(delta.SectorID)]
	if !ok {
		return SectorDelta{}, ErrNotFound
	}
	if !canAccessSector(actor, sec) {
		return SectorDelta{}, ErrForbidden
	}

	dMap := m.deltasBySector[sec.ID]
	if dMap == nil {
		dMap = make(map[string]SectorDelta)
		m.deltasBySector[sec.ID] = dMap
	}

	var existing *SectorDelta
	if strings.TrimSpace(delta.ID) != "" {
		if d, found := dMap[strings.TrimSpace(delta.ID)]; found {
			cp := d
			existing = &cp
		}
	}
	if existing == nil {
		for _, d := range dMap {
			if d.DeltaType == delta.DeltaType && d.TargetKey == delta.TargetKey {
				cp := d
				existing = &cp
				break
			}
		}
	}

	now := time.Now().UTC()
	if existing != nil {
		if expectedVersion != existing.Version {
			cp := cloneDelta(*existing)
			return SectorDelta{}, &VersionConflictError{
				ExpectedVersion: expectedVersion,
				CurrentVersion:  existing.Version,
				CurrentDelta:    &cp,
			}
		}
		updated := *existing
		updated.Payload = cloneMap(delta.Payload)
		updated.Version = existing.Version + 1
		updated.UpdatedBy = actor.UserID
		updated.UpdatedAt = now
		dMap[updated.ID] = updated
		return cloneDelta(updated), nil
	}

	if expectedVersion != 0 {
		return SectorDelta{}, &VersionConflictError{
			ExpectedVersion: expectedVersion,
			CurrentVersion:  0,
		}
	}

	if strings.TrimSpace(delta.ID) == "" {
		delta.ID = uuid.NewString()
	}
	delta.SectorID = sec.ID
	delta.GalaxyID = sec.GalaxyID
	delta.Payload = cloneMap(delta.Payload)
	delta.Version = 1
	delta.UpdatedBy = actor.UserID
	delta.UpdatedAt = now
	dMap[delta.ID] = delta
	return cloneDelta(delta), nil
}

func (m *MemoryStore) DeleteDelta(_ context.Context, actor contracts.Principal, sectorID, deltaID string, expectedVersion *int) (SectorDelta, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	sec, ok := m.sectors[strings.TrimSpace(sectorID)]
	if !ok {
		return SectorDelta{}, ErrNotFound
	}
	if !canAccessSector(actor, sec) {
		return SectorDelta{}, ErrForbidden
	}
	dMap := m.deltasBySector[sec.ID]
	existing, exists := dMap[strings.TrimSpace(deltaID)]
	if !exists {
		return SectorDelta{}, ErrNotFound
	}
	if expectedVersion != nil && *expectedVersion != existing.Version {
		cp := cloneDelta(existing)
		return SectorDelta{}, &VersionConflictError{
			ExpectedVersion: *expectedVersion,
			CurrentVersion:  existing.Version,
			CurrentDelta:    &cp,
		}
	}
	delete(dMap, existing.ID)
	return cloneDelta(existing), nil
}

func (m *MemoryStore) List3DPresets(_ context.Context, actor contracts.Principal) ([]Sector3DPreset, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Sector3DPreset, 0, len(m.presets))
	for _, p := range m.presets {
		if !canAccessPreset(actor, p) {
			continue
		}
		out = append(out, clonePreset(p))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

func (m *MemoryStore) Create3DPreset(_ context.Context, actor contracts.Principal, preset Sector3DPreset) (Sector3DPreset, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if preset.ID == "" {
		preset.ID = uuid.NewString()
	}
	now := time.Now().UTC()
	if preset.OwnerUserID == "" {
		preset.OwnerUserID = actor.UserID
	}
	preset.Config = cloneMap(preset.Config)
	preset.CreatedAt = now
	preset.UpdatedAt = now
	m.presets[preset.ID] = preset
	return clonePreset(preset), nil
}

func (m *MemoryStore) Delete3DPreset(_ context.Context, actor contracts.Principal, presetID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	p, ok := m.presets[strings.TrimSpace(presetID)]
	if !ok {
		return ErrNotFound
	}
	if !canAccessPreset(actor, p) {
		return ErrForbidden
	}
	delete(m.presets, p.ID)
	return nil
}

func canAccessSector(actor contracts.Principal, s SectorConfig) bool {
	if actor.IsPlatformAdmin() || s.OwnerUserID == actor.UserID {
		return true
	}
	return actor.OrgID != "" && s.OrgID == actor.OrgID
}

func canAccessPreset(actor contracts.Principal, p Sector3DPreset) bool {
	if actor.IsPlatformAdmin() || p.OwnerUserID == actor.UserID {
		return true
	}
	return actor.OrgID != "" && p.OrgID == actor.OrgID
}

func galaxyCoordKey(galaxyID, coord string) string {
	return strings.TrimSpace(galaxyID) + "::" + NormalizeCoord(coord)
}

func cloneSector(s SectorConfig) SectorConfig {
	s.Config = cloneMap(s.Config)
	return s
}

func cloneDelta(d SectorDelta) SectorDelta {
	d.Payload = cloneMap(d.Payload)
	return d
}

func clonePreset(p Sector3DPreset) Sector3DPreset {
	p.Config = cloneMap(p.Config)
	return p
}

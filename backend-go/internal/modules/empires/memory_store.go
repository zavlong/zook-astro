package empires

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is a concurrency-safe in-memory Store with atomic uniqueness
// guards on (galaxy_id, system_id) and (galaxy_id, planet_key).
type MemoryStore struct {
	mu              sync.RWMutex
	empires         map[string]Empire
	systemClaims    map[string]SystemClaim               // key: galaxyID + "\x00" + systemID
	planetClaims    map[string]PlanetClaim               // key: galaxyID + "\x00" + planetKey
	alliances       map[string]Alliance                  // key: allianceID
	allianceTags    map[string]string                    // key: galaxyID + "\x00" + TAG -> allianceID
	allianceMembers map[string]map[string]AllianceMember // allianceID -> empireID -> member
	diplomacy       map[string]DiplomacyTreaty           // key: galaxyID + "\x00" + empA + "\x00" + empB
	treasuries      map[string]EmpireTreasury            // key: empireID
	colonyLedger    map[string]ColonyLedgerEntry         // key: galaxyID + "\x00" + planetKey
	turnHistory     map[string][]GalaxyTurnHistoryEntry  // key: galaxyID
}

// NewMemoryStore constructs an empty MemoryStore.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		empires:         make(map[string]Empire),
		systemClaims:    make(map[string]SystemClaim),
		planetClaims:    make(map[string]PlanetClaim),
		alliances:       make(map[string]Alliance),
		allianceTags:    make(map[string]string),
		allianceMembers: make(map[string]map[string]AllianceMember),
		diplomacy:       make(map[string]DiplomacyTreaty),
		treasuries:      make(map[string]EmpireTreasury),
		colonyLedger:    make(map[string]ColonyLedgerEntry),
		turnHistory:     make(map[string][]GalaxyTurnHistoryEntry),
	}
}

func claimKey(galaxyID, resourceID string) string {
	return galaxyID + "\x00" + resourceID
}

func diploKey(galaxyID, a, b string) string {
	return galaxyID + "\x00" + a + "\x00" + b
}

func (m *MemoryStore) hydrateEmpireLocked(emp Empire) Empire {
	cp := cloneEmpire(emp)
	cp.ClaimedSystemIDs = []string{}
	cp.ClaimedPlanetKeys = []string{}
	cp.PlanetDesignations = map[string]string{}

	for _, sc := range m.systemClaims {
		if sc.EmpireID == emp.ID {
			cp.ClaimedSystemIDs = append(cp.ClaimedSystemIDs, sc.SystemID)
		}
	}
	sort.Strings(cp.ClaimedSystemIDs)

	for _, pc := range m.planetClaims {
		if pc.EmpireID == emp.ID {
			cp.ClaimedPlanetKeys = append(cp.ClaimedPlanetKeys, pc.PlanetKey)
			cp.PlanetDesignations[pc.PlanetKey] = pc.Designation
		}
	}
	sort.Strings(cp.ClaimedPlanetKeys)
	return cp
}

func cloneEmpire(e Empire) Empire {
	cp := e
	if e.Phenotype != nil {
		cp.Phenotype = make(map[string]any, len(e.Phenotype))
		for k, v := range e.Phenotype {
			cp.Phenotype[k] = v
		}
	} else {
		cp.Phenotype = map[string]any{}
	}
	if e.Ethics != nil {
		cp.Ethics = make([]any, len(e.Ethics))
		copy(cp.Ethics, e.Ethics)
	} else {
		cp.Ethics = []any{}
	}
	if e.Metadata != nil {
		cp.Metadata = make(map[string]any, len(e.Metadata))
		for k, v := range e.Metadata {
			cp.Metadata[k] = v
		}
	}
	return cp
}

func (m *MemoryStore) CreateEmpire(_ context.Context, _ TenantScope, emp Empire) (Empire, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now().UTC()
	if emp.ID == "" {
		emp.ID = uuid.NewString()
	}
	if emp.Version <= 0 {
		emp.Version = 1
	}
	if emp.CreatedAt.IsZero() {
		emp.CreatedAt = now
	}
	emp.UpdatedAt = now
	m.empires[emp.ID] = cloneEmpire(emp)
	return m.hydrateEmpireLocked(emp), nil
}

func (m *MemoryStore) GetEmpire(_ context.Context, _ TenantScope, empireID string) (Empire, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	emp, ok := m.empires[empireID]
	if !ok {
		return Empire{}, false, nil
	}
	return m.hydrateEmpireLocked(emp), true, nil
}

func (m *MemoryStore) ListEmpires(_ context.Context, scope TenantScope, galaxyID string) ([]Empire, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Empire, 0)
	for _, emp := range m.empires {
		if galaxyID != "" && emp.GalaxyID != galaxyID {
			continue
		}
		if galaxyID == "" && !scope.IsAdmin {
			if emp.OwnerUserID != scope.UserID && (scope.OrgID == "" || emp.OrgID != scope.OrgID) {
				continue
			}
		}
		out = append(out, m.hydrateEmpireLocked(emp))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].CreatedAt.Before(out[j].CreatedAt)
	})
	return out, nil
}

func (m *MemoryStore) UpdateEmpire(_ context.Context, _ TenantScope, emp Empire, expectedVersion int) (Empire, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.empires[emp.ID]
	if !ok {
		return Empire{}, ErrNotFound
	}
	if expectedVersion > 0 && cur.Version != expectedVersion {
		return Empire{}, fmt.Errorf("%w: expected version %d, current version %d", ErrVersionConflict, expectedVersion, cur.Version)
	}
	emp.Version = cur.Version + 1
	emp.CreatedAt = cur.CreatedAt
	emp.UpdatedAt = time.Now().UTC()
	m.empires[emp.ID] = cloneEmpire(emp)
	return m.hydrateEmpireLocked(emp), nil
}

func (m *MemoryStore) DeleteEmpire(_ context.Context, _ TenantScope, empireID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.empires[empireID]; !ok {
		return ErrNotFound
	}
	delete(m.empires, empireID)

	for k, sc := range m.systemClaims {
		if sc.EmpireID == empireID {
			delete(m.systemClaims, k)
		}
	}
	for k, pc := range m.planetClaims {
		if pc.EmpireID == empireID {
			delete(m.planetClaims, k)
		}
	}
	for aid, members := range m.allianceMembers {
		delete(members, empireID)
		if a, ok := m.alliances[aid]; ok && a.LeaderEmpireID == empireID {
			delete(m.allianceTags, claimKey(a.GalaxyID, strings.ToUpper(a.Tag)))
			delete(m.alliances, aid)
			delete(m.allianceMembers, aid)
		}
	}
	for k, d := range m.diplomacy {
		if d.EmpireAID == empireID || d.EmpireBID == empireID {
			delete(m.diplomacy, k)
		}
	}
	delete(m.treasuries, empireID)
	for k, c := range m.colonyLedger {
		if c.EmpireID == empireID {
			delete(m.colonyLedger, k)
		}
	}
	return nil
}

func (m *MemoryStore) ClaimSystem(_ context.Context, _ TenantScope, claim SystemClaim) (SystemClaim, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.empires[claim.EmpireID]; !ok {
		return SystemClaim{}, ErrNotFound
	}
	key := claimKey(claim.GalaxyID, claim.SystemID)
	if existing, exists := m.systemClaims[key]; exists {
		ownerName := ""
		if emp, ok := m.empires[existing.EmpireID]; ok {
			ownerName = emp.Name
		}
		return SystemClaim{}, &ClaimConflictError{
			ResourceType:      "system",
			GalaxyID:          existing.GalaxyID,
			ResourceID:        existing.SystemID,
			CurrentEmpireID:   existing.EmpireID,
			CurrentEmpireName: ownerName,
			ClaimedByUserID:   existing.ClaimedByUserID,
			CurrentVersion:    existing.Version,
		}
	}
	if claim.ID == "" {
		claim.ID = uuid.NewString()
	}
	if claim.Version <= 0 {
		claim.Version = 1
	}
	if claim.ClaimedAt.IsZero() {
		claim.ClaimedAt = time.Now().UTC()
	}
	m.systemClaims[key] = claim
	return claim, nil
}

func (m *MemoryStore) UnclaimSystem(_ context.Context, _ TenantScope, galaxyID, empireID, systemID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	key := claimKey(galaxyID, systemID)
	existing, ok := m.systemClaims[key]
	if !ok {
		return ErrNotFound
	}
	if empireID != "" && existing.EmpireID != empireID {
		return ErrForbidden
	}
	delete(m.systemClaims, key)
	return nil
}

func (m *MemoryStore) ListSystemClaims(_ context.Context, _ TenantScope, galaxyID string) ([]SystemClaim, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]SystemClaim, 0)
	for _, sc := range m.systemClaims {
		if galaxyID == "" || sc.GalaxyID == galaxyID {
			out = append(out, sc)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].SystemID < out[j].SystemID })
	return out, nil
}

func (m *MemoryStore) ClaimPlanet(_ context.Context, _ TenantScope, claim PlanetClaim) (PlanetClaim, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.empires[claim.EmpireID]; !ok {
		return PlanetClaim{}, ErrNotFound
	}
	key := claimKey(claim.GalaxyID, claim.PlanetKey)
	if existing, exists := m.planetClaims[key]; exists {
		ownerName := ""
		if emp, ok := m.empires[existing.EmpireID]; ok {
			ownerName = emp.Name
		}
		return PlanetClaim{}, &ClaimConflictError{
			ResourceType:      "planet",
			GalaxyID:          existing.GalaxyID,
			ResourceID:        existing.PlanetKey,
			CurrentEmpireID:   existing.EmpireID,
			CurrentEmpireName: ownerName,
			ClaimedByUserID:   existing.ClaimedByUserID,
			CurrentVersion:    existing.Version,
		}
	}
	now := time.Now().UTC()
	if claim.ID == "" {
		claim.ID = uuid.NewString()
	}
	if claim.Version <= 0 {
		claim.Version = 1
	}
	if claim.ClaimedAt.IsZero() {
		claim.ClaimedAt = now
	}
	claim.UpdatedAt = now
	m.planetClaims[key] = claim
	return claim, nil
}

func (m *MemoryStore) UpdatePlanetDesignation(_ context.Context, _ TenantScope, galaxyID, empireID, planetKey, designation string, expectedVersion int) (PlanetClaim, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	key := claimKey(galaxyID, planetKey)
	cur, ok := m.planetClaims[key]
	if !ok {
		return PlanetClaim{}, ErrNotFound
	}
	if empireID != "" && cur.EmpireID != empireID {
		return PlanetClaim{}, ErrForbidden
	}
	if expectedVersion > 0 && cur.Version != expectedVersion {
		return PlanetClaim{}, fmt.Errorf("%w: expected version %d, current version %d", ErrVersionConflict, expectedVersion, cur.Version)
	}
	cur.Designation = designation
	cur.Version++
	cur.UpdatedAt = time.Now().UTC()
	m.planetClaims[key] = cur
	return cur, nil
}

func (m *MemoryStore) UnclaimPlanet(_ context.Context, _ TenantScope, galaxyID, empireID, planetKey string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	key := claimKey(galaxyID, planetKey)
	cur, ok := m.planetClaims[key]
	if !ok {
		return ErrNotFound
	}
	if empireID != "" && cur.EmpireID != empireID {
		return ErrForbidden
	}
	delete(m.planetClaims, key)
	return nil
}

func (m *MemoryStore) ListPlanetClaims(_ context.Context, _ TenantScope, galaxyID string) ([]PlanetClaim, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]PlanetClaim, 0)
	for _, pc := range m.planetClaims {
		if galaxyID == "" || pc.GalaxyID == galaxyID {
			out = append(out, pc)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].PlanetKey < out[j].PlanetKey })
	return out, nil
}

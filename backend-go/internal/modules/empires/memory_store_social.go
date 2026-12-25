package empires

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
)

func (m *MemoryStore) CreateAlliance(_ context.Context, _ TenantScope, alliance Alliance, leader AllianceMember) (Alliance, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	tagKey := claimKey(alliance.GalaxyID, strings.ToUpper(alliance.Tag))
	if _, exists := m.allianceTags[tagKey]; exists {
		return Alliance{}, fmt.Errorf("%w: alliance tag %q already exists in galaxy", ErrConflict, alliance.Tag)
	}
	now := time.Now().UTC()
	if alliance.ID == "" {
		alliance.ID = uuid.NewString()
	}
	alliance.CreatedAt = now
	alliance.UpdatedAt = now
	leader.AllianceID = alliance.ID
	leader.JoinedAt = now
	leader.UpdatedAt = now

	m.alliances[alliance.ID] = alliance
	m.allianceTags[tagKey] = alliance.ID
	m.allianceMembers[alliance.ID] = map[string]AllianceMember{leader.EmpireID: leader}
	return m.hydrateAllianceLocked(alliance), nil
}

func (m *MemoryStore) hydrateAllianceLocked(a Alliance) Alliance {
	cp := a
	membersMap := m.allianceMembers[a.ID]
	cp.Members = make([]AllianceMember, 0, len(membersMap))
	for _, mem := range membersMap {
		cp.Members = append(cp.Members, mem)
	}
	sort.Slice(cp.Members, func(i, j int) bool {
		if RankWeight(cp.Members[i].Rank) != RankWeight(cp.Members[j].Rank) {
			return RankWeight(cp.Members[i].Rank) > RankWeight(cp.Members[j].Rank)
		}
		return cp.Members[i].JoinedAt.Before(cp.Members[j].JoinedAt)
	})
	return cp
}

func (m *MemoryStore) GetAlliance(_ context.Context, _ TenantScope, galaxyID, allianceID string) (Alliance, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	a, ok := m.alliances[allianceID]
	if !ok || (galaxyID != "" && a.GalaxyID != galaxyID) {
		return Alliance{}, false, nil
	}
	return m.hydrateAllianceLocked(a), true, nil
}

func (m *MemoryStore) ListAlliances(_ context.Context, _ TenantScope, galaxyID string) ([]Alliance, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Alliance, 0)
	for _, a := range m.alliances {
		if galaxyID == "" || a.GalaxyID == galaxyID {
			out = append(out, m.hydrateAllianceLocked(a))
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (m *MemoryStore) UpdateAlliance(_ context.Context, _ TenantScope, alliance Alliance) (Alliance, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.alliances[alliance.ID]
	if !ok {
		return Alliance{}, ErrNotFound
	}
	oldTagKey := claimKey(cur.GalaxyID, strings.ToUpper(cur.Tag))
	newTagKey := claimKey(cur.GalaxyID, strings.ToUpper(alliance.Tag))
	if oldTagKey != newTagKey {
		if _, exists := m.allianceTags[newTagKey]; exists {
			return Alliance{}, fmt.Errorf("%w: alliance tag %q already exists in galaxy", ErrConflict, alliance.Tag)
		}
		delete(m.allianceTags, oldTagKey)
		m.allianceTags[newTagKey] = alliance.ID
	}
	alliance.CreatedAt = cur.CreatedAt
	alliance.UpdatedAt = time.Now().UTC()
	m.alliances[alliance.ID] = alliance
	return m.hydrateAllianceLocked(alliance), nil
}

func (m *MemoryStore) DeleteAlliance(_ context.Context, _ TenantScope, galaxyID, allianceID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.alliances[allianceID]
	if !ok || (galaxyID != "" && cur.GalaxyID != galaxyID) {
		return ErrNotFound
	}
	delete(m.allianceTags, claimKey(cur.GalaxyID, strings.ToUpper(cur.Tag)))
	delete(m.alliances, allianceID)
	delete(m.allianceMembers, allianceID)
	return nil
}

func (m *MemoryStore) UpsertAllianceMember(_ context.Context, _ TenantScope, _ string, member AllianceMember) (AllianceMember, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.alliances[member.AllianceID]; !ok {
		return AllianceMember{}, ErrNotFound
	}
	if m.allianceMembers[member.AllianceID] == nil {
		m.allianceMembers[member.AllianceID] = make(map[string]AllianceMember)
	}
	now := time.Now().UTC()
	if cur, exists := m.allianceMembers[member.AllianceID][member.EmpireID]; exists {
		member.JoinedAt = cur.JoinedAt
	} else if member.JoinedAt.IsZero() {
		member.JoinedAt = now
	}
	member.UpdatedAt = now
	m.allianceMembers[member.AllianceID][member.EmpireID] = member
	return member, nil
}

func (m *MemoryStore) DeleteAllianceMember(_ context.Context, _ TenantScope, _, allianceID, empireID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	members, ok := m.allianceMembers[allianceID]
	if !ok {
		return ErrNotFound
	}
	if _, exists := members[empireID]; !exists {
		return ErrNotFound
	}
	delete(members, empireID)
	return nil
}

func (m *MemoryStore) GetEmpireAlliance(_ context.Context, _ TenantScope, galaxyID, empireID string) (Alliance, AllianceMember, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	for aid, members := range m.allianceMembers {
		if mem, ok := members[empireID]; ok {
			a, aOK := m.alliances[aid]
			if aOK && (galaxyID == "" || a.GalaxyID == galaxyID) {
				return m.hydrateAllianceLocked(a), mem, true, nil
			}
		}
	}
	return Alliance{}, AllianceMember{}, false, nil
}

func (m *MemoryStore) UpsertDiplomacy(_ context.Context, _ TenantScope, treaty DiplomacyTreaty) (DiplomacyTreaty, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	key := diploKey(treaty.GalaxyID, treaty.EmpireAID, treaty.EmpireBID)
	if existing, ok := m.diplomacy[key]; ok {
		treaty.ID = existing.ID
	} else if treaty.ID == "" {
		treaty.ID = uuid.NewString()
	}
	treaty.UpdatedAt = time.Now().UTC()
	m.diplomacy[key] = treaty
	return treaty, nil
}

func (m *MemoryStore) GetDiplomacy(_ context.Context, _ TenantScope, galaxyID, empireAID, empireBID string) (DiplomacyTreaty, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	d, ok := m.diplomacy[diploKey(galaxyID, empireAID, empireBID)]
	return d, ok, nil
}

func (m *MemoryStore) ListDiplomacy(_ context.Context, _ TenantScope, galaxyID string) ([]DiplomacyTreaty, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]DiplomacyTreaty, 0)
	for _, d := range m.diplomacy {
		if galaxyID == "" || d.GalaxyID == galaxyID {
			out = append(out, d)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

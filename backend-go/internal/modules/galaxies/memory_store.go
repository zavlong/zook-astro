package galaxies

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore is a thread-safe in-memory Store mirroring PostgreSQL FORCE RLS rules.
type MemoryStore struct {
	mu             sync.RWMutex
	galaxies       map[string]Galaxy
	byInviteCode   map[string]string
	members        map[string]map[string]GalaxyMember       // galaxyID -> userID -> member
	checkpoints    map[string]map[string]CampaignCheckpoint // galaxyID -> cpID -> checkpoint
	sandboxImports map[string]SandboxImportBundle           // galaxyID -> imported sandbox records
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore constructs an empty in-memory galaxies store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		galaxies:       make(map[string]Galaxy),
		byInviteCode:   make(map[string]string),
		members:        make(map[string]map[string]GalaxyMember),
		checkpoints:    make(map[string]map[string]CampaignCheckpoint),
		sandboxImports: make(map[string]SandboxImportBundle),
	}
}

func (m *MemoryStore) CreateGalaxy(_ context.Context, _ contracts.Principal, g Galaxy, owner GalaxyMember) (Galaxy, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if g.ID == "" {
		g.ID = uuid.NewString()
	}
	if _, exists := m.galaxies[g.ID]; exists {
		return Galaxy{}, ErrConflict
	}
	if _, exists := m.byInviteCode[g.InviteCode]; exists {
		return Galaxy{}, ErrConflict
	}

	now := time.Now().UTC()
	if g.CreatedAt.IsZero() {
		g.CreatedAt = now
	}
	g.UpdatedAt = now
	if g.LastPlayedAt.IsZero() {
		g.LastPlayedAt = now
	}
	if g.CampaignStage == "" {
		g.CampaignStage = StageSpace
	}
	if g.TurnConfig.Mode == "" {
		g.TurnConfig = DefaultTurnConfig()
	}
	g.Config = cloneMap(g.Config)
	g.QuantizerMap = cloneMap(g.QuantizerMap)
	g.Ruleset = cloneMap(g.Ruleset)
	g.SnapshotMeta = cloneMap(g.SnapshotMeta)

	m.galaxies[g.ID] = g
	m.byInviteCode[g.InviteCode] = g.ID

	owner = normalizeNewMember(g.ID, owner, g.OwnerUserID, RoleOwner, now)
	m.members[g.ID] = map[string]GalaxyMember{owner.UserID: owner}

	out := cloneGalaxy(g)
	out.MemberCount = 1
	return out, nil
}

func (m *MemoryStore) GetGalaxyByID(_ context.Context, actor contracts.Principal, galaxyID string) (Galaxy, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return Galaxy{}, false, nil
	}
	if !m.canReadLocked(actor, g) {
		return Galaxy{}, false, nil
	}
	out := cloneGalaxy(g)
	out.MemberCount = len(m.members[g.ID])
	return out, true, nil
}

func (m *MemoryStore) ListGalaxies(_ context.Context, actor contracts.Principal, includePublic bool) ([]Galaxy, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Galaxy, 0, len(m.galaxies))
	for _, g := range m.galaxies {
		isDirect := actor.IsPlatformAdmin() ||
			g.OwnerUserID == actor.UserID ||
			(actor.OrgID != "" && g.OrgID == actor.OrgID) ||
			m.isMemberLocked(g.ID, actor.UserID)
		if !isDirect && !(includePublic && g.IsPublic) {
			continue
		}
		item := cloneGalaxy(g)
		item.MemberCount = len(m.members[g.ID])
		out = append(out, item)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

func (m *MemoryStore) UpdateGalaxy(_ context.Context, actor contracts.Principal, updated Galaxy) (Galaxy, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	existing, ok := m.galaxies[updated.ID]
	if !ok {
		return Galaxy{}, ErrNotFound
	}
	if !m.canManageLocked(actor, existing) {
		return Galaxy{}, ErrForbidden
	}

	if updated.InviteCode != "" && updated.InviteCode != existing.InviteCode {
		if _, taken := m.byInviteCode[updated.InviteCode]; taken {
			return Galaxy{}, ErrConflict
		}
		delete(m.byInviteCode, existing.InviteCode)
		m.byInviteCode[updated.InviteCode] = existing.ID
	} else {
		updated.InviteCode = existing.InviteCode
	}

	now := time.Now().UTC()
	updated.OwnerUserID = existing.OwnerUserID
	updated.CreatedAt = existing.CreatedAt
	updated.UpdatedAt = now
	if updated.LastPlayedAt.IsZero() {
		updated.LastPlayedAt = existing.LastPlayedAt
		if updated.LastPlayedAt.IsZero() {
			updated.LastPlayedAt = now
		}
	}
	if updated.CampaignStage == "" {
		updated.CampaignStage = existing.CampaignStage
	}
	if updated.TurnConfig.Mode == "" {
		updated.TurnConfig = existing.TurnConfig
		if updated.TurnConfig.Mode == "" {
			updated.TurnConfig = DefaultTurnConfig()
		}
	}
	updated.Config = cloneMap(updated.Config)
	updated.QuantizerMap = cloneMap(updated.QuantizerMap)
	updated.Ruleset = cloneMap(updated.Ruleset)
	updated.SnapshotMeta = cloneMap(updated.SnapshotMeta)

	m.galaxies[updated.ID] = updated
	out := cloneGalaxy(updated)
	out.MemberCount = len(m.members[updated.ID])
	return out, nil
}

func (m *MemoryStore) DeleteGalaxy(_ context.Context, actor contracts.Principal, galaxyID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return ErrNotFound
	}
	if !actor.IsPlatformAdmin() && g.OwnerUserID != actor.UserID {
		return ErrForbidden
	}
	delete(m.byInviteCode, g.InviteCode)
	delete(m.galaxies, g.ID)
	delete(m.members, g.ID)
	delete(m.checkpoints, g.ID)
	delete(m.sandboxImports, g.ID)
	return nil
}

func (m *MemoryStore) GetMember(_ context.Context, actor contracts.Principal, galaxyID, userID string) (GalaxyMember, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok || !m.canReadLocked(actor, g) {
		return GalaxyMember{}, false, nil
	}
	mem, exists := m.members[g.ID][strings.TrimSpace(userID)]
	if !exists {
		return GalaxyMember{}, false, nil
	}
	return cloneMember(mem), true, nil
}

func (m *MemoryStore) ListMembers(_ context.Context, actor contracts.Principal, galaxyID string) ([]GalaxyMember, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return nil, ErrNotFound
	}
	if !m.canReadLocked(actor, g) {
		return nil, ErrForbidden
	}
	list := make([]GalaxyMember, 0, len(m.members[g.ID]))
	for _, mem := range m.members[g.ID] {
		list = append(list, cloneMember(mem))
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].JoinedAt.Equal(list[j].JoinedAt) {
			return list[i].UserID < list[j].UserID
		}
		return list[i].JoinedAt.Before(list[j].JoinedAt)
	})
	return list, nil
}

func (m *MemoryStore) JoinByInviteCode(_ context.Context, actor contracts.Principal, inviteCode, role, empireID string) (Galaxy, GalaxyMember, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	gID, ok := m.byInviteCode[strings.TrimSpace(inviteCode)]
	if !ok {
		return Galaxy{}, GalaxyMember{}, false, ErrNotFound
	}
	g, ok := m.galaxies[gID]
	if !ok {
		return Galaxy{}, GalaxyMember{}, false, ErrNotFound
	}

	now := time.Now().UTC()
	memMap := m.members[g.ID]
	if memMap == nil {
		memMap = make(map[string]GalaxyMember)
		m.members[g.ID] = memMap
	}

	if existing, already := memMap[actor.UserID]; already {
		existing.LastSeenAt = now
		if strings.TrimSpace(empireID) != "" {
			existing.EmpireID = strings.TrimSpace(empireID)
		}
		memMap[actor.UserID] = existing
		out := cloneGalaxy(g)
		out.MemberCount = len(memMap)
		return out, cloneMember(existing), false, nil
	}

	if len(memMap) >= g.MaxPlayers {
		return Galaxy{}, GalaxyMember{}, false, ErrLobbyFull
	}

	joined := normalizeNewMember(g.ID, GalaxyMember{
		GalaxyID: g.ID,
		UserID:   actor.UserID,
		Role:     role,
		EmpireID: strings.TrimSpace(empireID),
	}, actor.UserID, role, now)
	memMap[actor.UserID] = joined

	out := cloneGalaxy(g)
	out.MemberCount = len(memMap)
	return out, cloneMember(joined), true, nil
}

func (m *MemoryStore) RotateInviteCode(_ context.Context, actor contracts.Principal, galaxyID, newCode string) (Galaxy, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return Galaxy{}, ErrNotFound
	}
	if !m.canManageLocked(actor, g) {
		return Galaxy{}, ErrForbidden
	}
	if _, taken := m.byInviteCode[newCode]; taken {
		return Galaxy{}, ErrConflict
	}

	delete(m.byInviteCode, g.InviteCode)
	g.InviteCode = newCode
	g.UpdatedAt = time.Now().UTC()
	m.galaxies[g.ID] = g
	m.byInviteCode[newCode] = g.ID

	out := cloneGalaxy(g)
	out.MemberCount = len(m.members[g.ID])
	return out, nil
}

func (m *MemoryStore) UpdateSnapshot(_ context.Context, actor contracts.Principal, galaxyID string, config, quantizerMap, snapshotMeta map[string]any) (Galaxy, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return Galaxy{}, ErrNotFound
	}
	if !m.canManageLocked(actor, g) {
		return Galaxy{}, ErrForbidden
	}
	if config != nil {
		g.Config = cloneMap(config)
	}
	if quantizerMap != nil {
		g.QuantizerMap = cloneMap(quantizerMap)
	}
	if snapshotMeta != nil {
		g.SnapshotMeta = cloneMap(snapshotMeta)
	}
	now := time.Now().UTC()
	g.UpdatedAt = now
	g.LastPlayedAt = now
	m.galaxies[g.ID] = g

	out := cloneGalaxy(g)
	out.MemberCount = len(m.members[g.ID])
	return out, nil
}

func (m *MemoryStore) UpdateRuleset(_ context.Context, actor contracts.Principal, galaxyID string, ruleset map[string]any, maxPlayers *int, visibility *string, isPublic *bool) (Galaxy, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	g, ok := m.galaxies[strings.TrimSpace(galaxyID)]
	if !ok {
		return Galaxy{}, ErrNotFound
	}
	if !m.canManageLocked(actor, g) {
		return Galaxy{}, ErrForbidden
	}
	if ruleset != nil {
		g.Ruleset = cloneMap(ruleset)
	}
	if maxPlayers != nil {
		g.MaxPlayers = *maxPlayers
	}
	if visibility != nil {
		g.Visibility = *visibility
	}
	if isPublic != nil {
		g.IsPublic = *isPublic
	}
	g.UpdatedAt = time.Now().UTC()
	m.galaxies[g.ID] = g

	out := cloneGalaxy(g)
	out.MemberCount = len(m.members[g.ID])
	return out, nil
}

func (m *MemoryStore) isMemberLocked(galaxyID, userID string) bool {
	if userID == "" {
		return false
	}
	_, ok := m.members[galaxyID][userID]
	return ok
}

func (m *MemoryStore) canReadLocked(actor contracts.Principal, g Galaxy) bool {
	if actor.IsPlatformAdmin() || g.OwnerUserID == actor.UserID {
		return true
	}
	if actor.OrgID != "" && g.OrgID == actor.OrgID {
		return true
	}
	if m.isMemberLocked(g.ID, actor.UserID) {
		return true
	}
	return g.IsPublic
}

func (m *MemoryStore) canManageLocked(actor contracts.Principal, g Galaxy) bool {
	if actor.IsPlatformAdmin() || g.OwnerUserID == actor.UserID {
		return true
	}
	mem, ok := m.members[g.ID][actor.UserID]
	return ok && (mem.Role == RoleOwner || mem.Role == RoleOfficer)
}

func normalizeNewMember(galaxyID string, mem GalaxyMember, fallbackUserID, fallbackRole string, now time.Time) GalaxyMember {
	mem.GalaxyID = galaxyID
	if mem.UserID == "" {
		mem.UserID = fallbackUserID
	}
	if mem.Role == "" {
		mem.Role = fallbackRole
	}
	if mem.LastScale == "" {
		mem.LastScale = ScaleGalaxy
	}
	mem.LastSurfacePose = cloneMap(mem.LastSurfacePose)
	mem.JoinedAt = now
	mem.LastSeenAt = now
	return mem
}

func cloneGalaxy(g Galaxy) Galaxy {
	g.Config = cloneMap(g.Config)
	g.QuantizerMap = cloneMap(g.QuantizerMap)
	g.Ruleset = cloneMap(g.Ruleset)
	g.SnapshotMeta = cloneMap(g.SnapshotMeta)
	return g
}

func cloneMember(m GalaxyMember) GalaxyMember {
	if m.LastScale == "" {
		m.LastScale = ScaleGalaxy
	}
	m.LastSurfacePose = cloneMap(m.LastSurfacePose)
	return m
}

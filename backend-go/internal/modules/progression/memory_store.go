package progression

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

type displayInfo struct {
	DisplayName string
	AvatarURL   string
}

// MemoryStore is a concurrency-safe in-memory Store for unit tests and offline mode.
type MemoryStore struct {
	mu           sync.RWMutex
	profiles     map[string]ExplorerProfile                // userID -> profile
	achievements map[string]map[string]ExplorerAchievement // userID -> achKey -> ach
	unlocks      map[string]map[string]ExplorerUnlock      // userID -> type:key -> unlock
	codex        map[string]CodexEntry                     // userID|type|key -> entry
	progress     map[string]ExplorationProgress             // galaxyID|userID|scopeType|scopeKey -> progress
	firstDisc    map[string]FirstDiscoveryRecord            // galaxyID|scopeType|scopeKey -> first discovery
	displays     map[string]displayInfo                     // userID -> non-PII display info
}

// NewMemoryStore constructs an in-memory progression Store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		profiles:     make(map[string]ExplorerProfile),
		achievements: make(map[string]map[string]ExplorerAchievement),
		unlocks:      make(map[string]map[string]ExplorerUnlock),
		codex:        make(map[string]CodexEntry),
		progress:     make(map[string]ExplorationProgress),
		firstDisc:    make(map[string]FirstDiscoveryRecord),
		displays:     make(map[string]displayInfo),
	}
}

func (m *MemoryStore) RememberUserDisplay(userID, displayName, avatarURL string) {
	uid := strings.TrimSpace(userID)
	if uid == "" {
		return
	}
	m.mu.Lock()
	cur := m.displays[uid]
	if name := strings.TrimSpace(displayName); name != "" {
		cur.DisplayName = name
	}
	if av := strings.TrimSpace(avatarURL); av != "" {
		cur.AvatarURL = av
	}
	m.displays[uid] = cur
	m.mu.Unlock()
}

func (m *MemoryStore) GetOrInitProfile(_ context.Context, _ TenantScope, userID string) (ExplorerProfile, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if p, ok := m.profiles[userID]; ok {
		return hydrateProfileCurve(p), nil
	}
	now := time.Now().UTC()
	p := hydrateProfileCurve(ExplorerProfile{
		UserID:    userID,
		UpdatedAt: now,
	})
	m.profiles[userID] = p
	return p, nil
}

func (m *MemoryStore) SaveProfile(_ context.Context, _ TenantScope, profile ExplorerProfile) (ExplorerProfile, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	profile.UpdatedAt = time.Now().UTC()
	profile = hydrateProfileCurve(profile)
	m.profiles[profile.UserID] = profile
	return profile, nil
}

func (m *MemoryStore) ListAchievements(_ context.Context, _ TenantScope, userID string) ([]ExplorerAchievement, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	byKey := m.achievements[userID]
	out := make([]ExplorerAchievement, 0, len(byKey))
	for _, a := range byKey {
		cp := a
		cp.Metadata = cloneMap(a.Metadata)
		HydrateAchievementMeta(&cp)
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UnlockedAt.Equal(out[j].UnlockedAt) {
			return out[i].AchievementKey < out[j].AchievementKey
		}
		return out[i].UnlockedAt.After(out[j].UnlockedAt)
	})
	return out, nil
}

func (m *MemoryStore) UnlockAchievement(_ context.Context, _ TenantScope, ach ExplorerAchievement) (ExplorerAchievement, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.achievements[ach.UserID] == nil {
		m.achievements[ach.UserID] = make(map[string]ExplorerAchievement)
	}
	if existing, ok := m.achievements[ach.UserID][ach.AchievementKey]; ok {
		HydrateAchievementMeta(&existing)
		return existing, false, nil
	}
	if ach.ID == "" {
		ach.ID = uuid.NewString()
	}
	if ach.UnlockedAt.IsZero() {
		ach.UnlockedAt = time.Now().UTC()
	}
	ach.Metadata = cloneMap(ach.Metadata)
	HydrateAchievementMeta(&ach)
	m.achievements[ach.UserID][ach.AchievementKey] = ach
	return ach, true, nil
}

func codexCompositeKey(ownerUserID, entryType, entryKey string) string {
	return ownerUserID + "|" + entryType + "|" + entryKey
}

func (m *MemoryStore) GetCodexEntry(_ context.Context, _ TenantScope, ownerUserID, entryType, entryKey string) (CodexEntry, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	e, ok := m.codex[codexCompositeKey(ownerUserID, entryType, entryKey)]
	if !ok {
		return CodexEntry{}, false, nil
	}
	e.Summary = cloneMap(e.Summary)
	return e, true, nil
}

func (m *MemoryStore) UpsertCodexEntry(_ context.Context, _ TenantScope, entry CodexEntry) (CodexEntry, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	k := codexCompositeKey(entry.OwnerUserID, entry.EntryType, entry.EntryKey)
	if cur, exists := m.codex[k]; exists {
		cur.Title = entry.Title
		cur.Subtitle = entry.Subtitle
		cur.Rarity = entry.Rarity
		cur.IsFirstDiscoverer = cur.IsFirstDiscoverer || entry.IsFirstDiscoverer
		if len(entry.Summary) > 0 {
			cur.Summary = cloneMap(entry.Summary)
		}
		cur.IsPublic = entry.IsPublic
		if cur.OriginGalaxyID == "" {
			cur.OriginGalaxyID = entry.OriginGalaxyID
		}
		m.codex[k] = cur
		cur.Summary = cloneMap(cur.Summary)
		return cur, false, nil
	}
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	if entry.DiscoveredAt.IsZero() {
		entry.DiscoveredAt = time.Now().UTC()
	}
	entry.Summary = cloneMap(entry.Summary)
	m.codex[k] = entry
	out := entry
	out.Summary = cloneMap(entry.Summary)
	return out, true, nil
}

func (m *MemoryStore) ListCodexEntries(_ context.Context, scope TenantScope, filter CodexFilter) ([]CodexEntry, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	eType := strings.ToLower(strings.TrimSpace(filter.EntryType))
	rar := strings.ToLower(strings.TrimSpace(filter.Rarity))
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	if listScope == "" {
		listScope = "mine"
	}

	var out []CodexEntry
	for _, e := range m.codex {
		switch listScope {
		case "public":
			if !e.IsPublic {
				continue
			}
		default: // "mine"
			if e.OwnerUserID != scope.UserID {
				continue
			}
		}
		if eType != "" && e.EntryType != eType {
			continue
		}
		if rar != "" && e.Rarity != rar {
			continue
		}
		if q != "" &&
			!strings.Contains(strings.ToLower(e.Title), q) &&
			!strings.Contains(strings.ToLower(e.Subtitle), q) &&
			!strings.Contains(strings.ToLower(e.EntryKey), q) {
			continue
		}
		cp := e
		cp.Summary = cloneMap(e.Summary)
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DiscoveredAt.Equal(out[j].DiscoveredAt) {
			return out[i].EntryKey < out[j].EntryKey
		}
		return out[i].DiscoveredAt.After(out[j].DiscoveredAt)
	})
	return out, nil
}

func firstDiscKey(galaxyID, scopeType, scopeKey string) string {
	return galaxyID + "|" + scopeType + "|" + scopeKey
}

func (m *MemoryStore) ClaimFirstDiscovery(_ context.Context, _ TenantScope, galaxyID, scopeType, scopeKey, userID string) (bool, FirstDiscoveryRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	k := firstDiscKey(galaxyID, scopeType, scopeKey)
	if existing, ok := m.firstDisc[k]; ok {
		return false, existing, nil
	}
	rec := FirstDiscoveryRecord{
		GalaxyID:     galaxyID,
		ScopeType:    scopeType,
		ScopeKey:     scopeKey,
		UserID:       userID,
		DiscoveredAt: time.Now().UTC(),
	}
	m.firstDisc[k] = rec
	return true, rec, nil
}

func (m *MemoryStore) ListFirstDiscoveries(_ context.Context, _ TenantScope, galaxyID string) ([]FirstDiscoveryRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var out []FirstDiscoveryRecord
	for _, fd := range m.firstDisc {
		if fd.GalaxyID != galaxyID {
			continue
		}
		out = append(out, fd)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DiscoveredAt.Equal(out[j].DiscoveredAt) {
			return out[i].ScopeKey < out[j].ScopeKey
		}
		return out[i].DiscoveredAt.Before(out[j].DiscoveredAt)
	})
	return out, nil
}

func progressCompositeKey(galaxyID, userID, scopeType, scopeKey string) string {
	return galaxyID + "|" + userID + "|" + scopeType + "|" + scopeKey
}

func (m *MemoryStore) UpsertExplorationProgress(_ context.Context, _ TenantScope, rec ExplorationProgress) (ExplorationProgress, bool, int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now().UTC()
	k := progressCompositeKey(rec.GalaxyID, rec.UserID, rec.ScopeType, rec.ScopeKey)
	if cur, exists := m.progress[k]; exists {
		prevOrder := SurveyTierOrder(cur.SurveyTier)
		nextTier := MaxSurveyTier(cur.SurveyTier, rec.SurveyTier)
		tierUpgraded := SurveyTierOrder(nextTier) > prevOrder
		mergedFeatures, added := MergeProspectedFeatures(cur.ProspectedFeatures, rec.ProspectedFeatures...)
		cur.SurveyTier = nextTier
		cur.ProspectedFeatures = mergedFeatures
		if rec.EmpireID != "" {
			cur.EmpireID = rec.EmpireID
		}
		if rec.SectorCoord != "" {
			cur.SectorCoord = rec.SectorCoord
		}
		if cur.FirstDiscoveredByUserID == "" && rec.FirstDiscoveredByUserID != "" {
			cur.FirstDiscoveredByUserID = rec.FirstDiscoveredByUserID
			cur.FirstDiscoveredAt = rec.FirstDiscoveredAt
		}
		cur.UpdatedAt = now
		m.progress[k] = cur
		return cloneProgress(cur), tierUpgraded, added, nil
	}

	if rec.ID == "" {
		rec.ID = uuid.NewString()
	}
	features, added := MergeProspectedFeatures(nil, rec.ProspectedFeatures...)
	rec.ProspectedFeatures = features
	rec.UpdatedAt = now
	m.progress[k] = rec
	return cloneProgress(rec), true, added, nil
}

func (m *MemoryStore) ListExplorationProgress(_ context.Context, _ TenantScope, galaxyID string, userIDs []string) ([]ExplorationProgress, error) {
	return m.ListExplorationProgressInternal(context.Background(), galaxyID, userIDs)
}

func (m *MemoryStore) ListExplorationProgressInternal(_ context.Context, galaxyID string, userIDs []string) ([]ExplorationProgress, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	allowed := make(map[string]bool, len(userIDs))
	for _, u := range userIDs {
		if trimmed := strings.TrimSpace(u); trimmed != "" {
			allowed[trimmed] = true
		}
	}
	var out []ExplorationProgress
	for _, p := range m.progress {
		if p.GalaxyID != galaxyID {
			continue
		}
		if len(allowed) > 0 && !allowed[p.UserID] {
			continue
		}
		out = append(out, cloneProgress(p))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].ScopeKey < out[j].ScopeKey
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

func (m *MemoryStore) GetPlanetProspectedFeatures(_ context.Context, galaxyID, planetKey string) ([]contracts.ProspectedFeature, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var merged []contracts.ProspectedFeature
	for _, p := range m.progress {
		if p.GalaxyID == galaxyID && p.ScopeType == ScopePlanet && p.ScopeKey == planetKey {
			merged, _ = MergeProspectedFeatures(merged, p.ProspectedFeatures...)
		}
	}
	if merged == nil {
		return []contracts.ProspectedFeature{}, nil
	}
	return merged, nil
}

func (m *MemoryStore) GetUserDisplayName(_ context.Context, _ TenantScope, userID string) (string, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if info, ok := m.displays[strings.TrimSpace(userID)]; ok && info.DisplayName != "" {
		return info.DisplayName, nil
	}
	return "Explorer", nil
}

func (m *MemoryStore) ListLeaderboard(_ context.Context, _ TenantScope, limit int) ([]LeaderboardEntry, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	entries := make([]LeaderboardEntry, 0, len(m.profiles))
	for _, p := range m.profiles {
		info := m.displays[p.UserID]
		name := info.DisplayName
		if name == "" {
			name = "Explorer"
		}
		entries = append(entries, LeaderboardEntry{
			UserID:           p.UserID,
			DisplayName:      name,
			AvatarURL:        info.AvatarURL,
			ExplorerRank:     p.ExplorerRank,
			RankTitle:        p.RankTitle,
			XPTotal:          p.XPTotal,
			FirstDiscoveries: p.Stats.FirstDiscoveries,
		})
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].XPTotal != entries[j].XPTotal {
			return entries[i].XPTotal > entries[j].XPTotal
		}
		if entries[i].ExplorerRank != entries[j].ExplorerRank {
			return entries[i].ExplorerRank > entries[j].ExplorerRank
		}
		return entries[i].UserID < entries[j].UserID
	})
	if len(entries) > limit {
		entries = entries[:limit]
	}
	return entries, nil
}

func hydrateProfileCurve(p ExplorerProfile) ExplorerProfile {
	rank, title, floorXP, nextXP := RankForXP(p.XPTotal)
	p.ExplorerRank = rank
	p.RankTitle = title
	p.CurrentRankFloorXP = floorXP
	p.NextRankXP = nextXP
	return p
}

func cloneMap(in map[string]any) map[string]any {
	if in == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func cloneProgress(p ExplorationProgress) ExplorationProgress {
	cp := p
	if p.ProspectedFeatures != nil {
		cp.ProspectedFeatures = append([]contracts.ProspectedFeature(nil), p.ProspectedFeatures...)
	} else {
		cp.ProspectedFeatures = []contracts.ProspectedFeature{}
	}
	if p.FirstDiscoveredAt != nil {
		t := *p.FirstDiscoveredAt
		cp.FirstDiscoveredAt = &t
	}
	return cp
}

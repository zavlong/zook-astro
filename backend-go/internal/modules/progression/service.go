package progression

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// FogEnabledLookupFunc resolves whether ruleset_json.fogOfWar is enabled for a galaxy.
type FogEnabledLookupFunc func(ctx context.Context, galaxyID string) bool

// EmpireOwnerLookupFunc returns the empire IDs owned by userID in galaxyID.
type EmpireOwnerLookupFunc func(ctx context.Context, galaxyID, userID string) []string

// EmpireSystemsLookupFunc returns system IDs claimed by an empire in galaxyID.
type EmpireSystemsLookupFunc func(ctx context.Context, galaxyID, empireID string) []string

// Service orchestrates Explorer Profiles, XP/Ranks, Achievements, Global Codex,
// Atomic First-Discoverer scans, Surface Prospecting, and Competitive Fog-of-War.
type Service struct {
	store Store

	mu                sync.RWMutex
	publisher         contracts.EventPublisher
	fogEnabledLookup  FogEnabledLookupFunc
	intelPartners     contracts.IntelPartnerProvider
	empireOwnerLookup EmpireOwnerLookupFunc
	empireSysLookup   EmpireSystemsLookupFunc

	userLocks sync.Map // userID -> *sync.Mutex
}

var (
	_ contracts.FogResolver                = (*Service)(nil)
	_ contracts.CodexSyncer                = (*Service)(nil)
	_ contracts.ProspectedFeaturesProvider = (*Service)(nil)
)

// NewService constructs a progression Service.
func NewService(store Store) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{store: store}
}

// ConfigureDeps injects platform dependencies from core.Deps.
func (s *Service) ConfigureDeps(deps core.Deps) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.publisher = deps.EffectivePublisher()
}

// SetFogEnabledLookup injects a galaxy ruleset reader without circular imports.
func (s *Service) SetFogEnabledLookup(fn FogEnabledLookupFunc) {
	s.mu.Lock()
	s.fogEnabledLookup = fn
	s.mu.Unlock()
}

// SetIntelPartnerProvider attaches the bilateral diplomacy intel partner resolver.
func (s *Service) SetIntelPartnerProvider(p contracts.IntelPartnerProvider) {
	s.mu.Lock()
	s.intelPartners = p
	s.mu.Unlock()
}

// SetEmpireOwnerLookup injects a lookup returning empire IDs owned by userID in galaxyID.
func (s *Service) SetEmpireOwnerLookup(fn EmpireOwnerLookupFunc) {
	s.mu.Lock()
	s.empireOwnerLookup = fn
	s.mu.Unlock()
}

// SetEmpireSystemsLookup injects a lookup returning claimed system IDs for an empire.
func (s *Service) SetEmpireSystemsLookup(fn EmpireSystemsLookupFunc) {
	s.mu.Lock()
	s.empireSysLookup = fn
	s.mu.Unlock()
}

func (s *Service) lockUser(userID string) func() {
	val, _ := s.userLocks.LoadOrStore(userID, &sync.Mutex{})
	mu := val.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

func scopeFromPrincipal(p contracts.Principal) TenantScope {
	return TenantScope{
		UserID:  strings.TrimSpace(p.UserID),
		OrgID:   strings.TrimSpace(p.OrgID),
		IsAdmin: p.IsPlatformAdmin(),
	}
}

func (s *Service) publish(ctx context.Context, eventType, galaxyID, orgID, actorID string, payload any) {
	s.mu.RLock()
	pub := s.publisher
	s.mu.RUnlock()
	if pub == nil {
		return
	}
	pub.Publish(ctx, contracts.Event{
		ID:        uuid.NewString(),
		Type:      eventType,
		GalaxyID:  galaxyID,
		OrgID:     orgID,
		ActorID:   actorID,
		Payload:   payload,
		Timestamp: time.Now().UTC(),
	})
}

// GetProfile returns the caller's ExplorerProfile, unlocked achievements, and unlocks slice.
func (s *Service) GetProfile(ctx context.Context, actor contracts.Principal) (ProfileResponse, error) {
	if !actor.IsAuthenticated() {
		return ProfileResponse{}, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName, "")
	scope := scopeFromPrincipal(actor)
	prof, err := s.store.GetOrInitProfile(ctx, scope, actor.UserID)
	if err != nil {
		return ProfileResponse{}, err
	}
	achs, err := s.store.ListAchievements(ctx, scope, actor.UserID)
	if err != nil {
		return ProfileResponse{}, err
	}
	if achs == nil {
		achs = []ExplorerAchievement{}
	}
	unlocks, err := s.store.ListUnlocks(ctx, scope, actor.UserID)
	if err != nil {
		return ProfileResponse{}, err
	}
	if unlocks == nil {
		unlocks = []ExplorerUnlock{}
	}
	return ProfileResponse{
		Profile:      prof,
		Achievements: achs,
		Unlocks:      unlocks,
	}, nil
}

// ListUnlocks returns the caller's earned biochemical/cell unlocks plus the authoritative catalog.
func (s *Service) ListUnlocks(ctx context.Context, actor contracts.Principal) (UnlocksResponse, error) {
	if !actor.IsAuthenticated() {
		return UnlocksResponse{}, ErrUnauthorized
	}
	unlocks, err := s.store.ListUnlocks(ctx, scopeFromPrincipal(actor), actor.UserID)
	if err != nil {
		return UnlocksResponse{}, err
	}
	if unlocks == nil {
		unlocks = []ExplorerUnlock{}
	}
	return UnlocksResponse{
		Unlocks: unlocks,
		Catalog: UnlockCatalogSnapshot(),
	}, nil
}

// ResolveUserDisplayName returns a safe, non-PII display name for userID (never email).
func (s *Service) ResolveUserDisplayName(ctx context.Context, actor contracts.Principal, userID string) string {
	name, err := s.store.GetUserDisplayName(ctx, scopeFromPrincipal(actor), userID)
	if err != nil || strings.TrimSpace(name) == "" {
		return "Explorer"
	}
	return name
}

// ListCodex returns Global Discovery Codex entries filtered by entryType, rarity, q, and scope.
func (s *Service) ListCodex(ctx context.Context, actor contracts.Principal, filter CodexFilter) ([]CodexEntry, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	if filter.EntryType != "" {
		norm, ok := NormalizeEntryType(filter.EntryType)
		if !ok {
			return nil, fmt.Errorf("%w: invalid entryType %q", ErrBadRequest, filter.EntryType)
		}
		filter.EntryType = norm
	}
	if filter.Rarity != "" {
		norm, ok := NormalizeRarity(filter.Rarity)
		if !ok {
			return nil, fmt.Errorf("%w: invalid rarity %q", ErrBadRequest, filter.Rarity)
		}
		filter.Rarity = norm
	}
	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	if listScope == "" {
		listScope = "mine"
	}
	if listScope != "mine" && listScope != "public" {
		return nil, fmt.Errorf("%w: scope must be 'mine' or 'public'", ErrBadRequest)
	}
	filter.Scope = listScope

	entries, err := s.store.ListCodexEntries(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if entries == nil {
		return []CodexEntry{}, nil
	}
	return entries, nil
}

// GetLeaderboard returns the top explorers using safe non-PII projections (never exposes email).
func (s *Service) GetLeaderboard(ctx context.Context, actor contracts.Principal, limit int) ([]LeaderboardEntry, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	list, err := s.store.ListLeaderboard(ctx, scopeFromPrincipal(actor), limit)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []LeaderboardEntry{}, nil
	}
	return list, nil
}

// SyncCustomAsset implements contracts.CodexSyncer for celldesigner molecules & loadouts.
func (s *Service) SyncCustomAsset(
	ctx context.Context,
	ownerUserID, orgID, entryType, entryKey, title, subtitle, rarity string,
	summary map[string]any,
	isPublic bool,
) error {
	uid := strings.TrimSpace(ownerUserID)
	if uid == "" {
		return nil
	}
	eType, ok := NormalizeEntryType(entryType)
	if !ok {
		return fmt.Errorf("%w: unsupported codex entry type %q", ErrBadRequest, entryType)
	}
	rar, ok := NormalizeRarity(rarity)
	if !ok {
		rar = RarityCommon
	}
	key := strings.TrimSpace(entryKey)
	if key == "" {
		return fmt.Errorf("%w: entryKey is required", ErrBadRequest)
	}
	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		cleanTitle = key
	}

	unlock := s.lockUser(uid)
	defer unlock()

	scope := TenantScope{UserID: uid, OrgID: strings.TrimSpace(orgID)}
	entry, created, err := s.store.UpsertCodexEntry(ctx, scope, CodexEntry{
		OwnerUserID: uid,
		EntryType:   eType,
		EntryKey:    key,
		Title:       cleanTitle,
		Subtitle:    strings.TrimSpace(subtitle),
		Rarity:      rar,
		Summary:     cloneMap(summary),
		IsPublic:    isPublic,
	})
	if err != nil {
		return err
	}

	if created {
		prof, err := s.store.GetOrInitProfile(ctx, scope, uid)
		if err == nil {
			prof.XPTotal += ComputeScanXP(eType, rar, false)
			if eType == EntryCellDesign {
				prof.Stats.CellDesignsCodexed++
			} else if eType == EntryMolecule {
				prof.Stats.MoleculesCodexed++
			}
			if saved, err := s.store.SaveProfile(ctx, scope, prof); err == nil {
				_, _ = s.unlockEligibleAchievements(ctx, scope, uid, "", saved.Stats, rar)
			}
		}
	}

	s.publish(ctx, EventCodexUpdated, "", orgID, uid, entry)
	return nil
}

// GetPlanetProspectedFeatures implements contracts.ProspectedFeaturesProvider.
func (s *Service) GetPlanetProspectedFeatures(ctx context.Context, galaxyID, planetKey string) ([]contracts.ProspectedFeature, error) {
	galID := strings.TrimSpace(galaxyID)
	pKey := strings.TrimSpace(planetKey)
	if galID == "" || pKey == "" {
		return []contracts.ProspectedFeature{}, nil
	}
	return s.store.GetPlanetProspectedFeatures(ctx, galID, pKey)
}

func (s *Service) unlockEligibleAchievements(
	ctx context.Context,
	scope TenantScope,
	userID, galaxyID string,
	stats ExplorerStats,
	rarity string,
) ([]ExplorerAchievement, error) {
	candidates := EvaluateCandidateAchievements(stats, rarity)
	unlocked := make([]ExplorerAchievement, 0)
	for _, key := range candidates {
		ach, isNew, err := s.store.UnlockAchievement(ctx, scope, ExplorerAchievement{
			UserID:         userID,
			AchievementKey: key,
			GalaxyID:       galaxyID,
			Metadata:       map[string]any{"rarity": rarity},
		})
		if err != nil {
			return unlocked, err
		}
		if isNew {
			unlocked = append(unlocked, ach)
			s.publish(ctx, EventAchievementUnlocked, galaxyID, scope.OrgID, userID, ach)
		}
	}
	return unlocked, nil
}

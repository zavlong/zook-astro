package progression

import (
	"context"
	"fmt"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// RecordScan executes a server-authoritative astronomical or planetary surface scan:
//  1. Validates scope/rarity/prospected feature input
//  2. Atomically resolves First-Discoverer via galaxy_first_discoveries
//  3. Awards 2x XP to first discoverer and 1x XP to latecomers
//  4. Upserts codex_entries and galaxy_exploration_progress
//  5. Updates explorer_profiles stats/rank and unlocks achievements
func (s *Service) RecordScan(ctx context.Context, actor contracts.Principal, galaxyID string, in ScanInput) (ScanResult, error) {
	if !actor.IsAuthenticated() {
		return ScanResult{}, ErrUnauthorized
	}
	galID := strings.TrimSpace(galaxyID)
	if galID == "" {
		return ScanResult{}, fmt.Errorf("%w: galaxyId is required", ErrBadRequest)
	}
	scopeType, ok := NormalizeScanScope(in.ScopeType)
	if !ok {
		return ScanResult{}, fmt.Errorf("%w: invalid scopeType %q", ErrBadRequest, in.ScopeType)
	}
	scopeKey := strings.TrimSpace(in.ScopeKey)
	if scopeKey == "" {
		return ScanResult{}, fmt.Errorf("%w: scopeKey is required", ErrBadRequest)
	}
	rarity, ok := NormalizeRarity(in.Rarity)
	if !ok {
		return ScanResult{}, fmt.Errorf("%w: invalid rarity %q", ErrBadRequest, in.Rarity)
	}
	prospected, err := ValidateProspectedFeature(in.ProspectedFeature)
	if err != nil {
		return ScanResult{}, err
	}
	surveyTier, ok := NormalizeSurveyTier(in.SurveyTier, scopeType, prospected != nil)
	if !ok {
		return ScanResult{}, fmt.Errorf("%w: invalid surveyTier %q", ErrBadRequest, in.SurveyTier)
	}

	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName, "")
	scope := scopeFromPrincipal(actor)

	// 1. Atomic First-Discoverer claim (outside per-user lock so cross-user races hit DB/store directly).
	var (
		isFirst  bool
		firstRec FirstDiscoveryRecord
	)
	if scopeType != ScopeBiome {
		isFirst, firstRec, err = s.store.ClaimFirstDiscovery(ctx, scope, galID, scopeType, scopeKey, actor.UserID)
		if err != nil {
			return ScanResult{}, err
		}
	}

	// Serialize per-user profile/codex/progress mutation to avoid lost updates on same-user bursts.
	unlock := s.lockUser(actor.UserID)
	defer unlock()

	// 2. Upsert Global Codex entry (all scan scopes except raw sector).
	var (
		codexPtr     *CodexEntry
		codexCreated bool
	)
	if scopeType != ScopeSector {
		title := strings.TrimSpace(in.Title)
		if title == "" {
			title = scopeKey
		}
		summary := cloneMap(in.Summary)
		if prospected != nil {
			summary["prospectedFeature"] = prospected
		}
		entry, created, err := s.store.UpsertCodexEntry(ctx, scope, CodexEntry{
			OwnerUserID:       actor.UserID,
			EntryType:         scopeType,
			EntryKey:          scopeKey,
			OriginGalaxyID:    galID,
			Title:             title,
			Subtitle:          strings.TrimSpace(in.Subtitle),
			Rarity:            rarity,
			IsFirstDiscoverer: isFirst,
			Summary:           summary,
			IsPublic:          in.IsPublic,
		})
		if err != nil {
			return ScanResult{}, err
		}
		codexPtr = &entry
		codexCreated = created
	}

	// 3. Upsert per-galaxy exploration progress (maps surface scans onto parent planet/system/sector).
	progScopeType, progScopeKey := resolveProgressTarget(scopeType, scopeKey, in)
	var incomingFeatures []contracts.ProspectedFeature
	if prospected != nil {
		incomingFeatures = []contracts.ProspectedFeature{*prospected}
	}
	progRec := ExplorationProgress{
		GalaxyID:           galID,
		UserID:             actor.UserID,
		EmpireID:           strings.TrimSpace(in.EmpireID),
		ScopeType:          progScopeType,
		ScopeKey:           progScopeKey,
		SectorCoord:        strings.TrimSpace(in.SectorCoord),
		SurveyTier:         surveyTier,
		ProspectedFeatures: incomingFeatures,
	}
	if firstRec.UserID != "" && (progScopeType == scopeType && progScopeKey == scopeKey) {
		progRec.FirstDiscoveredByUserID = firstRec.UserID
		t := firstRec.DiscoveredAt
		progRec.FirstDiscoveredAt = &t
	}
	progress, tierUpgraded, featuresAdded, err := s.store.UpsertExplorationProgress(ctx, scope, progRec)
	if err != nil {
		return ScanResult{}, err
	}
	if progress.FirstDiscoveredByUserID != "" {
		if name, err := s.store.GetUserDisplayName(ctx, scope, progress.FirstDiscoveredByUserID); err == nil {
			progress.FirstDiscovererName = name
		}
	}

	// 4. Compute authoritative XP & update ExplorerProfile.
	isNewDiscovery := codexCreated || (scopeType == ScopeSector && tierUpgraded)
	var xpAwarded int64
	if isNewDiscovery {
		xpAwarded = ComputeScanXP(scopeType, rarity, isFirst)
	} else if tierUpgraded {
		xpAwarded = 15
	}
	if featuresAdded > 0 {
		xpAwarded += int64(featuresAdded) * 20
	}

	prof, err := s.store.GetOrInitProfile(ctx, scope, actor.UserID)
	if err != nil {
		return ScanResult{}, err
	}
	prof.XPTotal += xpAwarded
	if isNewDiscovery {
		incrementScanStats(&prof.Stats, scopeType)
	}
	if isFirst {
		prof.Stats.FirstDiscoveries++
	}
	if featuresAdded > 0 {
		prof.Stats.FeaturesProspected += featuresAdded
	}
	prof, err = s.store.SaveProfile(ctx, scope, prof)
	if err != nil {
		return ScanResult{}, err
	}

	// 5. Evaluate and unlock any newly earned achievements and biochemical unlocks.
	newAchievements, err := s.unlockEligibleAchievements(ctx, scope, actor.UserID, galID, prof.Stats, rarity)
	if err != nil {
		return ScanResult{}, err
	}
	sourceCodexID := ""
	if codexPtr != nil {
		sourceCodexID = codexPtr.ID
	}
	newUnlocks, err := s.evaluateAndGrantUnlocks(ctx, scope, actor.UserID, galID, sourceCodexID, scopeType, rarity, in, prospected)
	if err != nil {
		return ScanResult{}, err
	}

	s.publish(ctx, EventScanRecorded, galID, actor.OrgID, actor.UserID, map[string]any{
		"galaxyId":          galID,
		"scopeType":         scopeType,
		"scopeKey":          scopeKey,
		"sectorCoord":       progress.SectorCoord,
		"systemId":          strings.TrimSpace(in.SystemID),
		"empireId":          progress.EmpireID,
		"isFirstDiscoverer": isFirst,
		"xpAwarded":         xpAwarded,
		"newUnlockCount":    len(newUnlocks),
	})

	return ScanResult{
		Scan:              progress,
		IsFirstDiscoverer: isFirst,
		XPAwarded:         xpAwarded,
		Profile:           prof,
		NewAchievements:   newAchievements,
		NewUnlocks:        newUnlocks,
		CodexEntry:        codexPtr,
	}, nil
}

// GetExploration returns the caller's per-galaxy exploration progress (including
// star-chart partner exploration) and strictly redacts First-Discoverer credits
// for any scope the caller has NOT explored or received via share_star_charts.
func (s *Service) GetExploration(ctx context.Context, actor contracts.Principal, galaxyID string) (ExplorationResponse, error) {
	if !actor.IsAuthenticated() {
		return ExplorationResponse{}, ErrUnauthorized
	}
	galID := strings.TrimSpace(galaxyID)
	if galID == "" {
		return ExplorationResponse{}, fmt.Errorf("%w: galaxyId is required", ErrBadRequest)
	}
	scope := scopeFromPrincipal(actor)
	fogEnabled := s.IsFogEnabled(ctx, galID)

	visibleUsers := []string{actor.UserID}
	chartPartners, _ := s.getIntelPartners(ctx, galID, actor.UserID)
	partnerSet := map[string]bool{actor.UserID: true}
	for _, uid := range chartPartners {
		u := strings.TrimSpace(uid)
		if u != "" && !partnerSet[u] {
			partnerSet[u] = true
			visibleUsers = append(visibleUsers, u)
		}
	}

	progress, err := s.store.ListExplorationProgress(ctx, scope, galID, visibleUsers)
	if err != nil {
		return ExplorationResponse{}, err
	}
	if progress == nil {
		progress = []ExplorationProgress{}
	}

	exploredScopes := make(map[string]bool, len(progress))
	exploredSectors := make(map[string]bool)
	for i := range progress {
		exploredScopes[progress[i].ScopeType+":"+progress[i].ScopeKey] = true
		if progress[i].ScopeType == ScopeSector {
			exploredSectors[progress[i].ScopeKey] = true
		}
		if progress[i].FirstDiscoveredByUserID != "" && progress[i].FirstDiscovererName == "" {
			if name, err := s.store.GetUserDisplayName(ctx, scope, progress[i].FirstDiscoveredByUserID); err == nil {
				progress[i].FirstDiscovererName = name
			}
		}
	}

	allFirsts, err := s.store.ListFirstDiscoveries(ctx, scope, galID)
	if err != nil {
		return ExplorationResponse{}, err
	}

	visibleFirsts := make([]FirstDiscoveryRecord, 0, len(allFirsts))
	for _, fd := range allFirsts {
		allowed := partnerSet[fd.UserID] ||
			exploredScopes[fd.ScopeType+":"+fd.ScopeKey] ||
			(fd.ScopeType == ScopeSector && exploredSectors[fd.ScopeKey])
		if !allowed {
			continue
		}
		if fd.DisplayName == "" {
			if name, err := s.store.GetUserDisplayName(ctx, scope, fd.UserID); err == nil {
				fd.DisplayName = name
			}
		}
		visibleFirsts = append(visibleFirsts, fd)
	}

	return ExplorationResponse{
		GalaxyID:         galID,
		FogOfWar:         fogEnabled,
		Progress:         progress,
		FirstDiscoveries: visibleFirsts,
	}, nil
}

func resolveProgressTarget(scopeType, scopeKey string, in ScanInput) (string, string) {
	switch scopeType {
	case ScopeSector, ScopeSystem, ScopePlanet:
		return scopeType, scopeKey
	default:
		if pk := strings.TrimSpace(in.PlanetKey); pk != "" {
			return ScopePlanet, pk
		}
		if sid := strings.TrimSpace(in.SystemID); sid != "" {
			return ScopeSystem, sid
		}
		if sc := strings.TrimSpace(in.SectorCoord); sc != "" {
			return ScopeSector, sc
		}
		return ScopePlanet, scopeKey
	}
}

func incrementScanStats(stats *ExplorerStats, scopeType string) {
	switch scopeType {
	case ScopeSector:
		stats.SectorsExplored++
	case ScopeSystem:
		stats.SystemsScanned++
	case ScopePlanet:
		stats.PlanetsSurveyed++
	case ScopeBiome:
		stats.BiomesLogged++
	case ScopeLandmark:
		stats.LandmarksDiscovered++
	case ScopeFlora, ScopeFungi:
		stats.SpeciesCatalogued++
	}
}

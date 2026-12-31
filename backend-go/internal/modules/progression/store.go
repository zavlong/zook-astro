package progression

import (
	"context"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// TenantScope carries caller identity for FORCE ROW LEVEL SECURITY queries.
type TenantScope struct {
	UserID  string
	OrgID   string
	IsAdmin bool
}

// Store defines the persistence contract for explorer profiles, achievements,
// global codex entries, per-galaxy exploration progress, and atomic first-discoveries.
type Store interface {
	// Profile, Achievements & Unlocks
	GetOrInitProfile(ctx context.Context, scope TenantScope, userID string) (ExplorerProfile, error)
	SaveProfile(ctx context.Context, scope TenantScope, profile ExplorerProfile) (ExplorerProfile, error)
	ListAchievements(ctx context.Context, scope TenantScope, userID string) ([]ExplorerAchievement, error)
	UnlockAchievement(ctx context.Context, scope TenantScope, ach ExplorerAchievement) (ExplorerAchievement, bool, error)
	ListUnlocks(ctx context.Context, scope TenantScope, userID string) ([]ExplorerUnlock, error)
	GrantUnlock(ctx context.Context, scope TenantScope, unlock ExplorerUnlock) (ExplorerUnlock, bool, error)

	// Global Discovery Codex
	GetCodexEntry(ctx context.Context, scope TenantScope, ownerUserID, entryType, entryKey string) (CodexEntry, bool, error)
	UpsertCodexEntry(ctx context.Context, scope TenantScope, entry CodexEntry) (CodexEntry, bool, error)
	ListCodexEntries(ctx context.Context, scope TenantScope, filter CodexFilter) ([]CodexEntry, error)

	// Per-Galaxy Exploration & Atomic First-Discoverer
	ClaimFirstDiscovery(ctx context.Context, scope TenantScope, galaxyID, scopeType, scopeKey, userID string) (isFirst bool, rec FirstDiscoveryRecord, err error)
	ListFirstDiscoveries(ctx context.Context, scope TenantScope, galaxyID string) ([]FirstDiscoveryRecord, error)
	UpsertExplorationProgress(ctx context.Context, scope TenantScope, rec ExplorationProgress) (progress ExplorationProgress, tierUpgraded bool, featuresAdded int, err error)
	ListExplorationProgress(ctx context.Context, scope TenantScope, galaxyID string, userIDs []string) ([]ExplorationProgress, error)

	// Internal cross-module reads (fog resolver & prospecting economy)
	ListExplorationProgressInternal(ctx context.Context, galaxyID string, userIDs []string) ([]ExplorationProgress, error)
	GetPlanetProspectedFeatures(ctx context.Context, galaxyID, planetKey string) ([]contracts.ProspectedFeature, error)

	// Safe non-PII display projections (NEVER returns email)
	GetUserDisplayName(ctx context.Context, scope TenantScope, userID string) (string, error)
	ListLeaderboard(ctx context.Context, scope TenantScope, limit int) ([]LeaderboardEntry, error)
	RememberUserDisplay(userID, displayName, avatarURL string)
}

package contracts

import "context"

// FogVisibility represents the server-authoritative fog-of-war visibility tier
// for a scope (sector, system, planet, or empire) from a caller's perspective.
type FogVisibility string

const (
	FogVisibilityFogged   FogVisibility = "fogged"
	FogVisibilityExplored FogVisibility = "explored"
	FogVisibilityLive     FogVisibility = "live"
)

// FogDecision captures a resolved visibility tier with an optional diagnostic reason.
type FogDecision struct {
	Visibility FogVisibility `json:"visibility"`
	Reason     string        `json:"reason,omitempty"`
}

// FogResolver evaluates competitive fog-of-war visibility across galaxies,
// empires, sectors, star systems, and realtime event delivery without creating
// circular imports between vertical modules.
type FogResolver interface {
	IsFogEnabled(ctx context.Context, galaxyID string) bool
	ResolveVisibility(ctx context.Context, galaxyID, userID, empireID, scopeType, scopeKey, sectorCoord string) FogVisibility
	VisibleSystemIDs(ctx context.Context, galaxyID, userID string) map[string]bool
	ShouldDeliverEvent(ctx context.Context, galaxyID, userID, targetEmpireID, systemID, sectorCoord string) bool
}

// CodexSyncer synchronizes custom user creations (such as Cell Designer
// loadouts and molecules) into the account-wide Global Discovery Codex.
type CodexSyncer interface {
	SyncCustomAsset(
		ctx context.Context,
		ownerUserID string,
		orgID string,
		entryType string,
		entryKey string,
		title string,
		subtitle string,
		rarity string,
		summary map[string]any,
		isPublic bool,
	) error
}

// ProspectedFeature represents a surface geological or ecological feature
// discovered via planetary prospecting that boosts colony economy efficiency.
type ProspectedFeature struct {
	FeatureType string  `json:"featureType"`
	Lat         float64 `json:"lat"`
	Lon         float64 `json:"lon"`
	BonusTarget string  `json:"bonusTarget"`
	BonusPct    float64 `json:"bonusPct"`
}

// ProspectedFeaturesProvider exposes surveyed planetary prospecting features
// to downstream economy/colony calculators without coupling modules directly.
type ProspectedFeaturesProvider interface {
	GetPlanetProspectedFeatures(ctx context.Context, galaxyID, planetKey string) ([]ProspectedFeature, error)
}

// IntelPartnerProvider resolves active bilateral diplomacy intel treaties
// (`share_star_charts` and `share_sensors` / `federation`) for fog-of-war checks.
type IntelPartnerProvider interface {
	ListIntelPartners(ctx context.Context, galaxyID, userID string) (chartPartnerUserIDs []string, sensorPartnerEmpireIDs []string, err error)
}

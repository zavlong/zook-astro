package progression

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain event topics emitted by the progression module.
const (
	EventScanRecorded        = "progression.scan_recorded"
	EventAchievementUnlocked = "progression.achievement_unlocked"
	EventCodexUpdated        = "progression.codex_updated"
)

// Exploration & discovery scope types.
const (
	ScopeSector   = "sector"
	ScopeSystem   = "system"
	ScopePlanet   = "planet"
	ScopeBiome    = "biome"
	ScopeLandmark = "landmark"
	ScopeFlora    = "flora"
	ScopeFungi    = "fungi"
)

// Global Discovery Codex entry types matching SQL CHECK constraints.
const (
	EntrySystem     = "system"
	EntryPlanet     = "planet"
	EntryBiome      = "biome"
	EntryLandmark   = "landmark"
	EntryFlora      = "flora"
	EntryFungi      = "fungi"
	EntryCellDesign = "cell_design"
	EntryMolecule   = "molecule"
)

// Monotonic survey tiers matching SQL CHECK constraints.
const (
	TierVisited    = "visited"
	TierScanned    = "scanned"
	TierSurveyed   = "surveyed"
	TierProspected = "prospected"
)

// Rarity tiers matching SQL CHECK constraints.
const (
	RarityCommon    = "common"
	RarityUncommon  = "uncommon"
	RarityRare      = "rare"
	RarityExotic    = "exotic"
	RarityLegendary = "legendary"
)

// Sentinel errors mapped to HTTP status codes in routes.go.
var (
	ErrUnauthorized = errors.New("progression: authentication required")
	ErrForbidden    = errors.New("progression: forbidden")
	ErrNotFound     = errors.New("progression: not found")
	ErrBadRequest   = errors.New("progression: invalid request")
)

// ExplorerStats tracks account-wide discovery counters persisted in explorer_profiles.stats_json.
type ExplorerStats struct {
	SectorsExplored     int `json:"sectorsExplored"`
	SystemsScanned      int `json:"systemsScanned"`
	PlanetsSurveyed     int `json:"planetsSurveyed"`
	BiomesLogged        int `json:"biomesLogged"`
	LandmarksDiscovered int `json:"landmarksDiscovered"`
	SpeciesCatalogued   int `json:"speciesCatalogued"`
	FeaturesProspected  int `json:"featuresProspected"`
	CellDesignsCodexed  int `json:"cellDesignsCodexed"`
	MoleculesCodexed    int `json:"moleculesCodexed"`
	FirstDiscoveries    int `json:"firstDiscoveries"`
}

// ExplorerProfile represents the account-wide explorer progression state.
type ExplorerProfile struct {
	UserID             string        `json:"userId"`
	XPTotal            int64         `json:"xpTotal"`
	ExplorerRank       int           `json:"explorerRank"`
	RankTitle          string        `json:"rankTitle"`
	NextRankXP         int64         `json:"nextRankXp"`
	CurrentRankFloorXP int64         `json:"currentRankFloorXp"`
	Stats              ExplorerStats `json:"stats"`
	UpdatedAt          time.Time     `json:"updatedAt"`
}

// ExplorerAchievement represents an unlocked account-wide badge.
type ExplorerAchievement struct {
	ID             string         `json:"id"`
	UserID         string         `json:"userId"`
	AchievementKey string         `json:"achievementKey"`
	Title          string         `json:"title,omitempty"`
	Description    string         `json:"description,omitempty"`
	GalaxyID       string         `json:"galaxyId,omitempty"`
	Metadata       map[string]any `json:"metadata,omitempty"`
	UnlockedAt     time.Time      `json:"unlockedAt"`
}

// ProfileResponse is returned by GET /api/progression/profile.
type ProfileResponse struct {
	Profile      ExplorerProfile       `json:"profile"`
	Achievements []ExplorerAchievement `json:"achievements"`
	Unlocks      []ExplorerUnlock      `json:"unlocks"`
}

// CodexEntry represents a discovered body, species, landmark, or custom cell design.
type CodexEntry struct {
	ID                string         `json:"id"`
	OwnerUserID       string         `json:"ownerUserId"`
	EntryType         string         `json:"entryType"`
	EntryKey          string         `json:"entryKey"`
	OriginGalaxyID    string         `json:"originGalaxyId,omitempty"`
	Title             string         `json:"title"`
	Subtitle          string         `json:"subtitle,omitempty"`
	Rarity            string         `json:"rarity"`
	IsFirstDiscoverer bool           `json:"isFirstDiscoverer"`
	Summary           map[string]any `json:"summary"`
	IsPublic          bool           `json:"isPublic"`
	DiscoveredAt      time.Time      `json:"discoveredAt"`
}

// CodexFilter filters GET /api/progression/codex queries.
type CodexFilter struct {
	EntryType string
	Rarity    string
	Query     string
	Scope     string // "mine" | "public"
}

// ExplorationProgress tracks a user's fog-of-war survey tier and surface prospecting on a scope.
type ExplorationProgress struct {
	ID                      string                        `json:"id"`
	GalaxyID                string                        `json:"galaxyId"`
	UserID                  string                        `json:"userId"`
	EmpireID                string                        `json:"empireId,omitempty"`
	ScopeType               string                        `json:"scopeType"`
	ScopeKey                string                        `json:"scopeKey"`
	SectorCoord             string                        `json:"sectorCoord,omitempty"`
	SurveyTier              string                        `json:"surveyTier"`
	ProspectedFeatures      []contracts.ProspectedFeature `json:"prospectedFeatures"`
	FirstDiscoveredByUserID string                        `json:"firstDiscoveredByUserId,omitempty"`
	FirstDiscovererName     string                        `json:"firstDiscovererName,omitempty"`
	FirstDiscoveredAt       *time.Time                    `json:"firstDiscoveredAt,omitempty"`
	UpdatedAt               time.Time                     `json:"updatedAt"`
}

// FirstDiscoveryRecord represents permanent First-Discoverer credit in a galaxy.
type FirstDiscoveryRecord struct {
	GalaxyID     string    `json:"galaxyId"`
	ScopeType    string    `json:"scopeType"`
	ScopeKey     string    `json:"scopeKey"`
	UserID       string    `json:"userId"`
	DisplayName  string    `json:"displayName,omitempty"`
	DiscoveredAt time.Time `json:"discoveredAt"`
}

// LeaderboardEntry is the safe, non-PII public leaderboard projection (NEVER contains email).
type LeaderboardEntry struct {
	UserID           string `json:"userId"`
	DisplayName      string `json:"displayName"`
	AvatarURL        string `json:"avatarUrl,omitempty"`
	ExplorerRank     int    `json:"explorerRank"`
	RankTitle        string `json:"rankTitle"`
	XPTotal          int64  `json:"xpTotal"`
	FirstDiscoveries int    `json:"firstDiscoveries"`
}

// ScanInput carries the payload for POST /api/galaxies/{id}/scan.
type ScanInput struct {
	ScopeType         string                       `json:"scopeType"`
	ScopeKey          string                       `json:"scopeKey"`
	SectorCoord       string                       `json:"sectorCoord,omitempty"`
	SystemID          string                       `json:"systemId,omitempty"`
	PlanetKey         string                       `json:"planetKey,omitempty"`
	EmpireID          string                       `json:"empireId,omitempty"`
	SurveyTier        string                       `json:"surveyTier,omitempty"`
	Title             string                       `json:"title,omitempty"`
	Subtitle          string                       `json:"subtitle,omitempty"`
	Rarity            string                       `json:"rarity,omitempty"`
	Summary           map[string]any               `json:"summary,omitempty"`
	ProspectedFeature *contracts.ProspectedFeature `json:"prospectedFeature,omitempty"`
	IsPublic          bool                         `json:"isPublic,omitempty"`
}

// ScanResult is returned by POST /api/galaxies/{id}/scan.
type ScanResult struct {
	Scan              ExplorationProgress   `json:"scan"`
	IsFirstDiscoverer bool                  `json:"isFirstDiscoverer"`
	XPAwarded         int64                 `json:"xpAwarded"`
	Profile           ExplorerProfile       `json:"profile"`
	NewAchievements   []ExplorerAchievement `json:"newAchievements"`
	NewUnlocks        []ExplorerUnlock      `json:"newUnlocks"`
	CodexEntry        *CodexEntry           `json:"codexEntry,omitempty"`
}

// ExplorationResponse is returned by GET /api/galaxies/{id}/exploration.
type ExplorationResponse struct {
	GalaxyID         string                 `json:"galaxyId"`
	FogOfWar         bool                   `json:"fogOfWar"`
	Progress         []ExplorationProgress  `json:"progress"`
	FirstDiscoveries []FirstDiscoveryRecord `json:"firstDiscoveries"`
}

// NormalizeScanScope validates a scan scopeType.
func NormalizeScanScope(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case ScopeSector:
		return ScopeSector, true
	case ScopeSystem:
		return ScopeSystem, true
	case ScopePlanet:
		return ScopePlanet, true
	case ScopeBiome:
		return ScopeBiome, true
	case ScopeLandmark:
		return ScopeLandmark, true
	case ScopeFlora:
		return ScopeFlora, true
	case ScopeFungi:
		return ScopeFungi, true
	default:
		return "", false
	}
}

// NormalizeEntryType validates a codex entryType.
func NormalizeEntryType(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case EntrySystem, EntryPlanet, EntryBiome, EntryLandmark, EntryFlora, EntryFungi, EntryCellDesign, EntryMolecule:
		return strings.ToLower(strings.TrimSpace(raw)), true
	default:
		return "", false
	}
}

// NormalizeRarity validates and defaults rarity to "common".
func NormalizeRarity(raw string) (string, bool) {
	r := strings.ToLower(strings.TrimSpace(raw))
	if r == "" {
		return RarityCommon, true
	}
	switch r {
	case RarityCommon, RarityUncommon, RarityRare, RarityExotic, RarityLegendary:
		return r, true
	default:
		return "", false
	}
}

// SurveyTierOrder ranks survey tiers monotonically (visited < scanned < surveyed < prospected).
func SurveyTierOrder(tier string) int {
	switch strings.ToLower(strings.TrimSpace(tier)) {
	case TierVisited:
		return 1
	case TierScanned:
		return 2
	case TierSurveyed:
		return 3
	case TierProspected:
		return 4
	default:
		return 0
	}
}

// NormalizeSurveyTier validates surveyTier or defaults based on scopeType and prospecting.
func NormalizeSurveyTier(raw, scopeType string, hasProspect bool) (string, bool) {
	if hasProspect {
		return TierProspected, true
	}
	t := strings.ToLower(strings.TrimSpace(raw))
	if t == "" {
		switch scopeType {
		case ScopeSector:
			return TierVisited, true
		case ScopeSystem:
			return TierScanned, true
		default:
			return TierSurveyed, true
		}
	}
	if SurveyTierOrder(t) == 0 {
		return "", false
	}
	return t, true
}

// MaxSurveyTier returns the higher of two monotonic survey tiers.
func MaxSurveyTier(a, b string) string {
	if SurveyTierOrder(b) > SurveyTierOrder(a) {
		return b
	}
	if SurveyTierOrder(a) > 0 {
		return a
	}
	return TierVisited
}

// ValidateProspectedFeature ensures bounds and canonical lowercase values.
func ValidateProspectedFeature(f *contracts.ProspectedFeature) (*contracts.ProspectedFeature, error) {
	if f == nil {
		return nil, nil
	}
	ft := strings.ToLower(strings.TrimSpace(f.FeatureType))
	if ft == "" {
		return nil, fmt.Errorf("%w: prospectedFeature.featureType is required", ErrBadRequest)
	}
	bt := strings.ToLower(strings.TrimSpace(f.BonusTarget))
	if bt == "" {
		bt = defaultBonusTargetForFeature(ft)
	}
	if math.IsNaN(f.Lat) || math.IsInf(f.Lat, 0) || f.Lat < -90 || f.Lat > 90 {
		return nil, fmt.Errorf("%w: prospectedFeature.lat must be in [-90, 90]", ErrBadRequest)
	}
	if math.IsNaN(f.Lon) || math.IsInf(f.Lon, 0) || f.Lon < -180 || f.Lon > 180 {
		return nil, fmt.Errorf("%w: prospectedFeature.lon must be in [-180, 180]", ErrBadRequest)
	}
	pct := f.BonusPct
	if math.IsNaN(pct) || math.IsInf(pct, 0) || pct < 0 || pct > 100 {
		return nil, fmt.Errorf("%w: prospectedFeature.bonusPct must be in [0, 100]", ErrBadRequest)
	}
	if pct == 0 {
		pct = 10
	}
	return &contracts.ProspectedFeature{
		FeatureType: ft,
		Lat:         math.Round(f.Lat*1000) / 1000,
		Lon:         math.Round(f.Lon*1000) / 1000,
		BonusTarget: bt,
		BonusPct:    math.Round(pct*100) / 100,
	}, nil
}

func defaultBonusTargetForFeature(featureType string) string {
	switch featureType {
	case "volcano", "geothermal", "hydrothermal":
		return "energy"
	case "crater", "ring", "ore_vein":
		return "mining"
	case "reef", "biosphere", "canyon":
		return "tourism"
	case "ice_cliff", "glacier", "anomaly":
		return "research"
	default:
		return "research"
	}
}

// MergeProspectedFeatures appends incoming features while deduplicating by
// (featureType, rounded lat/lon, bonusTarget). Returns merged slice and added count.
func MergeProspectedFeatures(existing []contracts.ProspectedFeature, incoming ...contracts.ProspectedFeature) ([]contracts.ProspectedFeature, int) {
	out := make([]contracts.ProspectedFeature, 0, len(existing)+len(incoming))
	seen := make(map[string]bool, len(existing)+len(incoming))
	keyOf := func(f contracts.ProspectedFeature) string {
		return fmt.Sprintf("%s|%.2f|%.2f|%s", strings.ToLower(f.FeatureType), f.Lat, f.Lon, strings.ToLower(f.BonusTarget))
	}
	for _, f := range existing {
		k := keyOf(f)
		if !seen[k] {
			seen[k] = true
			out = append(out, f)
		}
	}
	added := 0
	for _, f := range incoming {
		k := keyOf(f)
		if !seen[k] {
			seen[k] = true
			out = append(out, f)
			added++
		}
	}
	return out, added
}

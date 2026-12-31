package progression

import "math"

// RankTier defines an Explorer rank threshold and canonical title.
type RankTier struct {
	Rank    int
	Title   string
	FloorXP int64
}

// RankCurve defines the authoritative Zook Astro explorer rank progression curve.
var RankCurve = []RankTier{
	{Rank: 1, Title: "Cadet", FloorXP: 0},
	{Rank: 2, Title: "Scout", FloorXP: 150},
	{Rank: 3, Title: "Surveyor", FloorXP: 450},
	{Rank: 4, Title: "Pathfinder", FloorXP: 1000},
	{Rank: 5, Title: "Astrogator", FloorXP: 2000},
	{Rank: 6, Title: "Xenobiologist", FloorXP: 3800},
	{Rank: 7, Title: "Galactic Cartographer", FloorXP: 6500},
	{Rank: 8, Title: "Grand Explorer", FloorXP: 10500},
}

const grandExplorerStepXP int64 = 5000

// RankForXP computes (rank, title, currentRankFloorXP, nextRankXP) from total XP.
func RankForXP(xpTotal int64) (rank int, title string, floorXP int64, nextXP int64) {
	if xpTotal < 0 {
		xpTotal = 0
	}
	last := RankCurve[len(RankCurve)-1]
	if xpTotal >= last.FloorXP {
		extraLevels := int((xpTotal - last.FloorXP) / grandExplorerStepXP)
		rank = last.Rank + extraLevels
		floorXP = last.FloorXP + int64(extraLevels)*grandExplorerStepXP
		nextXP = floorXP + grandExplorerStepXP
		return rank, last.Title, floorXP, nextXP
	}
	for i := len(RankCurve) - 1; i >= 0; i-- {
		if xpTotal >= RankCurve[i].FloorXP {
			tier := RankCurve[i]
			next := RankCurve[i+1].FloorXP
			return tier.Rank, tier.Title, tier.FloorXP, next
		}
	}
	return RankCurve[0].Rank, RankCurve[0].Title, 0, RankCurve[1].FloorXP
}

// BaseXPForScope returns base discovery XP before rarity and first-discoverer multipliers.
func BaseXPForScope(scopeType string) int64 {
	switch scopeType {
	case ScopeSector:
		return 25
	case ScopeSystem:
		return 40
	case ScopePlanet:
		return 60
	case ScopeBiome:
		return 35
	case ScopeLandmark:
		return 75
	case ScopeFlora, ScopeFungi:
		return 80
	case EntryCellDesign:
		return 50
	case EntryMolecule:
		return 30
	default:
		return 25
	}
}

// RarityMultiplier scales discovery XP by rarity tier.
func RarityMultiplier(rarity string) float64 {
	switch rarity {
	case RarityUncommon:
		return 1.25
	case RarityRare:
		return 1.5
	case RarityExotic:
		return 2.0
	case RarityLegendary:
		return 3.0
	default:
		return 1.0
	}
}

// ComputeScanXP calculates exact XP for a new discovery scan (2x for First Discoverer, 1x for latecomers).
func ComputeScanXP(scopeType, rarity string, isFirstDiscoverer bool) int64 {
	base := float64(BaseXPForScope(scopeType)) * RarityMultiplier(rarity)
	xp := int64(math.Round(base))
	if xp < 10 {
		xp = 10
	}
	if isFirstDiscoverer {
		return xp * 2
	}
	return xp
}

// AchievementSpec defines an unlockable account-wide badge.
type AchievementSpec struct {
	Key         string
	Title       string
	Description string
}

// AchievementCatalog maps canonical achievement keys to display metadata.
var AchievementCatalog = map[string]AchievementSpec{
	"first_scan": {
		Key:         "first_scan",
		Title:       "First Telemetry",
		Description: "Complete your first astronomical or surface scan.",
	},
	"first_discoverer": {
		Key:         "first_discoverer",
		Title:       "Trailblazer",
		Description: "Be the first explorer to chart an undiscovered body or species in a galaxy.",
	},
	"pioneer_5": {
		Key:         "pioneer_5",
		Title:       "Frontier Pioneer",
		Description: "Claim five First-Discoverer credits across the universe.",
	},
	"xenobotanist": {
		Key:         "xenobotanist",
		Title:       "Xenobotanist",
		Description: "Catalogue an alien flora or fungi specimen into the Global Codex.",
	},
	"geologist": {
		Key:         "geologist",
		Title:       "Planetary Geologist",
		Description: "Prospect a surface geological feature to boost colony output.",
	},
	"biochemist": {
		Key:         "biochemist",
		Title:       "Astro-Biochemist",
		Description: "Synthesize and codex a custom molecule or cell design in Cell Designer.",
	},
	"cartographer_10": {
		Key:         "cartographer_10",
		Title:       "Star Cartographer",
		Description: "Survey 10 star systems and planets.",
	},
	"cartographer_25": {
		Key:         "cartographer_25",
		Title:       "Master Cartographer",
		Description: "Survey 25 star systems and planets.",
	},
	"exotic_hunter": {
		Key:         "exotic_hunter",
		Title:       "Exotic Hunter",
		Description: "Discover an exotic or legendary phenomenon.",
	},
}

// EvaluateCandidateAchievements returns achievement keys satisfied by current stats and event context.
func EvaluateCandidateAchievements(stats ExplorerStats, rarity string) []string {
	var keys []string
	totalScans := stats.SectorsExplored + stats.SystemsScanned + stats.PlanetsSurveyed +
		stats.BiomesLogged + stats.LandmarksDiscovered + stats.SpeciesCatalogued + stats.FeaturesProspected
	if totalScans >= 1 {
		keys = append(keys, "first_scan")
	}
	if stats.FirstDiscoveries >= 1 {
		keys = append(keys, "first_discoverer")
	}
	if stats.FirstDiscoveries >= 5 {
		keys = append(keys, "pioneer_5")
	}
	if stats.SpeciesCatalogued >= 1 {
		keys = append(keys, "xenobotanist")
	}
	if stats.FeaturesProspected >= 1 {
		keys = append(keys, "geologist")
	}
	if stats.CellDesignsCodexed >= 1 || stats.MoleculesCodexed >= 1 {
		keys = append(keys, "biochemist")
	}
	if stats.SystemsScanned+stats.PlanetsSurveyed >= 10 {
		keys = append(keys, "cartographer_10")
	}
	if stats.SystemsScanned+stats.PlanetsSurveyed >= 25 {
		keys = append(keys, "cartographer_25")
	}
	if rarity == RarityExotic || rarity == RarityLegendary {
		keys = append(keys, "exotic_hunter")
	}
	return keys
}

// HydrateAchievementMeta attaches canonical title & description from AchievementCatalog.
func HydrateAchievementMeta(a *ExplorerAchievement) {
	if a == nil {
		return
	}
	if spec, ok := AchievementCatalog[a.AchievementKey]; ok {
		a.Title = spec.Title
		a.Description = spec.Description
	}
}

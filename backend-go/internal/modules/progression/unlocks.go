package progression

import (
	"context"
	"strings"
	"time"
	"unicode"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain event topic emitted when an explorer earns a biochemistry/cell unlock.
const EventUnlockGranted = "progression.unlock_granted"

// Canonical unlock_type values matching SQL CHECK constraint on explorer_unlocks.
const (
	UnlockTypeSolvent      = "solvent"
	UnlockTypeOrganelle    = "organelle"
	UnlockTypeBiochemTrait = "biochem_trait"
	UnlockTypePigment      = "pigment"
	UnlockTypeFrame        = "frame"
)

// ExplorerUnlock represents an account-wide unlocked biochemical trait, solvent,
// organelle, pigment, or frame earned via astronomical & xenobiology discovery.
type ExplorerUnlock struct {
	ID                 string    `json:"id"`
	UserID             string    `json:"userId"`
	UnlockType         string    `json:"unlockType"`
	UnlockKey          string    `json:"unlockKey"`
	Title              string    `json:"title,omitempty"`
	Description        string    `json:"description,omitempty"`
	RequirementHint    string    `json:"requirementHint,omitempty"`
	SourceCodexEntryID string    `json:"sourceCodexEntryId,omitempty"`
	UnlockedAt         time.Time `json:"unlockedAt"`
}

// UnlockRuleDef defines an authoritative catalog unlock rule and player-facing copy.
type UnlockRuleDef struct {
	UnlockType      string `json:"unlockType"`
	UnlockKey       string `json:"unlockKey"`
	Title           string `json:"title"`
	Description     string `json:"description"`
	RequirementHint string `json:"requirementHint"`
}

// UnlocksResponse is returned by GET /api/progression/unlocks.
type UnlocksResponse struct {
	Unlocks []ExplorerUnlock `json:"unlocks"`
	Catalog []UnlockRuleDef  `json:"catalog"`
}

// UnlockCatalog is the authoritative ordered catalog of Xenobiology <-> Cell Designer unlocks.
var UnlockCatalog = []UnlockRuleDef{
	{
		UnlockType:      UnlockTypeSolvent,
		UnlockKey:       "ammonia",
		Title:           "Liquid Ammonia Solvent",
		Description:     "Unlocks liquid ammonia (NH3) cellular biochemistry for sub-zero cryo-worlds.",
		RequirementHint: "Scan a planet with a liquid ammonia solvent or NH3 ocean.",
	},
	{
		UnlockType:      UnlockTypeSolvent,
		UnlockKey:       "methane",
		Title:           "Liquid Methane Solvent",
		Description:     "Unlocks cryogenic methane & hydrocarbon solvent cellular membranes.",
		RequirementHint: "Scan a world with liquid methane (CH4), ethane, or hydrocarbon seas.",
	},
	{
		UnlockType:      UnlockTypeBiochemTrait,
		UnlockKey:       "piezophile_membrane",
		Title:           "Piezophile Membrane",
		Description:     "Reinforced barophilic lipid bilayers resilient to crushing deep-sea and super-Earth pressures.",
		RequirementHint: "Scan a high-pressure world (>= 5 atm) or prospect a hydrothermal vent.",
	},
	{
		UnlockType:      UnlockTypeBiochemTrait,
		UnlockKey:       "radiotrophic_melanin",
		Title:           "Radiotrophic Melanin",
		Description:     "Radiation-absorbing melanin shields that convert ionizing stellar flares into metabolic energy.",
		RequirementHint: "Scan a high-radiation world, flare star, or extreme UV environment.",
	},
	{
		UnlockType:      UnlockTypeOrganelle,
		UnlockKey:       "bioluminescent_vesicle",
		Title:           "Bioluminescent Vesicle",
		Description:     "Luciferin-luciferase light-emitting organelles for twilight signaling and deep-ocean sensing.",
		RequirementHint: "Scan a rare, exotic, or legendary xenofungi specimen.",
	},
	{
		UnlockType:      UnlockTypePigment,
		UnlockKey:       "infrared_chlorophyll",
		Title:           "Infrared Chlorophyll",
		Description:     "Red-shifted photosynthetic pigments tuned to harvest dim M-dwarf infrared photons.",
		RequirementHint: "Scan an exotic xenoflora specimen or prospect a biological reef.",
	},
	{
		UnlockType:      UnlockTypeBiochemTrait,
		UnlockKey:       "antifreeze_glycoprotein",
		Title:           "Antifreeze Glycoprotein",
		Description:     "Cryoprotectant glycoproteins preventing lethal ice-crystal nucleation inside cells.",
		RequirementHint: "Scan a cryogenic world (<= 240 K) or prospect an ice cliff or glacier.",
	},
}

var unlockCatalogByComposite = func() map[string]UnlockRuleDef {
	m := make(map[string]UnlockRuleDef, len(UnlockCatalog))
	for _, rule := range UnlockCatalog {
		m[rule.UnlockType+":"+rule.UnlockKey] = rule
	}
	return m
}()

// UnlockCatalogSnapshot returns a copy of the authoritative unlock rule catalog.
func UnlockCatalogSnapshot() []UnlockRuleDef {
	out := make([]UnlockRuleDef, len(UnlockCatalog))
	copy(out, UnlockCatalog)
	return out
}

// HydrateUnlockMeta populates display title, description, and hint from UnlockCatalog.
func HydrateUnlockMeta(u *ExplorerUnlock) {
	if u == nil {
		return
	}
	if def, ok := unlockCatalogByComposite[u.UnlockType+":"+u.UnlockKey]; ok {
		u.Title = def.Title
		u.Description = def.Description
		u.RequirementHint = def.RequirementHint
	}
}

// EvaluateUnlockRules evaluates a validated scan event against the authoritative unlock catalog
// and returns all satisfied UnlockRuleDefs (deduplicated in catalog order).
func EvaluateUnlockRules(scopeType, rarity string, in ScanInput, prospected *contracts.ProspectedFeature) []UnlockRuleDef {
	text := strings.ToLower(strings.TrimSpace(in.Title + " " + in.Subtitle))
	solvent := strings.ToLower(extractSummaryString(in.Summary, "solvent", "solventKey"))
	biome := strings.ToLower(extractSummaryString(in.Summary, "biome", "planetClass", "hazard", "starClass", "spectralClass"))
	featureType := ""
	if prospected != nil {
		featureType = strings.ToLower(strings.TrimSpace(prospected.FeatureType))
	}

	pressure, hasPressure := extractSummaryFloat(in.Summary, "pressureAtm", "pressureBar", "pressure")
	radiation, hasRadiation := extractSummaryFloat(in.Summary, "radiationFlux", "radiation", "uvFlux", "uvIndex")
	tempK, hasTempK := extractSummaryFloat(in.Summary, "surfaceTempK", "tempK", "temperatureK")
	flareFlag := extractSummaryBool(in.Summary, "flareStar", "highRadiation")

	combinedText := strings.TrimSpace(text + " " + biome)
	matched := make([]UnlockRuleDef, 0, 2)
	addRule := func(unlockType, unlockKey string) {
		if def, ok := unlockCatalogByComposite[unlockType+":"+unlockKey]; ok {
			matched = append(matched, def)
		}
	}

	// 1. Ammonia solvent world -> solvent:ammonia
	if containsAny(solvent, "ammonia", "nh3") ||
		((scopeType == ScopePlanet || scopeType == ScopeBiome || scopeType == ScopeLandmark) &&
			containsAny(combinedText, "ammonia", "nh3")) {
		addRule(UnlockTypeSolvent, "ammonia")
	}

	// 2. Methane / hydrocarbon liquid world -> solvent:methane
	if containsAny(solvent, "methane", "ch4", "ethane", "c2h6", "hydrocarbon") ||
		((scopeType == ScopePlanet || scopeType == ScopeBiome || scopeType == ScopeLandmark) &&
			containsAny(combinedText, "methane", "hydrocarbon", "ch4")) {
		addRule(UnlockTypeSolvent, "methane")
	}

	// 3. High pressure (>= 5 atm) or hydrothermal vent scan -> biochem_trait:piezophile_membrane
	if (hasPressure && pressure >= 5.0) ||
		containsAny(featureType, "hydrothermal", "vent") ||
		containsAny(combinedText, "hydrothermal", "deep vent", "high-pressure", "high pressure", "piezophile") {
		addRule(UnlockTypeBiochemTrait, "piezophile_membrane")
	}

	// 4. High radiation / flare star / UV scan -> biochem_trait:radiotrophic_melanin
	if (hasRadiation && radiation >= 3.0) ||
		flareFlag ||
		containsAny(combinedText, "flare", "radiation", "irradiated", "ultraviolet", "radiotrophic", "magnetar", "pulsar") ||
		hasToken(combinedText, "uv") {
		addRule(UnlockTypeBiochemTrait, "radiotrophic_melanin")
	}

	// 5. Rare/exotic fungi scan -> organelle:bioluminescent_vesicle
	if scopeType == ScopeFungi &&
		(rarity == RarityRare || rarity == RarityExotic || rarity == RarityLegendary || containsAny(combinedText, "bioluminescen")) {
		addRule(UnlockTypeOrganelle, "bioluminescent_vesicle")
	}

	// 6. Exotic flora / reef scan -> pigment:infrared_chlorophyll
	if (scopeType == ScopeFlora && (rarity == RarityExotic || rarity == RarityLegendary)) ||
		containsAny(featureType, "reef") ||
		((scopeType == ScopeFlora || scopeType == ScopeLandmark || scopeType == ScopeBiome) &&
			containsAny(combinedText, "reef", "infrared")) {
		addRule(UnlockTypePigment, "infrared_chlorophyll")
	}

	// 7. Cryo / ice cliff scan -> biochem_trait:antifreeze_glycoprotein
	if containsAny(featureType, "ice_cliff", "glacier", "cryo") ||
		(hasTempK && tempK > 0 && tempK <= 240.0) ||
		containsAny(combinedText, "ice cliff", "cryo", "glacier", "permafrost", "ice world", "frozen") {
		addRule(UnlockTypeBiochemTrait, "antifreeze_glycoprotein")
	}

	return matched
}

// evaluateAndGrantUnlocks runs UnlockCatalog rules against a scan and atomically
// grants any newly earned ExplorerUnlock entries (idempotent on repeat scans).
func (s *Service) evaluateAndGrantUnlocks(
	ctx context.Context,
	scope TenantScope,
	userID, galaxyID, sourceCodexEntryID, scopeType, rarity string,
	in ScanInput,
	prospected *contracts.ProspectedFeature,
) ([]ExplorerUnlock, error) {
	rules := EvaluateUnlockRules(scopeType, rarity, in, prospected)
	granted := make([]ExplorerUnlock, 0, len(rules))
	for _, rule := range rules {
		rec, isNew, err := s.store.GrantUnlock(ctx, scope, ExplorerUnlock{
			UserID:             userID,
			UnlockType:         rule.UnlockType,
			UnlockKey:          rule.UnlockKey,
			SourceCodexEntryID: sourceCodexEntryID,
		})
		if err != nil {
			return granted, err
		}
		if isNew {
			granted = append(granted, rec)
			s.publish(ctx, EventUnlockGranted, galaxyID, scope.OrgID, userID, rec)
		}
	}
	return granted, nil
}

func summaryMaps(summary map[string]any) []map[string]any {
	if len(summary) == 0 {
		return nil
	}
	maps := []map[string]any{summary}
	for _, nestedKey := range []string{"planetEnv", "hydrosphere", "environment", "env"} {
		if sub, ok := summary[nestedKey].(map[string]any); ok && len(sub) > 0 {
			maps = append(maps, sub)
		}
	}
	return maps
}

func extractSummaryString(summary map[string]any, keys ...string) string {
	var parts []string
	for _, m := range summaryMaps(summary) {
		for _, k := range keys {
			if raw, ok := m[k]; ok {
				if str, ok := raw.(string); ok {
					if trimmed := strings.TrimSpace(str); trimmed != "" {
						parts = append(parts, trimmed)
					}
				}
			}
		}
	}
	return strings.Join(parts, " ")
}

func extractSummaryFloat(summary map[string]any, keys ...string) (float64, bool) {
	for _, m := range summaryMaps(summary) {
		for _, k := range keys {
			raw, ok := m[k]
			if !ok {
				continue
			}
			switch v := raw.(type) {
			case float64:
				return v, true
			case float32:
				return float64(v), true
			case int:
				return float64(v), true
			case int64:
				return float64(v), true
			case int32:
				return float64(v), true
			}
		}
	}
	return 0, false
}

func extractSummaryBool(summary map[string]any, keys ...string) bool {
	for _, m := range summaryMaps(summary) {
		for _, k := range keys {
			if b, ok := m[k].(bool); ok && b {
				return true
			}
		}
	}
	return false
}

func containsAny(haystack string, needles ...string) bool {
	if haystack == "" {
		return false
	}
	for _, n := range needles {
		if n != "" && strings.Contains(haystack, n) {
			return true
		}
	}
	return false
}

func hasToken(haystack, token string) bool {
	if haystack == "" || token == "" {
		return false
	}
	fields := strings.FieldsFunc(haystack, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
	for _, f := range fields {
		if f == token {
			return true
		}
	}
	return false
}

package xenobiology

import (
	"math"
	"strings"
)

// WeightedSpeciesParams configures CalculateWeightedSpeciesCount.
type WeightedSpeciesParams struct {
	SystemAgeGyr         float64
	HasLiquid            bool
	HasLand              bool
	SolventKey           string
	SurfaceTempK         float64
	PressureBar          float64
	IsMulticellular      bool
	BiosphereDescription string
	PresentBiomeCount    int
	RNG                  SeedRNG
}

// CalculateWeightedSpeciesCount derives a biologically grounded species count (2..8 unicellular, 5..20 multicellular).
func CalculateWeightedSpeciesCount(p WeightedSpeciesParams) int {
	ageScore := clampFloat((p.SystemAgeGyr-1.2)/3.8, 0.05, 1.0)
	if !p.IsMulticellular {
		ageScore = math.Min(ageScore, 0.35)
	}

	solvLower := strings.ToLower(p.SolventKey)
	isWater := strings.Contains(solvLower, "h2o") || strings.Contains(solvLower, "water") || strings.Contains(solvLower, "brine")
	isAmmonia := strings.Contains(solvLower, "nh3") || strings.Contains(solvLower, "ammonia")
	solventScore := 0.45
	if isWater {
		solventScore = 1.0
	} else if isAmmonia {
		solventScore = 0.62
	}

	hydroScore := 0.5
	if p.HasLiquid && p.HasLand {
		hydroScore = 1.0
	} else if p.HasLiquid && !p.HasLand {
		hydroScore = 0.68
	} else if !p.HasLiquid && p.HasLand {
		hydroScore = 0.48
	}

	tempScore := 0.5
	if isWater {
		if p.SurfaceTempK >= 273 && p.SurfaceTempK <= 318 {
			tempScore = 1.0
		} else if p.SurfaceTempK >= 250 && p.SurfaceTempK <= 340 {
			tempScore = 0.72
		} else {
			tempScore = 0.35
		}
	} else if isAmmonia {
		if p.SurfaceTempK >= 180 && p.SurfaceTempK <= 245 {
			tempScore = 1.0
		} else {
			tempScore = 0.5
		}
	} else {
		tempScore = 0.6
	}

	pressScore := 0.5
	if p.PressureBar >= 0.4 && p.PressureBar <= 2.8 {
		pressScore = 1.0
	} else if p.PressureBar >= 0.1 && p.PressureBar <= 6.0 {
		pressScore = 0.75
	} else {
		pressScore = 0.4
	}

	biomeScore := clampFloat(float64(p.PresentBiomeCount)/6.0, 0.4, 1.0)

	bioLower := strings.ToLower(p.BiosphereDescription)
	relicMultiplier := 1.0
	if strings.Contains(bioLower, "relic") || strings.Contains(bioLower, "white dwarf") {
		relicMultiplier = 0.5
	}

	habScore := clampFloat(
		(solventScore*0.3+hydroScore*0.25+tempScore*0.25+pressScore*0.1+biomeScore*0.1)*relicMultiplier,
		0.1,
		1.0,
	)

	combinedFactor := clampFloat(0.5*ageScore+0.5*habScore, 0.05, 1.0)

	if !p.IsMulticellular {
		baseTarget := 2.0 + combinedFactor*6.0
		jitter := (p.RNG() - 0.5) * 2.0
		return clampInt(jsRound(baseTarget+jitter), 2, 8)
	}

	baseTarget := 5.0 + combinedFactor*15.0
	jitter := (p.RNG() - 0.5) * 3.0
	return clampInt(jsRound(baseTarget+jitter), 5, 20)
}

// GetSpeciesForBiome filters species native to a specific biome ID.
func GetSpeciesForBiome(speciesList []XenofloraSpecies, biomeID int) []XenofloraSpecies {
	out := make([]XenofloraSpecies, 0)
	for _, s := range speciesList {
		for _, id := range s.NativeBiomeIDs {
			if id == biomeID {
				out = append(out, s)
				break
			}
		}
	}
	return out
}

// GetSpeciesForTileBiomes filters species native to primary or optional secondary ecotone biome.
func GetSpeciesForTileBiomes(speciesList []XenofloraSpecies, primaryBiomeID int, secondaryBiomeID *int) []XenofloraSpecies {
	out := make([]XenofloraSpecies, 0)
	for _, s := range speciesList {
		matched := false
		for _, id := range s.NativeBiomeIDs {
			if id == primaryBiomeID || (secondaryBiomeID != nil && id == *secondaryBiomeID) {
				matched = true
				break
			}
		}
		if matched {
			out = append(out, s)
		}
	}
	return out
}

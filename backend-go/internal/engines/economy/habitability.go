package economy

import (
	"math"
	"strings"
)

const (
	barToAtm            = 0.986923
	excessPressureScale = 0.35
)

var vacuumPenalty = math.Pow(math.Log(2.0), 1.5) * excessPressureScale

type gasPenaltyPair struct {
	neg float64
	pos float64
}

type biologyPenaltyTable struct {
	o2  gasPenaltyPair
	co2 gasPenaltyPair
	so2 gasPenaltyPair
}

var biologyPenalties = map[SpeciesBiology]biologyPenaltyTable{
	BiologyStandard: {
		o2:  gasPenaltyPair{neg: 12.0, pos: 1.5},
		co2: gasPenaltyPair{neg: 0.8, pos: 6.0},
		so2: gasPenaltyPair{neg: 0.0, pos: 40.0},
	},
	BiologyPlantoid: {
		o2:  gasPenaltyPair{neg: 7.0, pos: 1.2},
		co2: gasPenaltyPair{neg: 4.5, pos: 3.0},
		so2: gasPenaltyPair{neg: 0.0, pos: 40.0},
	},
	BiologyFungoid: {
		o2:  gasPenaltyPair{neg: 9.0, pos: 1.5},
		co2: gasPenaltyPair{neg: 0.5, pos: 4.5},
		so2: gasPenaltyPair{neg: 0.0, pos: 40.0},
	},
}

func clampFloat(x, minV, maxV float64) float64 {
	if x < minV {
		return minV
	}
	if x > maxV {
		return maxV
	}
	return x
}

func asymmetricPenalty(delta float64, pair gasPenaltyPair) float64 {
	if delta < 0 {
		return -delta * pair.neg
	}
	return delta * pair.pos
}

// ComputeHabitability computes deterministic species-relative habitability in [0.0 .. 1.0].
// Exact port of computeHabitability in frontend/src/core/economy/habitability.ts.
func ComputeHabitability(planet HabitabilityPlanetEnv, speciesHomeworld SpeciesHomeworldProfile) float64 {
	if planet.IsMolten || planet.IsFrozen {
		return 0.0
	}

	climateScore := clampFloat(
		1.0-math.Abs(planet.TempK-speciesHomeworld.TempK)/120.0,
		0.0,
		1.0,
	)
	if climateScore <= 0.0 {
		return 0.0
	}

	homeP := math.Max(1e-4, speciesHomeworld.TotalPressureAtm)
	planetP := math.Max(0.0, planet.TotalPressureAtm)
	pRatio := planetP / homeP

	// Synthetic override: ignore reactive gas toxicity, mild total-pressure penalty only.
	if speciesHomeworld.Biology == BiologySynthetic {
		atmoScore := 0.75
		if pRatio > 1e-6 {
			atmoScore = math.Max(0.75, math.Exp(-math.Abs(math.Log(pRatio))*0.12))
		}
		return clampFloat(climateScore*atmoScore, 0.0, 1.0)
	}

	// Gas giant / barren floor (requires full domes or cloud cities).
	if planet.IsGasGiant || planet.IsBarren || planetP <= 0.001 {
		return clampFloat(climateScore*0.30, 0.0, 1.0)
	}

	tableKey := BiologyStandard
	switch speciesHomeworld.Biology {
	case BiologyPlantoid:
		tableKey = BiologyPlantoid
	case BiologyFungoid:
		tableKey = BiologyFungoid
	}
	table := biologyPenalties[tableKey]

	reactivePenalty := 0.0
	reactivePenalty += asymmetricPenalty(planet.O2-speciesHomeworld.O2, table.o2)
	reactivePenalty += asymmetricPenalty(planet.CO2-speciesHomeworld.CO2, table.co2)
	reactivePenalty += asymmetricPenalty(planet.SO2-speciesHomeworld.SO2, table.so2)

	// Solvent swap: water-native treats NH3 as toxic; ammonia-native treats H2O as toxic.
	if speciesHomeworld.Solvent == SolventAmmonia {
		reactivePenalty += asymmetricPenalty(planet.H2O-speciesHomeworld.H2O, gasPenaltyPair{neg: 0.0, pos: 25.0})
		reactivePenalty += asymmetricPenalty(planet.NH3-speciesHomeworld.NH3, gasPenaltyPair{neg: 0.5, pos: 0.5})
	} else {
		reactivePenalty += asymmetricPenalty(planet.NH3-speciesHomeworld.NH3, gasPenaltyPair{neg: 0.0, pos: 25.0})
		reactivePenalty += asymmetricPenalty(planet.H2O-speciesHomeworld.H2O, gasPenaltyPair{neg: 0.5, pos: 0.5})
	}

	// Inert gases (N2, H2, CH4, noble gases) act strictly via raw total pressure ratio.
	var pressurePenalty float64
	if pRatio < 1.0 {
		pressurePenalty = (1.0 - pRatio) * vacuumPenalty
	} else {
		pressurePenalty = math.Pow(math.Log(pRatio), 1.5) * excessPressureScale
	}

	atmoScore := 0.30 + 0.70*math.Exp(-(reactivePenalty+pressurePenalty))
	return clampFloat(climateScore*atmoScore, 0.0, 1.0)
}

// ResolveSpeciesHomeworldFromPhenotypeID resolves a species' reference homeworld atmosphere
// and biology from a phenotype ID and optional homeworld environment.
func ResolveSpeciesHomeworldFromPhenotypeID(phenotypeID string, homeworldEnv *HabitabilityPlanetEnv) SpeciesHomeworldProfile {
	phenID := strings.ToLower(strings.TrimSpace(phenotypeID))
	if phenID == "" {
		phenID = "humanoid"
	}

	biology := BiologyStandard
	switch phenID {
	case "synthetic", "energy":
		biology = BiologySynthetic
	case "cybernetic":
		biology = BiologyCybernetic
	case "plantoid":
		biology = BiologyPlantoid
	case "fungoid":
		biology = BiologyFungoid
	}

	solvent := SolventWater
	if homeworldEnv != nil && homeworldEnv.TempK < 250 {
		for _, liq := range homeworldEnv.NonAqueousLiquids {
			if liq == LiquidNH3 {
				solvent = SolventAmmonia
				break
			}
		}
	}

	if homeworldEnv != nil && !homeworldEnv.IsGasGiant && !homeworldEnv.IsBarren && !homeworldEnv.IsMolten && !homeworldEnv.IsFrozen {
		return SpeciesHomeworldProfile{
			TempK:            homeworldEnv.TempK,
			TotalPressureAtm: math.Max(0.1, homeworldEnv.TotalPressureAtm),
			O2:               homeworldEnv.O2,
			CO2:              homeworldEnv.CO2,
			SO2:              homeworldEnv.SO2,
			NH3:              homeworldEnv.NH3,
			H2O:              homeworldEnv.H2O,
			Biology:          biology,
			Solvent:          solvent,
		}
	}

	if solvent == SolventAmmonia {
		return SpeciesHomeworldProfile{
			TempK:            215,
			TotalPressureAtm: 1.0,
			O2:               0.0,
			CO2:              0.002,
			SO2:              0.0,
			NH3:              0.08,
			H2O:              0.0,
			Biology:          biology,
			Solvent:          solvent,
		}
	}

	return SpeciesHomeworldProfile{
		TempK:            288,
		TotalPressureAtm: 1.0,
		O2:               0.21,
		CO2:              0.0004,
		SO2:              0.0,
		NH3:              0.0,
		H2O:              0.015,
		Biology:          biology,
		Solvent:          solvent,
	}
}

package economy

import (
	"fmt"
	"math"
	"strings"
)

const (
	// RingMiningBonus is the flat mining station productivity bonus from harvesting a planetary ring system.
	RingMiningBonus = 3.5
	// TradeStationPerOtherStationBonus is the productivity bonus per other orbital station in the same star system.
	TradeStationPerOtherStationBonus = 1.8
	// TradeStationMaxSynergyStations caps the count of other stations contributing to a Trade Station's synergy bonus.
	TradeStationMaxSynergyStations = 5
)

var envProdBounds = map[ColonyRole][2]float64{
	RoleLargeColony:     {0.35, 1.50},
	RoleSmallColony:     {0.35, 1.50},
	RoleAgriWorld:       {0.40, 2.10},
	RoleIndustrialHub:   {0.45, 2.00},
	RoleMiningStation:   {3.15, 15.5},
	RoleEnergyStation:   {3.60, 13.5},
	RoleResearchStation: {3.60, 14.5},
	RoleTourismStation:  {2.45, 13.5},
	RoleTradeStation:    {3.15, 16.0},
}

var rolePeakEffectivePop = map[ColonyRole]float64{
	RoleLargeColony:     19.0,
	RoleAgriWorld:       14.9,
	RoleIndustrialHub:   13.2,
	RoleSmallColony:     7.8,
	RoleMiningStation:   0.72,
	RoleResearchStation: 0.72,
	RoleEnergyStation:   0.72,
	RoleTourismStation:  1.15,
	RoleTradeStation:    1.15,
}

// IsLowPopStationRole returns true for specialized orbital station roles.
func IsLowPopStationRole(role ColonyRole) bool {
	switch role {
	case RoleMiningStation, RoleResearchStation, RoleEnergyStation, RoleTourismStation, RoleTradeStation:
		return true
	default:
		return false
	}
}

// IsStationDesignation returns true for designations counted toward Trade Station synergy.
func IsStationDesignation(designation string) bool {
	switch strings.ToLower(strings.TrimSpace(designation)) {
	case "mining outpost", "mining", "research station", "research", "tourism station", "tourism", "trade station", "trade", "energy station", "energy":
		return true
	default:
		return false
	}
}

// MapDesignationToColonyRole maps a colony designation onto an authoritative ColonyRole.
func MapDesignationToColonyRole(designation string, env *HabitabilityPlanetEnv) ColonyRole {
	switch strings.ToLower(strings.TrimSpace(designation)) {
	case "capital", "ecumenopolis":
		return RoleLargeColony
	case "agri-world":
		return RoleAgriWorld
	case "industrial hub":
		return RoleIndustrialHub
	case "research station", "research":
		return RoleResearchStation
	case "energy station", "energy":
		return RoleEnergyStation
	case "mining outpost", "mining":
		if env != nil && !env.HasRings && (env.IsGasGiant || env.IsMolten) {
			return RoleEnergyStation
		}
		return RoleMiningStation
	case "tourism station", "tourism":
		return RoleTourismStation
	case "trade station", "trade":
		return RoleTradeStation
	default:
		return RoleSmallColony
	}
}

func countQualifyingLiquids(planet HabitabilityPlanetEnv, species SpeciesHomeworldProfile) int {
	var qualifying []NonAqueousLiquid
	if species.Solvent == SolventAmmonia {
		qualifying = []NonAqueousLiquid{LiquidCH4, LiquidSO2, LiquidH2O}
	} else {
		qualifying = []NonAqueousLiquid{LiquidCH4, LiquidSO2, LiquidNH3}
	}
	present := make(map[NonAqueousLiquid]struct{}, len(planet.NonAqueousLiquids))
	for _, liq := range planet.NonAqueousLiquids {
		present[liq] = struct{}{}
	}
	count := 0
	for _, liq := range qualifying {
		if _, ok := present[liq]; ok {
			count++
		}
	}
	return count
}

// ComputeProductivityMultiplier computes environmental productivity multiplier for a colony role.
func ComputeProductivityMultiplier(
	role ColonyRole,
	planet HabitabilityPlanetEnv,
	species SpeciesHomeworldProfile,
	cachedHabitability float64,
) float64 {
	h := clampFloat(cachedHabitability, 0, 1)
	stationHabFactor := 0.90 + 0.10*h

	switch role {
	case RoleMiningStation:
		iron := clampFloat(planet.IronContent, 0, 1)
		ringBonus := 0.0
		if planet.HasRings {
			ringBonus = RingMiningBonus
		}
		return (3.5 + 8.5*iron + ringBonus) * stationHabFactor
	case RoleEnergyStation:
		base := 4.0
		if planet.IsGasGiant {
			base += 5.0
		}
		if planet.IsMolten {
			base += 4.5
		}
		return base * stationHabFactor
	case RoleResearchStation:
		count := countQualifyingLiquids(planet, species)
		return (4.0 + 3.5*float64(count)) * stationHabFactor
	case RoleAgriWorld:
		ocean := 0.0
		if planet.IsOceanWorld {
			ocean = 0.5
		}
		return 0.4 + 1.2*h + ocean
	case RoleIndustrialHub:
		gas := 0.0
		if planet.IsGasGiant || planet.NearGasGiant {
			gas = 0.45
		}
		return 0.45 + 1.1*h + gas
	case RoleTourismStation:
		scenic := 3.5
		if planet.HasRings {
			scenic += 3.0
		}
		if planet.IsOceanWorld {
			scenic += 2.5
		}
		if planet.HasBiosphere {
			scenic += 2.5
		}
		if planet.IsGasGiant || planet.NearGasGiant {
			scenic += 2.0
		}
		return scenic * (0.70 + 0.30*h)
	case RoleTradeStation:
		otherStations := planet.SystemOtherStations
		if otherStations < 0 {
			otherStations = 0
		}
		cappedStations := otherStations
		if cappedStations > TradeStationMaxSynergyStations {
			cappedStations = TradeStationMaxSynergyStations
		}
		hub := 3.5 + float64(cappedStations)*TradeStationPerOtherStationBonus
		if planet.IsGasGiant || planet.NearGasGiant {
			hub += 2.0
		}
		if planet.HasRings {
			hub += 1.5
		}
		if h >= 0.45 || planet.IsOceanWorld {
			hub += 1.5
		}
		if clampFloat(planet.IronContent, 0, 1) >= 0.6 {
			hub += 1.0
		}
		return hub * stationHabFactor
	default:
		return 0.35 + 1.15*h
	}
}

// ComputePopulationScalePct normalizes semi-log effectivePop relative to role capacity.
func ComputePopulationScalePct(role ColonyRole, effectivePop float64) int {
	peak := rolePeakEffectivePop[role]
	if peak == 0 {
		peak = 10.0
	}
	return int(jsRound(clampFloat(effectivePop/peak, 0, 1) * 100.0))
}

// ComputeColonyResourceFactor computes the causal planetary site richness score and label.
func ComputeColonyResourceFactor(
	role ColonyRole,
	planet HabitabilityPlanetEnv,
	species SpeciesHomeworldProfile,
	cachedHabitability float64,
) (int, string) {
	h := clampFloat(cachedHabitability, 0, 1)
	iron := clampFloat(planet.IronContent, 0, 1)
	ironPct := int(jsRound(iron * 100.0))

	switch role {
	case RoleMiningStation:
		if planet.HasRings {
			pct := ironPct + 30
			if pct > 100 {
				pct = 100
			}
			return pct, fmt.Sprintf("Iron %d%% + Rings", ironPct)
		}
		return ironPct, fmt.Sprintf("Iron %d%%", ironPct)
	case RoleEnergyStation:
		score := 2.0
		if planet.IsGasGiant {
			score += 5.0
		}
		if planet.IsMolten {
			score += 4.5
		}
		label := "Standard"
		switch {
		case planet.IsGasGiant && planet.IsMolten:
			label = "Gas + Molten"
		case planet.IsGasGiant:
			label = "Gas Giant"
		case planet.IsMolten:
			label = "Molten"
		}
		return int(jsRound(clampFloat(score/10.0, 0, 1) * 100.0)), label
	case RoleResearchStation:
		count := countQualifyingLiquids(planet, species)
		label := "Standard"
		if count == 1 {
			label = "1 exotic"
		} else if count > 1 {
			label = fmt.Sprintf("%d exotics", count)
		}
		return int(jsRound(clampFloat(0.25+0.25*float64(count), 0, 1) * 100.0)), label
	case RoleAgriWorld:
		hostile := planet.IsBarren || planet.IsMolten || planet.IsFrozen || planet.IsGasGiant
		extra := 0.20
		if planet.IsOceanWorld {
			extra = 0.35
		} else if hostile {
			extra = 0.0
		}
		score := h*0.65 + extra
		label := "Harsh"
		if planet.IsOceanWorld {
			label = "Ocean +0.5×"
		} else if h >= 0.5 {
			label = "Fertile"
		}
		return int(jsRound(clampFloat(score, 0, 1) * 100.0)), label
	case RoleIndustrialHub:
		hasGas := planet.IsGasGiant || planet.NearGasGiant
		extra := 0.12
		label := fmt.Sprintf("Iron %d%%", ironPct)
		if hasGas {
			extra = 0.35
			label = "Gas Feed"
		}
		return int(jsRound(clampFloat(iron*0.65+extra, 0, 1) * 100.0)), label
	case RoleTourismStation:
		tags := make([]string, 0, 4)
		score := 0.20
		if planet.HasRings {
			tags = append(tags, "Rings")
			score += 0.25
		}
		if planet.HasBiosphere {
			tags = append(tags, "Biosphere")
			score += 0.23
		}
		if planet.IsOceanWorld {
			tags = append(tags, "Ocean")
			score += 0.22
		}
		if planet.IsGasGiant || planet.NearGasGiant {
			tags = append(tags, "Vista")
			score += 0.18
		}
		label := "Frontier"
		if len(tags) > 0 {
			if len(tags) > 2 {
				tags = tags[:2]
			}
			label = strings.Join(tags, " + ")
		}
		return int(jsRound(clampFloat(score, 0, 1) * 100.0)), label
	case RoleTradeStation:
		otherStations := planet.SystemOtherStations
		if otherStations < 0 {
			otherStations = 0
		}
		cappedStations := otherStations
		if cappedStations > TradeStationMaxSynergyStations {
			cappedStations = TradeStationMaxSynergyStations
		}
		tags := make([]string, 0, 5)
		score := 0.15 + float64(cappedStations)*0.14
		if otherStations > 0 {
			if otherStations == 1 {
				tags = append(tags, "1 Station")
			} else {
				tags = append(tags, fmt.Sprintf("%d Stations", otherStations))
			}
		}
		if planet.IsGasGiant || planet.NearGasGiant {
			tags = append(tags, "Gas Depot")
			score += 0.14
		}
		if planet.HasRings {
			tags = append(tags, "Ring Port")
			score += 0.10
		}
		if h >= 0.45 || planet.IsOceanWorld {
			tags = append(tags, "Hab Hub")
			score += 0.10
		}
		if iron >= 0.6 {
			tags = append(tags, "Ore Route")
			score += 0.08
		}
		label := "Standard Route"
		if len(tags) > 0 {
			if len(tags) > 2 {
				tags = tags[:2]
			}
			label = strings.Join(tags, " + ")
		}
		return int(jsRound(clampFloat(score, 0, 1) * 100.0)), label
	default:
		benign := !planet.IsBarren && !planet.IsMolten && !planet.IsFrozen && !planet.IsGasGiant
		oceanPart := 0.15
		if planet.IsOceanWorld {
			oceanPart = 0.25
		}
		benignPart := 0.0
		if benign {
			benignPart = 0.30
		}
		score := iron*0.45 + oceanPart + benignPart
		label := fmt.Sprintf("Iron %d%%", ironPct)
		if planet.IsOceanWorld {
			label = "Oceanic"
		} else if planet.IsBarren {
			label = "Barren"
		}
		return int(jsRound(clampFloat(score, 0, 1) * 100.0)), label
	}
}

// ComputeColonyEfficiency computes the composite [0..100] efficiency score and rating.
func ComputeColonyEfficiency(role ColonyRole, prodMult, habPenalty, grossValue, upkeepValue float64) (int, ColonyEfficiencyRating) {
	bounds, ok := envProdBounds[role]
	if !ok {
		bounds = [2]float64{0.35, 1.50}
	}
	envScore := clampFloat((prodMult-bounds[0])/math.Max(0.01, bounds[1]-bounds[0]), 0, 1)
	upkeepScore := clampFloat(1.0/math.Max(1.0, habPenalty), 0, 1)
	netRatio := -0.5
	if grossValue > 0 {
		netRatio = clampFloat((grossValue-upkeepValue)/grossValue, -0.5, 1.0)
	}
	marginScore := clampFloat((netRatio+0.5)/1.5, 0, 1)
	pct := int(jsRound(clampFloat((envScore*0.50+upkeepScore*0.25+marginScore*0.25)*100.0, 0, 100)))
	rating := RatingCritical
	switch {
	case pct >= 80:
		rating = RatingOptimal
	case pct >= 60:
		rating = RatingHigh
	case pct >= 40:
		rating = RatingModerate
	case pct >= 25:
		rating = RatingLow
	}
	return pct, rating
}

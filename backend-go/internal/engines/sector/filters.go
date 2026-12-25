package sector

import (
	"strconv"
	"strings"
)

// IsNonMainSequenceSystem mirrors isNonMainSequenceSystem in sectorFilters.ts.
func IsNonMainSequenceSystem(system SectorHexSystem) bool {
	if system.IsRemnant {
		return true
	}
	if system.SysResult == nil || len(system.SysResult.Hierarchy.Stars) == 0 {
		return false
	}
	primary := system.SysResult.Hierarchy.Stars[0]
	if primary.Category != "" && primary.Category != "Main Sequence" {
		return true
	}
	sp := strings.TrimSpace(primary.SpectralType)
	if sp == "" {
		sp = strings.TrimSpace(system.PrimaryClass)
	}
	if strings.Contains(sp, "PSR") ||
		strings.Contains(sp, "NS") ||
		strings.Contains(sp, "BH") ||
		strings.Contains(sp, "WD") ||
		strings.Contains(sp, "SMBH") ||
		strings.Contains(sp, "Giant") ||
		strings.Contains(sp, "Supergiant") {
		return true
	}
	if strings.HasSuffix(sp, "IV") || strings.HasSuffix(sp, "VI") {
		return true
	}
	if strings.HasSuffix(sp, "V") {
		return false
	}
	return true
}

// IsWaterWorldBody mirrors isWaterWorldBody in sectorFilters.ts.
func IsWaterWorldBody(cls string, surfaceTempK *float64, hydro *Hydrosphere) bool {
	c := strings.ToLower(cls)
	solv := ""
	state := ""
	var cov float64
	if hydro != nil {
		solv = strings.ToLower(hydro.Solvent)
		state = strings.ToLower(hydro.State)
		if hydro.CoveragePct != nil {
			cov = *hydro.CoveragePct
		}
	}

	if strings.Contains(c, "supercritical") ||
		strings.Contains(c, "steam") ||
		strings.Contains(c, "water giant") ||
		strings.Contains(solv, "supercritical") ||
		strings.Contains(state, "supercritical") ||
		strings.Contains(state, "no surface") {
		return false
	}
	if strings.Contains(c, "ammonia") || strings.Contains(solv, "nh3") || strings.Contains(solv, "ammonia") {
		return false
	}
	if strings.Contains(solv, "subsurface") || (strings.Contains(state, "subsurface") && !strings.HasPrefix(state, "surface")) {
		return false
	}
	if strings.HasPrefix(solv, "none") || strings.Contains(solv, "no ocean") || (hydro != nil && cov <= 0) {
		return false
	}

	hasAqueousSolvent := solv == "h2o" ||
		strings.Contains(solv, "h2o") ||
		strings.Contains(solv, "water") ||
		strings.Contains(solv, "brine") ||
		strings.Contains(solv, "perchlorate") ||
		strings.Contains(solv, "aqueous")
	if hasAqueousSolvent && cov > 0 {
		return true
	}
	if strings.Contains(c, "aquatic") || strings.Contains(c, "habitable") || strings.Contains(c, "pelagic water") {
		return true
	}
	if surfaceTempK != nil && *surfaceTempK >= 250 && *surfaceTempK <= 350 && cov > 5 &&
		!strings.Contains(solv, "co2") &&
		!strings.Contains(solv, "so2") &&
		!strings.Contains(solv, "h2so4") &&
		!strings.Contains(solv, "ch4") &&
		!strings.Contains(solv, "magma") {
		return true
	}
	return false
}

// IsAmmoniaWorldBody mirrors isAmmoniaWorldBody in sectorFilters.ts.
func IsAmmoniaWorldBody(cls string, surfaceTempK *float64, hydro *Hydrosphere) bool {
	c := strings.ToLower(cls)
	solv := ""
	state := ""
	var cov float64
	if hydro != nil {
		solv = strings.ToLower(hydro.Solvent)
		state = strings.ToLower(hydro.State)
		if hydro.CoveragePct != nil {
			cov = *hydro.CoveragePct
		}
	}

	if strings.Contains(solv, "subsurface") || (strings.Contains(state, "subsurface") && !strings.HasPrefix(state, "surface")) {
		return false
	}
	if strings.Contains(c, "ammonia") || strings.Contains(c, "cryo-ammonia") {
		return true
	}
	if (solv == "nh3-h2o" || strings.Contains(solv, "nh3") || strings.Contains(solv, "ammonia")) && cov > 0 {
		return true
	}
	if surfaceTempK != nil && *surfaceTempK >= 120 && *surfaceTempK <= 245 && cov > 0 &&
		(strings.Contains(solv, "nh3") || strings.Contains(solv, "ammonia")) {
		return true
	}
	return false
}

// HasMulticellularBiosphere mirrors hasMulticellularBiosphere in sectorFilters.ts.
func HasMulticellularBiosphere(hydro *Hydrosphere) bool {
	if hydro == nil || hydro.Biosphere == nil || *hydro.Biosphere == "" {
		return false
	}
	return strings.Contains(strings.ToLower(*hydro.Biosphere), "multicellular")
}

// BodyProps carries optional rock/ice/temperature properties for HasTerrestrialBiosphere.
type BodyProps struct {
	RockFrac     *float64
	IceFrac      *float64
	SurfaceTempK *float64
}

// HasTerrestrialBiosphere mirrors hasTerrestrialBiosphere in sectorFilters.ts.
func HasTerrestrialBiosphere(planetOrMoonClass string, hydro *Hydrosphere, props *BodyProps) bool {
	if hydro == nil || hydro.Biosphere == nil || *hydro.Biosphere == "" {
		return false
	}
	bio := strings.ToLower(*hydro.Biosphere)
	if bio == "none" || strings.Contains(bio, "barren") || strings.Contains(bio, "sterile") {
		return false
	}
	pClass := strings.ToLower(planetOrMoonClass)
	state := strings.ToLower(hydro.State)

	isOceanWorld := strings.Contains(pClass, "ocean") ||
		strings.Contains(pClass, "pelagic") ||
		strings.Contains(pClass, "water world") ||
		(strings.Contains(pClass, "aquatic") &&
			!strings.Contains(pClass, "terrestrial") &&
			!strings.Contains(pClass, "rocky") &&
			!strings.Contains(pClass, "continental") &&
			!strings.Contains(state, "continent")) ||
		strings.Contains(pClass, "gas") ||
		strings.Contains(pClass, "supercritical") ||
		strings.Contains(pClass, "steam") ||
		strings.Contains(pClass, "water giant") ||
		(hydro.CoveragePct != nil && *hydro.CoveragePct >= 99.5) ||
		strings.Contains(state, "global ocean") ||
		strings.Contains(state, "global sea") ||
		strings.Contains(state, "global water") ||
		strings.Contains(state, "100% ocean") ||
		strings.Contains(state, "100% liquid")
	if isOceanWorld {
		return false
	}

	if strings.Contains(bio, "deep-water") ||
		strings.Contains(bio, "deep-pelagic") ||
		strings.Contains(bio, "sub-iceberg") ||
		strings.Contains(bio, "cosmic ray attenuation") ||
		(strings.Contains(bio, "pelagic") &&
			!strings.Contains(bio, "continental") &&
			!strings.Contains(bio, "terrestrial") &&
			!strings.Contains(bio, "land")) {
		return false
	}

	if strings.Contains(pClass, "frozen") || strings.Contains(pClass, "ice world") || strings.Contains(pClass, "glacial") {
		return false
	}

	hasMajorityRocky := (props != nil && props.RockFrac != nil && *props.RockFrac > 0.5) ||
		(props != nil && props.RockFrac != nil && props.IceFrac != nil && *props.RockFrac > *props.IceFrac) ||
		strings.Contains(pClass, "terrestrial") ||
		strings.Contains(pClass, "rocky") ||
		strings.Contains(pClass, "continental") ||
		strings.Contains(pClass, "arid") ||
		strings.Contains(pClass, "desert") ||
		strings.Contains(pClass, "savannah") ||
		strings.Contains(pClass, "tropical") ||
		strings.Contains(pClass, "alpine") ||
		strings.Contains(pClass, "steppe")

	hasNonFrozenSurface := props != nil && props.SurfaceTempK != nil && *props.SurfaceTempK >= 240
	hasNonFrozenLand := (hydro.CoveragePct == nil || *hydro.CoveragePct < 99.5) &&
		(hasMajorityRocky || hasNonFrozenSurface || strings.Contains(state, "continent") || strings.Contains(state, "land"))
	if !hasNonFrozenLand {
		return false
	}

	hasExplicitTerrestrial := strings.Contains(bio, "terrestrial") ||
		strings.Contains(bio, "continental") ||
		strings.Contains(bio, "land") ||
		strings.Contains(bio, "crust") ||
		strings.Contains(bio, "algal mat") ||
		strings.Contains(bio, "subaerial") ||
		strings.Contains(bio, "soil")

	isGeneralTerrestrialOnRockyLand := !strings.Contains(bio, "marine only") &&
		(hasMajorityRocky || strings.Contains(pClass, "terrestrial") || strings.Contains(state, "continent"))

	return hasExplicitTerrestrial || isGeneralTerrestrialOnRockyLand
}

// SystemFilterTraits aggregates all habitability/biosphere filter flags for a system.
type SystemFilterTraits struct {
	HasWater       bool `json:"hasWater"`
	HasAmmonia     bool `json:"hasAmmonia"`
	HasMulti       bool `json:"hasMulti"`
	HasTerrestrial bool `json:"hasTerrestrial"`
	IsNonMs        bool `json:"isNonMs"`
}

// ComputeSystemFilterTraits mirrors computeSystemFilterTraits in sectorFilters.ts.
func ComputeSystemFilterTraits(system SectorHexSystem) SystemFilterTraits {
	t := SystemFilterTraits{IsNonMs: IsNonMainSequenceSystem(system)}
	if system.SysResult != nil && len(system.SysResult.Zones) > 0 {
		for _, zone := range system.SysResult.Zones {
			for _, body := range zone.Bodies {
				if body.Kind != "planet" {
					continue
				}
				temp := body.SurfaceTempK
				bp := &BodyProps{RockFrac: &body.RockFrac, IceFrac: &body.IceFrac, SurfaceTempK: &temp}
				if !t.HasWater && IsWaterWorldBody(body.PlanetClass, &temp, body.Hydrosphere) {
					t.HasWater = true
				}
				if !t.HasAmmonia && IsAmmoniaWorldBody(body.PlanetClass, &temp, body.Hydrosphere) {
					t.HasAmmonia = true
				}
				if !t.HasMulti && HasMulticellularBiosphere(body.Hydrosphere) {
					t.HasMulti = true
				}
				if !t.HasTerrestrial && HasTerrestrialBiosphere(body.PlanetClass, body.Hydrosphere, bp) {
					t.HasTerrestrial = true
				}
				for _, moon := range body.Moons {
					mTemp := moon.SurfaceTempK
					mp := &BodyProps{RockFrac: &moon.RockFrac, IceFrac: &moon.IceFrac, SurfaceTempK: &mTemp}
					if !t.HasWater && IsWaterWorldBody(moon.MoonClass, &mTemp, moon.Hydrosphere) {
						t.HasWater = true
					}
					if !t.HasAmmonia && IsAmmoniaWorldBody(moon.MoonClass, &mTemp, moon.Hydrosphere) {
						t.HasAmmonia = true
					}
					if !t.HasMulti && HasMulticellularBiosphere(moon.Hydrosphere) {
						t.HasMulti = true
					}
					if !t.HasTerrestrial && HasTerrestrialBiosphere(moon.MoonClass, moon.Hydrosphere, mp) {
						t.HasTerrestrial = true
					}
				}
			}
		}
	} else if len(system.HabitableTypes) > 0 {
		for _, ht := range system.HabitableTypes {
			lower := strings.ToLower(ht)
			if ht == "Water HZ" || ht == "Habitable Moon" || strings.Contains(lower, "water") {
				t.HasWater = true
			}
			if strings.Contains(lower, "ammonia") {
				t.HasAmmonia = true
			}
			if strings.Contains(lower, "multicellular") {
				t.HasMulti = true
			}
			if strings.Contains(lower, "terrestrial life") {
				t.HasTerrestrial = true
			}
		}
	}
	return t
}

// CheckSystemMatchesFilters mirrors checkSystemMatchesFilters in sectorFilters.ts.
func CheckSystemMatchesFilters(
	system SectorHexSystem,
	activeCats map[string]bool,
	massBracket string,
	customMinMass, customMaxMass string,
	traits *SystemFilterTraits,
	lifeLogic string,
) bool {
	if massBracket == "" {
		massBracket = "all"
	}
	if lifeLogic == "" {
		lifeLogic = "and"
	}
	if len(activeCats) == 0 && massBracket == "all" {
		return true
	}

	var activeSpectral []SpectralCategory
	for _, sc := range []SpectralCategory{SpectralOB, SpectralAF, SpectralG, SpectralKM, SpectralRemnant} {
		if activeCats[string(sc)] {
			activeSpectral = append(activeSpectral, sc)
		}
	}
	if len(activeSpectral) > 0 {
		found := false
		for _, sc := range activeSpectral {
			if system.SpectralCat == sc {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}

	getTraits := func() SystemFilterTraits {
		if traits != nil {
			return *traits
		}
		tr := ComputeSystemFilterTraits(system)
		traits = &tr
		return tr
	}

	if activeCats["non-ms"] && !getTraits().IsNonMs {
		return false
	}
	if activeCats["habitable"] && !system.CandidateHabitable {
		return false
	}

	var lifeResults []bool
	if activeCats["water-world"] {
		lifeResults = append(lifeResults, getTraits().HasWater)
	}
	if activeCats["ammonia-world"] {
		lifeResults = append(lifeResults, getTraits().HasAmmonia)
	}
	if activeCats["multicellular"] {
		lifeResults = append(lifeResults, getTraits().HasMulti)
	}
	if activeCats["terrestrial-life"] {
		lifeResults = append(lifeResults, getTraits().HasTerrestrial)
	}
	if len(lifeResults) > 0 {
		matched := lifeLogic != "or"
		for _, r := range lifeResults {
			if lifeLogic == "or" {
				if r {
					matched = true
					break
				}
			} else if !r {
				matched = false
				break
			}
		}
		if !matched {
			return false
		}
	}

	switch massBracket {
	case "low":
		if !(system.Mass < 0.8) {
			return false
		}
	case "solar":
		if !(system.Mass >= 0.8 && system.Mass <= 2.0) {
			return false
		}
	case "intermediate":
		if !(system.Mass > 2.0 && system.Mass <= 8.0) {
			return false
		}
	case "massive":
		if !(system.Mass > 8.0 && system.Mass <= 999999) {
			return false
		}
	case "giant":
		if !(system.IsGiantSystem || (system.Mass >= 10.0 && system.Mass <= 50.0)) {
			return false
		}
	case "supermassive":
		if !(system.Mass > 999999) {
			return false
		}
	case "custom":
		minM, _ := strconv.ParseFloat(customMinMass, 64)
		maxM, err := strconv.ParseFloat(customMaxMass, 64)
		if err != nil || maxM == 0 {
			maxM = 1000000
		}
		if !(system.Mass >= minM && system.Mass <= maxM) {
			return false
		}
	}
	return true
}

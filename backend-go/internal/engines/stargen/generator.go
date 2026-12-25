package stargen

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
)

var globalRollCounter atomic.Int64

// Generate executes the complete Steps 1–6 Realistic StarGen algorithm deterministically.
func Generate(params StarGenParams) StarSystemResult {
	return GenerateWithRNG(params, nil)
}

// GenerateStarsOnly executes Steps 1–2 (hierarchy, stellar parameters, and planetary nebula)
// without synthesizing planetary zones, enabling <100ms Stage 1 sector loading.
func GenerateStarsOnly(params StarGenParams) StarSystemResult {
	return GenerateStarsOnlyWithRNG(params, nil)
}

// GenerateStarsOnlyWithRNG runs the fast stars-only path with an optional caller-supplied PRNG.
func GenerateStarsOnlyWithRNG(params StarGenParams, rng *PRNG) StarSystemResult {
	return generateInternal(params, rng, false)
}

// GenerateWithRNG executes Steps 1–6 with an optional caller-supplied PRNG.
func GenerateWithRNG(params StarGenParams, rng *PRNG) StarSystemResult {
	return generateInternal(params, rng, true)
}

func generateInternal(params StarGenParams, rng *PRNG, includeZones bool) StarSystemResult {
	var seedUsed *int64
	if rng == nil && (params.Seed != nil || params.ID != "") {
		var seed int64
		if params.Seed != nil {
			seed = SeedFromNumber(float64(*params.Seed))
		} else {
			seed = SeedFromString(params.ID)
		}
		seedUsed = &seed
		rng = NewPRNG(seed)
	}
	if rng == nil {
		seed := SeedFromNumber(4289)
		seedUsed = &seed
		rng = NewPRNG(seed)
	}

	roll := int(globalRollCounter.Add(1))

	if params.SysMass > 999999 && (params.CustomStellarConfig == nil || !params.CustomStellarConfig.Enabled) {
		return generateSupermassiveBlackHoleSystem(params, rng, seedUsed, roll)
	}

	var h HierarchyResult
	if params.CustomStellarConfig != nil && params.CustomStellarConfig.Enabled {
		h = BuildCustomHierarchy(*params.CustomStellarConfig, params.Age, params.FeH)
	} else {
		nStars := RollStep2(params.SysMass, params.ForcedMult, rng)
		h = BuildHierarchy(params.SysMass, params.Age, params.FeH, nStars, rng)
	}

	pZones := []PlanetaryZone{}
	if includeZones {
		pZones = make([]PlanetaryZone, 0, len(h.Zones))
		for i := range h.Zones {
			gz := GenerateZoneSystem(h.Zones[i], rng)
			for bIdx := range gz.Bodies {
				if gz.Bodies[bIdx].Kind == "planet" && gz.Bodies[bIdx].Planet != nil {
					zi := i
					gz.Bodies[bIdx].Planet.ZoneIdx = &zi
				}
			}
			pZones = append(pZones, gz)
		}
	}

	var pnSeed string
	if seedUsed != nil {
		pnSeed = strconv.FormatInt(*seedUsed, 10)
	} else if params.ID != "" {
		pnSeed = params.ID
	} else if params.Name != "" {
		pnSeed = params.Name
	} else {
		pnSeed = strconv.Itoa(roll)
	}
	planetaryNebula := GeneratePlanetaryNebulaForSystem(h.Stars, pnSeed, PlanetaryNebulaSpawnChance)

	return StarSystemResult{
		Roll:            roll,
		Step1:           params,
		Hierarchy:       h,
		Zones:           pZones,
		SeedUsed:        seedUsed,
		PlanetaryNebula: planetaryNebula,
	}
}

// SanitizeSystem repairs any imported/cached StarSystemResult in-place to enforce
// thermodynamic water/supercritical invariants matching sanitizeRealisticSystem.
func SanitizeSystem(sys *StarSystemResult) *StarSystemResult {
	if sys == nil {
		return nil
	}
	if sys.PlanetaryNebula == nil && !sys.omitPlanetaryNebula && len(sys.Hierarchy.Stars) > 0 {
		var pnSeed string
		if sys.SeedUsed != nil {
			pnSeed = strconv.FormatInt(*sys.SeedUsed, 10)
		} else if sys.Step1.ID != "" {
			pnSeed = sys.Step1.ID
		} else if sys.Step1.Name != "" {
			pnSeed = sys.Step1.Name
		} else {
			pnSeed = "0"
		}
		sys.PlanetaryNebula = GeneratePlanetaryNebulaForSystem(sys.Hierarchy.Stars, pnSeed, PlanetaryNebulaSpawnChance)
	}

	for zi := range sys.Zones {
		for bi := range sys.Zones[zi].Bodies {
			if sys.Zones[zi].Bodies[bi].Kind != "planet" || sys.Zones[zi].Bodies[bi].Planet == nil {
				continue
			}
			body := sys.Zones[zi].Bodies[bi].Planet
			hasEnv := body.GasFrac >= 0.015 || body.MassEarth >= 12
			teq := body.TEq
			tatm := body.TAtm
			tsurf := body.SurfaceTempK

			hasSubLiq := body.Hydrosphere != nil && body.Hydrosphere.CoveragePct != nil && *body.Hydrosphere.CoveragePct > 0 && body.Hydrosphere.Solvent != "Supercritical H2O"
			hasSubAtmo := body.PressureBar != nil && *body.PressureBar > 0 && *body.PressureBar < 220.6 && tsurf < 647.1

			if !hasEnv && (hasSubLiq || hasSubAtmo) &&
				(strings.Contains(body.PlanetClass, "Supercritical") || strings.Contains(body.AtmosphereType, "Supercritical")) {
				body.PlanetClass = ResolvePlanetClass(
					body.PlanetClass, tsurf, body.Hydrosphere, body.MassEarth, body.IceFrac,
					strings.Contains(body.PlanetClass, "Chthonian"), false, body.PressureBar, body.Gases,
				)
				body.AtmosphereType = DeriveAtmosphereClassification(body.PressureBar, body.Gases, false, false)
			}

			isAlreadySC := !hasSubLiq && !hasSubAtmo &&
				((body.Hydrosphere != nil && (body.Hydrosphere.Solvent == "Supercritical H2O" || strings.Contains(body.Hydrosphere.State, "Supercritical"))) ||
					strings.Contains(body.PlanetClass, "Supercritical") || strings.Contains(body.PlanetClass, "Steam"))

			if !hasEnv && !isAlreadySC && body.MassEarth >= 0.25 && body.IceFrac >= 0.04 &&
				(teq >= 310 || tsurf >= 647.1 || (tsurf >= 273.15 && !hasSubLiq)) {
				grav := math.Max(0.05, body.GravityG)
				rE := math.Max(0.1, body.RadiusEarth)
				body.PressureBar = nil
				body.GreenhouseK = 0
				body.SurfaceTempK = tatm
				body.Gases = map[string]float64{"H2O": 0.88, "CO2": 0.09, "N2": 0.03}
				body.Hydrosphere = makeSupercriticalHydrosphere(rE, body.IceFrac, grav, 0.32)
				body.PlanetClass = ResolvePlanetClass(
					"Supercritical Water World", body.SurfaceTempK, body.Hydrosphere,
					body.MassEarth, body.IceFrac, false, false, body.PressureBar, body.Gases,
				)
				body.AtmosphereType = DeriveAtmosphereClassification(body.PressureBar, body.Gases, false, true)
			} else if !hasEnv && !isAlreadySC && body.IceFrac > 0 && tsurf >= 273.15 &&
				(body.Hydrosphere == nil || body.Hydrosphere.CoveragePct == nil || *body.Hydrosphere.CoveragePct == 0) {
				body.IceFrac = 0
				body.RockFrac = jsToFixed(1-body.GasFrac, 4)
				rE := jsToFixed(math.Max(0.08, math.Pow(body.MassEarth, 0.279)*0.98), 3)
				body.RadiusEarth = rE
				body.DensityGcm3 = jsToFixed(5.514*(body.MassEarth/math.Pow(rE, 3)), 2)
				body.GravityG = jsToFixed(body.MassEarth/math.Pow(rE, 2), 2)
				body.PlanetClass = ResolvePlanetClass(
					body.PlanetClass, tsurf, body.Hydrosphere, body.MassEarth, body.IceFrac,
					strings.Contains(body.PlanetClass, "Chthonian"), false, body.PressureBar, body.Gases,
				)
			}

			for mi := range body.Moons {
				m := &body.Moons[mi]
				mT := m.SurfaceTempK
				if m.IceFrac > 0 && mT >= 273.15 && (m.Hydrosphere == nil || m.Hydrosphere.CoveragePct == nil || *m.Hydrosphere.CoveragePct == 0) {
					m.IceFrac = 0
					m.RockFrac = 1
					rmE := math.Max(0.0005, 0.98*math.Pow(m.MassEarth, 0.275))
					m.RadiusEarth = jsToFixed(rmE, 4)
					rKm := jsRoundInt(rmE * 6371)
					if rKm < 8 {
						rKm = 8
					}
					m.RadiusKm = rKm
					m.DensityGcm3 = jsToFixed((5.514*m.MassEarth)/math.Pow(rmE, 3), 2)
					m.GravityG = jsToFixed(m.MassEarth/(rmE*rmE), 3)
					m.MoonClass = ResolveMoonClass(m.MoonClass, mT, m.Hydrosphere, m.IceFrac, m.MassEarth, m.PressureBar, m.Gases)
				}
			}
		}
	}
	return sys
}

// GetPlanetVisualColor returns a representative hex color for a planet body.
func GetPlanetVisualColor(b PlanetBody) string {
	if b.GasFrac >= 0.15 {
		if b.SudarskyClass != nil {
			switch *b.SudarskyClass {
			case "I":
				return "#f59e0b"
			case "II":
				return "#93c5fd"
			case "III":
				return "#3b82f6"
			case "IV":
				return "#6366f1"
			case "V":
				return "#ef4444"
			}
		}
		return "#a78bfa"
	}
	if strings.Contains(b.PlanetClass, "Lava") || strings.Contains(b.PlanetClass, "Molten") {
		return "#f97316"
	}
	solv := ""
	if b.Hydrosphere != nil {
		solv = b.Hydrosphere.Solvent
	}
	if strings.Contains(b.PlanetClass, "Sulfuric Acid") || solv == "H2SO4" {
		return "#a3e635"
	}
	if strings.Contains(b.PlanetClass, "SO2 Ocean") || solv == "SO2" {
		return "#facc15"
	}
	if strings.Contains(b.PlanetClass, "CO2 Ocean") || solv == "CO2" {
		return "#2dd4bf"
	}
	if strings.Contains(b.PlanetClass, "Cryo-Ammonia") || solv == "NH3-H2O" {
		return "#818cf8"
	}
	if strings.Contains(b.PlanetClass, "Titan") || solv == "CH4-C2H6" {
		return "#fbbf24"
	}
	if strings.Contains(b.PlanetClass, "Habitable") && !strings.Contains(b.PlanetClass, "Pelagic") {
		return "#10b981"
	}
	if b.Hydrosphere != nil {
		return "#0ea5e9"
	}
	if strings.Contains(b.PlanetClass, "Venusian") || strings.Contains(b.PlanetClass, "Toxic") {
		return "#eab308"
	}
	if b.IceFrac >= 0.25 {
		return "#67e8f9"
	}
	return "#d97706"
}

// GetMoonVisualColor returns a representative hex color for a moon.
func GetMoonVisualColor(m Moon) string {
	solv := ""
	if m.Hydrosphere != nil {
		solv = m.Hydrosphere.Solvent
	}
	if strings.Contains(m.MoonClass, "SO2-Ocean") || solv == "SO2" {
		return "#facc15"
	}
	if strings.Contains(m.MoonClass, "Sulfuric Acid") || solv == "H2SO4" {
		return "#a3e635"
	}
	if strings.Contains(m.MoonClass, "CO2-Ocean") || solv == "CO2" {
		return "#2dd4bf"
	}
	if strings.Contains(m.MoonClass, "Cryo-Ammonia") || solv == "NH3-H2O" {
		return "#818cf8"
	}
	if strings.Contains(m.MoonClass, "Volcanic") || strings.Contains(m.MoonClass, "Io") {
		return "#f97316"
	}
	if strings.Contains(m.MoonClass, "Habitable") {
		return "#10b981"
	}
	if strings.Contains(m.MoonClass, "Titan") {
		return "#fbbf24"
	}
	if strings.Contains(m.MoonClass, "Europa") || m.Hydrosphere != nil {
		return "#38bdf8"
	}
	if m.IceFrac >= 0.25 {
		return "#67e8f9"
	}
	if strings.Contains(m.MoonClass, "Captured") {
		return "#94a3b8"
	}
	return "#cbd5e1"
}

// FormatGasesSummary formats the top gases and atmosphere label.
func FormatGasesSummary(gases map[string]float64, atmosphereType string) string {
	if len(gases) == 0 {
		if atmosphereType != "" {
			return atmosphereType
		}
		return "Vacuum"
	}
	keys := make([]string, 0, len(gases))
	for k := range gases {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		ri, rj := gasOrderRank(keys[i]), gasOrderRank(keys[j])
		if ri != rj {
			return ri < rj
		}
		return keys[i] < keys[j]
	})
	limit := len(keys)
	if limit > 4 {
		limit = 4
	}
	parts := make([]string, 0, limit)
	for _, k := range keys[:limit] {
		parts = append(parts, fmt.Sprintf("%s %s%%", k, jsToFixedStr(gases[k]*100, 0)))
	}
	return fmt.Sprintf("%s (%s)", strings.Join(parts, ", "), atmosphereType)
}

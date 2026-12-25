package surface_model

import (
	"math"
	"regexp"
	"strings"
)

// GetSolventSeaPalette resolves the solvent sea colors and freezing point.
func GetSolventSeaPalette(solventRaw string) SolventSeaPalette {
	s := strings.TrimSpace(solventRaw)
	if s == "" {
		s = "H2O"
	}
	sLower := strings.ToLower(s)

	if s == "CH4-C2H6" || strings.Contains(sLower, "methane") || strings.Contains(sLower, "ethane") || strings.Contains(sLower, "hydrocarbon") {
		return SolventSeaPalette{
			SolventKey:     "CH4-C2H6",
			DisplayName:    "Hydrocarbon (CH4-C2H6)",
			FreezingPointK: 90.7,
			IceBiomeName:   "Frozen Hydrocarbon Ice (CH4-C2H6)",
			TrenchRgb:      [3]int{32, 16, 5},
			DeepRgb:        [3]int{74, 38, 11},
			ShallowRgb:     [3]int{182, 108, 24},
			HorizonTopHex:  "#d97706",
			HorizonBotHex:  "#451a03",
		}
	}
	if s == "NH3-H2O" || strings.Contains(sLower, "ammonia") || strings.Contains(sLower, "nh3") {
		return SolventSeaPalette{
			SolventKey:     "NH3-H2O",
			DisplayName:    "Cryo-Ammonia (NH3-H2O)",
			FreezingPointK: 176.0,
			IceBiomeName:   "Frozen Ammonia-Water Ice (NH3-H2O)",
			TrenchRgb:      [3]int{22, 16, 68},
			DeepRgb:        [3]int{48, 38, 138},
			ShallowRgb:     [3]int{118, 108, 228},
			HorizonTopHex:  "#818cf8",
			HorizonBotHex:  "#312e81",
		}
	}
	if s == "H2SO4" || strings.Contains(sLower, "sulfuric") || strings.Contains(sLower, "h2so4") {
		return SolventSeaPalette{
			SolventKey:     "H2SO4",
			DisplayName:    "Sulfuric Acid (H2SO4)",
			FreezingPointK: 263.0,
			IceBiomeName:   "Frozen Sulfate Hydrate Ice (H2SO4)",
			TrenchRgb:      [3]int{58, 52, 10},
			DeepRgb:        [3]int{112, 98, 18},
			ShallowRgb:     [3]int{198, 178, 36},
			HorizonTopHex:  "#eab308",
			HorizonBotHex:  "#713f12",
		}
	}
	if s == "SO2" || strings.Contains(sLower, "sulfur dioxide") || strings.Contains(sLower, "so2") {
		return SolventSeaPalette{
			SolventKey:     "SO2",
			DisplayName:    "Liquid SO2",
			FreezingPointK: 197.7,
			IceBiomeName:   "Frozen Sulfur Dioxide Ice (SO2)",
			TrenchRgb:      [3]int{68, 44, 4},
			DeepRgb:        [3]int{148, 102, 8},
			ShallowRgb:     [3]int{238, 194, 28},
			HorizonTopHex:  "#facc15",
			HorizonBotHex:  "#854d0e",
		}
	}
	if s == "CO2" || (strings.Contains(sLower, "co2") && !strings.Contains(sLower, "h2o")) {
		return SolventSeaPalette{
			SolventKey:     "CO2",
			DisplayName:    "Liquid CO2",
			FreezingPointK: 216.6,
			IceBiomeName:   "Dry Ice (Frozen CO2)",
			TrenchRgb:      [3]int{6, 38, 46},
			DeepRgb:        [3]int{14, 78, 92},
			ShallowRgb:     [3]int{42, 152, 178},
			HorizonTopHex:  "#38bdf8",
			HorizonBotHex:  "#155e75",
		}
	}
	if s == "H2O + CO2" || (strings.Contains(sLower, "h2o") && strings.Contains(sLower, "co2")) {
		return SolventSeaPalette{
			SolventKey:     "H2O + CO2",
			DisplayName:    "Carbonated H2O + CO2",
			FreezingPointK: 270.0,
			IceBiomeName:   "Clathrate Glacial Ice (H2O + CO2)",
			TrenchRgb:      [3]int{5, 28, 44},
			DeepRgb:        [3]int{12, 65, 95},
			ShallowRgb:     [3]int{24, 142, 172},
			HorizonTopHex:  "#0ea5e9",
			HorizonBotHex:  "#0369a1",
		}
	}
	if strings.Contains(sLower, "magma") || strings.Contains(sLower, "silicate") || strings.Contains(sLower, "lava") || strings.Contains(sLower, "molten") {
		return SolventSeaPalette{
			SolventKey:     "Silicate Magma",
			DisplayName:    "Silicate Magma",
			FreezingPointK: 800.0,
			IceBiomeName:   "Solidified Basalt Rock Crust",
			TrenchRgb:      [3]int{215, 78, 8},
			DeepRgb:        [3]int{248, 138, 14},
			ShallowRgb:     [3]int{255, 214, 46},
			HorizonTopHex:  "#fbbf24",
			HorizonBotHex:  "#ea580c",
		}
	}
	if strings.Contains(sLower, "supercritical") {
		return SolventSeaPalette{
			SolventKey:     "Supercritical H2O",
			DisplayName:    "Supercritical Water Fluid",
			FreezingPointK: 0,
			IceBiomeName:   "Supercritical Fluid",
			TrenchRgb:      [3]int{22, 68, 148},
			DeepRgb:        [3]int{38, 102, 188},
			ShallowRgb:     [3]int{215, 226, 238},
			HorizonTopHex:  "#e2e8f0",
			HorizonBotHex:  "#1d4ed8",
		}
	}
	if strings.Contains(sLower, "perchlorate") {
		return SolventSeaPalette{
			SolventKey:     "H2O",
			DisplayName:    "Brine Water (H2O + Perchlorates)",
			FreezingPointK: 222.0,
			IceBiomeName:   "Saline Perchlorate-Hydrate Sea Ice",
			TrenchRgb:      [3]int{4, 22, 52},
			DeepRgb:        [3]int{10, 56, 114},
			ShallowRgb:     [3]int{28, 138, 198},
			HorizonTopHex:  "#0ea5e9",
			HorizonBotHex:  "#0369a1",
		}
	}
	if strings.Contains(sLower, "brine") || strings.Contains(sLower, "nacl") || strings.Contains(sLower, "mgso4") {
		return SolventSeaPalette{
			SolventKey:     "H2O",
			DisplayName:    "Brine Water (H2O + Salts)",
			FreezingPointK: 250.0,
			IceBiomeName:   "Saline Brine Sea Ice (H2O + NaCl/MgSO4)",
			TrenchRgb:      [3]int{4, 20, 50},
			DeepRgb:        [3]int{10, 52, 112},
			ShallowRgb:     [3]int{26, 134, 198},
			HorizonTopHex:  "#0ea5e9",
			HorizonBotHex:  "#0369a1",
		}
	}
	return SolventSeaPalette{
		SolventKey:     "H2O",
		DisplayName:    "Liquid Water (H2O)",
		FreezingPointK: 273.15,
		IceBiomeName:   "Glacial Water Ice (H2O)",
		TrenchRgb:      [3]int{4, 18, 48},
		DeepRgb:        [3]int{10, 48, 108},
		ShallowRgb:     [3]int{24, 128, 198},
		HorizonTopHex:  "#0ea5e9",
		HorizonBotHex:  "#0369a1",
	}
}

// ComputeLocalBoilingPointK computes Clausius-Clapeyron pressure-dependent boiling point.
func ComputeLocalBoilingPointK(seaPalette SolventSeaPalette, localPressureBar float64) float64 {
	P := math.Max(0.0001, localPressureBar)
	switch seaPalette.SolventKey {
	case "Supercritical H2O":
		return 10000
	case "Silicate Magma":
		return math.Min(4200, 2800.0/math.Max(0.35, 1.0-math.Log(P/1.01325)/16.0))
	case "CO2":
		if P < 5.0 {
			return 216.6
		}
		return math.Min(304.1, 216.6/math.Max(0.5, 1.0-math.Log(P/5.18)/9.2))
	case "CH4-C2H6":
		if P < 0.012 {
			return 90.7
		}
		return math.Min(240.0, 122.0/math.Max(0.45, 1.0-math.Log(P/1.01325)/9.8))
	case "NH3-H2O":
		if P < 0.0061 {
			return 176.0
		}
		return math.Min(605.0, 350.0/math.Max(0.45, 1.0-math.Log(P/1.01325)/12.6))
	case "SO2":
		if P < 0.016 {
			return 197.7
		}
		return math.Min(430.8, 263.15/math.Max(0.45, 1.0-math.Log(P/1.01325)/10.5))
	case "H2SO4":
		return math.Min(925.0, 610.0/math.Max(0.45, 1.0-math.Log(math.Max(0.01, P)/1.01325)/14.5))
	default:
		if P < 0.0061 {
			return 273.15
		}
		return math.Min(647.1, 373.15/math.Max(0.45, 1.0-math.Log(P/1.01325)/13.1))
	}
}

var (
	reStarTitle = regexp.MustCompile(`^Star\s+([A-D])`)
	reCircTitle = regexp.MustCompile(`^Circumbinary\s+([A-D]+)`)
)

// ResolvedHostStar holds resolved stellar parameters for surface modeling.
type ResolvedHostStar struct {
	StarTeff     float64
	StarColorHex string
	StarRadius   float64
	StarLum      float64
	Star         *StarNodeInput
}

// ResolveHostStarForBody mirrors realisticStarGen.resolveHostStarForBody 1:1.
func ResolveHostStarForBody(planet *PlanetInput, zone *ZoneInput, stars []StarNodeInput) ResolvedHostStar {
	// 1. Explicit planet.hostStarTeff
	if planet != nil && planet.HostStarTeff != 0 {
		var match *StarNodeInput
		for i := range stars {
			s := &stars[i]
			if (planet.HostStarLabel != "" && s.Label == planet.HostStarLabel) || s.Teff == planet.HostStarTeff {
				match = s
				break
			}
		}
		colorHex := "#fff4e6"
		if match != nil && match.ColorHex != "" {
			colorHex = match.ColorHex
		} else if planet.HostStarColorHex != "" {
			colorHex = planet.HostStarColorHex
		}
		radius := 1.0
		lum := 1.0
		if match != nil {
			if match.Radius != 0 {
				radius = match.Radius
			}
			if match.LumNum != 0 {
				lum = match.LumNum
			}
		}
		return ResolvedHostStar{StarTeff: planet.HostStarTeff, StarColorHex: colorHex, StarRadius: radius, StarLum: lum, Star: match}
	}

	// 2. Explicit zone.starTeff
	if zone != nil && zone.StarTeff != 0 {
		var match *StarNodeInput
		for i := range stars {
			s := &stars[i]
			if (zone.StarLabel != "" && s.Label == zone.StarLabel) || s.Teff == zone.StarTeff {
				match = s
				break
			}
		}
		colorHex := "#fff4e6"
		if match != nil && match.ColorHex != "" {
			colorHex = match.ColorHex
		} else if zone.StarColorHex != "" {
			colorHex = zone.StarColorHex
		}
		radius := 1.0
		lum := 1.0
		if match != nil {
			if match.Radius != 0 {
				radius = match.Radius
			}
			if match.LumNum != 0 {
				lum = match.LumNum
			}
		}
		return ResolvedHostStar{StarTeff: zone.StarTeff, StarColorHex: colorHex, StarRadius: radius, StarLum: lum, Star: match}
	}

	// 3. Zone title matching
	if zone != nil && zone.Title != "" && len(stars) > 0 {
		if m := reStarTitle.FindStringSubmatch(zone.Title); len(m) == 2 {
			for i := range stars {
				if stars[i].Label == m[1] {
					s := &stars[i]
					return ResolvedHostStar{StarTeff: s.Teff, StarColorHex: s.ColorHex, StarRadius: s.Radius, StarLum: s.LumNum, Star: s}
				}
			}
		}
		if m := reCircTitle.FindStringSubmatch(zone.Title); len(m) == 2 {
			matched := make([]*StarNodeInput, 0)
			for i := range stars {
				if strings.Contains(m[1], stars[i].Label) {
					matched = append(matched, &stars[i])
				}
			}
			if len(matched) > 0 {
				totLum := 0.0
				weighted := 0.0
				lead := matched[0]
				for _, s := range matched {
					totLum += s.LumNum
					weighted += s.LumNum * s.Teff
					if s.LumNum > lead.LumNum {
						lead = s
					}
				}
				wTeff := float64(jsRound(weighted / math.Max(1e-6, totLum)))
				return ResolvedHostStar{StarTeff: wTeff, StarColorHex: lead.ColorHex, StarRadius: lead.Radius, StarLum: totLum, Star: lead}
			}
		}
	}

	// 4. planet.zoneIdx
	if planet != nil && planet.ZoneIdx != nil && *planet.ZoneIdx >= 0 && *planet.ZoneIdx < len(stars) {
		s := &stars[*planet.ZoneIdx]
		return ResolvedHostStar{StarTeff: s.Teff, StarColorHex: s.ColorHex, StarRadius: s.Radius, StarLum: s.LumNum, Star: s}
	}

	// 5. Fallback to primary star
	if len(stars) > 0 {
		s := &stars[0]
		return ResolvedHostStar{StarTeff: s.Teff, StarColorHex: s.ColorHex, StarRadius: s.Radius, StarLum: s.LumNum, Star: s}
	}
	return ResolvedHostStar{StarTeff: 5778, StarColorHex: "#fff4e6", StarRadius: 1.0, StarLum: 1.0}
}

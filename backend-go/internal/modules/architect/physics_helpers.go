package architect

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
)

var (
	parenRe    = regexp.MustCompile(`\s*\([^)]*\)`)
	sudarskyRe = regexp.MustCompile(`(?i)^Sudarsky\s+`)
)

func clampFloat(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampByte(n float64) int {
	v := int(math.Round(n))
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return v
}

// TeffToHex mirrors frontend `teffToHex` (6500 K = #ffffff).
func TeffToHex(teff float64, isBrownDwarf bool) string {
	t := teff
	if math.IsNaN(t) || math.IsInf(t, 0) {
		t = 5778
	}
	if t < 150 {
		t = 150
	}
	var r, g, b int
	switch {
	case t < 2250 || (isBrownDwarf && t < 2450):
		if t >= 1350 {
			w := clampFloat((t-1350)/900.0, 0, 1)
			r, g, b = clampByte(188+34*w), clampByte(36-4*w), clampByte(112-96*w)
		} else if t >= 550 {
			w := clampFloat((t-550)/800.0, 0, 1)
			r, g, b = clampByte(132+56*w), clampByte(58-22*w), clampByte(232-120*w)
		} else {
			w := clampFloat((t-180)/370.0, 0, 1)
			r, g, b = clampByte(82+50*w), clampByte(72-14*w), clampByte(238-6*w)
		}
	case math.Abs(t-6500) < 1e-3:
		r, g, b = 255, 255, 255
	case t > 6500:
		ratio := t / 6500.0
		r = clampByte(255 * math.Pow(ratio, -0.44))
		g = clampByte(255 * math.Pow(ratio, -0.25))
		if r < 115 {
			r = 115
		}
		if g < 158 {
			g = 158
		}
		b = 255
	default:
		u := clampFloat((t-2250)/4250.0, 0, 1)
		if t >= 3000 {
			r = 255
		} else {
			r = clampByte(222 + 33*((t-2250)/750.0))
		}
		g = clampByte(32 + 223*math.Pow(u, 0.72))
		b = clampByte(16 + 239*math.Pow(u, 1.92))
	}
	return fmt.Sprintf("#%02x%02x%02x", r, g, b)
}

func getThermalRegime(t float64) string {
	switch {
	case t > 800:
		return "Molten/Scorched"
	case t >= 500:
		return "Hot"
	case t > 350:
		return "Warm"
	case t >= 250:
		return "Temperate"
	case t >= 150:
		return "Cold"
	default:
		return "Frozen"
	}
}

func getHydrosphereClass(solvent string) string {
	s := strings.ToLower(solvent)
	switch {
	case strings.Contains(s, "nh3") || strings.Contains(s, "ammonia"):
		return "Ammonia"
	case strings.Contains(s, "ch4") || strings.Contains(s, "c2h6") || strings.Contains(s, "hydrocarbon") || strings.Contains(s, "methane"):
		return "Methane"
	case strings.Contains(s, "h2so4") || strings.Contains(s, "sulfuric"):
		return "Sulfuric"
	case strings.Contains(s, "so2") || strings.Contains(s, "sulfurous"):
		return "Sulfurous"
	case strings.Contains(s, "co2") || strings.Contains(s, "carbonic"):
		return "Carbonic"
	case strings.Contains(s, "magma") || strings.Contains(s, "silicate") || strings.Contains(s, "lava") || strings.Contains(s, "volcanic"):
		return "Volcanic"
	case strings.Contains(s, "h2o") || strings.Contains(s, "water") || strings.Contains(s, "aqueous") || strings.Contains(s, "aquatic"):
		return "Aquatic"
	default:
		return ""
	}
}

var gasCriticalPressures = map[string]float64{
	"CO2": 73.8, "H2O": 220.6, "SO2": 78.8, "NH3": 113.3, "CH4": 46.0,
	"N2": 33.9, "O2": 50.4, "H2": 13.0, "He": 2.27, "H2SO4": 80.0,
}

func deriveAtmosphereClassification(pressureBar *float64, gases OrderedGasMap, isGasGiant, isSupercritical bool) string {
	if isGasGiant {
		if gases.Val("CH4_NH3_H2O") > 0 || gases.Val("CH4") > 0 {
			return "Primary Neptunian Envelope"
		}
		return "Primary Jovian Envelope"
	}
	if isSupercritical || (gases.Val("H2O") >= 0.4 && (pressureBar == nil || *pressureBar >= 200)) {
		dom := "H2O"
		if gases.Val("CO2") >= 0.15 {
			dom = "H2O-CO2"
		}
		return fmt.Sprintf("Supercritical %s Envelope", dom)
	}
	if (pressureBar == nil || *pressureBar <= 0) && gases.Len() == 0 {
		return "Vacuum"
	}
	if pressureBar == nil || *pressureBar <= 0 {
		return "Continuous Fluid Envelope"
	}

	var filtered []OrderedGasEntry
	for _, e := range gases.Entries {
		if e.Value >= 0.005 {
			filtered = append(filtered, e)
		}
	}
	sort.SliceStable(filtered, func(i, j int) bool { return filtered[i].Value > filtered[j].Value })

	prominent := "Gas"
	domGas := ""
	if len(filtered) > 0 {
		domGas = filtered[0].Key
		if len(filtered) >= 2 && filtered[1].Value >= 0.08 {
			prominent = filtered[0].Key + "-" + filtered[1].Key
		} else {
			prominent = filtered[0].Key
		}
	}
	pCrit := 75.0
	if v, ok := gasCriticalPressures[domGas]; ok {
		pCrit = v
	}
	regime := "Moderate"
	switch {
	case *pressureBar >= pCrit:
		regime = "Supercritical"
	case *pressureBar > 5.0:
		regime = "Thick"
	case *pressureBar < 0.5:
		regime = "Thin"
	}
	return fmt.Sprintf("%s %s Atmosphere", regime, prominent)
}

func isSupercriticalHydro(t float64, hydro *RealisticHydrosphere, pressureBar *float64, fallback string) bool {
	hasSubcritLiq := hydro != nil &&
		hydro.Solvent != "" &&
		hydro.Solvent != "Supercritical H2O" &&
		!strings.Contains(strings.ToLower(hydro.Solvent), "supercritical") &&
		!strings.Contains(strings.ToLower(hydro.State), "supercritical") &&
		hydro.CoveragePct != nil && *hydro.CoveragePct > 0 &&
		t < 647.1
	isSubcritAtmo := pressureBar != nil && *pressureBar > 0 && *pressureBar < 220.6 && t < 647.1
	if hasSubcritLiq || isSubcritAtmo {
		return false
	}
	return (hydro != nil && (hydro.Solvent == "Supercritical H2O" || strings.Contains(hydro.State, "Supercritical"))) ||
		strings.Contains(fallback, "Supercritical") ||
		strings.Contains(fallback, "Water Giant") ||
		strings.Contains(fallback, "Steam World") ||
		strings.Contains(fallback, "Steam Moon")
}

func formatRockyBodyClass(t float64, hydro *RealisticHydrosphere, isMoon bool, massEarth, iceFrac float64, pressureBar *float64, gases OrderedGasMap, fallback string) string {
	if isSupercriticalHydro(t, hydro, pressureBar, fallback) {
		if isMoon {
			if t > 500 {
				return "Steam Moon"
			}
			return "Supercritical Water Moon"
		}
		if massEarth >= 10 {
			return "Water Giant"
		}
		if t > 500 {
			return "Steam World"
		}
		return "Supercritical Water World"
	}

	temp := getThermalRegime(t)
	tempClass := temp
	if temp == "Molten/Scorched" {
		tempClass = "Scorched"
	} else if temp == "Warm" {
		tempClass = "Hot"
	}

	suffix := "World"
	if isMoon {
		suffix = "Moon"
	} else if massEarth > 2.5 {
		suffix = "Super-Earth"
	}

	stateLower := ""
	solvLower := ""
	if hydro != nil {
		stateLower = strings.ToLower(hydro.State)
		solvLower = strings.ToLower(hydro.Solvent)
	}
	hasLiquid := hydro != nil &&
		hydro.Solvent != "" &&
		hydro.Solvent != "None" &&
		!strings.Contains(solvLower, "subsurface") &&
		(hydro.CoveragePct == nil || *hydro.CoveragePct > 0) &&
		!(strings.Contains(stateLower, "subsurface") && !strings.HasPrefix(stateLower, "surface")) &&
		!strings.Contains(stateLower, "no surface")

	is100Pct := hasLiquid &&
		((hydro.CoveragePct != nil && *hydro.CoveragePct == 100) ||
			strings.Contains(hydro.State, "100%") ||
			strings.Contains(hydro.State, "Global Surface Liquid"))

	isAirless := pressureBar == nil || *pressureBar <= 0.001
	isThickCO2 := pressureBar != nil && *pressureBar >= 5.0 && gases.Val("CO2") >= 0.45
	isHot := t >= 500
	if isThickCO2 && isHot && !hasLiquid {
		return "Venusian " + suffix
	}
	isGreenhouse := isThickCO2 && !isHot

	hydroClass := ""
	if hasLiquid {
		hydroClass = getHydrosphereClass(hydro.Solvent)
	} else if isAirless {
		hydroClass = "Airless"
	}

	compClass := ""
	if t > 800 {
		compClass = "Molten"
	} else if is100Pct || (hydroClass == "Aquatic" && (iceFrac >= 0.015 || strings.Contains(fallback, "Ocean") || strings.Contains(fallback, "Pelagic"))) {
		compClass = "Ocean"
	} else {
		isIcy := t < 273.15 && (iceFrac >= 0.15 || strings.Contains(fallback, "Ice") || strings.Contains(fallback, "Icy"))
		if isIcy {
			compClass = "Icy"
		} else if isMoon {
			compClass = "Rocky"
		} else {
			compClass = "Terrestrial"
		}
	}

	if compClass == "Molten" && hydroClass == "Volcanic" {
		hydroClass = ""
	}
	if compClass == "Molten" && tempClass == "Scorched" {
		tempClass = ""
	}
	if tempClass == "Frozen" && compClass == "Icy" {
		compClass = ""
	}
	if (hydroClass == "Methane" || hydroClass == "Ammonia") && compClass == "Icy" {
		compClass = ""
	}
	if hydroClass == "Methane" && tempClass == "Frozen" {
		tempClass = ""
	}

	var parts []string
	if tempClass != "" {
		parts = append(parts, tempClass)
	}
	if isGreenhouse {
		parts = append(parts, "Greenhouse")
	}
	if hydroClass != "" {
		parts = append(parts, hydroClass)
	}
	if compClass != "" {
		parts = append(parts, compClass)
	}
	parts = append(parts, suffix)
	return strings.Join(parts, " ")
}

func resolvePlanetClass(currentClass string, t float64, hydro *RealisticHydrosphere, massEarth, iceFrac float64, hasEnv bool, pressureBar *float64, gases OrderedGasMap) string {
	c := strings.TrimSpace(parenRe.ReplaceAllString(strings.Split(currentClass, "/")[0], ""))
	c = sudarskyRe.ReplaceAllString(c, "")
	if hasEnv || strings.Contains(c, "Gas Giant") || strings.Contains(c, "Hot Jupiter") || strings.Contains(c, "Gas Dwarf") {
		return c
	}
	if strings.Contains(c, "Ice Giant") || strings.Contains(c, "Neptune") {
		return c
	}
	return formatRockyBodyClass(t, hydro, false, massEarth, iceFrac, pressureBar, gases, c)
}

func resolveMoonClass(currentClass string, t float64, hydro *RealisticHydrosphere, iceFrac, massEarth float64, pressureBar *float64, gases OrderedGasMap) string {
	c := strings.TrimSpace(parenRe.ReplaceAllString(strings.Split(currentClass, "/")[0], ""))
	c = sudarskyRe.ReplaceAllString(c, "")
	return formatRockyBodyClass(t, hydro, true, massEarth, iceFrac, pressureBar, gases, c)
}

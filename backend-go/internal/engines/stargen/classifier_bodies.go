package stargen

import (
	"regexp"
	"strings"
)

var (
	parenSuffixRe    = regexp.MustCompile(`\s*\([^)]*\)`)
	sudarskyPrefixRe = regexp.MustCompile(`(?i)^Sudarsky\s+`)
)

func hasSubcriticalSurfaceLiquid(hydro *Hydrosphere, t float64) bool {
	if hydro == nil || hydro.Solvent == "" {
		return false
	}
	if hydro.Solvent == "Supercritical H2O" ||
		strings.Contains(strings.ToLower(hydro.Solvent), "supercritical") ||
		strings.Contains(strings.ToLower(hydro.State), "supercritical") {
		return false
	}
	cov := 0
	if hydro.CoveragePct != nil {
		cov = *hydro.CoveragePct
	}
	return cov > 0 && t < 647.1
}

func isSubcriticalAtmo(pressureBar *float64, t float64) bool {
	return pressureBar != nil && *pressureBar > 0 && *pressureBar < 220.6 && t < 647.1
}

// FormatRockyBodyClass implements the universal rocky planet/moon classification formula.
func FormatRockyBodyClass(
	t float64,
	hydro *Hydrosphere,
	isMoon bool,
	massEarth float64,
	iceFrac float64,
	pressureBar *float64,
	hasPressureArg bool,
	gases map[string]float64,
	fallbackClass string,
) string {
	hasSubLiq := hasSubcriticalSurfaceLiquid(hydro, t)
	isSubAtmo := hasPressureArg && isSubcriticalAtmo(pressureBar, t)

	if !hasSubLiq && !isSubAtmo &&
		((hydro != nil && (hydro.Solvent == "Supercritical H2O" || strings.Contains(hydro.State, "Supercritical"))) ||
			strings.Contains(fallbackClass, "Supercritical") ||
			strings.Contains(fallbackClass, "Water Giant") ||
			strings.Contains(fallbackClass, "Steam World") ||
			strings.Contains(fallbackClass, "Steam Moon")) {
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

	temp := GetThermalRegime(t)
	tempClass := temp
	switch temp {
	case "Molten/Scorched":
		tempClass = "Scorched"
	case "Warm":
		tempClass = "Hot"
	}

	suffix := "World"
	if isMoon {
		suffix = "Moon"
	} else if massEarth > 2.5 {
		suffix = "Super-Earth"
	}

	stateLower := ""
	solventLower := ""
	if hydro != nil {
		stateLower = strings.ToLower(hydro.State)
		solventLower = strings.ToLower(hydro.Solvent)
	}
	hasLiquid := hydro != nil &&
		hydro.Solvent != "" &&
		hydro.Solvent != "None" &&
		!strings.Contains(solventLower, "subsurface") &&
		(hydro.CoveragePct == nil || *hydro.CoveragePct > 0) &&
		!(strings.Contains(stateLower, "subsurface") && !strings.HasPrefix(stateLower, "surface")) &&
		!strings.Contains(stateLower, "no surface")

	is100Pct := hasLiquid && hydro != nil &&
		((hydro.CoveragePct != nil && *hydro.CoveragePct == 100) ||
			strings.Contains(hydro.State, "100%") ||
			strings.Contains(hydro.State, "Global Surface Liquid"))

	isAirless := (hasPressureArg && (pressureBar == nil || *pressureBar <= 0.001)) ||
		(!hasPressureArg && (strings.Contains(fallbackClass, "Airless") || strings.Contains(fallbackClass, "Vacuum")))

	co2Frac := 0.0
	if gases != nil {
		co2Frac = gases["CO2"]
	}
	isThickCO2 := (hasPressureArg && pressureBar != nil && *pressureBar >= 5.0 && co2Frac >= 0.45) ||
		(!hasPressureArg && (strings.Contains(fallbackClass, "Venusian") || strings.Contains(fallbackClass, "Dense CO2")))

	isHot := t >= 500
	if isThickCO2 && isHot && !hasLiquid {
		return "Venusian " + suffix
	}
	isGreenhouse := isThickCO2 && !isHot

	hydroClass := ""
	if hasLiquid && hydro != nil {
		hydroClass = GetHydrosphereClass(hydro.Solvent)
	} else if isAirless {
		hydroClass = "Airless"
	}

	compClass := ""
	if t > 800 {
		compClass = "Molten"
	} else if is100Pct ||
		(hydroClass == "Aquatic" &&
			(iceFrac >= 0.015 || strings.Contains(fallbackClass, "Ocean") || strings.Contains(fallbackClass, "Pelagic"))) {
		compClass = "Ocean"
	} else {
		isIcy := t < 273.15 &&
			(iceFrac >= 0.15 || strings.Contains(fallbackClass, "Ice") || strings.Contains(fallbackClass, "Icy"))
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

func cleanBaseClass(currentClass string) string {
	c := strings.Split(currentClass, "/")[0]
	c = parenSuffixRe.ReplaceAllString(c, "")
	c = strings.TrimSpace(c)
	return sudarskyPrefixRe.ReplaceAllString(c, "")
}

// ResolvePlanetClass systematically resolves a planet's canonical classification.
func ResolvePlanetClass(
	currentClass string,
	t float64,
	hydro *Hydrosphere,
	massEarth float64,
	iceFrac float64,
	isChth bool,
	hasEnv bool,
	pressureBar *float64,
	gases map[string]float64,
) string {
	_ = isChth
	c := cleanBaseClass(currentClass)

	if hasEnv || strings.Contains(c, "Gas Giant") || strings.Contains(c, "Hot Jupiter") || strings.Contains(c, "Gas Dwarf") {
		return c
	}
	if strings.Contains(c, "Ice Giant") || strings.Contains(c, "Neptune") {
		return c
	}

	hasSubLiq := hasSubcriticalSurfaceLiquid(hydro, t)
	isSubAtmo := isSubcriticalAtmo(pressureBar, t)

	if !hasSubLiq && !isSubAtmo &&
		((hydro != nil && (hydro.Solvent == "Supercritical H2O" || strings.Contains(hydro.State, "Supercritical"))) ||
			strings.Contains(c, "Supercritical") ||
			strings.Contains(c, "Water Giant") ||
			strings.Contains(c, "Steam World")) {
		if massEarth >= 10 {
			return "Water Giant"
		}
		if t > 500 {
			return "Steam World"
		}
		return "Supercritical Water World"
	}

	return FormatRockyBodyClass(t, hydro, false, massEarth, iceFrac, pressureBar, true, gases, c)
}

// ResolveMoonClass systematically resolves a moon's canonical classification.
func ResolveMoonClass(
	currentClass string,
	t float64,
	hydro *Hydrosphere,
	iceFrac float64,
	massEarth float64,
	pressureBar *float64,
	gases map[string]float64,
) string {
	c := cleanBaseClass(currentClass)

	hasSubLiq := hasSubcriticalSurfaceLiquid(hydro, t)
	isSubAtmo := isSubcriticalAtmo(pressureBar, t)

	if !hasSubLiq && !isSubAtmo &&
		((hydro != nil && (hydro.Solvent == "Supercritical H2O" || strings.Contains(hydro.State, "Supercritical"))) ||
			strings.Contains(c, "Supercritical") ||
			strings.Contains(c, "Water Giant") ||
			strings.Contains(c, "Steam World") ||
			strings.Contains(c, "Steam Moon")) {
		if t > 500 {
			return "Steam Moon"
		}
		return "Supercritical Water Moon"
	}

	return FormatRockyBodyClass(t, hydro, true, massEarth, iceFrac, pressureBar, true, gases, c)
}

package sector

import (
	"regexp"
	"sort"
	"strings"
)

// MKTeffPoint represents an entry on the Mamajek 2022 Morgan-Keenan Teff scale.
type MKTeffPoint struct {
	Class string  `json:"class"`
	Teff  float64 `json:"teff"`
}

// MKTeffGrid mirrors MK_TEFF_GRID in core/astrophysics/classifier.ts.
var MKTeffGrid = []MKTeffPoint{
	{"O2", 48000}, {"O3", 44000}, {"O5", 40000}, {"O8", 35000},
	{"B0", 31400}, {"B2", 22000}, {"B5", 15700}, {"B8", 12500},
	{"A0", 9700}, {"A2", 9000}, {"A5", 8180}, {"A7", 7850},
	{"F0", 7280}, {"F2", 7000}, {"F5", 6510}, {"F6", 6350}, {"F8", 6170},
	{"G0", 5930}, {"G1", 5860}, {"G2", 5770}, {"G5", 5660}, {"G8", 5440},
	{"K0", 5280}, {"K2", 5040}, {"K3", 4840}, {"K5", 4450}, {"K7", 4050},
	{"M0", 3850}, {"M1", 3700}, {"M2", 3550}, {"M3", 3410}, {"M4", 3200},
	{"M5", 3030}, {"M6", 2800}, {"M7", 2600}, {"M8", 2500}, {"M9", 2300},
}

// MorganKeenanResult mirrors MorganKeenanResult in types/astrophysics.ts.
type MorganKeenanResult struct {
	Full      string `json:"full"`
	Sub       string `json:"sub"`
	PillColor string `json:"pillColor,omitempty"`
}

// DeriveMorganKeenanClass mirrors deriveMorganKeenanClass in classifier.ts.
func DeriveMorganKeenanClass(teff, logL, radiusRsun float64, phase string) MorganKeenanResult {
	if strings.Contains(phase, "Black Hole") {
		return MorganKeenanResult{Full: "BH (Singularity)", Sub: "Stellar-Mass Black Hole", PillColor: "#000000"}
	}
	if strings.Contains(phase, "Neutron Star") {
		return MorganKeenanResult{Full: "NS (Degenerate)", Sub: "Pulsar / Neutron Star", PillColor: "#e0f2fe"}
	}
	if strings.Contains(phase, "White Dwarf") {
		return MorganKeenanResult{Full: "DA/DB VII", Sub: "Degenerate White Dwarf", PillColor: "#f0f9ff"}
	}

	subtype := "M9"
	if teff >= MKTeffGrid[0].Teff {
		subtype = "O2"
	} else {
		for i := 0; i < len(MKTeffGrid)-1; i++ {
			upper := MKTeffGrid[i]
			lower := MKTeffGrid[i+1]
			if teff <= upper.Teff && teff >= lower.Teff {
				mid := (upper.Teff + lower.Teff) / 2.0
				if teff >= mid {
					subtype = upper.Class
				} else {
					subtype = lower.Class
				}
				break
			}
		}
	}

	lumClass := "V"
	switch {
	case radiusRsun > 120 || logL > 4.8:
		if logL > 5.2 {
			lumClass = "Ia"
		} else {
			lumClass = "Ib"
		}
	case radiusRsun > 40 || (logL > 3.2 && teff < 5000):
		lumClass = "II"
	case radiusRsun > 8.0 || (logL > 1.8 && teff < 5200):
		lumClass = "III"
	case radiusRsun > 1.35 || (logL > 0.4 && teff < 6200 && strings.Contains(phase, "Subgiant")):
		if radiusRsun > 1.7 {
			lumClass = "IV"
		} else {
			lumClass = "IV-V"
		}
	case radiusRsun < 0.6 && teff < 4000:
		lumClass = "V"
	}

	fullClass := subtype + lumClass
	desc := fullClass + " Star"
	switch {
	case strings.Contains(lumClass, "IV"):
		desc = subtype + " Subgiant / Evolving Dwarf"
	case lumClass == "III":
		desc = subtype + " Giant"
	case lumClass == "V":
		desc = subtype + " Main Sequence Dwarf"
	case strings.Contains(lumClass, "I"):
		desc = subtype + " Supergiant"
	}
	return MorganKeenanResult{Full: fullClass, Sub: desc}
}

// GetThermalRegime mirrors getThermalRegime in classifier.ts.
func GetThermalRegime(T float64) string {
	if T > 800 {
		return "Molten/Scorched"
	}
	if T >= 500 {
		return "Hot"
	}
	if T > 350 {
		return "Warm"
	}
	if T >= 250 {
		return "Temperate"
	}
	if T >= 150 {
		return "Cold"
	}
	return "Frozen"
}

var gasCriticalPressures = map[string]float64{
	"CO2":   73.8,
	"H2O":   220.6,
	"SO2":   78.8,
	"NH3":   113.3,
	"CH4":   46.0,
	"N2":    33.9,
	"O2":    50.4,
	"H2":    13.0,
	"He":    2.27,
	"H2SO4": 80.0,
}

// DeriveAtmosphereClassification mirrors deriveAtmosphereClassification in classifier.ts.
func DeriveAtmosphereClassification(pressureBar *float64, gases map[string]float64, isGasGiant, isSupercritical bool) string {
	if isGasGiant {
		if gases["CH4_NH3_H2O"] > 0 || gases["CH4"] > 0 {
			return "Primary Neptunian Envelope"
		}
		return "Primary Jovian Envelope"
	}
	if isSupercritical || (gases["H2O"] >= 0.4 && (pressureBar == nil || *pressureBar >= 200)) {
		dominant := "H2O"
		if gases["CO2"] >= 0.15 {
			dominant = "H2O-CO2"
		}
		return "Supercritical " + dominant + " Envelope"
	}
	if (pressureBar == nil || *pressureBar <= 0) && len(gases) == 0 {
		return "Vacuum"
	}
	if pressureBar == nil || *pressureBar <= 0 {
		return "Continuous Fluid Envelope"
	}

	type kv struct {
		k string
		v float64
	}
	var sorted []kv
	for k, v := range gases {
		if v >= 0.005 {
			sorted = append(sorted, kv{k: k, v: v})
		}
	}
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].v == sorted[j].v {
			return sorted[i].k < sorted[j].k
		}
		return sorted[i].v > sorted[j].v
	})

	prominentChem := "Gas"
	dominantGas := ""
	if len(sorted) > 0 {
		dominantGas = sorted[0].k
		if len(sorted) >= 2 && sorted[1].v >= 0.08 {
			prominentChem = sorted[0].k + "-" + sorted[1].k
		} else {
			prominentChem = sorted[0].k
		}
	}

	pCrit, ok := gasCriticalPressures[dominantGas]
	if !ok {
		pCrit = 75.0
	}

	regime := "Moderate"
	if *pressureBar >= pCrit {
		regime = "Supercritical"
	} else if *pressureBar > 5.0 {
		regime = "Thick"
	} else if *pressureBar < 0.5 {
		regime = "Thin"
	}
	return regime + " " + prominentChem + " Atmosphere"
}

// GetHydrosphereClass mirrors getHydrosphereClass in classifier.ts.
func GetHydrosphereClass(solvent string) string {
	if solvent == "" {
		return ""
	}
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

func hasSupercriticalHydro(T float64, hydro *Hydrosphere, pressureBar *float64, fallbackClass string) bool {
	hasSubcritLiquid := false
	if hydro != nil && hydro.Solvent != "" && hydro.Solvent != "Supercritical H2O" &&
		!strings.Contains(strings.ToLower(hydro.Solvent), "supercritical") &&
		!strings.Contains(strings.ToLower(hydro.State), "supercritical") &&
		hydro.CoveragePct != nil && *hydro.CoveragePct > 0 && T < 647.1 {
		hasSubcritLiquid = true
	}
	isSubcritAtmo := pressureBar != nil && *pressureBar > 0 && *pressureBar < 220.6 && T < 647.1
	if hasSubcritLiquid || isSubcritAtmo {
		return false
	}
	return (hydro != nil && (hydro.Solvent == "Supercritical H2O" || strings.Contains(hydro.State, "Supercritical"))) ||
		strings.Contains(fallbackClass, "Supercritical") ||
		strings.Contains(fallbackClass, "Water Giant") ||
		strings.Contains(fallbackClass, "Steam World") ||
		strings.Contains(fallbackClass, "Steam Moon")
}

// FormatRockyBodyClass mirrors formatRockyBodyClass in classifier.ts.
func FormatRockyBodyClass(
	T float64,
	hydro *Hydrosphere,
	isMoon bool,
	massEarth, iceFrac float64,
	pressureBar *float64,
	gases map[string]float64,
	fallbackClass string,
) string {
	if hasSupercriticalHydro(T, hydro, pressureBar, fallbackClass) {
		if isMoon {
			if T > 500 {
				return "Steam Moon"
			}
			return "Supercritical Water Moon"
		}
		if massEarth >= 10 {
			return "Water Giant"
		}
		if T > 500 {
			return "Steam World"
		}
		return "Supercritical Water World"
	}

	temp := GetThermalRegime(T)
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
	solventLower := ""
	if hydro != nil {
		stateLower = strings.ToLower(hydro.State)
		solventLower = strings.ToLower(hydro.Solvent)
	}
	hasLiquid := hydro != nil && hydro.Solvent != "" && hydro.Solvent != "None" &&
		!strings.Contains(solventLower, "subsurface") &&
		(hydro.CoveragePct == nil || *hydro.CoveragePct > 0) &&
		!(strings.Contains(stateLower, "subsurface") && !strings.HasPrefix(stateLower, "surface")) &&
		!strings.Contains(stateLower, "no surface")

	is100Pct := hasLiquid && ((hydro.CoveragePct != nil && *hydro.CoveragePct == 100) ||
		strings.Contains(hydro.State, "100%") ||
		strings.Contains(hydro.State, "Global Surface Liquid"))

	isAirless := pressureBar == nil || *pressureBar <= 0.001
	isThickCO2 := pressureBar != nil && *pressureBar >= 5.0 && gases["CO2"] >= 0.45
	isHot := T >= 500

	if isThickCO2 && isHot && !hasLiquid {
		return "Venusian " + suffix
	}
	isGreenhouse := isThickCO2 && !isHot

	hydroClass := ""
	if hasLiquid {
		hydroClass = GetHydrosphereClass(hydro.Solvent)
	} else if isAirless {
		hydroClass = "Airless"
	}

	compClass := ""
	if T > 800 {
		compClass = "Molten"
	} else if is100Pct || (hydroClass == "Aquatic" && (iceFrac >= 0.015 || strings.Contains(fallbackClass, "Ocean") || strings.Contains(fallbackClass, "Pelagic"))) {
		compClass = "Ocean"
	} else {
		isIcy := T < 273.15 && (iceFrac >= 0.15 || strings.Contains(fallbackClass, "Ice") || strings.Contains(fallbackClass, "Icy"))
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

var (
	reParens   = regexp.MustCompile(`\s*\([^)]*\)`)
	reSudarsky = regexp.MustCompile(`(?i)^Sudarsky\s+`)
)

func cleanClassStr(s string) string {
	c := strings.SplitN(s, "/", 2)[0]
	c = strings.TrimSpace(reParens.ReplaceAllString(c, ""))
	return reSudarsky.ReplaceAllString(c, "")
}

// ResolvePlanetClass mirrors resolvePlanetClass in classifier.ts.
func ResolvePlanetClass(
	currentClass string,
	T float64,
	hydro *Hydrosphere,
	massEarth, iceFrac float64,
	hasEnv bool,
	pressureBar *float64,
	gases map[string]float64,
) string {
	c := cleanClassStr(currentClass)
	if hasEnv || strings.Contains(c, "Gas Giant") || strings.Contains(c, "Hot Jupiter") || strings.Contains(c, "Gas Dwarf") {
		return c
	}
	if strings.Contains(c, "Ice Giant") || strings.Contains(c, "Neptune") {
		return c
	}
	if hasSupercriticalHydro(T, hydro, pressureBar, c) {
		if massEarth >= 10 {
			return "Water Giant"
		}
		if T > 500 {
			return "Steam World"
		}
		return "Supercritical Water World"
	}
	return FormatRockyBodyClass(T, hydro, false, massEarth, iceFrac, pressureBar, gases, c)
}

// ResolveMoonClass mirrors resolveMoonClass in classifier.ts.
func ResolveMoonClass(
	currentClass string,
	T float64,
	hydro *Hydrosphere,
	iceFrac, massEarth float64,
	pressureBar *float64,
	gases map[string]float64,
) string {
	c := cleanClassStr(currentClass)
	if hasSupercriticalHydro(T, hydro, pressureBar, c) {
		if T > 500 {
			return "Steam Moon"
		}
		return "Supercritical Water Moon"
	}
	return FormatRockyBodyClass(T, hydro, true, massEarth, iceFrac, pressureBar, gases, c)
}

package stargen

import (
	"sort"
	"strings"
)

// MKTeffPoint maps a Morgan-Keenan spectral subtype to effective temperature.
type MKTeffPoint struct {
	Class string
	Teff  float64
}

// MKTeffGrid is the Mamajek 2022 dwarf temperature scale.
var MKTeffGrid = []MKTeffPoint{
	{"O2", 48000}, {"O3", 44000}, {"O5", 40000}, {"O8", 35000},
	{"B0", 31400}, {"B2", 22000}, {"B5", 15700}, {"B8", 12500},
	{"A0", 9700}, {"A2", 9000}, {"A5", 8180}, {"A7", 7850},
	{"F0", 7280}, {"F2", 7000}, {"F5", 6510}, {"F6", 6350}, {"F8", 6170},
	{"G0", 5930}, {"G1", 5860}, {"G2", 5770}, {"G5", 5660}, {"G8", 5440},
	{"K0", 5280}, {"K2", 5040}, {"K3", 4840}, {"K5", 4450}, {"K7", 4050},
	{"M0", 3850}, {"M1", 3700}, {"M2", 3550}, {"M3", 3410},
	{"M4", 3200}, {"M5", 3030}, {"M6", 2800}, {"M7", 2600},
	{"M8", 2500}, {"M9", 2300},
}

// DeriveMorganKeenanClass derives MK spectral class & Yerkes luminosity class.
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
	descriptive := fullClass + " Star"
	switch {
	case strings.Contains(lumClass, "IV"):
		descriptive = subtype + " Subgiant / Evolving Dwarf"
	case lumClass == "III":
		descriptive = subtype + " Giant"
	case lumClass == "V":
		descriptive = subtype + " Main Sequence Dwarf"
	case strings.Contains(lumClass, "I"):
		descriptive = subtype + " Supergiant"
	}

	return MorganKeenanResult{Full: fullClass, Sub: descriptive}
}

// GetThermalRegime returns the standard thermal classification band for T (Kelvin).
func GetThermalRegime(t float64) string {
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

// GetOceanChemicalName maps hydrosphere solvent strings to canonical chemical names.
func GetOceanChemicalName(solvent string) string {
	if solvent == "" {
		return "Aqueous"
	}
	s := strings.ToLower(solvent)
	switch {
	case strings.Contains(s, "supercritical"):
		return "Supercritical Aqueous"
	case strings.Contains(s, "brine") || strings.Contains(s, "perchlorate") || strings.Contains(s, "nacl"):
		return "Aqueous"
	case strings.Contains(s, "nh3") || strings.Contains(s, "ammonia"):
		return "Ammonia"
	case strings.Contains(s, "ch4") || strings.Contains(s, "c2h6") || strings.Contains(s, "hydrocarbon") || strings.Contains(s, "methane"):
		return "Methane"
	case strings.Contains(s, "h2so4") || strings.Contains(s, "sulfuric"):
		return "Sulfuric Acid"
	case strings.Contains(s, "so2"):
		return "SO2"
	case strings.Contains(s, "co2"):
		return "CO2"
	case strings.Contains(s, "magma") || strings.Contains(s, "silicate") || strings.Contains(s, "lava"):
		return "Magma"
	case strings.Contains(s, "h2o") || strings.Contains(s, "water"):
		return "Aqueous"
	default:
		return solvent
	}
}

// FormatSolventName returns a human-readable solvent label.
func FormatSolventName(solvent string) string {
	if solvent == "" {
		return "None"
	}
	s := strings.ToLower(solvent)
	switch {
	case strings.Contains(s, "perchlorate"):
		return "Brine Water (H2O + Perchlorates)"
	case strings.Contains(s, "brine") || strings.Contains(s, "nacl") || strings.Contains(s, "mgso4"):
		return "Brine Water (H2O + Salts)"
	case strings.Contains(s, "nh3") || strings.Contains(s, "ammonia"):
		return "Ammonia"
	case strings.Contains(s, "ch4") || strings.Contains(s, "c2h6") || strings.Contains(s, "hydrocarbon") || strings.Contains(s, "methane"):
		return "Methane"
	case strings.Contains(s, "h2so4") || strings.Contains(s, "sulfuric"):
		return "Sulfuric Acid"
	case strings.Contains(s, "so2") || strings.Contains(s, "sulfurous"):
		return "SO2"
	case strings.Contains(s, "co2") || strings.Contains(s, "carbonic"):
		return "CO2"
	case strings.Contains(s, "magma") || strings.Contains(s, "silicate") || strings.Contains(s, "lava") || strings.Contains(s, "volcanic"):
		return "Magma"
	case strings.Contains(s, "supercritical"):
		return "Supercritical Water"
	case strings.Contains(s, "h2o") || strings.Contains(s, "water") || strings.Contains(s, "aqueous") || strings.Contains(s, "aquatic"):
		return "Water"
	default:
		return solvent
	}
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

// canonicalGasOrder mirrors JS insertion order in rebuildGases / vapor builders
// so tie-breaking during gas sorting matches V8 stable sort deterministically.
var canonicalGasOrder = map[string]int{
	"CO2":         1,
	"N2":          2,
	"H2":          3,
	"He":          4,
	"O2":          5,
	"H2O":         6,
	"CH4":         7,
	"NH3":         8,
	"SO2":         9,
	"H2SO4":       10,
	"SiO":         11,
	"SO":          12,
	"Na_K":        13,
	"Fe_Mg":       14,
	"CH4_NH3_H2O": 15,
}

func gasOrderRank(k string) int {
	if r, ok := canonicalGasOrder[k]; ok {
		return r
	}
	return 100
}

// DeriveAtmosphereClassification derives canonical atmosphere labels matching classifier.ts.
func DeriveAtmosphereClassification(
	pressureBar *float64,
	gases map[string]float64,
	isGasGiant bool,
	isSupercritical bool,
) string {
	if isGasGiant {
		if gases["CH4_NH3_H2O"] != 0 || gases["CH4"] != 0 {
			return "Primary Neptunian Envelope"
		}
		return "Primary Jovian Envelope"
	}
	pVal := 0.0
	hasPressure := pressureBar != nil
	if hasPressure {
		pVal = *pressureBar
	}
	if isSupercritical || (gases["H2O"] >= 0.4 && (!hasPressure || pVal >= 200)) {
		dominant := "H2O"
		if gases["CO2"] >= 0.15 {
			dominant = "H2O-CO2"
		}
		return "Supercritical " + dominant + " Envelope"
	}
	if (!hasPressure || pVal <= 0) && len(gases) == 0 {
		return "Vacuum"
	}
	if !hasPressure || pVal <= 0 {
		return "Continuous Fluid Envelope"
	}

	type kv struct {
		key  string
		frac float64
	}
	var sorted []kv
	for k, frac := range gases {
		if frac >= 0.005 {
			sorted = append(sorted, kv{key: k, frac: frac})
		}
	}
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].frac != sorted[j].frac {
			return sorted[i].frac > sorted[j].frac
		}
		ri, rj := gasOrderRank(sorted[i].key), gasOrderRank(sorted[j].key)
		if ri != rj {
			return ri < rj
		}
		return sorted[i].key < sorted[j].key
	})

	prominentChem := ""
	dominantGas := ""
	if len(sorted) > 0 {
		dominantGas = sorted[0].key
		if len(sorted) >= 2 && sorted[1].frac >= 0.08 {
			prominentChem = sorted[0].key + "-" + sorted[1].key
		} else {
			prominentChem = sorted[0].key
		}
	}
	if prominentChem == "" {
		prominentChem = "Gas"
	}

	pCrit, ok := gasCriticalPressures[dominantGas]
	if !ok {
		pCrit = 75.0
	}

	regime := "Moderate"
	switch {
	case pVal >= pCrit:
		regime = "Supercritical"
	case pVal > 5.0:
		regime = "Thick"
	case pVal < 0.5:
		regime = "Thin"
	}
	return regime + " " + prominentChem + " Atmosphere"
}

// GetHydrosphereClass maps a solvent string to its canonical adjective.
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

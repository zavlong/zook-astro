package sector

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// AtmospherePreset mirrors ATMOSPHERE_PRESETS entries in systemEditorPhysics.ts.
type AtmospherePreset struct {
	PressureBar float64            `json:"pressureBar"`
	Albedo      float64            `json:"albedo,omitempty"`
	Gases       map[string]float64 `json:"gases"`
}

// AtmospherePresets mirrors ATMOSPHERE_PRESETS in systemEditorPhysics.ts.
var AtmospherePresets = map[string]AtmospherePreset{
	"Airless Vacuum":                         {PressureBar: 0, Albedo: 0.14, Gases: map[string]float64{}},
	"Trace / Exosphere":                      {PressureBar: 0.001, Albedo: 0.16, Gases: map[string]float64{"CO2": 0.6, "N2": 0.25, "Ar": 0.15}},
	"Thin Carbon Dioxide (Martian)":          {PressureBar: 0.008, Albedo: 0.22, Gases: map[string]float64{"CO2": 0.953, "N2": 0.027, "Ar": 0.016, "O2": 0.004}},
	"Nitrogen-Oxygen (Earth-like)":           {PressureBar: 1.013, Albedo: 0.3, Gases: map[string]float64{"N2": 0.7808, "O2": 0.2095, "Ar": 0.0093, "CO2": 0.0004}},
	"Dense Carbon Dioxide (Venusian)":        {PressureBar: 92.0, Albedo: 0.75, Gases: map[string]float64{"CO2": 0.965, "N2": 0.035}},
	"Hydrogen-Helium (Jovian)":               {PressureBar: 10.0, Albedo: 0.52, Gases: map[string]float64{"H2": 0.75, "He": 0.24, "CH4": 0.01}},
	"Primary Neptunian Envelope":             {PressureBar: 15.0, Albedo: 0.35, Gases: map[string]float64{"H2": 0.72, "He": 0.23, "CH4": 0.035, "NH3": 0.015}},
	"Methane-Nitrogen (Cryogenic Titan-like)": {PressureBar: 1.45, Albedo: 0.22, Gases: map[string]float64{"N2": 0.942, "CH4": 0.056, "H2": 0.002}},
	"Ammonia-Water (Reducing)":               {PressureBar: 2.4, Albedo: 0.38, Gases: map[string]float64{"N2": 0.68, "NH3": 0.18, "CH4": 0.08, "H2O": 0.04, "H2": 0.02}},
	"Sulfur Dioxide & Volcanic":              {PressureBar: 1.8, Albedo: 0.42, Gases: map[string]float64{"SO2": 0.58, "CO2": 0.3, "N2": 0.08, "H2S": 0.04}},
	"Supercritical Steam-CO2 Envelope":       {PressureBar: 260.0, Albedo: 0.62, Gases: map[string]float64{"H2O": 0.72, "CO2": 0.22, "N2": 0.06}},
	"Silicate & Alkali Rock-Vapor Exosphere": {PressureBar: 0.08, Albedo: 0.08, Gases: map[string]float64{"SiO": 0.48, "O2": 0.25, "Na_K": 0.22, "Fe_Mg": 0.05}},
}

// IsNoOceanSolvent mirrors isNoOceanSolvent in systemEditorPhysics.ts.
func IsNoOceanSolvent(solvent string) bool {
	s := strings.ToLower(strings.TrimSpace(solvent))
	return s == "" || s == "none" || strings.HasPrefix(s, "none ") || strings.Contains(s, "no ocean")
}

// EnsureNormalizedGasRecord mirrors ensureNormalizedGasRecord in systemEditorPhysics.ts.
func EnsureNormalizedGasRecord(gases map[string]float64) map[string]float64 {
	out := make(map[string]float64)
	if len(gases) == 0 {
		return out
	}
	maxVal := 0.0
	sumVal := 0.0
	valid := make(map[string]float64, len(gases))
	for k, v := range gases {
		if strings.TrimSpace(k) == "" || math.IsNaN(v) || v < 0 {
			continue
		}
		valid[k] = v
		if v > maxVal {
			maxVal = v
		}
		sumVal += v
	}
	if len(valid) == 0 {
		return out
	}
	scale := 1.0
	if maxVal > 1.001 || sumVal > 1.5 {
		scale = 0.01
	}
	for k, v := range valid {
		out[k] = RoundFixed(v*scale, 5)
	}
	return out
}

// NormalizeGasesTo100 mirrors normalizeGasesTo100 in systemEditorPhysics.ts.
func NormalizeGasesTo100(gases map[string]float64) map[string]float64 {
	clean := EnsureNormalizedGasRecord(gases)
	if len(clean) == 0 {
		return clean
	}
	total := 0.0
	for _, v := range clean {
		if v > 0 {
			total += v
		}
	}
	if total <= 0 {
		return clean
	}
	out := make(map[string]float64, len(clean))
	for k, v := range clean {
		out[k] = RoundFixed(math.Max(0, v)/total, 4)
	}
	return out
}

// ComputeGreenhouseWarming mirrors computeGreenhouseWarming in systemEditorPhysics.ts.
func ComputeGreenhouseWarming(pressureBar *float64, gases map[string]float64, teq, grav float64) float64 {
	if pressureBar == nil || *pressureBar <= 0.0001 {
		return 0
	}
	if teq == 0 {
		teq = 255
	}
	if grav == 0 {
		grav = 1.0
	}
	pTot := *pressureBar
	norm := EnsureNormalizedGasRecord(gases)
	pCO2 := pTot * norm["CO2"]
	pN2 := pTot * norm["N2"]
	pH2 := pTot * norm["H2"]
	pCH4 := pTot * norm["CH4"]
	h2oFrac, hasH2O := norm["H2O"]
	if !hasH2O {
		h2oFrac = 0.004
	}
	pH2O := pTot * h2oFrac
	pNH3 := pTot * norm["NH3"]
	pSO2 := pTot * norm["SO2"]

	pActive := math.Max(1e-5, pTot)
	gFactor := math.Pow(1.0/Clamp(grav, 0.08, 4.0), 0.16)
	pBroad := math.Min(1.0, math.Pow(pActive/0.035, 0.42))
	ciaBroad := math.Pow(math.Max(0.05, pActive)/math.Max(0.05, pCO2), 0.12)

	band := func(p, coeff, denom float64) float64 {
		if p <= 0 {
			return 0
		}
		return coeff * math.Log(1+(p*gFactor)/denom) * pBroad
	}
	bCO2 := band(pCO2, 3.8, 0.00012)
	bH2O := band(pH2O, 9.2, 0.001)
	bCH4 := band(pCH4, 5.2, 0.002)
	bNH3 := band(pNH3, 8.5, 0.0008)
	bSO2 := band(pSO2, 6.8, 0.001)

	bandOverlap := math.Pow(
		math.Pow(bCO2, 1.4)+math.Pow(bH2O, 1.4)+math.Pow(bCH4, 1.4)+math.Pow(bNH3, 1.4)+math.Pow(bSO2, 1.4),
		1.0/1.4,
	)

	contCO2 := 0.0
	if pCO2 > 0 {
		contCO2 = 13.5 * math.Pow(pCO2*gFactor, 0.75) * ciaBroad
	}
	contH2O := 0.0
	if pH2O > 0 {
		contH2O = 22.0 * math.Pow(pH2O*gFactor, 0.58)
	}
	ciaH2 := 0.0
	if pH2 > 0 {
		ciaH2 = 38.0 * math.Pow(pH2*gFactor, 0.65) * math.Pow(1+0.35*pN2+0.5*pCO2, 0.2)
	}
	ciaN2 := 0.0
	if pN2 >= 0.5 {
		ciaN2 = 2.4 * math.Pow(pN2*gFactor, 0.8)
	}

	tempScale := Clamp(math.Pow(math.Max(50, teq)/255.0, 0.32), 0.58, 1.28)
	rawGH := (bandOverlap + contCO2 + contH2O + ciaH2 + ciaN2) * tempScale
	return RoundFixed(Clamp(rawGH, 0, 720), 1)
}

// FormatCleanNumber mirrors formatCleanNumber in systemEditorPhysics.ts.
func FormatCleanNumber(val float64, maxSigFigs int) float64 {
	if math.IsNaN(val) || math.IsInf(val, 0) || val == 0 {
		return 0
	}
	if maxSigFigs <= 0 {
		maxSigFigs = 4
	}
	if math.Abs(val) >= 100 {
		return RoundFixed(val, 1)
	}
	if math.Abs(val) >= 1 {
		return RoundFixed(val, 3)
	}
	s := strconv.FormatFloat(val, 'g', maxSigFigs, 64)
	if parsed, err := strconv.ParseFloat(s, 64); err == nil {
		return parsed
	}
	return val
}

// InferredStar holds inferred mass/Teff/radius/lum from a spectral class string.
type InferredStar struct {
	Mass   float64
	Teff   float64
	Radius float64
	Lum    float64
}

var reSpectralPrefix = regexp.MustCompile(`^([OBAFGKMLTY])\s*(\d(?:\.\d)?)?`)

// InferStarFromSpectralClass mirrors inferStarFromSpectralClass in systemEditorPhysics.ts.
func InferStarFromSpectralClass(spectralType, category string) *InferredStar {
	sp := strings.ToUpper(strings.TrimSpace(spectralType))
	if sp == "" {
		return nil
	}
	if strings.Contains(sp, "BH") || strings.Contains(category, "Black Hole") {
		return &InferredStar{Mass: 8.5, Teff: 25000, Radius: 0.0001, Lum: 0.0001}
	}
	if strings.Contains(sp, "NS") || strings.Contains(sp, "PSR") || strings.Contains(category, "Neutron") {
		return &InferredStar{Mass: 1.45, Teff: 60000, Radius: 0.00002, Lum: 0.001}
	}
	if strings.Contains(sp, "WD") || strings.HasPrefix(sp, "D") || strings.Contains(category, "White Dwarf") {
		return &InferredStar{Mass: 0.62, Teff: 12500, Radius: 0.012, Lum: 0.003}
	}

	m := reSpectralPrefix.FindStringSubmatch(sp)
	if m == nil {
		return nil
	}
	letter := m[1]
	sub := 5.0
	if m[2] != "" {
		if parsed, err := strconv.ParseFloat(m[2], 64); err == nil {
			sub = parsed
		}
	}
	frac := Clamp(sub, 0, 9.9) / 10.0

	type lr struct{ mMax, mMin, tMax, tMin float64 }
	ranges := map[string]lr{
		"O": {45.0, 16.0, 46000, 30000},
		"B": {15.5, 2.1, 29500, 10000},
		"A": {2.05, 1.4, 9800, 7400},
		"F": {1.38, 1.05, 7350, 6000},
		"G": {1.04, 0.82, 5950, 5250},
		"K": {0.81, 0.48, 5200, 3900},
		"M": {0.47, 0.08, 3850, 2350},
		"L": {0.075, 0.05, 2200, 1350},
		"T": {0.048, 0.025, 1300, 600},
		"Y": {0.024, 0.012, 550, 300},
	}
	r, ok := ranges[letter]
	if !ok {
		return nil
	}
	teff := JSRound(r.tMax - frac*(r.tMax-r.tMin))
	mass := RoundFixed(r.mMax*math.Pow(r.mMin/r.mMax, frac), 3)

	exactKey := letter + strconv.Itoa(int(math.Floor(sub)))
	resolvedTeff := teff
	for _, g := range MKTeffGrid {
		if g.Class == exactKey {
			resolvedTeff = g.Teff
			break
		}
	}
	return &InferredStar{Mass: mass, Teff: resolvedTeff}
}

// StarBlankFieldFlags mirrors StarBlankFieldFlags in systemEditorPhysics.ts.
type StarBlankFieldFlags struct {
	SpectralTypeBlank bool `json:"spectralTypeBlank,omitempty"`
	MassBlank         bool `json:"massBlank,omitempty"`
	RadiusBlank       bool `json:"radiusBlank,omitempty"`
	TeffBlank         bool `json:"teffBlank,omitempty"`
	LumBlank          bool `json:"lumBlank,omitempty"`
}

// AutoFillBlankStarFields mirrors autoFillBlankStarFields in systemEditorPhysics.ts.
func AutoFillBlankStarFields(star StarNode, sysAge, sysFeh float64, flags StarBlankFieldFlags) StarNode {
	updated := star
	isSpBlank := flags.SpectralTypeBlank || strings.TrimSpace(updated.SpectralType) == ""
	isMassBlank := flags.MassBlank || updated.Mass <= 0
	isRadBlank := flags.RadiusBlank || updated.Radius <= 0
	isTeffBlank := flags.TeffBlank || updated.Teff <= 0
	isLumBlank := flags.LumBlank || updated.LumNum <= 0

	var spInferred *InferredStar
	if !isSpBlank {
		spInferred = InferStarFromSpectralClass(updated.SpectralType, updated.Category)
	}
	if isMassBlank {
		switch {
		case spInferred != nil:
			updated.Mass = spInferred.Mass
		case !isLumBlank && updated.LumNum > 0:
			updated.Mass = RoundFixed(Clamp(math.Pow(updated.LumNum, 1.0/3.8), 0.08, 80), 3)
		case !isTeffBlank && updated.Teff > 0:
			updated.Mass = RoundFixed(Clamp(math.Pow(updated.Teff/5778.0, 1.8), 0.08, 60), 3)
		default:
			updated.Mass = 1.0
		}
	}

	label := updated.Label
	if label == "" {
		label = "A"
	}
	baseline := GetStarStats(math.Max(0.015, updated.Mass), sysAge, sysFeh, label)

	if isTeffBlank {
		if !isLumBlank && !isRadBlank && updated.LumNum > 0 && updated.Radius > 0 {
			updated.Teff = JSRound(5778 * math.Pow(updated.LumNum/(updated.Radius*updated.Radius), 0.25))
		} else if spInferred != nil {
			updated.Teff = spInferred.Teff
		} else {
			updated.Teff = baseline.Teff
		}
	}

	if isRadBlank && !isLumBlank {
		r := math.Sqrt(updated.LumNum) * math.Pow(5778.0/math.Max(300, updated.Teff), 2)
		updated.Radius = FormatCleanNumber(math.Max(0.00001, r), 4)
	} else if isLumBlank && !isRadBlank {
		l := updated.Radius * updated.Radius * math.Pow(math.Max(300, updated.Teff)/5778.0, 4)
		updated.LumNum = FormatCleanNumber(math.Max(1e-6, l), 4)
		updated.Lum = updated.LumNum
	} else if isRadBlank && isLumBlank {
		updated.Radius = FormatCleanNumber(baseline.Radius, 4)
		l := updated.Radius * updated.Radius * math.Pow(math.Max(300, updated.Teff)/5778.0, 4)
		if !isTeffBlank {
			updated.LumNum = FormatCleanNumber(l, 4)
		} else {
			updated.LumNum = FormatCleanNumber(baseline.LumNum, 4)
		}
		updated.Lum = updated.LumNum
	} else {
		updated.Radius = FormatCleanNumber(updated.Radius, 4)
		updated.LumNum = FormatCleanNumber(updated.LumNum, 4)
		updated.Lum = updated.LumNum
	}

	if isSpBlank {
		if !isMassBlank && isTeffBlank && isRadBlank && isLumBlank {
			updated.SpectralType = baseline.SpectralType
			updated.Category = baseline.Category
		} else {
			cat := updated.Category
			if cat == "" {
				cat = baseline.Category
			}
			mk := DeriveMorganKeenanClass(updated.Teff, math.Log10(math.Max(1e-6, updated.LumNum)), updated.Radius, cat)
			updated.SpectralType = strings.Fields(mk.Full)[0]
		}
	}

	updated.LogG = RoundFixed(4.438+math.Log10(math.Max(0.01, updated.Mass))-2.0*math.Log10(math.Max(1e-5, updated.Radius)), 2)
	updated.ColorHex = TeffToHex(updated.Teff, false)
	return updated
}

// AutoCalculateStarFromMassAge mirrors autoCalculateStarFromMassAge in systemEditorPhysics.ts.
func AutoCalculateStarFromMassAge(star StarNode, sysAge, sysFeh float64) StarNode {
	currentMass := star.Mass
	if currentMass <= 0 {
		currentMass = 1.0
	}
	currentMass = math.Max(0.015, currentMass)
	label := star.Label
	if label == "" {
		label = "A"
	}
	computed := GetStarStats(currentMass, sysAge, sysFeh, label)
	out := star
	out.Mass = RoundFixed(currentMass, 3)
	out.Radius = FormatCleanNumber(computed.Radius, 4)
	out.Teff = JSRound(computed.Teff)
	out.LumNum = FormatCleanNumber(computed.LumNum, 4)
	out.Lum = out.LumNum
	out.LogG = RoundFixed(computed.LogG, 2)
	out.SpectralType = computed.SpectralType
	out.Category = computed.Category
	out.ColorHex = computed.ColorHex
	return out
}

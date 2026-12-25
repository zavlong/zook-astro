package stargen

import (
	"fmt"
	"math"
)

// BlackHoleTimeDilationState models coordinate-time speedup near an event horizon.
type BlackHoleTimeDilationState struct {
	Active       bool    `json:"active"`
	Factor       float64 `json:"factor"`
	ProperRate   float64 `json:"properRate"`
	DistanceInRs float64 `json:"distanceInRs"`
	BHLabel      string  `json:"bhLabel"`
	IsSMBH       bool    `json:"isSMBH"`
}

// ComputeBlackHoleTimeDilation computes the gravitational time dilation multiplier
// matching blackHolePhysics.ts.
func ComputeBlackHoleTimeDilation(
	distScene float64,
	visualRadius float64,
	isSMBH bool,
	bhLabel string,
) BlackHoleTimeDilationState {
	safeRadius := math.Max(1e-6, visualRadius)
	u := math.Max(1.0025, distScene/safeRadius)

	if u >= 16 {
		return BlackHoleTimeDilationState{
			Active:       false,
			Factor:       1,
			ProperRate:   1,
			DistanceInRs: u,
			BHLabel:      bhLabel,
			IsSMBH:       isSMBH,
		}
	}

	t := clamp((16-u)/(16-1.2), 0, 1)
	env := t * t * (3 - 2*t)

	invSqrt := 1.0 / math.Sqrt(math.Max(0.0025, 1.0-1.0/u))
	wellScale := math.Pow(16.0/math.Max(1.05, u), 2.15) - 1.0

	smbhMult := 1.0
	maxCap := 120.0
	if isSMBH {
		smbhMult = 1.5
		maxCap = 250.0
	}
	rawFactor := 1.0 + env*(wellScale*0.42*smbhMult+(invSqrt-1.0)*8.0)
	factor := clamp(rawFactor, 1, maxCap)

	return BlackHoleTimeDilationState{
		Active:       factor >= 1.15,
		Factor:       factor,
		ProperRate:   1.0 / factor,
		DistanceInRs: u,
		BHLabel:      bhLabel,
		IsSMBH:       isSMBH,
	}
}

// FormatDilationFactor formats a time dilation multiplier (e.g. "3.8×", "25×").
func FormatDilationFactor(factor float64) string {
	safe := math.Max(1, factor)
	if safe < 10 {
		return fmt.Sprintf("%.1f×", safe)
	}
	return fmt.Sprintf("%d×", jsRoundInt(safe))
}

// FormatEffectiveSpeedDaysPerSec formats effective simulation speed without scientific notation.
func FormatEffectiveSpeedDaysPerSec(daysPerSec float64) string {
	safe := math.Max(0, daysPerSec)
	if safe < 10 {
		if math.Abs(safe-jsRound(safe)) > 0.05 {
			return fmt.Sprintf("%.1f d/s", safe)
		}
		return fmt.Sprintf("%d d/s", jsRoundInt(safe))
	}
	if safe < 3652.5 {
		return formatWithCommas(jsRoundInt(safe)) + " d/s"
	}
	yrPerSec := safe / 365.25
	if yrPerSec < 100 {
		return fmt.Sprintf("%.1f yr/s", yrPerSec)
	}
	return formatWithCommas(jsRoundInt(yrPerSec)) + " yr/s"
}

// generateSupermassiveBlackHoleSystem generates the Galactic Center S-Cluster SMBH system
// for sysMass > 999,999 M☉ (matching generateSupermassiveBlackHoleSystem in realisticStarGen.ts).
func generateSupermassiveBlackHoleSystem(
	params StarGenParams,
	rng *PRNG,
	seedUsed *int64,
	roll int,
) StarSystemResult {
	if rng == nil {
		var seed int64
		if params.ID != "" {
			seed = SeedFromString(params.ID)
		} else if params.Seed != nil {
			seed = SeedFromNumber(float64(*params.Seed))
		} else {
			seed = SeedFromNumber(2525)
		}
		rng = NewPRNG(seed)
		s := seed
		seedUsed = &s
	}

	starA := StarNode{
		Label:        "A",
		Category:     "Supermassive Black Hole",
		Mass:         params.SysMass,
		Lum:          NewStr("1.25e+06"),
		LumNum:       1250000,
		Radius:       4.244,
		Teff:         85000,
		LogG:         9.80,
		Tau:          0.001,
		SpectralType: "SMBH (Supermassive Black Hole)",
		ColorHex:     "#c084fc",
	}

	massB := jsToFixed(10.0+rng.Next()*25.0, 2)
	massC := jsToFixed(3.5+rng.Next()*12.0, 2)
	massD := jsToFixed(1.2+rng.Next()*6.0, 2)

	ageB := jsToFixed(0.01+rng.Next()*0.04, 3)
	ageC := jsToFixed(0.03+rng.Next()*0.12, 3)
	ageD := jsToFixed(0.08+rng.Next()*0.35, 3)

	starB := GetStarStats(massB, ageB, params.FeH, "B")
	starC := GetStarStats(massC, ageC, params.FeH, "C")
	starD := GetStarStats(massD, ageD, params.FeH, "D")

	splits := []BinarySplit{
		{Pair: "A-B", AAU: 180.0, E: 0.88, Regime: "S-Type (Circum-SMBH Orbit)", SMaxA: 120.0, SMaxB: 18.0, PMin: 420.0},
		{Pair: "(AB)-C", AAU: 580.0, E: 0.65, Regime: "S-Type (Circum-SMBH Orbit)", SMaxA: 310.0, SMaxB: 25.0, PMin: 1150.0},
		{Pair: "(ABC)-D", AAU: 1450.0, E: 0.42, Regime: "S-Type (Circum-SMBH Orbit)", SMaxA: 820.0, SMaxB: 40.0, PMin: 2800.0},
	}

	type beltDef struct {
		role  string
		a     float64
		width float64
		mass  float64
	}
	beltDefs := []beltDef{
		{"Relativistic Inner Accretion Debris Ring", 1.2, 0.6, 65},
		{"Innermost Silicate Dust & Planetesimal Belt", 3.6, 1.4, 120},
		{"Sublimation Transition Asteroid Belt", 7.8, 2.5, 180},
		{"Main Circumnuclear Asteroid Ring (CNR)", 16.5, 5.2, 350},
		{"Dense Frozen Asteroid & Comet Belt", 31.0, 9.0, 240},
		{"Perturbed Outer Planetesimal Field", 58.0, 16.0, 190},
		{"Kuiper-Scale Relic Debris Belt", 95.0, 24.0, 140},
		{"Circum-Cluster Tidal Debris Torus", 150.0, 38.0, 95},
	}

	beltBodies := make([]BodyOrBelt, 0, len(beltDefs))
	for _, def := range beltDefs {
		inc := jsToFixed(rng.Next()*12.0, 2)
		node := jsToFixed(rng.Next()*360.0, 1)
		b := BeltBody{
			Kind:             "belt",
			Role:             def.role,
			A:                def.a,
			ABirth:           def.a,
			BeltWidth:        def.width,
			RawSlotMassEarth: def.mass * 1.5,
			MassEarth:        def.mass,
			IncDeg:           inc,
			OmegaNodeDeg:     node,
		}
		beltBodies = append(beltBodies, BodyOrBelt{Kind: "belt", Belt: &b})
	}

	smbhZone := PlanetaryZone{
		Title:           "Circumnuclear Debris Ring & Relativistic Torus (Star A)",
		Mass:            params.SysMass,
		Lum:             1250000,
		AIn:             0.8,
		AOut:            180.0,
		ASnow:           22.0,
		Archetype:       "D",
		Probs:           ArchetypeProbs{A: 0, B: 0, C: 0, D: 1},
		DiskMassEarth:   1380.0,
		Bodies:          beltBodies,
		omitRemnantType: true,
	}

	return StarSystemResult{
		Roll:  roll,
		Step1: params,
		Hierarchy: HierarchyResult{
			ArchName: "Supermassive Black Hole System (Galactic Center S-Cluster)",
			Stars:    []StarNode{starA, starB, starC, starD},
			Splits:   splits,
			Zones: []ZoneInput{
				{
					Title:           fmt.Sprintf("Star A (%s)", starA.SpectralType),
					Mass:            starA.Mass,
					Lum:             starA.LumNum,
					Age:             params.Age,
					FeH:             params.FeH,
					AIn:             0.8,
					AOut:            180.0,
					omitRemnantType: true,
				},
			},
		},
		Zones:               []PlanetaryZone{smbhZone},
		SeedUsed:            seedUsed,
		omitPlanetaryNebula: true,
	}
}

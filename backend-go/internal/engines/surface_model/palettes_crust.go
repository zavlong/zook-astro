package surface_model

import (
	"fmt"
	"strings"
)

// CrustPaletteParams holds bulk planetary parameters for DeriveCrustCompositionPalette.
type CrustPaletteParams struct {
	RockFrac       float64
	IceFrac        float64
	DensityGcm3    float64
	Albedo         float64
	TidalW         float64
	PressureBar    *float64
	Gases          map[string]float64
	SolventKey     string
	CoverageFrac   float64
	Tbase          float64
	BodyClassLower string
	IsIcyWorld     bool
	IsMoltenWorld  bool
	HasBiosphere   bool
}

// DeriveCrustCompositionPalette derives mineral crust/regolith colors matching surfaceGenMath.ts 1:1.
func DeriveCrustCompositionPalette(p CrustPaletteParams) CrustCompositionPalette {
	pBar := 0.0
	if p.PressureBar != nil {
		pBar = *p.PressureBar
	}
	gas := func(k string) float64 {
		if p.Gases == nil {
			return 0
		}
		return p.Gases[k]
	}

	// 1. Io-like / Tidally Heated Sulfur-Silicate Allotrope Worlds
	isSulfurVolcanic := !p.IsMoltenWorld &&
		(strings.Contains(p.BodyClassLower, "io") ||
			strings.Contains(p.BodyClassLower, "sulfur") ||
			(p.TidalW >= 0.22 && p.IceFrac < 0.14 && p.Tbase < 680) ||
			(gas("SO2") > 0.025 && pBar < 2.5 && !p.IsIcyWorld))

	if isSulfurVolcanic {
		return CrustCompositionPalette{
			CompositionLabel: "Sulfur Allotrope & Silicate Crust (S8 / SO2 Frost)",
			CraterlandHex:    "#b8821e",
			AlluvialHex:      "#cfa028",
			LowlandHex:       "#d6a526",
			BasinHex:         "#c48c20",
			SteppeHex:        "#b5781c",
			AridHex:          "#d9aa2b",
			DuneHex:          "#e6c338",
			PlateauHex:       "#a64e18",
			MountainHex:      "#4e3c2a",
			PeakHex:          "#f2de60",
			TundraHex:        "#c79c30",
			IceHex:           "#f5e884",
			CryoPlainsHex:    "#ebd96a",
			BasaltHex:        "#332419",
			LowlandRgb:       [3]int{214, 165, 38},
			PlateauRgb:       [3]int{166, 78, 24},
			MountainRgb:      [3]int{78, 60, 42},
			PeakRgb:          [3]int{242, 222, 96},
			IceEjectaBoost:   0.15,
		}
	}

	// 2. Iron-Rich / Core-Dominated / Mercury-like Metallic Silicate Worlds
	isAmmoniaWorld := p.SolventKey == "NH3-H2O" ||
		strings.Contains(p.BodyClassLower, "ammonia") ||
		(gas("NH3") >= 0.005 && p.Tbase < 265)

	isIronRich := !isAmmoniaWorld &&
		(strings.Contains(p.BodyClassLower, "iron") ||
			strings.Contains(p.BodyClassLower, "core") ||
			strings.Contains(p.BodyClassLower, "mercury") ||
			(p.IceFrac < 0.05 && (p.DensityGcm3 >= 6.0 || (p.DensityGcm3 >= 5.25 && pBar < 0.05))))

	if isIronRich {
		metalFactor := clampF((p.DensityGcm3-5.1)/2.4, 0, 1)
		lowRgb := lerpRgbTuple([3]int{88, 92, 102}, [3]int{72, 78, 90}, metalFactor)
		platRgb := lerpRgbTuple([3]int{66, 70, 79}, [3]int{54, 59, 69}, metalFactor)
		mtnRgb := lerpRgbTuple([3]int{50, 54, 62}, [3]int{40, 44, 52}, metalFactor)
		peakRgb := lerpRgbTuple([3]int{124, 132, 145}, [3]int{142, 152, 168}, metalFactor)
		return CrustCompositionPalette{
			CompositionLabel: "Iron-Rich Metallic Silicate & Graphite Regolith",
			CraterlandHex:    rgbToHex(lerpRgbTuple([3]int{70, 74, 83}, [3]int{58, 63, 73}, metalFactor)),
			AlluvialHex:      rgbToHex(lerpRgbTuple([3]int{78, 82, 92}, [3]int{65, 71, 82}, metalFactor)),
			LowlandHex:       rgbToHex(lowRgb),
			BasinHex:         rgbToHex(lerpRgbTuple([3]int{74, 78, 88}, [3]int{62, 68, 78}, metalFactor)),
			SteppeHex:        rgbToHex(lerpRgbTuple([3]int{82, 86, 95}, [3]int{68, 74, 86}, metalFactor)),
			AridHex:          rgbToHex(lerpRgbTuple([3]int{92, 96, 106}, [3]int{78, 84, 96}, metalFactor)),
			DuneHex:          rgbToHex(lerpRgbTuple([3]int{102, 107, 118}, [3]int{88, 95, 108}, metalFactor)),
			PlateauHex:       rgbToHex(platRgb),
			MountainHex:      rgbToHex(mtnRgb),
			PeakHex:          rgbToHex(peakRgb),
			TundraHex:        "#5a606e",
			IceHex:           "#cbd5e1",
			CryoPlainsHex:    "#94a3b8",
			BasaltHex:        "#24272e",
			LowlandRgb:       lowRgb,
			PlateauRgb:       platRgb,
			MountainRgb:      mtnRgb,
			PeakRgb:          peakRgb,
			IceEjectaBoost:   0.25,
		}
	}

	// 3. Tholin-Stained Cryo-Organic, Ammonia-Water & Hydrocarbon Worlds
	hasNonTholinSea := p.CoverageFrac > 0 && p.SolventKey != "CH4-C2H6" && p.SolventKey != "NH3-H2O"
	isTholinCryo := isAmmoniaWorld ||
		(!hasNonTholinSea &&
			(p.SolventKey == "CH4-C2H6" ||
				strings.Contains(p.BodyClassLower, "titan") ||
				strings.Contains(p.BodyClassLower, "methane") ||
				((p.IsIcyWorld || p.Tbase < 150) &&
					(gas("CH4") >= 0.01 || (p.Tbase < 115 && p.IceFrac >= 0.15)))))

	if isTholinCryo {
		label := "Tholin-Stained Cryo-Organic & Hydrocarbon Ice Crust"
		if isAmmoniaWorld {
			label = "Tholin-Coated Ammonia-Water Ice & Cryo-Organic Crust (NH3-H2O / Tholins)"
		}
		return CrustCompositionPalette{
			CompositionLabel: label,
			CraterlandHex:    "#7d462d",
			AlluvialHex:      "#8c502e",
			LowlandHex:       "#a66236",
			BasinHex:         "#945630",
			SteppeHex:        "#874d2c",
			AridHex:          "#9e5e35",
			DuneHex:          "#693e23",
			PlateauHex:       "#b87642",
			MountainHex:      "#663822",
			PeakHex:          "#d68b52",
			TundraHex:        "#8f4f2b",
			IceHex:           "#c4743d",
			CryoPlainsHex:    "#b26230",
			BasaltHex:        "#3b2114",
			LowlandRgb:       [3]int{166, 98, 54},
			PlateauRgb:       [3]int{184, 118, 66},
			MountainRgb:      [3]int{102, 56, 34},
			PeakRgb:          [3]int{214, 139, 82},
			IceEjectaBoost:   0.22,
		}
	}

	// 4. Icy Worlds & High Ice-Fraction Worlds
	if p.IsIcyWorld || p.IceFrac >= 0.15 {
		icePurity := clampF((p.IceFrac-0.12)/0.52, 0, 1)
		rockDarkness := clampF((3.4-p.DensityGcm3)/1.5, 0, 1)
		lowRgb := lerpRgbTuple([3]int{132, 114, 96}, [3]int{98, 88, 78}, rockDarkness)
		platRgb := lerpRgbTuple([3]int{112, 95, 78}, [3]int{82, 73, 65}, rockDarkness)
		mtnRgb := lerpRgbTuple([3]int{88, 76, 66}, [3]int{66, 59, 53}, rockDarkness)
		peakRgb := lerpRgbTuple([3]int{216, 232, 246}, [3]int{245, 250, 255}, icePurity)

		label := fmt.Sprintf("Silicate-Ice Cryo-Regolith Mix (%d%% Ice / %d%% Rock)", jsRound(p.IceFrac*100), jsRound(p.RockFrac*100))
		if icePurity >= 0.65 {
			label = fmt.Sprintf("Pure Crystalline Water-Ice Shell (%d%% Ice / %d%% Rock)", jsRound(p.IceFrac*100), jsRound(p.RockFrac*100))
		}
		return CrustCompositionPalette{
			CompositionLabel: label,
			CraterlandHex:    rgbToHex(lerpRgbTuple([3]int{104, 92, 80}, [3]int{78, 70, 63}, rockDarkness)),
			AlluvialHex:      rgbToHex(lerpRgbTuple([3]int{116, 100, 84}, [3]int{88, 78, 70}, rockDarkness)),
			LowlandHex:       rgbToHex(lowRgb),
			BasinHex:         rgbToHex(lerpRgbTuple([3]int{98, 85, 74}, [3]int{74, 66, 60}, rockDarkness)),
			SteppeHex:        rgbToHex(lerpRgbTuple([3]int{122, 105, 88}, [3]int{92, 82, 74}, rockDarkness)),
			AridHex:          rgbToHex(lerpRgbTuple([3]int{138, 118, 96}, [3]int{106, 94, 82}, rockDarkness)),
			DuneHex:          rgbToHex(lerpRgbTuple([3]int{152, 130, 104}, [3]int{118, 104, 90}, rockDarkness)),
			PlateauHex:       rgbToHex(platRgb),
			MountainHex:      rgbToHex(mtnRgb),
			PeakHex:          rgbToHex(peakRgb),
			TundraHex:        rgbToHex(lerpRgbTuple([3]int{110, 96, 84}, [3]int{84, 76, 68}, rockDarkness)),
			IceHex:           lerpHex("#c4d8eb", "#eaf4fc", icePurity),
			CryoPlainsHex:    lerpHex("#b0c4d8", "#dfeefb", icePurity),
			BasaltHex:        "#2e2925",
			LowlandRgb:       lowRgb,
			PlateauRgb:       platRgb,
			MountainRgb:      mtnRgb,
			PeakRgb:          peakRgb,
			IceEjectaBoost:   0.65 + 0.35*(1.0-icePurity),
		}
	}

	// 5. Oxidized Ferric / Hematite Regolith
	isFerricMarsLike := strings.Contains(p.BodyClassLower, "mars") ||
		strings.Contains(p.BodyClassLower, "ferric") ||
		(!p.HasBiosphere && !p.IsMoltenWorld && p.IceFrac < 0.12 &&
			gas("CO2") >= 0.25 && pBar >= 0.001 && pBar < 1.8 && p.CoverageFrac < 0.3)

	if isFerricMarsLike {
		return CrustCompositionPalette{
			CompositionLabel: "Oxidized Ferric Iron-Oxide (Fe2O3 Hematite) Regolith",
			CraterlandHex:    "#944a2e",
			AlluvialHex:      "#a85534",
			LowlandHex:       "#b25c37",
			BasinHex:         "#a35230",
			SteppeHex:        "#9c4e2d",
			AridHex:          "#bd653c",
			DuneHex:          "#cf7446",
			PlateauHex:       "#7e3a24",
			MountainHex:      "#5c2e22",
			PeakHex:          "#e2c6b8",
			TundraHex:        "#965840",
			IceHex:           "#eddcd2",
			CryoPlainsHex:    "#d9bfb2",
			BasaltHex:        "#381e17",
			LowlandRgb:       [3]int{178, 92, 55},
			PlateauRgb:       [3]int{126, 58, 36},
			MountainRgb:      [3]int{92, 46, 34},
			PeakRgb:          [3]int{226, 198, 184},
			IceEjectaBoost:   0.2,
		}
	}

	// 6. Venusian Dense CO2 Sulfuric-Weathered Basalt Crust
	isVenusianBasalt := !p.IsMoltenWorld &&
		(strings.Contains(p.BodyClassLower, "venus") || (gas("CO2") >= 0.5 && pBar >= 3.0 && p.Tbase >= 400))

	if isVenusianBasalt {
		return CrustCompositionPalette{
			CompositionLabel: "Sulfur-Weathered Mafic Basalt & Pyrite-Seated Highlands",
			CraterlandHex:    "#694b2a",
			AlluvialHex:      "#7a5832",
			LowlandHex:       "#846034",
			BasinHex:         "#75542e",
			SteppeHex:        "#6e4e2b",
			AridHex:          "#8f6939",
			DuneHex:          "#9e7640",
			PlateauHex:       "#684a28",
			MountainHex:      "#4a341e",
			PeakHex:          "#bc9e5c",
			TundraHex:        "#785832",
			IceHex:           "#cbb278",
			CryoPlainsHex:    "#b59b64",
			BasaltHex:        "#2e2012",
			LowlandRgb:       [3]int{132, 96, 52},
			PlateauRgb:       [3]int{104, 74, 40},
			MountainRgb:      [3]int{74, 52, 30},
			PeakRgb:          [3]int{188, 158, 92},
			IceEjectaBoost:   0.1,
		}
	}

	// 7. Carbonaceous / Graphite-Chondrite / Low-Density Dark Silicate Worlds
	isCarbonaceous := strings.Contains(p.BodyClassLower, "carbon") ||
		strings.Contains(p.BodyClassLower, "carbide") ||
		strings.Contains(p.BodyClassLower, "chondrit") ||
		(p.IceFrac < 0.08 && p.DensityGcm3 < 3.62)

	if isCarbonaceous {
		return CrustCompositionPalette{
			CompositionLabel: "Carbonaceous Chondrite & Graphite-Silicate Regolith",
			CraterlandHex:    "#47403b",
			AlluvialHex:      "#524a44",
			LowlandHex:       "#544c46",
			BasinHex:         "#4d4540",
			SteppeHex:        "#59504a",
			AridHex:          "#635952",
			DuneHex:          "#6e635b",
			PlateauHex:       "#423c37",
			MountainHex:      "#322d2a",
			PeakHex:          "#8a8078",
			TundraHex:        "#5e5752",
			IceHex:           "#cbd5e1",
			CryoPlainsHex:    "#94908b",
			BasaltHex:        "#211d1b",
			LowlandRgb:       [3]int{84, 76, 70},
			PlateauRgb:       [3]int{66, 60, 55},
			MountainRgb:      [3]int{50, 45, 42},
			PeakRgb:          [3]int{138, 128, 120},
			IceEjectaBoost:   0.2,
		}
	}

	// 8. Airless Lunar Anorthosite-Basalt Regolith
	if pBar < 0.005 && !p.IsMoltenWorld {
		feTint := clampF((p.DensityGcm3-3.3)/1.8, 0, 1)
		lowRgb := lerpRgbTuple([3]int{134, 132, 128}, [3]int{102, 100, 98}, feTint)
		platRgb := lerpRgbTuple([3]int{112, 110, 106}, [3]int{84, 82, 80}, feTint)
		mtnRgb := lerpRgbTuple([3]int{92, 90, 88}, [3]int{68, 67, 66}, feTint)
		peakRgb := lerpRgbTuple([3]int{182, 180, 176}, [3]int{154, 152, 148}, feTint)
		return CrustCompositionPalette{
			CompositionLabel: "Anorthosite Highland & Flood-Basalt Mare Regolith",
			CraterlandHex:    rgbToHex(lerpRgbTuple([3]int{118, 116, 112}, [3]int{88, 87, 85}, feTint)),
			AlluvialHex:      rgbToHex(lerpRgbTuple([3]int{96, 95, 92}, [3]int{74, 73, 72}, feTint)),
			LowlandHex:       rgbToHex(lowRgb),
			BasinHex:         rgbToHex(lerpRgbTuple([3]int{88, 87, 85}, [3]int{68, 67, 66}, feTint)),
			SteppeHex:        rgbToHex(lerpRgbTuple([3]int{124, 122, 118}, [3]int{94, 92, 90}, feTint)),
			AridHex:          rgbToHex(lerpRgbTuple([3]int{138, 136, 130}, [3]int{106, 104, 100}, feTint)),
			DuneHex:          rgbToHex(lerpRgbTuple([3]int{148, 146, 140}, [3]int{116, 114, 110}, feTint)),
			PlateauHex:       rgbToHex(platRgb),
			MountainHex:      rgbToHex(mtnRgb),
			PeakHex:          rgbToHex(peakRgb),
			TundraHex:        "#787672",
			IceHex:           "#dce6f2",
			CryoPlainsHex:    "#b8c0c8",
			BasaltHex:        "#2b2a29",
			LowlandRgb:       lowRgb,
			PlateauRgb:       platRgb,
			MountainRgb:      mtnRgb,
			PeakRgb:          peakRgb,
			IceEjectaBoost:   0.35,
		}
	}

	// 9. Standard Terrestrial Silicate Crust
	maficFactor := clampF((p.DensityGcm3-4.0)/1.4, 0, 1)
	lowRgb := lerpRgbTuple([3]int{152, 124, 90}, [3]int{126, 104, 82}, maficFactor)
	platRgb := lerpRgbTuple([3]int{142, 92, 54}, [3]int{114, 78, 52}, maficFactor)
	mtnRgb := lerpRgbTuple([3]int{104, 92, 88}, [3]int{82, 76, 74}, maficFactor)
	peakRgb := [3]int{237, 242, 247}

	label := fmt.Sprintf("Felsic-Granitic & Silicate Continental Crust (%.2f g/cm\u00c2\u00b3)", p.DensityGcm3)
	if maficFactor > 0.65 {
		label = fmt.Sprintf("Fe-Mg Mafic Basalt & Silicate Crust (%.2f g/cm\u00c2\u00b3)", p.DensityGcm3)
	}
	ejecta := 0.15
	if p.IceFrac > 0.05 {
		ejecta = 0.35
	}

	return CrustCompositionPalette{
		CompositionLabel: label,
		CraterlandHex:    rgbToHex(lerpRgbTuple([3]int{104, 98, 92}, [3]int{86, 84, 82}, maficFactor)),
		AlluvialHex:      rgbToHex(lerpRgbTuple([3]int{118, 98, 76}, [3]int{98, 84, 68}, maficFactor)),
		LowlandHex:       rgbToHex(lowRgb),
		BasinHex:         rgbToHex(lerpRgbTuple([3]int{132, 106, 78}, [3]int{108, 90, 70}, maficFactor)),
		SteppeHex:        rgbToHex(lerpRgbTuple([3]int{120, 98, 78}, [3]int{98, 82, 68}, maficFactor)),
		AridHex:          rgbToHex(lerpRgbTuple([3]int{164, 128, 72}, [3]int{142, 112, 66}, maficFactor)),
		DuneHex:          rgbToHex(lerpRgbTuple([3]int{202, 158, 82}, [3]int{176, 138, 76}, maficFactor)),
		PlateauHex:       rgbToHex(platRgb),
		MountainHex:      rgbToHex(mtnRgb),
		PeakHex:          "#edf2f7",
		TundraHex:        "#706b63",
		IceHex:           "#dce8f5",
		CryoPlainsHex:    "#c8d3e0",
		BasaltHex:        "#261914",
		LowlandRgb:       lowRgb,
		PlateauRgb:       platRgb,
		MountainRgb:      mtnRgb,
		PeakRgb:          peakRgb,
		IceEjectaBoost:   ejecta,
	}
}


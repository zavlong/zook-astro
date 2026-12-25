package surface_model

import (
	"fmt"
	"math"
	"strings"
)

// DeriveAtmosphereAndCloudPalette computes atmosphere/cloud palette and opacity.
func DeriveAtmosphereAndCloudPalette(
	pressureBar *float64,
	gases map[string]float64,
	isGasGiant, isIceGiant, isSupercritical, isMoltenWorld bool,
	sudarskyClass *string,
	Tbase float64,
) (AtmosphereCloudPalette, float64) {
	if isSupercritical {
		return AtmosphereCloudPalette{
			ClassLabel:   "Supercritical Water Envelope (Class II Water Clouds)",
			AtmoRgb:      [3]int{28, 96, 184},
			BandLightRgb: [3]int{242, 246, 252},
			BandDarkRgb:  [3]int{168, 182, 200},
			CloudRgb:     [3]int{238, 244, 250},
		}, 1.0
	}

	if isGasGiant {
		sClass := ""
		if sudarskyClass != nil {
			sClass = *sudarskyClass
		}
		if sClass == "" {
			switch {
			case Tbase >= 1400:
				sClass = "V"
			case Tbase >= 900:
				sClass = "IV"
			case Tbase >= 350:
				sClass = "III"
			case Tbase >= 150:
				sClass = "II"
			default:
				sClass = "I"
			}
		}

		if isIceGiant && sClass != "III" && sClass != "IV" && sClass != "V" && Tbase < 220 {
			return AtmosphereCloudPalette{
				ClassLabel:   fmt.Sprintf("Ice Giant Methane Envelope (Sudarsky Class %s)", sClass),
				AtmoRgb:      [3]int{32, 138, 192},
				BandLightRgb: [3]int{145, 232, 252},
				BandDarkRgb:  [3]int{28, 118, 168},
				CloudRgb:     [3]int{195, 244, 255},
			}, 1.0
		}

		switch sClass {
		case "V":
			return AtmosphereCloudPalette{
				ClassLabel:   "Sudarsky Class V (Silicate & Iron Clouds)",
				AtmoRgb:      [3]int{96, 26, 18},
				BandLightRgb: [3]int{245, 108, 36},
				BandDarkRgb:  [3]int{98, 28, 20},
				CloudRgb:     [3]int{255, 148, 52},
			}, 1.0
		case "IV":
			return AtmosphereCloudPalette{
				ClassLabel:   "Sudarsky Class IV (Alkali Metal Vapor)",
				AtmoRgb:      [3]int{42, 36, 88},
				BandLightRgb: [3]int{122, 76, 152},
				BandDarkRgb:  [3]int{38, 32, 82},
				CloudRgb:     [3]int{148, 98, 178},
			}, 1.0
		case "III":
			return AtmosphereCloudPalette{
				ClassLabel:   "Sudarsky Class III (Cloudless Azure)",
				AtmoRgb:      [3]int{22, 68, 168},
				BandLightRgb: [3]int{64, 128, 232},
				BandDarkRgb:  [3]int{18, 56, 148},
				CloudRgb:     [3]int{92, 156, 245},
			}, 1.0
		case "II":
			return AtmosphereCloudPalette{
				ClassLabel:   "Sudarsky Class II (Water Cloud Decks)",
				AtmoRgb:      [3]int{34, 98, 182},
				BandLightRgb: [3]int{242, 246, 252},
				BandDarkRgb:  [3]int{176, 190, 208},
				CloudRgb:     [3]int{240, 245, 252},
			}, 1.0
		default:
			return AtmosphereCloudPalette{
				ClassLabel:   "Sudarsky Class I (Ammonia Cloud Decks)",
				AtmoRgb:      [3]int{176, 118, 62},
				BandLightRgb: [3]int{244, 220, 182},
				BandDarkRgb:  [3]int{186, 122, 58},
				CloudRgb:     [3]int{248, 228, 196},
			}, 1.0
		}
	}

	pBar := 0.0
	if pressureBar != nil {
		pBar = *pressureBar
	}
	if pBar <= 0.001 {
		return AtmosphereCloudPalette{
			ClassLabel:   "Vacuum (No Atmosphere)",
			AtmoRgb:      [3]int{0, 0, 0},
			BandLightRgb: [3]int{255, 255, 255},
			BandDarkRgb:  [3]int{180, 180, 180},
			CloudRgb:     [3]int{255, 255, 255},
		}, 0.0
	}

	opacity := math.Min(0.96, math.Max(0.04, 1.0-math.Exp(-0.55*math.Pow(pBar, 0.58))))
	gas := func(k string) float64 {
		if gases == nil {
			return 0
		}
		return gases[k]
	}
	hasSO2 := gas("SO2") > 0.03
	hasCO2 := gas("CO2") > 0.45
	hasH2O := gas("H2O") > 0.002
	hasN2O2 := gas("N2")+gas("O2") > 0.35

	if isMoltenWorld {
		return AtmosphereCloudPalette{
			ClassLabel:   "Volcanic Silicate & Ash Haze (Grey)",
			AtmoRgb:      [3]int{122, 130, 142},
			BandLightRgb: [3]int{198, 204, 214},
			BandDarkRgb:  [3]int{96, 104, 116},
			CloudRgb:     [3]int{182, 188, 198},
		}, math.Min(0.68, opacity)
	}
	if (hasCO2 && pBar >= 2.5) || hasSO2 {
		lbl := "Dense CO2 & Aerosol Overcast (Grey)"
		if hasSO2 {
			lbl = "Dense Sulfurous Aerosol Overcast (Grey)"
		}
		return AtmosphereCloudPalette{
			ClassLabel:   lbl,
			AtmoRgb:      [3]int{154, 164, 178},
			BandLightRgb: [3]int{228, 234, 242},
			BandDarkRgb:  [3]int{136, 146, 160},
			CloudRgb:     [3]int{222, 228, 236},
		}, math.Max(0.78, opacity)
	}
	if pBar < 0.15 || (hasCO2 && !hasH2O && !hasN2O2) {
		lbl := "Cool Grey-Blue CO2 Rayleigh Atmosphere"
		if pBar < 0.15 {
			lbl = "Thin Blue-Grey Rayleigh & Ice Wisps"
		}
		return AtmosphereCloudPalette{
			ClassLabel:   lbl,
			AtmoRgb:      [3]int{126, 148, 178},
			BandLightRgb: [3]int{232, 238, 246},
			BandDarkRgb:  [3]int{154, 168, 186},
			CloudRgb:     [3]int{224, 232, 242},
		}, opacity
	}

	return AtmosphereCloudPalette{
		ClassLabel:   "Rayleigh Blue Atmosphere & Water/Ice Clouds",
		AtmoRgb:      [3]int{52, 132, 226},
		BandLightRgb: [3]int{246, 250, 255},
		BandDarkRgb:  [3]int{176, 190, 208},
		CloudRgb:     [3]int{240, 245, 252},
	}, opacity
}

// DeriveAtmosphericSkyColors derives zenith/horizon sky CSS strings.
func DeriveAtmosphericSkyColors(
	pressureBar *float64,
	gases map[string]float64,
	isGasGiant, isSupercritical, isMoltenWorld bool,
	starTeff float64,
) (zenith, horizon string, hazeFactor float64) {
	if isSupercritical {
		return "#1d4ed8", "#cbd5e1", 0.95
	}
	if isGasGiant {
		return "#2a4463", "#94aec8", 0.9
	}
	if pressureBar == nil || *pressureBar <= 0.001 {
		return "#020308", "#080d1a", 0.02
	}
	if isMoltenWorld {
		return "#262c36", "#788496", 0.72
	}

	p := math.Min(20.0, *pressureBar)
	gas := func(k string) float64 {
		if gases == nil {
			return 0
		}
		return gases[k]
	}
	hasCO2 := gas("CO2") > 0.45
	hasSO2 := gas("SO2") > 0.03

	if hasSO2 || (hasCO2 && p >= 2.5) {
		return "#4b5868", "#b8c4d4", 0.92
	}
	if p < 0.15 || (hasCO2 && gas("N2")+gas("O2") < 0.25) {
		return "#2d425e", "#9cb0c9", 0.45
	}

	coolBlueShift := 0.0
	if starTeff > 7000 {
		coolBlueShift = 14
	} else if starTeff < 3900 {
		coolBlueShift = -10
	}
	density := math.Min(1.0, p/1.2)
	r := int(math.Max(12, float64(jsRound(22+32*density-coolBlueShift*0.5))))
	g := int(math.Max(38, float64(jsRound(58+82*density))))
	b := int(math.Min(255, float64(jsRound(135+110*density+coolBlueShift))))
	hr := jsRound(138 + 68*density)
	hg := jsRound(176 + 52*density)
	hb := jsRound(216 + 34*density)

	return fmt.Sprintf("rgb(%d, %d, %d)", r, g, b),
		fmt.Sprintf("rgb(%d, %d, %d)", hr, hg, hb),
		math.Min(1.0, 0.22+p*0.35)
}

// ResolveSolidBiomeColorHex returns the hex color for a solid-surface biome.
func ResolveSolidBiomeColorHex(biomeID int, flora FloraPigmentPalette, comp CrustCompositionPalette) string {
	switch biomeID {
	case 3:
		if flora.HasAnyLife {
			return flora.MarshHex
		}
		return comp.AlluvialHex
	case 4:
		if flora.HasAnyLife {
			return flora.PlainsHex
		}
		return comp.LowlandHex
	case 5:
		if flora.HasAnyLife {
			return flora.WoodlandHex
		}
		return comp.BasinHex
	case 6:
		if flora.HasAnyLife {
			return flora.TaigaHex
		}
		return comp.SteppeHex
	case 7:
		return comp.TundraHex
	case 8:
		return comp.IceHex
	case 9:
		return comp.AridHex
	case 10:
		return comp.DuneHex
	case 11:
		return comp.PlateauHex
	case 12:
		return comp.MountainHex
	case 13:
		return comp.PeakHex
	case 14:
		return comp.BasaltHex
	case 16:
		return comp.CraterlandHex
	case 18:
		return comp.CryoPlainsHex
	case 21:
		if strings.Contains(comp.CompositionLabel, "Tholin") {
			return "#6e3219"
		}
		return "#3b7ea1"
	default:
		return FindBiome(biomeID).Color
	}
}

// ResolveGasGiantStormColors maps gas giant atmosphere class to storm vortex palette.
func ResolveGasGiantStormColors(atmo AtmosphereCloudPalette, isSupercritical, isIceGiant bool) GasGiantStormPalette {
	label := atmo.ClassLabel
	if isSupercritical || strings.Contains(label, "Class II") {
		name := "Great Anticyclonic Water-Cloud Vortex"
		if isSupercritical {
			name = "Supercritical Anticyclonic Megastorm"
		}
		return GasGiantStormPalette{
			GreatOvalName: name,
			CoreRgb:       [3]int{42, 86, 158},
			CollarRgb:     [3]int{248, 252, 255},
			SupercellRgb:  [3]int{255, 255, 255},
			PolarRgb:      [3]int{28, 62, 124},
		}
	}
	if isIceGiant && strings.Contains(label, "Ice Giant") {
		return GasGiantStormPalette{
			GreatOvalName: "Great Dark Methane Anticyclone",
			CoreRgb:       [3]int{12, 48, 118},
			CollarRgb:     [3]int{232, 252, 255},
			SupercellRgb:  [3]int{244, 254, 255},
			PolarRgb:      [3]int{18, 82, 138},
		}
	}
	if strings.Contains(label, "Class V") {
		return GasGiantStormPalette{
			GreatOvalName: "Incandescent Silicate-Iron Super-Vortex",
			CoreRgb:       [3]int{255, 206, 64},
			CollarRgb:     [3]int{188, 48, 22},
			SupercellRgb:  [3]int{255, 232, 128},
			PolarRgb:      [3]int{64, 14, 12},
		}
	}
	if strings.Contains(label, "Class IV") {
		return GasGiantStormPalette{
			GreatOvalName: "Alkali-Vapor Crimson Megavortex",
			CoreRgb:       [3]int{204, 52, 108},
			CollarRgb:     [3]int{238, 152, 206},
			SupercellRgb:  [3]int{248, 188, 228},
			PolarRgb:      [3]int{28, 18, 62},
		}
	}
	if strings.Contains(label, "Class III") {
		return GasGiantStormPalette{
			GreatOvalName: "Abyssal Indigo Anticyclonic Vortex",
			CoreRgb:       [3]int{10, 28, 96},
			CollarRgb:     [3]int{148, 202, 255},
			SupercellRgb:  [3]int{196, 228, 255},
			PolarRgb:      [3]int{14, 38, 112},
		}
	}
	return GasGiantStormPalette{
		GreatOvalName: "Great Anticyclonic Chromophore Oval",
		CoreRgb:       [3]int{214, 74, 38},
		CollarRgb:     [3]int{250, 212, 168},
		SupercellRgb:  [3]int{255, 248, 234},
		PolarRgb:      [3]int{124, 68, 36},
	}
}

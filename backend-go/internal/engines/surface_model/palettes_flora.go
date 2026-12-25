package surface_model

import "fmt"

// GetFloraPigmentPalette determines vegetation pigment colors from biosphere, solvent, and star Teff.
func GetFloraPigmentPalette(
	hasBiosphere bool,
	solventKey string,
	starTeff float64,
	comp *CrustCompositionPalette,
) FloraPigmentPalette {
	isWaterSolvent := solventKey == "H2O" || solventKey == "H2O + CO2"

	if !hasBiosphere {
		compLabel := "Sterile Regolith"
		plainsHex := "#8c7355"
		woodlandHex := "#786248"
		taigaHex := "#6c5a49"
		marshHex := "#5e5044"
		lowRgb := [3]int{140, 115, 85}
		highRgb := [3]int{120, 98, 72}
		if comp != nil {
			if comp.CompositionLabel != "" {
				compLabel = comp.CompositionLabel
			}
			if comp.LowlandHex != "" {
				plainsHex = comp.LowlandHex
			}
			if comp.BasinHex != "" {
				woodlandHex = comp.BasinHex
			}
			if comp.SteppeHex != "" {
				taigaHex = comp.SteppeHex
			}
			if comp.AlluvialHex != "" {
				marshHex = comp.AlluvialHex
			}
			lowRgb = comp.LowlandRgb
			highRgb = comp.PlateauRgb
		}
		return FloraPigmentPalette{
			HasWaterLife: false,
			HasAnyLife:   false,
			PigmentName:  fmt.Sprintf("None (%s)", compLabel),
			PlainsHex:    plainsHex,
			WoodlandHex:  woodlandHex,
			TaigaHex:     taigaHex,
			MarshHex:     marshHex,
			LowRgb:       lowRgb,
			HighRgb:      highRgb,
		}
	}

	if !isWaterSolvent {
		return FloraPigmentPalette{
			HasWaterLife: false,
			HasAnyLife:   true,
			PigmentName:  "Cryo-Ammonia Polyphenols (Violet-Teal)",
			PlainsHex:    "#6d328f",
			WoodlandHex:  "#512373",
			TaigaHex:     "#38687a",
			MarshHex:     "#2f5466",
			LowRgb:       [3]int{109, 50, 143},
			HighRgb:      [3]int{56, 104, 122},
		}
	}

	if starTeff < 3900 {
		return FloraPigmentPalette{
			HasWaterLife: true,
			HasAnyLife:   true,
			PigmentName:  "IR-Absorbing Bacteriochlorophyll (M-Star Purple/Black)",
			PlainsHex:    "#5a2666",
			WoodlandHex:  "#3d194a",
			TaigaHex:     "#2a1236",
			MarshHex:     "#472052",
			LowRgb:       [3]int{90, 38, 102},
			HighRgb:      [3]int{42, 18, 54},
		}
	}
	if starTeff < 5100 {
		return FloraPigmentPalette{
			HasWaterLife: true,
			HasAnyLife:   true,
			PigmentName:  "Xanthophyll / Carotenoid Flora (K-Star Amber-Gold)",
			PlainsHex:    "#b87b28",
			WoodlandHex:  "#94581e",
			TaigaHex:     "#784418",
			MarshHex:     "#8a5a24",
			LowRgb:       [3]int{184, 123, 40},
			HighRgb:      [3]int{148, 88, 30},
		}
	}
	if starTeff <= 6800 {
		return FloraPigmentPalette{
			HasWaterLife: true,
			HasAnyLife:   true,
			PigmentName:  "Chlorophyll A/B (F/G-Star Green)",
			PlainsHex:    "#3d7a42",
			WoodlandHex:  "#255c2d",
			TaigaHex:     "#1d462b",
			MarshHex:     "#1b523e",
			LowRgb:       [3]int{61, 122, 66},
			HighRgb:      [3]int{37, 92, 45},
		}
	}
	return FloraPigmentPalette{
		HasWaterLife: true,
		HasAnyLife:   true,
		PigmentName:  "UV-Shielding Phycocyanin (A-Star Cyan-Teal)",
		PlainsHex:    "#2a8c91",
		WoodlandHex:  "#1e6b73",
		TaigaHex:     "#19545c",
		MarshHex:     "#22747a",
		LowRgb:       [3]int{42, 140, 145},
		HighRgb:      [3]int{30, 107, 115},
	}
}

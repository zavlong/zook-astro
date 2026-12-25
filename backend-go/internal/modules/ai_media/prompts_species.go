package ai_media

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// BuildSpeciesImagePrompt synthesizes a scientifically grounded prompt for a
// Xenoflora or Xenofungi specimen in either `botanical-plate` or `photorealistic-field` style.
// Mirrors frontend `buildSpeciesImagePrompt` in `geminiImageGen.ts`.
func BuildSpeciesImagePrompt(params SpeciesPromptParams) (prompt string, style string, recommendedAspect string) {
	sp := params.Species
	planetName := strings.TrimSpace(params.PlanetName)
	if planetName == "" {
		planetName = "an alien exoplanet"
	}
	starTeff := params.StarTeff
	if starTeff <= 0 {
		starTeff = 5778
	}
	gravityG := params.GravityG
	if gravityG <= 0 {
		gravityG = 1.0
	}
	pressureVal := 1.0
	if params.PressureBar != nil {
		pressureVal = *params.PressureBar
	}
	solventKey := strings.TrimSpace(params.SolventKey)
	if solventKey == "" {
		solventKey = "H2O"
	}
	style = strings.TrimSpace(params.Style)
	if style != SpeciesStylePhotorealisticField {
		style = SpeciesStyleBotanicalPlate
	}

	isFungi := strings.EqualFold(strings.TrimSpace(sp.Kingdom), "Fungi")
	kingdomLabel := "extraterrestrial plant (Xenoflora)"
	if isFungi {
		kingdomLabel = "extraterrestrial fungus (Xenomycota)"
	}

	stellarLight := "warm sunlight"
	switch {
	case starTeff < 3500:
		stellarLight = "deep dim-red infrared illumination from an M-dwarf star"
	case starTeff < 4800:
		stellarLight = "soft golden-amber light from an orange K-dwarf star"
	case starTeff > 7500:
		stellarLight = "brilliant, crisp cyan-white rays from a hot F-type star"
	}

	var heightDesc string
	switch {
	case sp.AverageHeightM < 0.01:
		heightDesc = fmt.Sprintf("%.1f millimeters tall", sp.AverageHeightM*1000)
	case sp.AverageHeightM < 0.1:
		heightDesc = fmt.Sprintf("%.1f centimeters tall", sp.AverageHeightM*100)
	default:
		heightDesc = fmt.Sprintf("%.2f meters tall", sp.AverageHeightM)
	}
	spreadDesc := fmt.Sprintf("%.1f meters wide", sp.AverageSpreadM)

	habitats := "alien planetary terrain"
	if len(sp.NativeBiomeNames) > 0 {
		habitats = strings.Join(sp.NativeBiomeNames, " and ")
	}

	adaptationsText := ""
	if len(sp.Adaptations) > 0 {
		limit := len(sp.Adaptations)
		if limit > 3 {
			limit = 3
		}
		adaptationsText = strings.Join(sp.Adaptations[:limit], ", ")
	}

	solventNote := ""
	if solventKey != "" && solventKey != "H2O" {
		solventNote = fmt.Sprintf(" adapted to exotic %s biochemistry", solventKey)
	}

	if style == SpeciesStyleBotanicalPlate {
		parts := []string{
			fmt.Sprintf("A masterwork archival botanical monograph plate illustrating %s (%s), an indigenous %s discovered on %s%s.",
				sp.CommonName, sp.ScientificName, kingdomLabel, planetName, solventNote),
			fmt.Sprintf("Morphology & Growth Form: %s, measuring approximately %s with a spread of %s.",
				sp.GrowthForm, heightDesc, spreadDesc),
			fmt.Sprintf("Coloration & Pigments: Characterized by %s with exact chromatic palette (%s), showing delicate gradient transitions and luster.",
				sp.PigmentName, sp.PigmentColorHex),
			fmt.Sprintf(`Structural Anatomy: Form category "%s" structured from %s.`,
				sp.FormCategory, sp.StructuralPolymer),
			fmt.Sprintf("Reproductive Apparatus: %s.", sp.ReproductionMethod),
		}
		if adaptationsText != "" {
			parts = append(parts, fmt.Sprintf("Evolutionary Traits: %s.", adaptationsText))
		}
		parts = append(parts,
			fmt.Sprintf("Native Substrate: Endemic to %s under %.2fg gravity and %s bar atmosphere.",
				habitats, gravityG, formatCleanFloat(pressureVal)),
			"Artistic Style: Highly detailed scientific expedition illustration on vintage aged cream parchment paper, clean orthographic anatomical cross-sections, fine-line ink engraving with watercolor washes, labeled botanical callouts, high scientific plausibility, 8k resolution, crisp focus.",
		)
		return strings.Join(parts, " "), style, "3:4"
	}

	parts := []string{
		fmt.Sprintf("National Geographic high-detail macro nature photograph of %s (%s), a living %s%s thriving in its native biome (%s) on %s.",
			sp.CommonName, sp.ScientificName, kingdomLabel, solventNote, habitats, planetName),
		fmt.Sprintf("Physical Structure: %s, standing %s high, constructed of biological %s.",
			sp.GrowthForm, heightDesc, sp.StructuralPolymer),
		fmt.Sprintf("Chromatic Texture: Glowing with vivid %s (%s), capturing subsurface scattering, translucency, and natural surface moisture.",
			sp.PigmentName, sp.PigmentColorHex),
		fmt.Sprintf("Reproduction & Spores: Showing %s.", sp.ReproductionMethod),
		fmt.Sprintf("Lighting & Environment: Bathed in %s, casting soft atmospheric shadows across alien soil and rock formations.", stellarLight),
		"Cinematic Composition: Extreme shallow depth of field, tactile organic textures, crisp focus on intricate biological membranes, volumetric atmospheric mist, realistic 8k nature photography, photorealistic, uncompressed.",
	}
	return strings.Join(parts, " "), style, "1:1"
}

func formatCleanFloat(v float64) string {
	if math.IsNaN(v) || math.IsInf(v, 0) || v == 0 {
		return "0"
	}
	return strconv.FormatFloat(v, 'f', -1, 64)
}

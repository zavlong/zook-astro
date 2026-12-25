package xenobiology

import (
	"fmt"
	"math"
	"strings"
)

type fungiArchetypeConfig struct {
	formCategory       FungiFormCategory
	growthForm         string
	habitatType        string
	baseHeightM        float64
	baseSpreadM        float64
	trophicType        string
	nativeBiomes       []biomeRef
	compatibleBiomeIDs []int
	reproductionMethod string
	fieldNote          func(biomes string) string
	adaptations        []string
}

// GenerateFungiEcosystem generates the procedural xenofungi catalog for a world.
func GenerateFungiEcosystem(params FungiParams) PlanetaryFungiSummary {
	if !params.HasBiosphere {
		return PlanetaryFungiSummary{
			HasFungi:            false,
			IsMulticellular:     false,
			DominantTrophicType: "None",
			DominantPolymer:     "None (Abiotic)",
			TotalSpeciesCount:   0,
			DiversityTier:       "Sterile",
			SummaryText:         "Devoid of fungal decomposers or heterotrophic mycelial life.",
			SpeciesList:         []XenofungiSpecies{},
		}
	}

	solventKey := params.SolventKey
	if solventKey == "" {
		solventKey = "H2O"
	}
	systemAgeGyr := 4.5
	if params.SystemAgeGyr != nil {
		systemAgeGyr = *params.SystemAgeGyr
	}
	gravityG := 1.0
	if params.GravityG != nil {
		gravityG = *params.GravityG
	}
	pBar := 1.0
	if params.PressureBar != nil {
		pBar = *params.PressureBar
	}
	surfaceTempKVal := 288.0
	if params.SurfaceTempK != nil {
		surfaceTempKVal = *params.SurfaceTempK
	}

	presentBiomeIDs := make(map[int]bool)
	for _, b := range params.BiomeGrid {
		presentBiomeIDs[int(b)] = true
	}

	isAllCryoBiomes := len(presentBiomeIDs) > 0
	isAllVolcanicBiomes := len(presentBiomeIDs) > 0
	hasAnySolidBiome := false
	hasAnyWaterBiome := false
	for id := range presentBiomeIDs {
		if !CryoBiomeIDs[id] {
			isAllCryoBiomes = false
		}
		if !VolcanicBiomeIDs[id] {
			isAllVolcanicBiomes = false
		}
		if SolidLandBiomeIDs[id] {
			hasAnySolidBiome = true
		}
		if WaterBiomeIDs[id] {
			hasAnyWaterBiome = true
		}
	}
	isCryoWorld := isAllCryoBiomes || (params.SurfaceTempK != nil && *params.SurfaceTempK < 215) || solventKey == "NH3-H2O"

	var hasLand bool
	if params.HasLand == nil {
		if len(presentBiomeIDs) > 0 {
			hasLand = hasAnySolidBiome
		} else if params.CoveragePct != nil {
			hasLand = *params.CoveragePct < 100
		} else {
			hasLand = true
		}
	} else {
		hasLand = *params.HasLand
		if hasLand && len(presentBiomeIDs) > 0 && !hasAnySolidBiome {
			hasLand = false
		}
	}

	var hasLiquid bool
	if params.HasLiquid == nil {
		if len(presentBiomeIDs) > 0 {
			hasLiquid = hasAnyWaterBiome
		} else if params.CoveragePct != nil {
			hasLiquid = *params.CoveragePct > 0
		} else {
			hasLiquid = true
		}
	} else {
		hasLiquid = *params.HasLiquid
	}

	rng := CreateSeedRNG(uint32(params.Seed*37 + 0x8a1d7f4b))
	bioDescLower := strings.ToLower(params.BiosphereDescription)
	plantIsUnicellular := params.PlantMulticellular != nil && !*params.PlantMulticellular
	isMulticellular := !plantIsUnicellular && (strings.Contains(bioDescLower, "multicellular") ||
		(!strings.Contains(bioDescLower, "unicellular") && !strings.Contains(bioDescLower, "microbial") && systemAgeGyr >= 2.8))

	g := math.Max(0.15, gravityG)
	heightMultiplier := math.Pow(1.0/g, 0.55)

	structuralPolymer := "Cellular Glucosamine Biofilm"
	if isMulticellular {
		structuralPolymer = "Melanized Chitin & Beta-Glucan"
	}
	if isCryoWorld || solventKey == "NH3-H2O" {
		if isMulticellular {
			structuralPolymer = "Cryo-Glycerol Chitosan Hydrogel & Trehalose Matrix"
		} else {
			structuralPolymer = "Cryo-Active Glucosamine Biofilm"
		}
	} else if strings.Contains(strings.ToLower(solventKey), "methane") {
		if isMulticellular {
			structuralPolymer = "Silica-Sclerotized Polycyclic Chitin"
		} else {
			structuralPolymer = "Silica-Frustule Hydrocarbon Biofilm"
		}
	} else if isAllVolcanicBiomes {
		if isMulticellular {
			structuralPolymer = "Silica-Sclerotized Pyritic Chitin"
		} else {
			structuralPolymer = "Thermophilic Mineral Biofilm"
		}
	}

	speciesCount := CalculateWeightedSpeciesCount(WeightedSpeciesParams{
		SystemAgeGyr:         systemAgeGyr,
		HasLiquid:            hasLiquid,
		HasLand:              hasLand,
		SolventKey:           solventKey,
		SurfaceTempK:         surfaceTempKVal,
		PressureBar:          pBar,
		IsMulticellular:      isMulticellular,
		BiosphereDescription: params.BiosphereDescription,
		PresentBiomeCount:    len(presentBiomeIDs),
		RNG:                  rng,
	})

	diversityTier := "Developed Mycota"
	if !isMulticellular {
		diversityTier = "Microbial Yeasts"
	} else if speciesCount < 8 {
		diversityTier = "Pioneer Mold"
	} else if speciesCount >= 15 && hasLiquid && hasLand {
		diversityTier = "Hyper-Diverse Mycelial Web"
	}

	var archetypes []fungiArchetypeConfig
	if isMulticellular {
		archetypes = multicellularFungiArchetypes()
	} else {
		archetypes = unicellularFungiArchetypes()
	}

	candidatePool := make([]fungiArchetypeConfig, 0, len(archetypes))
	for _, arch := range archetypes {
		if arch.habitatType == "aquatic" && !hasLiquid {
			continue
		}
		if arch.habitatType == "land" && !hasLand {
			continue
		}
		if arch.habitatType == "amphibious" && !hasLand && !hasLiquid {
			continue
		}
		if len(presentBiomeIDs) > 0 && !hasAnyBiomeInSet(arch.compatibleBiomeIDs, presentBiomeIDs) {
			continue
		}
		candidatePool = append(candidatePool, arch)
	}

	if len(candidatePool) == 0 {
		for _, arch := range archetypes {
			if arch.habitatType == "aquatic" && !hasLiquid {
				continue
			}
			if arch.habitatType == "land" && !hasLand {
				continue
			}
			candidatePool = append(candidatePool, arch)
		}
	}

	shuffledPool := make([]fungiArchetypeConfig, len(candidatePool))
	copy(shuffledPool, candidatePool)
	for i := len(shuffledPool) - 1; i > 0; i-- {
		j := int(math.Floor(rng() * float64(i+1)))
		shuffledPool[i], shuffledPool[j] = shuffledPool[j], shuffledPool[i]
	}

	targetCount := speciesCount
	if targetCount > len(shuffledPool) {
		targetCount = len(shuffledPool)
	}
	selectedArchetypes := shuffledPool[:targetCount]

	speciesList := make([]XenofungiSpecies, 0, targetCount)
	usedScientificNames := make(map[string]bool)
	usedCommonNames := make(map[string]bool)
	seenGrowthForms := make(map[string]bool)

	for i, arch := range selectedArchetypes {
		if seenGrowthForms[arch.growthForm] {
			continue
		}
		seenGrowthForms[arch.growthForm] = true

		specRng := CreateSeedRNG(uint32(params.Seed*109 + int64(i)*2677))

		var scaledHeight float64
		if isMulticellular {
			scaledHeight = toFixed(arch.baseHeightM*heightMultiplier*(0.85+specRng()*0.3), 2)
		} else {
			scaledHeight = toFixed(arch.baseHeightM*(0.85+specRng()*0.3), 4)
		}
		spreadMult := 1.0
		if isMulticellular {
			spreadMult = heightMultiplier
		}
		scaledSpread := toFixed(arch.baseSpreadM*spreadMult*(0.85+specRng()*0.3), 1)

		colorIdx := (i + int(math.Floor(specRng()*float64(len(FungiColorTaxonomy))))) % len(FungiColorTaxonomy)
		colorEntry := FungiColorTaxonomy[colorIdx]
		colorHex := pickRandom(colorEntry.HexColors, specRng)

		resolvedBiomes := make([]biomeRef, 0, len(arch.nativeBiomes))
		for _, b := range arch.nativeBiomes {
			if len(presentBiomeIDs) == 0 || presentBiomeIDs[b.id] {
				resolvedBiomes = append(resolvedBiomes, b)
			}
		}
		if len(resolvedBiomes) == 0 && len(presentBiomeIDs) > 0 {
			for _, id := range arch.compatibleBiomeIDs {
				if presentBiomeIDs[id] {
					name := BiomeNames[id]
					if name == "" {
						name = "Plains"
					}
					resolvedBiomes = append(resolvedBiomes, biomeRef{id: id, name: name})
					if len(resolvedBiomes) == 2 {
						break
					}
				}
			}
			if len(resolvedBiomes) == 0 {
				resolvedBiomes = arch.nativeBiomes
			}
		} else if len(resolvedBiomes) == 0 {
			resolvedBiomes = arch.nativeBiomes
		}

		nativeBiomeIDs := make([]int, len(resolvedBiomes))
		nativeBiomeNames := make([]string, len(resolvedBiomes))
		for idx, b := range resolvedBiomes {
			nativeBiomeIDs[idx] = b.id
			nativeBiomeNames[idx] = b.name
		}

		scientificName, commonName := GenerateCoherentFungiName(
			arch.formCategory,
			scaledHeight,
			nativeBiomeIDs,
			colorEntry,
			i,
			specRng,
			usedScientificNames,
			usedCommonNames,
		)

		coverage := jsRound(5.0 + specRng()*20.0)
		descNote := arch.fieldNote(strings.Join(nativeBiomeNames, ", "))

		speciesList = append(speciesList, XenofungiSpecies{
			ID:                 fmt.Sprintf("fungi_%d_%d", params.Seed, i),
			Kingdom:            "Fungi",
			FormCategory:       arch.formCategory,
			CommonName:         commonName,
			ScientificName:     scientificName,
			GrowthForm:         arch.growthForm,
			TrophicType:        arch.trophicType,
			PigmentName:        colorEntry.PigmentLabel,
			PigmentColorHex:    colorHex,
			AverageHeightM:     math.Max(0.001, scaledHeight),
			AverageSpreadM:     math.Max(0.05, scaledSpread),
			StructuralPolymer:  structuralPolymer,
			ReproductionMethod: arch.reproductionMethod,
			NativeBiomeIDs:     nativeBiomeIDs,
			NativeBiomeNames:   nativeBiomeNames,
			CanopyCoveragePct:  coverage,
			Adaptations:        append([]string(nil), arch.adaptations...),
			Description:        descNote,
		})
	}

	dominantTrophicType := "Saprotrophic Decomposer"
	if len(speciesList) > 0 {
		dominantTrophicType = speciesList[0].TrophicType
	}

	var summaryText string
	if !hasLand && hasLiquid {
		summaryText = fmt.Sprintf("%s: %d distinct pelagic marine fungal taxa decomposing oceanic organic matter and colonizing hydrothermal vents.", diversityTier, len(speciesList))
	} else if !isMulticellular {
		summaryText = fmt.Sprintf("%s: %d distinct single-celled yeast and micro-mold taxa cycling nutrients across planetary soils.", diversityTier, len(speciesList))
	} else {
		summaryText = fmt.Sprintf("%s: %d distinct macro-fungal taxa decomposing dead biomass, forming mycorrhizal symbionts, and harvesting ambient radiation.", diversityTier, len(speciesList))
	}

	return PlanetaryFungiSummary{
		HasFungi:            true,
		IsMulticellular:     isMulticellular,
		DominantTrophicType: dominantTrophicType,
		DominantPolymer:     structuralPolymer,
		TotalSpeciesCount:   len(speciesList),
		DiversityTier:       diversityTier,
		SummaryText:         summaryText,
		SpeciesList:         speciesList,
	}
}

// GetFungiForTileBiomes filters fungal species native to primary or optional secondary biome.
func GetFungiForTileBiomes(speciesList []XenofungiSpecies, primaryBiomeID int, secondaryBiomeID *int) []XenofungiSpecies {
	out := make([]XenofungiSpecies, 0)
	for _, s := range speciesList {
		matched := false
		for _, id := range s.NativeBiomeIDs {
			if id == primaryBiomeID || (secondaryBiomeID != nil && id == *secondaryBiomeID) {
				matched = true
				break
			}
		}
		if matched {
			out = append(out, s)
		}
	}
	return out
}

package xenobiology

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

type floraArchetypeConfig struct {
	formCategory       PlantFormCategory
	growthForm         string
	habitatType        string // "land", "aquatic", "amphibious"
	baseHeightM        float64
	baseSpreadM        float64
	nativeBiomes       []biomeRef
	compatibleBiomeIDs []int
	reproductionMethod string
	fieldNote          func(biomes string) string
	adaptations        []string
}

var (
	rePurplishTeal  = regexp.MustCompile(`(?i)purplish-teal`)
	reGoldenAmber   = regexp.MustCompile(`(?i)golden-amber`)
	reCrimsonOrange = regexp.MustCompile(`(?i)crimson-orange`)
	reBlueGreen     = regexp.MustCompile(`(?i)blue-green`)
)

func sanitizeColorMentions(s, colorAdjLower string) string {
	s = rePurplishTeal.ReplaceAllString(s, colorAdjLower)
	s = reGoldenAmber.ReplaceAllString(s, colorAdjLower)
	s = reCrimsonOrange.ReplaceAllString(s, colorAdjLower)
	s = reBlueGreen.ReplaceAllString(s, colorAdjLower)
	return s
}


// GeneratePlantEcosystem generates the procedural xenoflora catalog for a world.
func GeneratePlantEcosystem(params EcosystemParams) PlanetaryEcosystemSummary {
	solventKey := params.SolventKey
	if solventKey == "" {
		solventKey = "H2O"
	}
	if !params.HasBiosphere {
		return PlanetaryEcosystemSummary{
			HasPlantLife:        false,
			IsMulticellular:     false,
			DominantPigment:     "None (Sterile Regolith)",
			DominantPigmentHex:  "#71717a",
			PhotosynthesisType:  "None",
			BiochemistrySolvent: solventKey,
			StructuralBase:      "Inorganic Crust",
			CanopyHeightRangeM:  CanopyHeightRangeM{Min: 0, Max: 0},
			TotalSpeciesCount:   0,
			DiversityTier:       "Sterile",
			SummaryText:         "Devoid of autotrophic vegetation. Extreme abiotic radiation and lack of self-replicating biochemical pathways prevent indigenous plant life.",
			SpeciesList:         []XenofloraSpecies{},
		}
	}

	systemAgeGyr := 4.5
	if params.SystemAgeGyr != nil {
		systemAgeGyr = *params.SystemAgeGyr
	}
	starTeff := 5778.0
	if params.StarTeff != nil {
		starTeff = *params.StarTeff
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

	rng := CreateSeedRNG(uint32(params.Seed) ^ 0x4f19b7d2)
	bioDescLower := strings.ToLower(params.BiosphereDescription)
	isMulticellular := strings.Contains(bioDescLower, "multicellular") ||
		(!strings.Contains(bioDescLower, "unicellular") && !strings.Contains(bioDescLower, "microbial") && systemAgeGyr >= 2.8)

	g := math.Max(0.15, gravityG)
	heightMultiplier := math.Pow(1.0/g, 0.65)

	pigmentInfo := GetPigmentRegime(starTeff, solventKey, isCryoWorld, params.SurfaceTempK)

	structuralBase := "Extracellular Biofilm Matrix & Polysaccharides"
	if isMulticellular {
		structuralBase = "Lignified Cellulose"
	}
	solvLower := strings.ToLower(solventKey)
	if isCryoWorld || solventKey == "NH3-H2O" {
		if isMulticellular {
			structuralBase = "Cryo-Proteoglycan & Glycerol-Cellulose Gel"
		} else {
			structuralBase = "Cryo-Proteoglycan Mucilaginous Biofilm"
		}
	} else if strings.Contains(solvLower, "methane") || strings.Contains(solvLower, "ethane") {
		if isMulticellular {
			structuralBase = "Silica-Sclerotized Polyaromatic Frustules"
		} else {
			structuralBase = "Silica-Frustule Hydrocarbon Biofilms"
		}
	} else if isAllVolcanicBiomes {
		if isMulticellular {
			structuralBase = "Silica-Reinforced Biomineral Matrix"
		} else {
			structuralBase = "Vitreous Mineral Biofilm Crust"
		}
	} else if isMulticellular && g > 1.6 {
		structuralBase = "Silica-Reinforced Biomineralized Cellulose"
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

	diversityTier := "Developing Flora"
	if !isMulticellular {
		diversityTier = "Microbial Biofilms"
	} else if speciesCount < 8 {
		diversityTier = "Pioneer Bryophytes"
	} else if speciesCount >= 15 && hasLiquid {
		diversityTier = "Hyper-Diverse Megabiome"
	}

	var archetypes []floraArchetypeConfig
	if isMulticellular {
		archetypes = multicellularFloraArchetypes(g, pBar)
	} else {
		archetypes = unicellularFloraArchetypes()
	}

	candidatePool := make([]floraArchetypeConfig, 0, len(archetypes))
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

	shuffledPool := make([]floraArchetypeConfig, len(candidatePool))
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

	speciesList := make([]XenofloraSpecies, 0, targetCount)
	minCanopyH := 999.0
	maxCanopyH := 0.0
	usedScientificNames := make(map[string]bool)
	usedCommonNames := make(map[string]bool)
	seenGrowthForms := make(map[string]bool)

	for i, arch := range selectedArchetypes {
		if seenGrowthForms[arch.growthForm] {
			continue
		}
		seenGrowthForms[arch.growthForm] = true

		specRng := CreateSeedRNG(uint32(params.Seed*73 + int64(i)*1993))

		var scaledHeight float64
		if isMulticellular {
			scaledHeight = toFixed(arch.baseHeightM*heightMultiplier*(0.85+specRng()*0.3), 1)
		} else {
			scaledHeight = toFixed(arch.baseHeightM*(0.85+specRng()*0.3), 3)
		}
		spreadMult := 1.0
		if isMulticellular {
			spreadMult = heightMultiplier
		}
		scaledSpread := toFixed(arch.baseSpreadM*spreadMult*(0.85+specRng()*0.3), 1)

		if scaledHeight < minCanopyH {
			minCanopyH = scaledHeight
		}
		if scaledHeight > maxCanopyH {
			maxCanopyH = scaledHeight
		}

		baseColor := pigmentInfo.BaseHexColors[i%len(pigmentInfo.BaseHexColors)]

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

		scientificName, commonName, colorAdjective := GenerateCoherentSpeciesName(
			pigmentInfo.RegimeKey,
			arch.formCategory,
			isMulticellular,
			scaledHeight,
			nativeBiomeIDs,
			i,
			specRng,
			usedScientificNames,
			usedCommonNames,
		)

		coverage := jsRound(10.0 + specRng()*25.0)
		colorAdjLower := strings.ToLower(colorAdjective)
		descNote := sanitizeColorMentions(arch.fieldNote(strings.Join(nativeBiomeNames, ", ")), colorAdjLower)

		sanitizedAdaptations := make([]string, len(arch.adaptations))
		for aIdx, adapt := range arch.adaptations {
			sanitizedAdaptations[aIdx] = sanitizeColorMentions(adapt, colorAdjLower)
		}

		speciesList = append(speciesList, XenofloraSpecies{
			ID:                 fmt.Sprintf("flora_%d_%d", params.Seed, i),
			FormCategory:       arch.formCategory,
			CommonName:         commonName,
			ScientificName:     scientificName,
			GrowthForm:         arch.growthForm,
			TrophicType:        pigmentInfo.TrophicType,
			PigmentName:        pigmentInfo.PigmentName,
			PigmentColorHex:    baseColor,
			AverageHeightM:     math.Max(0.001, scaledHeight),
			AverageSpreadM:     math.Max(0.1, scaledSpread),
			StructuralPolymer:  structuralBase,
			ReproductionMethod: arch.reproductionMethod,
			NativeBiomeIDs:     nativeBiomeIDs,
			NativeBiomeNames:   nativeBiomeNames,
			CanopyCoveragePct:  coverage,
			Adaptations:        sanitizedAdaptations,
			Description:        descNote,
		})
	}

	var summaryText string
	if !hasLand && hasLiquid {
		if !isMulticellular {
			summaryText = fmt.Sprintf("%s: %d distinct unicellular pelagic autotrophic taxa blooming across global ocean waters.", diversityTier, len(speciesList))
		} else {
			summaryText = fmt.Sprintf("%s: %d distinct pelagic marine autotrophic taxa (global ocean world with no dry land).", diversityTier, len(speciesList))
		}
	} else if !isMulticellular {
		summaryText = fmt.Sprintf("%s: %d distinct unicellular autotrophic taxa colonizing land and shallow seas as colored soil crusts and algal mats with %s pigments.", diversityTier, len(speciesList), strings.ToLower(pigmentInfo.PigmentName))
	} else {
		summaryText = fmt.Sprintf("%s: %d distinct autotrophic taxa dominated by %s light harvesting, with canopy heights reaching up to %sm.", diversityTier, len(speciesList), strings.ToLower(pigmentInfo.PigmentName), jsFloatStr(maxCanopyH))
	}

	if params.BiosphereDescription != "" {
		summaryText = params.BiosphereDescription + " " + summaryText
	}

	if minCanopyH == 999.0 {
		minCanopyH = 0
	}

	return PlanetaryEcosystemSummary{
		HasPlantLife:        true,
		IsMulticellular:     isMulticellular,
		DominantPigment:     pigmentInfo.PigmentName,
		DominantPigmentHex:  pigmentInfo.BaseHexColors[0],
		PhotosynthesisType:  pigmentInfo.TrophicType,
		BiochemistrySolvent: solventKey,
		StructuralBase:      structuralBase,
		CanopyHeightRangeM:  CanopyHeightRangeM{Min: minCanopyH, Max: maxCanopyH},
		TotalSpeciesCount:   len(speciesList),
		DiversityTier:       diversityTier,
		SummaryText:         summaryText,
		SpeciesList:         speciesList,
	}
}


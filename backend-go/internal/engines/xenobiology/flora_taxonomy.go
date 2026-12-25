package xenobiology

import (
	"fmt"
	"math"
	"strings"
)

// ColorTaxonomy maps pigment regime keys to Greek/Latin prefixes and English adjectives.
var ColorTaxonomy = map[string][]ColorPrefixEntry{
	"Chlorophyll": {
		{Prefix: "Chloro", EnglishAdj: "Emerald"},
		{Prefix: "Viridi", EnglishAdj: "Verdant"},
		{Prefix: "Prasino", EnglishAdj: "Viridian"},
		{Prefix: "Smaragdo", EnglishAdj: "Jade"},
	},
	"Carotenoid": {
		{Prefix: "Chryso", EnglishAdj: "Golden"},
		{Prefix: "Xantho", EnglishAdj: "Amber"},
		{Prefix: "Auro", EnglishAdj: "Gilded"},
		{Prefix: "Fulvo", EnglishAdj: "Russet"},
		{Prefix: "Croco", EnglishAdj: "Saffron"},
	},
	"IR": {
		{Prefix: "Melano", EnglishAdj: "Obsidian"},
		{Prefix: "Porphyro", EnglishAdj: "Purple-Black"},
		{Prefix: "Atro", EnglishAdj: "Midnight"},
		{Prefix: "Ianthino", EnglishAdj: "Velvet"},
	},
	"UV": {
		{Prefix: "Cyano", EnglishAdj: "Azure"},
		{Prefix: "Caeruleo", EnglishAdj: "Cerulean"},
		{Prefix: "Glauco", EnglishAdj: "Teal"},
		{Prefix: "Phycocyano", EnglishAdj: "Cobalt"},
	},
	"Cryo": {
		{Prefix: "Cryo", EnglishAdj: "Cryo-Frost"},
		{Prefix: "Gelido", EnglishAdj: "Glacial"},
		{Prefix: "Glacio", EnglishAdj: "Indigo-Ice"},
		{Prefix: "Ammonio", EnglishAdj: "Amethyst-Frost"},
		{Prefix: "Iantho", EnglishAdj: "Violet"},
		{Prefix: "Porphyro", EnglishAdj: "Amethyst"},
	},
	"Hydrocarbon": {
		{Prefix: "Carbo", EnglishAdj: "Bitumen"},
		{Prefix: "Piceo", EnglishAdj: "Pitch-Brown"},
		{Prefix: "Bitumino", EnglishAdj: "Tar"},
		{Prefix: "Chalco", EnglishAdj: "Smoky-Copper"},
	},
}

// UnicellularFormSuffixes lists morphology stems for microbial mats and crusts.
var UnicellularFormSuffixes = []FormSuffixEntry{
	{Suffix: "stroma", Gender: GenderNeut, EnglishNouns: []string{"Stromatolite-Crust", "Biofilm-Weave"}},
	{Suffix: "derma", Gender: GenderNeut, EnglishNouns: []string{"Soil-Crust", "Regolith-Skin"}},
	{Suffix: "pelte", Gender: GenderFem, EnglishNouns: []string{"Algal-Mat", "Crust-Sheet"}},
	{Suffix: "thrix", Gender: GenderFem, EnglishNouns: []string{"Filament-Turf", "Algal-Turf"}},
	{Suffix: "taphris", Gender: GenderFem, EnglishNouns: []string{"Plains-Crust", "Micro-Mat"}},
	{Suffix: "biont", Gender: GenderMasc, EnglishNouns: []string{"Colonial-Biofilm", "Micro-Colony"}},
}

// MulticellularFormSuffixes lists morphology stems for multicellular plant form categories.
var MulticellularFormSuffixes = map[PlantFormCategory][]FormSuffixEntry{
	PlantFormTree: {
		{Suffix: "dendron", Gender: GenderNeut, EnglishNouns: []string{"Canopy-Tree", "Arbor"}},
		{Suffix: "cladus", Gender: GenderMasc, EnglishNouns: []string{"Bough-Tree", "Canopy-Arbor"}},
		{Suffix: "phyton", Gender: GenderNeut, EnglishNouns: []string{"Pillar-Tree", "Mega-Canopy"}},
		{Suffix: "caulis", Gender: GenderMasc, EnglishNouns: []string{"Trunk-Tree", "Colonnade"}},
	},
	PlantFormFrond: {
		{Suffix: "pteris", Gender: GenderFem, EnglishNouns: []string{"Fern-Frond", "Plume-Frond"}},
		{Suffix: "pteryx", Gender: GenderFem, EnglishNouns: []string{"Wing-Frond", "Feather-Blade"}},
		{Suffix: "frons", Gender: GenderFem, EnglishNouns: []string{"Siphon-Frond", "Fan-Blade"}},
		{Suffix: "stemma", Gender: GenderNeut, EnglishNouns: []string{"Ribbon-Frond", "Spray-Fern"}},
	},
	PlantFormCushion: {
		{Suffix: "pulvinus", Gender: GenderMasc, EnglishNouns: []string{"Cushion-Dome", "Pebble-Succulent"}},
		{Suffix: "sphaera", Gender: GenderFem, EnglishNouns: []string{"Globe-Succulent", "Dome-Cushion"}},
		{Suffix: "plax", Gender: GenderFem, EnglishNouns: []string{"Plate-Lichen", "Shield-Cushion"}},
		{Suffix: "lobus", Gender: GenderMasc, EnglishNouns: []string{"Lobed-Rosette", "Button-Cushion"}},
	},
	PlantFormMat: {
		{Suffix: "stroma", Gender: GenderNeut, EnglishNouns: []string{"Stromatolite-Mat", "Biofilm-Weave"}},
		{Suffix: "derma", Gender: GenderNeut, EnglishNouns: []string{"Crust-Lichen", "Ground-Carpet"}},
		{Suffix: "pelte", Gender: GenderFem, EnglishNouns: []string{"Velvet-Thallus", "Sheet-Lichen"}},
		{Suffix: "rhiza", Gender: GenderFem, EnglishNouns: []string{"Rhizome-Felt", "Carpet-Bryophyte"}},
	},
	PlantFormKelp: {
		{Suffix: "phyceae", Gender: GenderFem, EnglishNouns: []string{"Ribbon-Kelp", "Siphon-Wrack"}},
		{Suffix: "siphon", Gender: GenderNeut, EnglishNouns: []string{"Tubular-Wrack", "Pelagic-Tendril"}},
		{Suffix: "nemus", Gender: GenderNeut, EnglishNouns: []string{"Float-Weed", "Pelagic-Tendril"}},
		{Suffix: "zona", Gender: GenderFem, EnglishNouns: []string{"Tidal-Wrack", "Coastal-Kelp"}},
	},
	PlantFormSpire: {
		{Suffix: "spira", Gender: GenderFem, EnglishNouns: []string{"Needle-Spire", "Pinnacle"}},
		{Suffix: "turris", Gender: GenderFem, EnglishNouns: []string{"Tower-Spire", "Chimney-Spire"}},
		{Suffix: "columna", Gender: GenderFem, EnglishNouns: []string{"Columnar-Spire", "Obelisk"}},
		{Suffix: "stachys", Gender: GenderFem, EnglishNouns: []string{"Spike-Spire", "Spore-Spire"}},
	},
}

// Size- and habitat-aligned flora epithets.
var (
	MicroEpithets = []EpithetEntry{
		{Masc: "pumilus", Fem: "pumila", Neut: "pumilum", English: "Pygmy"},
		{Masc: "nanus", Fem: "nana", Neut: "nanum", English: "Dwarf"},
		{Masc: "crustosus", Fem: "crustosa", Neut: "crustosum", English: "Crust"},
		{Masc: "humilis", Fem: "humilis", Neut: "humile", English: "Low-Creeping"},
		{Masc: "subtilis", Fem: "subtilis", Neut: "subtile", English: "Micro"},
		{Masc: "tenuis", Fem: "tenuis", Neut: "tenue", English: "Sheet"},
		{Masc: "repens", Fem: "repens", Neut: "repens", English: "Creeping"},
	}
	MediumEpithets = []EpithetEntry{
		{Masc: "gracilis", Fem: "gracilis", Neut: "gracile", English: "Slender"},
		{Masc: "elegans", Fem: "elegans", Neut: "elegans", English: "Elegant"},
		{Masc: "communis", Fem: "communis", Neut: "commune", English: "Common"},
		{Masc: "ramosus", Fem: "ramosa", Neut: "ramosum", English: "Branching"},
		{Masc: "intermedius", Fem: "intermedia", Neut: "intermedium", English: "Midland"},
		{Masc: "decorus", Fem: "decora", Neut: "decorum", English: "Ornate"},
	}
	LargeEpithets = []EpithetEntry{
		{Masc: "grandis", Fem: "grandis", Neut: "grande", English: "Great"},
		{Masc: "titanis", Fem: "titanis", Neut: "titane", English: "Titanic"},
		{Masc: "giganteus", Fem: "gigantea", Neut: "giganteum", English: "Giant"},
		{Masc: "excelsus", Fem: "excelsa", Neut: "excelsum", English: "Towering"},
		{Masc: "procerus", Fem: "procera", Neut: "procerum", English: "High-Canopy"},
		{Masc: "magnificus", Fem: "magnifica", Neut: "magnificum", English: "Majestic"},
		{Masc: "colossalis", Fem: "colossalis", Neut: "colossale", English: "Colossal"},
	}
	VolcanicEpithets = []EpithetEntry{
		{Masc: "volcanicus", Fem: "volcanica", Neut: "volcanicum", English: "Volcanic"},
		{Masc: "pyrogenus", Fem: "pyrogena", Neut: "pyrogenum", English: "Pyric"},
		{Masc: "ignescens", Fem: "ignescens", Neut: "ignescens", English: "Caldera"},
		{Masc: "chalcophilus", Fem: "chalcophila", Neut: "chalcophilum", English: "Thermal"},
	}
	CryoEpithets = []EpithetEntry{
		{Masc: "cryophilus", Fem: "cryophila", Neut: "cryophilum", English: "Frost-Tolerant"},
		{Masc: "borealis", Fem: "borealis", Neut: "boreale", English: "Boreal"},
		{Masc: "gelidus", Fem: "gelida", Neut: "gelidum", English: "Glacial"},
		{Masc: "pergelidus", Fem: "pergelida", Neut: "pergelidum", English: "Permafrost"},
	}
	AquaticEpithets = []EpithetEntry{
		{Masc: "pelagicus", Fem: "pelagica", Neut: "pelagicum", English: "Pelagic"},
		{Masc: "marinus", Fem: "marina", Neut: "marinum", English: "Coastal"},
		{Masc: "abyssalis", Fem: "abyssalis", Neut: "abyssale", English: "Abyssal"},
		{Masc: "thalassicus", Fem: "thalassica", Neut: "thalassicum", English: "Oceanic"},
	}
	AridEpithets = []EpithetEntry{
		{Masc: "eremicus", Fem: "eremica", Neut: "eremicum", English: "Desert"},
		{Masc: "xerophilus", Fem: "xerophila", Neut: "xerophilum", English: "Drought-Resistant"},
		{Masc: "saxatilis", Fem: "saxatilis", Neut: "saxatile", English: "Lithic"},
		{Masc: "arenarius", Fem: "arenaria", Neut: "arenarium", English: "Dune"},
	}
	StromatoliteEpithets = []EpithetEntry{
		{Masc: "stromatolyticus", Fem: "stromatolytica", Neut: "stromatolyticum", English: "Stromatolitic"},
		{Masc: "edaphicus", Fem: "edaphica", Neut: "edaphicum", English: "Soil-Bound"},
		{Masc: "endolithicus", Fem: "endolithica", Neut: "endolithicum", English: "Endolithic"},
	}
)

// PigmentRegimeInfo describes the photobiology regime derived from star Teff and solvent.
type PigmentRegimeInfo struct {
	RegimeKey     string
	TrophicType   string
	PigmentName   string
	BaseHexColors []string
}

// GetPigmentRegime derives pigment photobiology from star temperature, solvent, and surface temp.
func GetPigmentRegime(starTeff float64, solventKey string, isCryoWorld bool, surfaceTempK *float64) PigmentRegimeInfo {
	if solventKey == "" {
		solventKey = "H2O"
	}
	isAmmonia := solventKey == "NH3-H2O"
	solvLower := strings.ToLower(solventKey)
	isHydrocarbon := strings.Contains(solvLower, "methane") || strings.Contains(solvLower, "ethane")

	if isAmmonia || isCryoWorld || (surfaceTempK != nil && *surfaceTempK < 215) {
		return PigmentRegimeInfo{
			RegimeKey:     "Cryo",
			TrophicType:   "Cryogenic Psychrophilic Photoautotroph",
			PigmentName:   "Cryogenic Polyphenols & Rhodopsins (Deep Violet)",
			BaseHexColors: []string{"#6d328f", "#512373", "#5a2278", "#45185e", "#7e3fa6"},
		}
	}
	if isHydrocarbon {
		return PigmentRegimeInfo{
			RegimeKey:     "Hydrocarbon",
			TrophicType:   "Non-Aqueous Hydrocarbon Phototroph",
			PigmentName:   "Conjugated Polyene Carotenoids (Copper-Smoky)",
			BaseHexColors: []string{"#8a5229", "#63391b", "#9c663b", "#734424"},
		}
	}
	if starTeff < 3900 {
		return PigmentRegimeInfo{
			RegimeKey:     "IR",
			TrophicType:   "Near-IR Anoxygenic Bacteriochlorotroph",
			PigmentName:   "IR-Absorbing Bacteriochlorophyll & Retinal (Purple/Black)",
			BaseHexColors: []string{"#4a1f59", "#381445", "#2a0e36", "#5c226e", "#321040"},
		}
	}
	if starTeff < 5100 {
		return PigmentRegimeInfo{
			RegimeKey:     "Carotenoid",
			TrophicType:   "Carotenoid-Enhanced Photoautotroph",
			PigmentName:   "Carotenoid & Xanthophyll Complex (Amber-Gold)",
			BaseHexColors: []string{"#b87b28", "#995f19", "#c98a34", "#7d4a11", "#a8671b"},
		}
	}
	if starTeff <= 6800 {
		return PigmentRegimeInfo{
			RegimeKey:     "Chlorophyll",
			TrophicType:   "Oxygenic Chlorophyll A/B Photoautotroph",
			PigmentName:   "Chlorophyll A/B Light Harvesting Complex (Emerald Green)",
			BaseHexColors: []string{"#3d7a42", "#28612e", "#1c4d21", "#4d9454", "#2d6935"},
		}
	}
	return PigmentRegimeInfo{
		RegimeKey:     "UV",
		TrophicType:   "UV-Shielding Phycocyanin Photoautotroph",
		PigmentName:   "Phycocyanin & Melanin Cuticle Shield (Cyan-Teal)",
		BaseHexColors: []string{"#237e87", "#1b636b", "#2c939e", "#174e54", "#38a8b5"},
	}
}

func inflectEpithet(e EpithetEntry, g GrammaticalGender) string {
	switch g {
	case GenderMasc:
		return e.Masc
	case GenderFem:
		return e.Fem
	default:
		return e.Neut
	}
}

func hasAnyBiomeInSet(ids []int, set map[int]bool) bool {
	for _, id := range ids {
		if set[id] {
			return true
		}
	}
	return false
}

// GenerateCoherentSpeciesName synthesizes aligned Latin binomial and English common flora names.
func GenerateCoherentSpeciesName(
	regimeKey string,
	formCategory PlantFormCategory,
	isMulticellular bool,
	scaledHeight float64,
	nativeBiomeIDs []int,
	speciesIndex int,
	rng SeedRNG,
	usedScientificNames map[string]bool,
	usedCommonNames map[string]bool,
) (scientificName, commonName, colorAdjective string) {
	colorList, ok := ColorTaxonomy[regimeKey]
	if !ok {
		colorList = ColorTaxonomy["Chlorophyll"]
	}
	colorEntry := colorList[(speciesIndex+int(math.Floor(rng()*float64(len(colorList)))))%len(colorList)]

	var suffixList []FormSuffixEntry
	if !isMulticellular {
		suffixList = UnicellularFormSuffixes
	} else {
		suffixList = MulticellularFormSuffixes[formCategory]
		if len(suffixList) == 0 {
			suffixList = MulticellularFormSuffixes[PlantFormTree]
		}
	}
	formEntry := suffixList[(speciesIndex+int(math.Floor(rng()*float64(len(suffixList)))))%len(suffixList)]
	genus := colorEntry.Prefix + formEntry.Suffix

	epithetPool := make([]EpithetEntry, 0, 24)
	if hasAnyBiomeInSet(nativeBiomeIDs, VolcanicBiomeIDs) {
		epithetPool = append(epithetPool, VolcanicEpithets...)
	}
	if hasAnyBiomeInSet(nativeBiomeIDs, CryoBiomeIDs) || regimeKey == "Cryo" {
		epithetPool = append(epithetPool, CryoEpithets...)
	}
	if hasAnyBiomeInSet(nativeBiomeIDs, AquaticBiomeIDs) || formCategory == PlantFormKelp {
		epithetPool = append(epithetPool, AquaticEpithets...)
	}
	if hasAnyBiomeInSet(nativeBiomeIDs, AridBiomeIDs) {
		epithetPool = append(epithetPool, AridEpithets...)
	}
	if !isMulticellular {
		epithetPool = append(epithetPool, StromatoliteEpithets...)
	}

	if scaledHeight < 0.15 {
		epithetPool = append(epithetPool, MicroEpithets...)
	} else if scaledHeight > 8.0 {
		epithetPool = append(epithetPool, LargeEpithets...)
	} else {
		epithetPool = append(epithetPool, MediumEpithets...)
	}

	chosenEpithet := pickRandom(epithetPool, rng)
	for attempt := 0; attempt < len(epithetPool); attempt++ {
		idx := (attempt + int(math.Floor(rng()*float64(len(epithetPool))))) % len(epithetPool)
		candidate := epithetPool[idx]
		testSci := genus + " " + inflectEpithet(candidate, formEntry.Gender)
		if usedScientificNames == nil || !usedScientificNames[testSci] {
			chosenEpithet = candidate
			break
		}
	}

	epithetLatin := inflectEpithet(chosenEpithet, formEntry.Gender)
	finalScientificName := genus + " " + epithetLatin

	englishNoun := pickRandom(formEntry.EnglishNouns, rng)
	var finalCommonName string
	if strings.Contains(strings.ToLower(englishNoun), strings.ToLower(chosenEpithet.English)) {
		finalCommonName = colorEntry.EnglishAdj + " " + englishNoun
	} else {
		finalCommonName = chosenEpithet.English + " " + colorEntry.EnglishAdj + " " + englishNoun
	}

	if usedScientificNames != nil && usedScientificNames[finalScientificName] {
		for sIdx := 1; sIdx < len(suffixList); sIdx++ {
			altForm := suffixList[(speciesIndex+sIdx)%len(suffixList)]
			altSci := colorEntry.Prefix + altForm.Suffix + " " + epithetLatin
			if !usedScientificNames[altSci] {
				finalScientificName = altSci
				finalCommonName = chosenEpithet.English + " " + colorEntry.EnglishAdj + " " + pickRandom(altForm.EnglishNouns, rng)
				break
			}
		}
		if usedScientificNames[finalScientificName] {
			counter := 2
			for usedScientificNames[fmt.Sprintf("%s %d", finalScientificName, counter)] {
				counter++
			}
			finalScientificName = fmt.Sprintf("%s %d", finalScientificName, counter)
			finalCommonName = fmt.Sprintf("%s Type %d", finalCommonName, counter)
		}
	}

	if usedScientificNames != nil {
		usedScientificNames[finalScientificName] = true
	}
	if usedCommonNames != nil {
		usedCommonNames[finalCommonName] = true
	}

	return finalScientificName, finalCommonName, colorEntry.EnglishAdj
}

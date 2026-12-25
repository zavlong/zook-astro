package xenobiology

import (
	"fmt"
	"math"
	"strings"
)

// FungiColorTaxonomy defines extraterrestrial fungal pigment and melanin families.
var FungiColorTaxonomy = []FungiColorPrefixEntry{
	{
		Prefix:       "Melano",
		EnglishAdj:   "Obsidian",
		HexColors:    []string{"#1e1b2e", "#2a2438", "#14121a", "#3b324d", "#251e33"},
		PigmentLabel: "Radioprotective High-Density Melanin",
	},
	{
		Prefix:       "Phosphoro",
		EnglishAdj:   "Bioluminescent",
		HexColors:    []string{"#38ef7d", "#11998e", "#00f2fe", "#4facfe", "#00c6ff"},
		PigmentLabel: "Luciferin-Luciferase Bioluminescent Photophores",
	},
	{
		Prefix:       "Porphyro",
		EnglishAdj:   "Amethyst",
		HexColors:    []string{"#8a2387", "#5f0a87", "#a044ff", "#6a097d", "#845ec2"},
		PigmentLabel: "Polyketide Anthraquinone Pigments (Purple-Violet)",
	},
	{
		Prefix:       "Chryso",
		EnglishAdj:   "Golden",
		HexColors:    []string{"#e65c00", "#f9d423", "#d4af37", "#e17055", "#fdcb6e"},
		PigmentLabel: "Lipophilic Carotenoids & Xanthophylls (Gold-Amber)",
	},
	{
		Prefix:       "Cyano",
		EnglishAdj:   "Azure",
		HexColors:    []string{"#0984e3", "#00cec9", "#74b9ff", "#17c0eb", "#38ada9"},
		PigmentLabel: "Hydrated Copper-Phenol Complexes (Cyan-Teal)",
	},
	{
		Prefix:       "Leuko",
		EnglishAdj:   "Ghost-White",
		HexColors:    []string{"#f5f6fa", "#dcdde1", "#dfe4ea", "#f1f2f6", "#ced6e0"},
		PigmentLabel: "Achromatic Silica-Chitin Cuticle (Ghost-White)",
	},
	{
		Prefix:       "Pyro",
		EnglishAdj:   "Crimson",
		HexColors:    []string{"#c0392b", "#e74c3c", "#d63031", "#ff4757", "#b71540"},
		PigmentLabel: "Polypore Rubro-Phenols (Crimson-Scarlet)",
	},
	{
		Prefix:       "Phaeo",
		EnglishAdj:   "Dusk-Brown",
		HexColors:    []string{"#4b382a", "#6d4c41", "#5d4037", "#795548", "#3e2723"},
		PigmentLabel: "Sclerotized Lignicolous Tannins (Dusk-Umbre)",
	},
}

// FungiFormSuffixes maps fungal morphological categories to Latin stems and English nouns.
var FungiFormSuffixes = map[FungiFormCategory][]FormSuffixEntry{
	FungiFormCap: {
		{Suffix: "agaricus", Gender: GenderMasc, EnglishNouns: []string{"Cap-Mushroom", "Gilled-Agaric"}},
		{Suffix: "pileus", Gender: GenderMasc, EnglishNouns: []string{"Parasol-Cap", "Umbrella-Cap"}},
		{Suffix: "myces", Gender: GenderNeut, EnglishNouns: []string{"Stipe-Mushroom", "Fungal-Cap"}},
	},
	FungiFormBracket: {
		{Suffix: "porus", Gender: GenderMasc, EnglishNouns: []string{"Bracket-Shelf", "Wood-Polypore"}},
		{Suffix: "derma", Gender: GenderNeut, EnglishNouns: []string{"Shelf-Fungus", "Trunk-Conk"}},
		{Suffix: "taphris", Gender: GenderFem, EnglishNouns: []string{"Plate-Bracket", "Ledge-Polypore"}},
	},
	FungiFormPuffball: {
		{Suffix: "globus", Gender: GenderMasc, EnglishNouns: []string{"Puffball", "Spore-Globe"}},
		{Suffix: "gaster", Gender: GenderMasc, EnglishNouns: []string{"Puff-Bulb", "Bellows-Fungus"}},
		{Suffix: "sphaera", Gender: GenderFem, EnglishNouns: []string{"Spore-Sphere", "Puff-Dome"}},
	},
	FungiFormCup: {
		{Suffix: "calyx", Gender: GenderMasc, EnglishNouns: []string{"Spore-Cup", "Chalice-Fungus"}},
		{Suffix: "apotheca", Gender: GenderFem, EnglishNouns: []string{"Goblet-Fungus", "Spore-Bowl"}},
		{Suffix: "crater", Gender: GenderMasc, EnglishNouns: []string{"Basin-Cup", "Dew-Cup"}},
	},
	FungiFormCoral: {
		{Suffix: "clava", Gender: GenderFem, EnglishNouns: []string{"Coral-Club", "Antler-Fungus"}},
		{Suffix: "ramosus", Gender: GenderMasc, EnglishNouns: []string{"Branching-Coral", "Fingered-Fungus"}},
		{Suffix: "cornu", Gender: GenderNeut, EnglishNouns: []string{"Antler-Spire", "Club-Coral"}},
	},
	FungiFormMycelialNet: {
		{Suffix: "mycelium", Gender: GenderNeut, EnglishNouns: []string{"Hyphal-Net", "Mycelial-Weave"}},
		{Suffix: "thrix", Gender: GenderFem, EnglishNouns: []string{"Mold-Filament", "Cobweb-Mold"}},
		{Suffix: "rhiza", Gender: GenderFem, EnglishNouns: []string{"Rhizomorph-Web", "Spore-Lace"}},
	},
	FungiFormYeast: {
		{Suffix: "zyma", Gender: GenderFem, EnglishNouns: []string{"Budding-Yeast", "Ferment-Yeast"}},
		{Suffix: "saccharo", Gender: GenderMasc, EnglishNouns: []string{"Sugar-Yeast", "Biofilm-Yeast"}},
		{Suffix: "chytris", Gender: GenderFem, EnglishNouns: []string{"Micro-Chytrid", "Flagellated-Zoosporoid"}},
	},
	FungiFormMicroMold: {
		{Suffix: "mucor", Gender: GenderMasc, EnglishNouns: []string{"Pin-Mold", "Spore-Head"}},
		{Suffix: "monilia", Gender: GenderFem, EnglishNouns: []string{"Chain-Mold", "Beaded-Hypha"}},
		{Suffix: "penicillus", Gender: GenderMasc, EnglishNouns: []string{"Brush-Mold", "Micro-Spike"}},
	},
}

// Size and ecological niche epithets for fungi.
var (
	FungiMicroEpithets = []EpithetEntry{
		{Masc: "pumilus", Fem: "pumila", Neut: "pumilum", English: "Pygmy"},
		{Masc: "nanus", Fem: "nana", Neut: "nanum", English: "Dwarf"},
		{Masc: "subtilis", Fem: "subtilis", Neut: "subtile", English: "Micro"},
		{Masc: "crustosus", Fem: "crustosa", Neut: "crustosum", English: "Crust"},
		{Masc: "humilis", Fem: "humilis", Neut: "humile", English: "Low"},
	}
	FungiMediumEpithets = []EpithetEntry{
		{Masc: "elegans", Fem: "elegans", Neut: "elegans", English: "Delicate"},
		{Masc: "gracilis", Fem: "gracilis", Neut: "gracile", English: "Slender"},
		{Masc: "communis", Fem: "communis", Neut: "commune", English: "Common"},
		{Masc: "ramosus", Fem: "ramosa", Neut: "ramosum", English: "Branching"},
	}
	FungiLargeEpithets = []EpithetEntry{
		{Masc: "giganteus", Fem: "gigantea", Neut: "giganteum", English: "Giant"},
		{Masc: "grandis", Fem: "grandis", Neut: "grande", English: "Great"},
		{Masc: "titanis", Fem: "titanis", Neut: "titane", English: "Titanic"},
		{Masc: "colossalis", Fem: "colossalis", Neut: "colossale", English: "Colossal"},
	}
	FungiNicheEpithets = []EpithetEntry{
		{Masc: "bioluminescens", Fem: "bioluminescens", Neut: "bioluminescens", English: "Bioluminescent"},
		{Masc: "radiotrophicus", Fem: "radiotrophica", Neut: "radiotrophicum", English: "Radiotrophic"},
		{Masc: "saprophyticus", Fem: "saprophytica", Neut: "saprophyticum", English: "Decomposing"},
		{Masc: "lithophilus", Fem: "lithophila", Neut: "lithophilum", English: "Rock-Eating"},
		{Masc: "symbioticus", Fem: "symbiotica", Neut: "symbioticum", English: "Mycorrhizal"},
		{Masc: "pelagicus", Fem: "pelagica", Neut: "pelagicum", English: "Marine"},
		{Masc: "abyssalis", Fem: "abyssalis", Neut: "abyssale", English: "Abyssal"},
		{Masc: "cryophilus", Fem: "cryophila", Neut: "cryophilum", English: "Frost-Tolerant"},
		{Masc: "volcanicus", Fem: "volcanica", Neut: "volcanicum", English: "Volcanic"},
	}
)

// GenerateCoherentFungiName generates semantically aligned Latin binomial and English common fungi names.
func GenerateCoherentFungiName(
	formCategory FungiFormCategory,
	scaledHeight float64,
	nativeBiomeIDs []int,
	colorEntry FungiColorPrefixEntry,
	speciesIndex int,
	rng SeedRNG,
	usedScientificNames map[string]bool,
	usedCommonNames map[string]bool,
) (scientificName, commonName string) {
	suffixList := FungiFormSuffixes[formCategory]
	if len(suffixList) == 0 {
		suffixList = FungiFormSuffixes[FungiFormCap]
	}
	formEntry := suffixList[(speciesIndex+int(math.Floor(rng()*float64(len(suffixList)))))%len(suffixList)]
	genus := colorEntry.Prefix + formEntry.Suffix

	epithetPool := make([]EpithetEntry, 0, 24)
	if hasAnyBiomeInSet(nativeBiomeIDs, VolcanicBiomeIDs) {
		epithetPool = append(epithetPool, EpithetEntry{Masc: "volcanicus", Fem: "volcanica", Neut: "volcanicum", English: "Volcanic"})
	}
	if hasAnyBiomeInSet(nativeBiomeIDs, CryoBiomeIDs) {
		epithetPool = append(epithetPool, EpithetEntry{Masc: "cryophilus", Fem: "cryophila", Neut: "cryophilum", English: "Frost-Tolerant"})
	}
	if hasAnyBiomeInSet(nativeBiomeIDs, AquaticBiomeIDs) {
		epithetPool = append(epithetPool,
			EpithetEntry{Masc: "pelagicus", Fem: "pelagica", Neut: "pelagicum", English: "Marine"},
			EpithetEntry{Masc: "abyssalis", Fem: "abyssalis", Neut: "abyssale", English: "Abyssal"},
		)
	}
	if hasAnyBiomeInSet(nativeBiomeIDs, AridBiomeIDs) {
		epithetPool = append(epithetPool, EpithetEntry{Masc: "eremicus", Fem: "eremica", Neut: "eremicum", English: "Desert"})
	}

	epithetPool = append(epithetPool, FungiNicheEpithets...)

	if scaledHeight < 0.15 {
		epithetPool = append(epithetPool, FungiMicroEpithets...)
	} else if scaledHeight > 4.0 {
		epithetPool = append(epithetPool, FungiLargeEpithets...)
	} else {
		epithetPool = append(epithetPool, FungiMediumEpithets...)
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

	return finalScientificName, finalCommonName
}

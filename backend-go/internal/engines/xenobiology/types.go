package xenobiology

// PlantFormCategory enumerates procedural xenoflora morphological archetypes.
type PlantFormCategory string

const (
	PlantFormTree    PlantFormCategory = "Tree"
	PlantFormFrond   PlantFormCategory = "Frond"
	PlantFormCushion PlantFormCategory = "Cushion"
	PlantFormSpire   PlantFormCategory = "Spire"
	PlantFormMat     PlantFormCategory = "Mat"
	PlantFormKelp    PlantFormCategory = "Kelp"
)

// FungiFormCategory enumerates procedural xenofungi morphological archetypes.
type FungiFormCategory string

const (
	FungiFormCap         FungiFormCategory = "Cap"
	FungiFormBracket     FungiFormCategory = "Bracket"
	FungiFormPuffball    FungiFormCategory = "Puffball"
	FungiFormCup         FungiFormCategory = "Cup"
	FungiFormCoral       FungiFormCategory = "Coral"
	FungiFormMycelialNet FungiFormCategory = "MycelialNet"
	FungiFormYeast       FungiFormCategory = "Yeast"
	FungiFormMicroMold   FungiFormCategory = "MicroMold"
)

// GrammaticalGender enforces Latin/Greek binomial agreement.
type GrammaticalGender string

const (
	GenderMasc GrammaticalGender = "masc"
	GenderFem  GrammaticalGender = "fem"
	GenderNeut GrammaticalGender = "neut"
)

// CanopyHeightRangeM bounds the ecosystem's vertical canopy scale.
type CanopyHeightRangeM struct {
	Min float64 `json:"min"`
	Max float64 `json:"max"`
}

// XenofloraSpecies mirrors floraGen.XenofloraSpecies 1:1.
type XenofloraSpecies struct {
	ID                 string            `json:"id"`
	FormCategory       PlantFormCategory `json:"formCategory"`
	CommonName         string            `json:"commonName"`
	ScientificName     string            `json:"scientificName"`
	GrowthForm         string            `json:"growthForm"`
	TrophicType        string            `json:"trophicType"`
	PigmentName        string            `json:"pigmentName"`
	PigmentColorHex    string            `json:"pigmentColorHex"`
	AverageHeightM     float64           `json:"averageHeightM"`
	AverageSpreadM     float64           `json:"averageSpreadM"`
	StructuralPolymer  string            `json:"structuralPolymer"`
	ReproductionMethod string            `json:"reproductionMethod"`
	NativeBiomeIDs     []int             `json:"nativeBiomeIds"`
	NativeBiomeNames   []string          `json:"nativeBiomeNames"`
	CanopyCoveragePct  int               `json:"canopyCoveragePct"`
	Adaptations        []string          `json:"adaptations"`
	Description        string            `json:"description"`
}

// PlanetaryEcosystemSummary mirrors floraGen.PlanetaryEcosystemSummary 1:1.
type PlanetaryEcosystemSummary struct {
	HasPlantLife        bool               `json:"hasPlantLife"`
	IsMulticellular     bool               `json:"isMulticellular"`
	DominantPigment     string             `json:"dominantPigment"`
	DominantPigmentHex  string             `json:"dominantPigmentHex"`
	PhotosynthesisType  string             `json:"photosynthesisType"`
	BiochemistrySolvent string             `json:"biochemistrySolvent"`
	StructuralBase      string             `json:"structuralBase"`
	CanopyHeightRangeM  CanopyHeightRangeM `json:"canopyHeightRangeM"`
	TotalSpeciesCount   int                `json:"totalSpeciesCount"`
	DiversityTier       string             `json:"diversityTier"`
	SummaryText         string             `json:"summaryText"`
	SpeciesList         []XenofloraSpecies `json:"speciesList"`
}

// XenofungiSpecies mirrors fungiGen.XenofungiSpecies 1:1.
type XenofungiSpecies struct {
	ID                 string            `json:"id"`
	Kingdom            string            `json:"kingdom"`
	FormCategory       FungiFormCategory `json:"formCategory"`
	CommonName         string            `json:"commonName"`
	ScientificName     string            `json:"scientificName"`
	GrowthForm         string            `json:"growthForm"`
	TrophicType        string            `json:"trophicType"`
	PigmentName        string            `json:"pigmentName"`
	PigmentColorHex    string            `json:"pigmentColorHex"`
	AverageHeightM     float64           `json:"averageHeightM"`
	AverageSpreadM     float64           `json:"averageSpreadM"`
	StructuralPolymer  string            `json:"structuralPolymer"`
	ReproductionMethod string            `json:"reproductionMethod"`
	NativeBiomeIDs     []int             `json:"nativeBiomeIds"`
	NativeBiomeNames   []string          `json:"nativeBiomeNames"`
	CanopyCoveragePct  int               `json:"canopyCoveragePct"`
	Adaptations        []string          `json:"adaptations"`
	Description        string            `json:"description"`
}

// PlanetaryFungiSummary mirrors fungiGen.PlanetaryFungiSummary 1:1.
type PlanetaryFungiSummary struct {
	HasFungi            bool               `json:"hasFungi"`
	IsMulticellular     bool               `json:"isMulticellular"`
	DominantTrophicType string             `json:"dominantTrophicType"`
	DominantPolymer     string             `json:"dominantPolymer"`
	TotalSpeciesCount   int                `json:"totalSpeciesCount"`
	DiversityTier       string             `json:"diversityTier"`
	SummaryText         string             `json:"summaryText"`
	SpeciesList         []XenofungiSpecies `json:"speciesList"`
}

// EcosystemParams specifies inputs for GeneratePlantEcosystem.
type EcosystemParams struct {
	Seed                 int64    `json:"seed"`
	HasBiosphere         bool     `json:"hasBiosphere"`
	BiosphereDescription string   `json:"biosphereDescription,omitempty"`
	SystemAgeGyr         *float64 `json:"systemAgeGyr,omitempty"`
	StarTeff             *float64 `json:"starTeff,omitempty"`
	GravityG             *float64 `json:"gravityG,omitempty"`
	PressureBar          *float64 `json:"pressureBar,omitempty"`
	SolventKey           string   `json:"solventKey,omitempty"`
	HasLiquid            *bool    `json:"hasLiquid,omitempty"`
	HasLand              *bool    `json:"hasLand,omitempty"`
	CoveragePct          *float64 `json:"coveragePct,omitempty"`
	BiomeGrid            []uint8  `json:"biomeGrid,omitempty"`
	SurfaceTempK         *float64 `json:"surfaceTempK,omitempty"`
}

// FungiParams specifies inputs for GenerateFungiEcosystem.
type FungiParams struct {
	Seed                 int64    `json:"seed"`
	HasBiosphere         bool     `json:"hasBiosphere"`
	BiosphereDescription string   `json:"biosphereDescription,omitempty"`
	SystemAgeGyr         *float64 `json:"systemAgeGyr,omitempty"`
	StarTeff             *float64 `json:"starTeff,omitempty"`
	GravityG             *float64 `json:"gravityG,omitempty"`
	PressureBar          *float64 `json:"pressureBar,omitempty"`
	SolventKey           string   `json:"solventKey,omitempty"`
	HasLiquid            *bool    `json:"hasLiquid,omitempty"`
	HasLand              *bool    `json:"hasLand,omitempty"`
	CoveragePct          *float64 `json:"coveragePct,omitempty"`
	BiomeGrid            []uint8  `json:"biomeGrid,omitempty"`
	SurfaceTempK         *float64 `json:"surfaceTempK,omitempty"`
	PlantMulticellular   *bool    `json:"plantMulticellular,omitempty"`
}

// BotanicalArtOptions mirrors botanicalSpecimenData.BotanicalArtOptions.
type BotanicalArtOptions struct {
	Width        int     `json:"width,omitempty"`
	Height       int     `json:"height,omitempty"`
	ShowScaleBar bool    `json:"showScaleBar,omitempty"`
	ShowGrid     bool    `json:"showGrid,omitempty"`
	ShowLabels   bool    `json:"showLabels,omitempty"`
	StarTeff     float64 `json:"starTeff,omitempty"`
}

// FormSuffixEntry pairs a Latin/Greek form stem with its grammatical gender and English nouns.
type FormSuffixEntry struct {
	Suffix       string
	Gender       GrammaticalGender
	EnglishNouns []string
}

// ColorPrefixEntry pairs a Latin/Greek color stem with its English spectrum adjective.
type ColorPrefixEntry struct {
	Prefix     string
	EnglishAdj string
}

// EpithetEntry holds masculine/feminine/neuter Latin forms and their English equivalent.
type EpithetEntry struct {
	Masc    string
	Fem     string
	Neut    string
	English string
}

// FungiColorPrefixEntry defines a fungal pigment family and its associated color hex palette.
type FungiColorPrefixEntry struct {
	Prefix       string
	EnglishAdj   string
	HexColors    []string
	PigmentLabel string
}

type biomeRef struct {
	id   int
	name string
}

// Ecological Biome Regime Sets matching floraGen.ts exactly.
var (
	CryoBiomeIDs          = map[int]bool{7: true, 8: true, 13: true, 18: true, 21: true}
	VolcanicBiomeIDs      = map[int]bool{14: true, 15: true, 22: true}
	AridBiomeIDs          = map[int]bool{9: true, 10: true, 11: true, 16: true}
	TemperateLandBiomeIDs = map[int]bool{3: true, 4: true, 5: true, 6: true, 12: true}
	AquaticBiomeIDs       = map[int]bool{0: true, 1: true, 2: true, 17: true, 23: true}
	WaterBiomeIDs         = AquaticBiomeIDs
	PolarIceBiomeIDs      = CryoBiomeIDs
	SolidLandBiomeIDs     = map[int]bool{
		3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true, 10: true,
		11: true, 12: true, 13: true, 14: true, 15: true, 16: true, 18: true, 21: true, 22: true,
	}
)

// BiomeNames maps numeric biome IDs to their canonical xenobiology names.
var BiomeNames = map[int]string{
	0:  "Abyssal Trench",
	1:  "Deep Ocean",
	2:  "Continental Shelf / Shallows",
	3:  "Coastal Alluvial Basin",
	4:  "Lowland Silicate Plains",
	5:  "Temperate Continental Basin",
	6:  "High-Latitude Rocky Steppe",
	7:  "Tundra / Permafrost",
	8:  "Polar Glacial Ice",
	9:  "Arid Steppe / Scrub",
	10: "Hyper-Arid Dunes / Desert",
	11: "High Plateau / Badlands",
	12: "Mountain Cordillera",
	13: "Alpine Glacial Peaks",
	14: "Basalt Volcanic Crust",
	15: "Active Lava Caldera & Fissure",
	16: "Regolith Impact Craterlands",
	17: "Hydrocarbon Methane Sea",
	18: "Cryovolcanic Nitrogen Plains",
	21: "Cryotectonic Ice Fissure (Linea)",
	22: "Active Volcanic Shield & Lava Caldera",
	23: "Algal Sea",
}

package galaxy

import "github.com/zookastro/backend-go/internal/engines/sector"

// GalaxyMorphology mirrors GalaxyMorphology in galaxyData.ts.
type GalaxyMorphology string

const (
	MorphologySpiral       GalaxyMorphology = "spiral"
	MorphologyBarredSpiral GalaxyMorphology = "barred-spiral"
	MorphologyElliptical   GalaxyMorphology = "elliptical"
	MorphologyLenticular   GalaxyMorphology = "lenticular"
	MorphologyRing         GalaxyMorphology = "ring"
	MorphologyIrregular    GalaxyMorphology = "irregular"
	MorphologyEmpty        GalaxyMorphology = "empty"
)

// GalaxyConfig mirrors GalaxyConfig in galaxyData.ts.
type GalaxyConfig struct {
	Seed                int64            `json:"seed"`
	Name                string           `json:"name"`
	Morphology          GalaxyMorphology `json:"morphology"`
	Columns             int              `json:"columns"`
	Rows                int              `json:"rows"`
	RadiusKpc           float64          `json:"radiusKpc"`
	CoreRadiusFraction  float64          `json:"coreRadiusFraction"`
	ArmCount            int              `json:"armCount"`
	ArmWinding          float64          `json:"armWinding"`
	ArmWidth            float64          `json:"armWidth"`
	ArmStrength         float64          `json:"armStrength"`
	OverallDensityScale float64          `json:"overallDensityScale"`
}

// GalaxyGiantStar mirrors GalaxyGiantStar in galaxyData.ts.
type GalaxyGiantStar struct {
	ID           string                  `json:"id"`
	RelX         float64                 `json:"relX"`
	RelY         float64                 `json:"relY"`
	Mass         float64                 `json:"mass"`
	SpectralType string                  `json:"spectralType"`
	SpectralCat  sector.SpectralCategory `json:"spectralCat"`
	ColorHex     string                  `json:"colorHex"`
	GlowColor    string                  `json:"glowColor"`
	Size         float64                 `json:"size"`
}

// GalaxySectorHex mirrors GalaxySectorHex in galaxyData.ts.
type GalaxySectorHex struct {
	Col                 int               `json:"col"`
	Row                 int               `json:"row"`
	Coord               string            `json:"coord"`
	Name                string            `json:"name"`
	Seed                int               `json:"seed"`
	SeedString          string            `json:"seedString"`
	RNorm               float64           `json:"rNorm"`
	RKpc                float64           `json:"rKpc"`
	ThetaRad            float64           `json:"thetaRad"`
	Density             float64           `json:"density"`
	MeanAge             float64           `json:"meanAge"`
	AgeRange            float64           `json:"ageRange"`
	AgeDistribution     string            `json:"ageDistribution"`
	AgeMin              float64           `json:"ageMin"`
	AgeMax              float64           `json:"ageMax"`
	MetallicityMean     float64           `json:"metallicityMean"`
	ColorHex            string            `json:"colorHex"`
	Opacity             float64           `json:"opacity"`
	Region              string            `json:"region"`
	EstimatedStars50x50 int               `json:"estimatedStars50x50"`
	GiantStars          []GalaxyGiantStar `json:"giantStars"`
	HasNebula           bool              `json:"hasNebula"`
	NebulaName          string            `json:"nebulaName,omitempty"`
}

// GalaxyStats mirrors GalaxyGridData["stats"] in galaxyData.ts.
type GalaxyStats struct {
	TotalSectors        int     `json:"totalSectors"`
	ActiveSectors       int     `json:"activeSectors"`
	AvgDensity          float64 `json:"avgDensity"`
	AvgAge              float64 `json:"avgAge"`
	AvgMetallicity      float64 `json:"avgMetallicity"`
	TotalEstimatedStars int     `json:"totalEstimatedStars"`
	NebulaCount         int     `json:"nebulaCount"`
}

// GalaxyGridData mirrors GalaxyGridData in galaxyData.ts.
type GalaxyGridData struct {
	Config  GalaxyConfig      `json:"config"`
	Sectors []GalaxySectorHex `json:"sectors"`
	Stats   GalaxyStats       `json:"stats"`
}

// DefaultGalaxyConfig returns DEFAULT_GALAXY_CONFIG from galaxyData.ts.
func DefaultGalaxyConfig() GalaxyConfig {
	return GalaxyConfig{
		Seed:                4289,
		Name:                "Orion-Perseus Galaxy",
		Morphology:          MorphologySpiral,
		Columns:             50,
		Rows:                50,
		RadiusKpc:           35,
		CoreRadiusFraction:  0.16,
		ArmCount:            4,
		ArmWinding:          1.5,
		ArmWidth:            1.0,
		ArmStrength:         1.0,
		OverallDensityScale: 1.0,
	}
}

// Galaxy3DPointCloudData mirrors Galaxy3DPointCloudData in galaxy3DPointCloudGen.ts.
type Galaxy3DPointCloudData struct {
	StarPositions    []float32 `json:"starPositions"`
	StarColors       []float32 `json:"starColors"`
	StarSizes        []float32 `json:"starSizes"`
	GlowPositions    []float32 `json:"glowPositions"`
	GlowColors       []float32 `json:"glowColors"`
	GlowSizes        []float32 `json:"glowSizes"`
	NebulaPositions  []float32 `json:"nebulaPositions"`
	NebulaColors     []float32 `json:"nebulaColors"`
	NebulaSizes      []float32 `json:"nebulaSizes"`
	GasPositions     []float32 `json:"gasPositions"`
	GasColors        []float32 `json:"gasColors"`
	GasSizes         []float32 `json:"gasSizes"`
	GasSeeds         []float32 `json:"gasSeeds"`
	DustPositions    []float32 `json:"dustPositions"`
	DustColors       []float32 `json:"dustColors"`
	DustSizes        []float32 `json:"dustSizes"`
	DustSeeds        []float32 `json:"dustSeeds"`
	GiantPositions   []float32 `json:"giantPositions"`
	GiantColors      []float32 `json:"giantColors"`
	GiantSizes       []float32 `json:"giantSizes"`
	HexLinePositions []float32 `json:"hexLinePositions"`
	StarCount        int       `json:"starCount"`
	GlowCount        int       `json:"glowCount"`
	NebulaCount      int       `json:"nebulaCount"`
	GasCount         int       `json:"gasCount"`
	DustCount        int       `json:"dustCount"`
	GiantCount       int       `json:"giantCount"`
	WorldRadius      float64   `json:"worldRadius"`
}

// CompactGalaxyResult mirrors CompactGalaxyResult in compactGalaxyGen.ts.
type CompactGalaxyResult struct {
	GridData  sector.SectorHexGridData `json:"gridData"`
	SceneData sector.Sector3DSceneData `json:"sceneData"`
}

// FloatGridSummary mirrors summarizeFloatGrid output in parity fixtures.
type FloatGridSummary struct {
	Length    int       `json:"length"`
	Min       float64   `json:"min"`
	Max       float64   `json:"max"`
	Mean      float64   `json:"mean"`
	Samples16 []float64 `json:"samples16"`
}

// CompactNode3D mirrors sceneSummary.nodes3D entries in galaxy_compact.json.
type CompactNode3D struct {
	ID     string  `json:"id"`
	Coord  string  `json:"coord"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Z      float64 `json:"z"`
	IsSMBH bool    `json:"isSMBH"`
}

// CompactSceneSummary mirrors sceneSummary in galaxy_compact.json.
type CompactSceneSummary struct {
	Scale                    float64          `json:"scale"`
	WorldRadius              float64          `json:"worldRadius"`
	BHCount                  int              `json:"bhCount"`
	HyperlaneCount           int              `json:"hyperlaneCount"`
	WormholeCount            int              `json:"wormholeCount"`
	GasCount                 int              `json:"gasCount"`
	DustCount                int              `json:"dustCount"`
	StarPositionsSummary     FloatGridSummary `json:"starPositionsSummary"`
	HyperlanePositionsSummary FloatGridSummary `json:"hyperlanePositionsSummary"`
	WormholePositionsSummary FloatGridSummary `json:"wormholePositionsSummary"`
	Nodes3D                  []CompactNode3D  `json:"nodes3D"`
}

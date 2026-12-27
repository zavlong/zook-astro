package sector

// SpectralCategory classifies a primary star into broad spectral buckets.
type SpectralCategory string

const (
	SpectralOB      SpectralCategory = "ob"
	SpectralAF      SpectralCategory = "af"
	SpectralG       SpectralCategory = "g"
	SpectralKM      SpectralCategory = "km"
	SpectralRemnant SpectralCategory = "remnant"
)

// SectorMorphology is used by SectorView3D (sector.ts / morphology.ts).
type SectorMorphology string

const (
	MorphologyDisk    SectorMorphology = "disk"
	MorphologyCore    SectorMorphology = "core"
	MorphologyCluster SectorMorphology = "cluster"
	MorphologyHalo    SectorMorphology = "halo"
)

// StarGenParams mirrors StarGenParams in starSystemData.ts.
type StarGenParams struct {
	SysMass       float64 `json:"sysMass"`
	Age           float64 `json:"age"`
	Feh           float64 `json:"feh"`
	ForcedMult    string  `json:"forcedMult"`
	Seed          *int64  `json:"seed,omitempty"`
	ID            string  `json:"id,omitempty"`
	Name          string  `json:"name,omitempty"`
	SectorSeed    *int64  `json:"sectorSeed,omitempty"`
	SectorColumns *int    `json:"sectorColumns,omitempty"`
	SectorRows    *int    `json:"sectorRows,omitempty"`
	EmpireID      string  `json:"empireId,omitempty"`
}

// StarNode mirrors RealisticStarNode in astrophysics.ts.
type StarNode struct {
	Label        string  `json:"label"`
	Category     string  `json:"category"`
	Mass         float64 `json:"mass"`
	Lum          any     `json:"lum"`
	LumNum       float64 `json:"lumNum"`
	Radius       float64 `json:"radius"`
	Teff         float64 `json:"Teff"`
	LogG         float64 `json:"logg"`
	Tau          float64 `json:"tau"`
	SpectralType string  `json:"spectralType"`
	ColorHex     string  `json:"colorHex"`
}

// BinarySplit mirrors RealisticBinarySplit in astrophysics.ts.
type BinarySplit struct {
	Pair   string  `json:"pair"`
	AAU    float64 `json:"a_AU"`
	E      float64 `json:"e"`
	Regime string  `json:"regime"`
	SMaxA  float64 `json:"sMaxA"`
	SMaxB  float64 `json:"sMaxB"`
	PMin   float64 `json:"pMin"`
}

// ZoneInput mirrors RealisticZoneInput in starSystemData.ts.
type ZoneInput struct {
	Title               string  `json:"title"`
	Mass                float64 `json:"mass"`
	Lum                 float64 `json:"lum"`
	Age                 float64 `json:"age"`
	Feh                 float64 `json:"feh"`
	AIn                 float64 `json:"a_in"`
	AOut                float64 `json:"a_out"`
	StarTeff            float64 `json:"starTeff,omitempty"`
	StarCategory        string  `json:"starCategory,omitempty"`
	StarSpectralType    string  `json:"starSpectralType,omitempty"`
	StarLabel           string  `json:"starLabel,omitempty"`
	StarColorHex        string  `json:"starColorHex,omitempty"`
	RemnantType         *string `json:"remnantType,omitempty"`
	SystemHasNeutron    bool    `json:"systemHasNeutronStar,omitempty"`
	SystemHasWhiteDwarf bool    `json:"systemHasWhiteDwarf,omitempty"`
}

// Hydrosphere mirrors RealisticHydrosphere in astrophysics.ts.
type Hydrosphere struct {
	State       string   `json:"state"`
	Solvent     string   `json:"solvent,omitempty"`
	CoveragePct *float64 `json:"coveragePct,omitempty"`
	Biosphere   *string  `json:"biosphere,omitempty"`
	LiqKm       float64  `json:"liqKm"`
	ScKm        float64  `json:"scKm"`
	IceKm       float64  `json:"iceKm"`
	SiKm        float64  `json:"siKm"`
	CrustKm     *float64 `json:"crustKm,omitempty"`
}

// MagneticField mirrors RealisticMagneticField in astrophysics.ts.
type MagneticField struct {
	SurfaceFieldGauss      float64 `json:"surfaceFieldGauss"`
	SurfaceFieldMicroTesla float64 `json:"surfaceFieldMicroTesla"`
	MagneticMomentEarth    float64 `json:"magneticMomentEarth"`
	DynamoStatus           string  `json:"dynamoStatus"`
	HasActiveDynamo        bool    `json:"hasActiveDynamo"`
	CoreState              string  `json:"coreState"`
	MagnetopauseRadiusRp   float64 `json:"magnetopauseRadiusRp"`
	BowShockRadiusRp       float64 `json:"bowShockRadiusRp"`
	ShieldingEfficiencyPct float64 `json:"shieldingEfficiencyPct"`
	RadiationLevel         string  `json:"radiationLevel"`
	AuroraDescription      string  `json:"auroraDescription"`
	BiosphereImplication   string  `json:"biosphereImplication"`
}

// Moon mirrors RealisticMoon in astrophysics.ts.
type Moon struct {
	ID             string             `json:"id"`
	Name           string             `json:"name"`
	MoonClass      string             `json:"moonClass"`
	Origin         string             `json:"origin"`
	ARp            float64            `json:"a_Rp"`
	AKm            float64            `json:"a_km"`
	E              float64            `json:"e"`
	IncDeg         float64            `json:"incDeg"`
	PeriodDays     float64            `json:"periodDays"`
	MassEarth      float64            `json:"massEarth"`
	MassLunar      float64            `json:"massLunar"`
	RadiusEarth    float64            `json:"radiusEarth"`
	RadiusKm       float64            `json:"radiusKm"`
	DensityGcm3    float64            `json:"densityGcm3"`
	GravityG       float64            `json:"gravityG"`
	RockFrac       float64            `json:"rockFrac"`
	IceFrac        float64            `json:"iceFrac"`
	GasFrac        float64            `json:"gasFrac"`
	Albedo         float64            `json:"albedo"`
	TEq            float64            `json:"T_eq"`
	TAtm           float64            `json:"T_atm"`
	SurfaceTempK   float64            `json:"surfaceTempK"`
	GreenhouseK    float64            `json:"greenhouseK"`
	TidalW         float64            `json:"tidalW"`
	TidalFluxWm2   float64            `json:"tidalFluxWm2"`
	MuMin          float64            `json:"muMin"`
	PressureBar    *float64           `json:"pressureBar"`
	AtmosphereType string             `json:"atmosphereType"`
	Gases          map[string]float64 `json:"gases"`
	Hydrosphere    *Hydrosphere       `json:"hydrosphere"`
	Retrograde     bool               `json:"retrograde"`
	RotationHours  float64            `json:"rotationHours"`
	SpinState      string             `json:"spinState"`
	AxialTiltDeg   float64            `json:"axialTiltDeg"`
	MagneticField  *MagneticField     `json:"magneticField,omitempty"`
	HostStarTeff   float64            `json:"hostStarTeff,omitempty"`
}

// RingSystem mirrors RealisticRingSystem in starSystemData.ts.
type RingSystem struct {
	RingClass        string  `json:"ringClass"`
	InnerRadiusRp    float64 `json:"innerRadiusRp"`
	OuterRadiusRp    float64 `json:"outerRadiusRp"`
	InnerRadiusKm    float64 `json:"innerRadiusKm"`
	OuterRadiusKm    float64 `json:"outerRadiusKm"`
	MassLunar        float64 `json:"massLunar"`
	MassTt           float64 `json:"massTt"`
	RockFrac         float64 `json:"rockFrac"`
	IceFrac          float64 `json:"iceFrac"`
	MetalFrac        float64 `json:"metalFrac"`
	CompositionLabel string  `json:"compositionLabel"`
	OpticalDepth     float64 `json:"opticalDepth"`
}

// PlanetCustomPalette mirrors PlanetCustomPalette in starSystemData.ts.
type PlanetCustomPalette struct {
	LandLowHex      string `json:"landLowHex,omitempty"`
	LandHighHex     string `json:"landHighHex,omitempty"`
	OceanDeepHex    string `json:"oceanDeepHex,omitempty"`
	OceanShallowHex string `json:"oceanShallowHex,omitempty"`
	FloraHex        string `json:"floraHex,omitempty"`
	IceHex          string `json:"iceHex,omitempty"`
	CloudHex        string `json:"cloudHex,omitempty"`
	AtmoHex         string `json:"atmoHex,omitempty"`
}

// ZoneBody represents a union of RealisticPlanetBody and RealisticBeltBody.
type ZoneBody struct {
	Kind                 string               `json:"kind"`
	Role                 string               `json:"role,omitempty"`
	A                    float64              `json:"a"`
	ABirth               float64              `json:"a_birth"`
	BeltWidth            float64              `json:"beltWidth,omitempty"`
	RawSlotMassEarth     float64              `json:"rawSlotMassEarth,omitempty"`
	E                    float64              `json:"e,omitempty"`
	IncDeg               float64              `json:"incDeg"`
	OmegaNodeDeg         float64              `json:"omegaNodeDeg"`
	ArgPeriDeg           float64              `json:"argPeriDeg,omitempty"`
	MigrationHistory     string               `json:"migrationHistory,omitempty"`
	MassEarth            float64              `json:"massEarth"`
	MassJup              float64              `json:"massJup,omitempty"`
	RadiusEarth          float64              `json:"radiusEarth,omitempty"`
	DensityGcm3          float64              `json:"densityGcm3,omitempty"`
	GravityG             float64              `json:"gravityG,omitempty"`
	RockFrac             float64              `json:"rockFrac,omitempty"`
	IceFrac              float64              `json:"iceFrac,omitempty"`
	GasFrac              float64              `json:"gasFrac,omitempty"`
	TEq                  float64              `json:"T_eq,omitempty"`
	TAtm                 float64              `json:"T_atm,omitempty"`
	SurfaceTempK         float64              `json:"surfaceTempK,omitempty"`
	GreenhouseK          float64              `json:"greenhouseK,omitempty"`
	MuMin                float64              `json:"muMin,omitempty"`
	Albedo               float64              `json:"albedo,omitempty"`
	PressureBar          *float64             `json:"pressureBar,omitempty"`
	SudarskyClass        *string              `json:"sudarskyClass,omitempty"`
	PlanetClass          string               `json:"planetClass,omitempty"`
	AtmosphereType       string               `json:"atmosphereType,omitempty"`
	Gases                map[string]float64   `json:"gases,omitempty"`
	Hydrosphere          *Hydrosphere         `json:"hydrosphere,omitempty"`
	Rings                *string              `json:"rings,omitempty"`
	RingSystem           *RingSystem          `json:"ringSystem,omitempty"`
	RocheLimitRp         float64              `json:"rocheLimitRp,omitempty"`
	Moons                []Moon               `json:"moons,omitempty"`
	OrbitalPeriodDays    float64              `json:"orbitalPeriodDays,omitempty"`
	RotationHours        float64              `json:"rotationHours,omitempty"`
	SpinState            string               `json:"spinState,omitempty"`
	AxialTiltDeg         float64              `json:"axialTiltDeg,omitempty"`
	MagneticField        *MagneticField       `json:"magneticField,omitempty"`
	CustomPalette        *PlanetCustomPalette `json:"customPalette,omitempty"`
	IceCapSize           *float64             `json:"iceCapSize,omitempty"`
	HostStarTeff         float64              `json:"hostStarTeff,omitempty"`
	HostStarCategory     string               `json:"hostStarCategory,omitempty"`
	HostStarSpectralType string               `json:"hostStarSpectralType,omitempty"`
	HostStarLabel        string               `json:"hostStarLabel,omitempty"`
	HostStarColorHex     string               `json:"hostStarColorHex,omitempty"`
	ZoneIdx              *int                 `json:"zoneIdx,omitempty"`
}

// ZoneProbs mirrors RealisticPlanetaryZone.probs.
type ZoneProbs struct {
	A float64 `json:"A"`
	B float64 `json:"B"`
	C float64 `json:"C"`
	D float64 `json:"D"`
}

// PlanetaryZone mirrors RealisticPlanetaryZone in starSystemData.ts.
type PlanetaryZone struct {
	Title            string     `json:"title"`
	Mass             float64    `json:"mass"`
	Lum              float64    `json:"lum"`
	AIn              float64    `json:"a_in"`
	AOut             float64    `json:"a_out"`
	ASnow            float64    `json:"a_snow"`
	Archetype        string     `json:"archetype"`
	Probs            ZoneProbs  `json:"probs"`
	DiskMassEarth    float64    `json:"diskMassEarth"`
	Bodies           []ZoneBody `json:"bodies"`
	StarTeff         float64    `json:"starTeff,omitempty"`
	StarCategory     string     `json:"starCategory,omitempty"`
	StarSpectralType string     `json:"starSpectralType,omitempty"`
	StarLabel        string     `json:"starLabel,omitempty"`
	StarColorHex     string     `json:"starColorHex,omitempty"`
	RemnantType      *string    `json:"remnantType,omitempty"`
}

// HierarchyResult mirrors RealisticHierarchyResult in starSystemData.ts.
type HierarchyResult struct {
	ArchName string        `json:"archName"`
	Stars    []StarNode    `json:"stars"`
	Splits   []BinarySplit `json:"splits"`
	Zones    []ZoneInput   `json:"zones"`
}

// PlanetaryNebulaData mirrors PlanetaryNebulaData in starSystemData.ts.
type PlanetaryNebulaData struct {
	Name             string  `json:"name"`
	Kind             string  `json:"kind"`
	Morphology       string  `json:"morphology"`
	HostStarLabel    string  `json:"hostStarLabel"`
	HostRemnantClass string  `json:"hostRemnantClass"`
	InnerColorHex    string  `json:"innerColorHex"`
	OuterColorHex    string  `json:"outerColorHex"`
	AccentColorHex   string  `json:"accentColorHex"`
	RadiusLy         float64 `json:"radiusLy"`
	ExpansionKmS     int     `json:"expansionKmS"`
	AgeKyr           float64 `json:"ageKyr"`
	TiltX            float64 `json:"tiltX"`
	TiltZ            float64 `json:"tiltZ"`
	Seed             int     `json:"seed"`
}

// StarSystemResult mirrors RealisticStarSystemResult in starSystemData.ts.
type StarSystemResult struct {
	Roll            int                  `json:"roll"`
	Step1           StarGenParams        `json:"step1"`
	Hierarchy       HierarchyResult      `json:"hierarchy"`
	Zones           []PlanetaryZone      `json:"zones"`
	SeedUsed        *int64               `json:"seedUsed,omitempty"`
	PlanetaryNebula *PlanetaryNebulaData `json:"planetaryNebula"`
}

// StarGenFunc is an injectable star system generator (wired to engines/stargen during integration).
type StarGenFunc func(params StarGenParams) *StarSystemResult

// Point2D represents a 2D canvas coordinate.
type Point2D struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// SectorHexSystem mirrors SectorHexSystem in sectorData.ts.
type SectorHexSystem struct {
	Age                 float64              `json:"age"`
	Mass                float64              `json:"mass"`
	Metallicity         float64              `json:"metallicity"`
	ID                  string               `json:"id"`
	X                   float64              `json:"x"`
	Y                   float64              `json:"y"`
	Z                   *float64             `json:"z,omitempty"`
	InfluenceRadius     int                  `json:"influenceRadius"`
	ParsecX             float64              `json:"parsecX"`
	ParsecY             float64              `json:"parsecY"`
	Name                string               `json:"name"`
	Col                 int                  `json:"col"`
	Row                 int                  `json:"row"`
	Coord               string               `json:"coord"`
	PrimaryClass        string               `json:"primaryClass"`
	PrimaryMass         float64              `json:"primaryMass"`
	PrimaryStar         *StarNode            `json:"primaryStar,omitempty"`
	SpectralCat         SpectralCategory     `json:"spectralCat"`
	ColorHex            string               `json:"colorHex"`
	GlowColor           string               `json:"glowColor"`
	Teff                float64              `json:"teff"`
	LumLsun             float64              `json:"lumLsun"`
	IsRemnant           bool                 `json:"isRemnant"`
	RemnantType         *string              `json:"remnantType"`
	NStars              int                  `json:"nStars"`
	ArchName            string               `json:"archName"`
	CompanionStars      []StarNode           `json:"companionStars"`
	PlanetCount         int                  `json:"planetCount"`
	BeltCount           int                  `json:"beltCount"`
	CandidateHabitable  bool                 `json:"candidateHabitable"`
	HabitableWorldCount int                  `json:"habitableWorldCount"`
	HabitableTypes      []string             `json:"habitableTypes"`
	BiosphereDisplay    string               `json:"biosphereDisplay,omitempty"`
	IsNonMs             bool                 `json:"isNonMs,omitempty"`
	IsGiantSystem       bool                 `json:"isGiantSystem"`
	PlanetaryNebula     *PlanetaryNebulaData `json:"planetaryNebula"`
	SysResult           *StarSystemResult    `json:"sysResult,omitempty"`
}

// SectorHexCell mirrors SectorHexCell in sectorData.ts.
type SectorHexCell struct {
	Col    int              `json:"col"`
	Row    int              `json:"row"`
	Coord  string           `json:"coord"`
	System *SectorHexSystem `json:"system"`
}

// SectorHexConfig mirrors SectorHexConfig in sectorData.ts.
type SectorHexConfig struct {
	Seed             int64    `json:"seed"`
	Name             string   `json:"name"`
	Coord            string   `json:"coord,omitempty"`
	Columns          int      `json:"columns"`
	Rows             int      `json:"rows"`
	Density          float64  `json:"density"`
	MeanAge          float64  `json:"meanAge"`
	AgeSigma         float64  `json:"ageSigma"`
	AgeRange         float64  `json:"ageRange,omitempty"`
	AgeDistribution  string   `json:"ageDistribution,omitempty"`
	MetallicityMean  float64  `json:"metallicityMean"`
	MetallicitySigma float64  `json:"metallicitySigma"`
	HasNebula        *bool    `json:"hasNebula,omitempty"`
	GalaxyColorHex   string   `json:"galaxyColorHex,omitempty"`
	GalaxyOpacity    *float64 `json:"galaxyOpacity,omitempty"`
}

// SectorHyperlane mirrors SectorHyperlane in sectorData.ts.
type SectorHyperlane struct {
	ID          string  `json:"id"`
	SourceID    string  `json:"sourceId"`
	TargetID    string  `json:"targetId"`
	SourceCoord string  `json:"sourceCoord"`
	TargetCoord string  `json:"targetCoord"`
	X1          float64 `json:"x1"`
	Y1          float64 `json:"y1"`
	X2          float64 `json:"x2"`
	Y2          float64 `json:"y2"`
	LengthPx    float64 `json:"lengthPx"`
	LengthLy    float64 `json:"lengthLy"`
	IsEdgeLane  bool    `json:"isEdgeLane,omitempty"`
	IsWormhole  bool    `json:"isWormhole,omitempty"`
}

// SectorNebulaBlob mirrors SectorNebulaBlob in sectorData.ts.
type SectorNebulaBlob struct {
	CX        float64 `json:"cx"`
	CY        float64 `json:"cy"`
	RX        float64 `json:"rx"`
	RY        float64 `json:"ry"`
	Rotation  int     `json:"rotation"`
	CoreColor string  `json:"coreColor"`
	MidColor  string  `json:"midColor"`
	Opacity   float64 `json:"opacity"`
}

// SectorNebulaDustLane mirrors SectorNebulaDustLane in sectorData.ts.
type SectorNebulaDustLane struct {
	X1          float64 `json:"x1"`
	Y1          float64 `json:"y1"`
	X2          float64 `json:"x2"`
	Y2          float64 `json:"y2"`
	CX          float64 `json:"cx"`
	CY          float64 `json:"cy"`
	StrokeWidth float64 `json:"strokeWidth"`
	Opacity     float64 `json:"opacity"`
}

// SectorNebula mirrors SectorNebula in sectorData.ts.
type SectorNebula struct {
	Name        string                 `json:"name"`
	Type        string                 `json:"type"`
	Description string                 `json:"description"`
	Blobs       []SectorNebulaBlob     `json:"blobs"`
	DustLanes   []SectorNebulaDustLane `json:"dustLanes"`
}

// SectorStats mirrors SectorHexGridData["stats"] in sectorData.ts.
type SectorStats struct {
	TotalHexes          int     `json:"totalHexes"`
	OccupiedHexes       int     `json:"occupiedHexes"`
	OccupancyPct        float64 `json:"occupancyPct"`
	TotalStars          int     `json:"totalStars"`
	HyperlaneCount      int     `json:"hyperlaneCount"`
	OBCount             int     `json:"obCount"`
	AFCount             int     `json:"afCount"`
	GCount              int     `json:"gCount"`
	KMCount             int     `json:"kmCount"`
	RemnantCount        int     `json:"remnantCount"`
	MultipleSystemCount int     `json:"multipleSystemCount"`
	HeavyMassCount      int     `json:"heavyMassCount"`
	GiantCount          int     `json:"giantCount"`
	HabitableCount      int     `json:"habitableCount"`
	NonMsCount          int     `json:"nonMsCount"`
}

// SectorHexGridData mirrors SectorHexGridData in sectorData.ts.
type SectorHexGridData struct {
	Config             SectorHexConfig   `json:"config"`
	SectorWidth        float64           `json:"sectorWidth"`
	SectorHeight       float64           `json:"sectorHeight"`
	ParsecWidth        float64           `json:"parsecWidth"`
	ParsecHeight       float64           `json:"parsecHeight"`
	Cells              []SectorHexCell   `json:"cells"`
	Systems            []SectorHexSystem `json:"systems"`
	Hyperlanes         []SectorHyperlane `json:"hyperlanes"`
	IntegratedColorHex string            `json:"integratedColorHex"`
	HasNebula          bool              `json:"hasNebula"`
	Nebula             *SectorNebula     `json:"nebula"`
	HexRadius          float64           `json:"hexRadius"`
	HexCenterX         float64           `json:"hexCenterX"`
	HexCenterY         float64           `json:"hexCenterY"`
	HexPoints          string            `json:"hexPoints"`
	HexInnerPoints     string            `json:"hexInnerPoints"`
	HexVertices        []Point2D         `json:"hexVertices"`
	Stats              SectorStats       `json:"stats"`
	AutoEmpires        []SectorEmpire    `json:"autoEmpires,omitempty"`
}

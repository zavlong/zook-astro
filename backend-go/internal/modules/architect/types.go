package architect

import (
	"math"
	"strconv"
	"time"
)

// ============================================================================

type CelestialSubMoon struct {
	ID   string  `json:"id"`
	Name string  `json:"name"`
	Size int     `json:"size"`
	Dist float64 `json:"dist"`
	Type string  `json:"type"`
}

type CelestialMoon struct {
	ID    string             `json:"id"`
	Name  string             `json:"name"`
	Size  int                `json:"size"`
	Dist  float64            `json:"dist"`
	Type  string             `json:"type"`
	Moons []CelestialSubMoon `json:"moons"`
}

type CelestialBody struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	SMA       float64         `json:"sma"`
	Type      string          `json:"type"`
	Size      int             `json:"size"`
	Speed     float64         `json:"speed"`
	Ring      bool            `json:"ring,omitempty"`
	RandMode  bool            `json:"randMode,omitempty"`
	Moons     []CelestialMoon `json:"moons"`
	TotalDist int             `json:"totalDist,omitempty"`
	StepDelta int             `json:"stepDelta,omitempty"`
}

type StarConfig struct {
	Name  string  `json:"name"`
	Class string  `json:"class"`
	Size  int     `json:"size"`
	Dist  float64 `json:"dist,omitempty"`
}

type SystemScaling struct {
	Scale    float64 `json:"scale"`
	Exponent float64 `json:"exponent"`
	Offset   float64 `json:"offset"`
}

type ArchitectSystem struct {
	ID        string          `json:"id"`
	GalaxyID  string          `json:"_galaxyId"`
	Hierarchy string          `json:"hierarchy"` // single | circumbinary | s_type_binary
	Scaling   SystemScaling   `json:"scaling"`
	Star      StarConfig      `json:"star"`
	Star2     *StarConfig     `json:"star2,omitempty"`
	Bodies    []CelestialBody `json:"bodies"`
}

type GalaxyStarNode struct {
	DX       float64 `json:"dx"`
	DY       float64 `json:"dy"`
	DZ       float64 `json:"dz,omitempty"`
	Class    string  `json:"class"`
	Size     float64 `json:"size"`
	IsCenter bool    `json:"isCenter,omitempty"`
}

type GalaxySystemNode struct {
	ID        string           `json:"id"`
	Name      string           `json:"name"`
	X         float64          `json:"x"`
	Y         float64          `json:"y"`
	Z         float64          `json:"z,omitempty"`
	PresetKey *string          `json:"presetKey"`
	Desc      string           `json:"desc"`
	Stars     []GalaxyStarNode `json:"stars"`
}

type Hyperlane [2]string

type CelestialClassMeta struct {
	Value    string `json:"value"`
	Label    string `json:"label"`
	Category string `json:"category"`
}

// Project is a cloud-persisted Architect galaxy/system design.
type Project struct {
	ID            string                     `json:"id"`
	OwnerUserID   string                     `json:"ownerUserId"`
	OrgID         string                     `json:"orgId,omitempty"`
	Name          string                     `json:"name"`
	Description   string                     `json:"description"`
	GalaxyNodes   []GalaxySystemNode         `json:"galaxyNodes"`
	Hyperlanes    []Hyperlane                `json:"hyperlanes"`
	Systems       map[string]ArchitectSystem `json:"systems"`
	ScalingConfig SystemScaling              `json:"scalingConfig"`
	IsPublic      bool                       `json:"isPublic"`
	CreatedAt     time.Time                  `json:"createdAt"`
	UpdatedAt     time.Time                  `json:"updatedAt"`
}

type CreateProjectInput struct {
	Name          string                     `json:"name"`
	Description   string                     `json:"description"`
	OrgID         string                     `json:"orgId,omitempty"`
	GalaxyNodes   []GalaxySystemNode         `json:"galaxyNodes"`
	Hyperlanes    []Hyperlane                `json:"hyperlanes"`
	Systems       map[string]ArchitectSystem `json:"systems"`
	ScalingConfig *SystemScaling             `json:"scalingConfig,omitempty"`
	IsPublic      bool                       `json:"isPublic"`
}

type UpdateProjectInput struct {
	Name          *string                     `json:"name,omitempty"`
	Description   *string                     `json:"description,omitempty"`
	GalaxyNodes   *[]GalaxySystemNode         `json:"galaxyNodes,omitempty"`
	Hyperlanes    *[]Hyperlane                `json:"hyperlanes,omitempty"`
	Systems       *map[string]ArchitectSystem `json:"systems,omitempty"`
	ScalingConfig *SystemScaling              `json:"scalingConfig,omitempty"`
	IsPublic      *bool                       `json:"isPublic,omitempty"`
}

// ============================================================================
// Realistic Star System & Sector DTOs (Parity with Frontend Exporters/Importers)
// ============================================================================

type RealisticStep1 struct {
	SysMass    float64 `json:"sysMass"`
	Age        float64 `json:"age"`
	FeH        float64 `json:"feh"`
	ID         string  `json:"id,omitempty"`
	Name       string  `json:"name,omitempty"`
	ForcedMult string  `json:"forcedMult,omitempty"`
	Seed       *int64  `json:"seed,omitempty"`
}

type RealisticStarNode struct {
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

type RealisticBinarySplit struct {
	Pair   string  `json:"pair"`
	AAU    float64 `json:"a_AU"`
	E      float64 `json:"e"`
	Regime string  `json:"regime"`
	SMaxA  float64 `json:"sMaxA"`
	SMaxB  float64 `json:"sMaxB"`
	PMin   float64 `json:"pMin"`
}

type RealisticZoneMeta struct {
	Title            string  `json:"title"`
	Mass             float64 `json:"mass"`
	Lum              float64 `json:"lum"`
	Age              float64 `json:"age"`
	FeH              float64 `json:"feh"`
	AIn              float64 `json:"a_in"`
	AOut             float64 `json:"a_out"`
	StarTeff         float64 `json:"starTeff,omitempty"`
	StarCategory     string  `json:"starCategory,omitempty"`
	StarSpectralType string  `json:"starSpectralType,omitempty"`
	StarLabel        string  `json:"starLabel,omitempty"`
	StarColorHex     string  `json:"starColorHex,omitempty"`
}

type RealisticHierarchy struct {
	ArchName string                 `json:"archName"`
	Stars    []RealisticStarNode    `json:"stars"`
	Splits   []RealisticBinarySplit `json:"splits"`
	Zones    []RealisticZoneMeta    `json:"zones,omitempty"`
}

type RealisticHydrosphere struct {
	State       string   `json:"state"`
	Solvent     string   `json:"solvent,omitempty"`
	CoveragePct *float64 `json:"coveragePct,omitempty"`
	Biosphere   *string  `json:"biosphere"`
	LiqKm       float64  `json:"liqKm"`
	ScKm        float64  `json:"scKm"`
	IceKm       float64  `json:"iceKm"`
	SiKm        float64  `json:"siKm"`
	CrustKm     *float64 `json:"crustKm,omitempty"`
}

type RealisticMagneticField struct {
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

type RealisticRingSystem struct {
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

type RealisticMoon struct {
	ID             string                  `json:"id"`
	Name           string                  `json:"name"`
	Origin         string                  `json:"origin"`
	MoonClass      string                  `json:"moonClass"`
	ARp            float64                 `json:"a_Rp"`
	AKm            float64                 `json:"a_km"`
	PeriodDays     float64                 `json:"periodDays"`
	E              float64                 `json:"e"`
	IncDeg         float64                 `json:"incDeg"`
	Retrograde     bool                    `json:"retrograde"`
	MassLunar      float64                 `json:"massLunar"`
	MassEarth      float64                 `json:"massEarth"`
	RadiusKm       float64                 `json:"radiusKm"`
	RadiusEarth    float64                 `json:"radiusEarth"`
	DensityGcm3    float64                 `json:"densityGcm3"`
	GravityG       float64                 `json:"gravityG"`
	RockFrac       float64                 `json:"rockFrac"`
	IceFrac        float64                 `json:"iceFrac"`
	GasFrac        float64                 `json:"gasFrac"`
	Albedo         float64                 `json:"albedo"`
	TEq            float64                 `json:"T_eq"`
	TAtm           float64                 `json:"T_atm"`
	SurfaceTempK   float64                 `json:"surfaceTempK"`
	GreenhouseK    float64                 `json:"greenhouseK"`
	TidalW         float64                 `json:"tidalW"`
	TidalFluxWm2   float64                 `json:"tidalFluxWm2"`
	MuMin          float64                 `json:"muMin"`
	PressureBar    *float64                `json:"pressureBar"`
	AtmosphereType string                  `json:"atmosphereType"`
	Gases          OrderedGasMap           `json:"gases"`
	Hydrosphere    *RealisticHydrosphere   `json:"hydrosphere"`
	RotationHours  float64                 `json:"rotationHours"`
	SpinState      string                  `json:"spinState"`
	AxialTiltDeg   float64                 `json:"axialTiltDeg"`
	MagneticField  *RealisticMagneticField `json:"magneticField,omitempty"`
}

// RealisticBody represents either a planet (`kind == "planet"`) or asteroid belt (`kind == "belt"`).
type RealisticBody struct {
	Kind string `json:"kind"` // "planet" | "belt"
	Role string `json:"role"`

	A            float64 `json:"a"`
	ABirth       float64 `json:"a_birth"`
	BeltWidth    float64 `json:"beltWidth,omitempty"`
	RawSlotMassE float64 `json:"rawSlotMassEarth,omitempty"`
	MassEarth    float64 `json:"massEarth"`
	IncDeg       float64 `json:"incDeg"`
	OmegaNodeDeg float64 `json:"omegaNodeDeg"`

	// Planet-specific fields
	E                    float64                 `json:"e,omitempty"`
	ArgPeriDeg           float64                 `json:"argPeriDeg,omitempty"`
	MigrationHistory     string                  `json:"migrationHistory,omitempty"`
	MassJup              float64                 `json:"massJup,omitempty"`
	RadiusEarth          float64                 `json:"radiusEarth,omitempty"`
	DensityGcm3          float64                 `json:"densityGcm3,omitempty"`
	GravityG             float64                 `json:"gravityG,omitempty"`
	RockFrac             float64                 `json:"rockFrac,omitempty"`
	IceFrac              float64                 `json:"iceFrac,omitempty"`
	GasFrac              float64                 `json:"gasFrac,omitempty"`
	TEq                  float64                 `json:"T_eq,omitempty"`
	TAtm                 float64                 `json:"T_atm,omitempty"`
	SurfaceTempK         float64                 `json:"surfaceTempK,omitempty"`
	GreenhouseK          float64                 `json:"greenhouseK,omitempty"`
	MuMin                float64                 `json:"muMin,omitempty"`
	Albedo               float64                 `json:"albedo,omitempty"`
	PressureBar          *float64                `json:"pressureBar,omitempty"`
	SudarskyClass        *string                 `json:"sudarskyClass,omitempty"`
	PlanetClass          string                  `json:"planetClass,omitempty"`
	AtmosphereType       string                  `json:"atmosphereType,omitempty"`
	Gases                OrderedGasMap           `json:"gases,omitempty"`
	Hydrosphere          *RealisticHydrosphere   `json:"hydrosphere,omitempty"`
	Rings                *string                 `json:"rings,omitempty"`
	RingSystem           *RealisticRingSystem    `json:"ringSystem,omitempty"`
	RocheLimitRp         *float64                `json:"rocheLimitRp,omitempty"`
	Moons                []RealisticMoon         `json:"moons,omitempty"`
	OrbitalPeriodDays    float64                 `json:"orbitalPeriodDays,omitempty"`
	RotationHours        float64                 `json:"rotationHours,omitempty"`
	SpinState            string                  `json:"spinState,omitempty"`
	AxialTiltDeg         float64                 `json:"axialTiltDeg,omitempty"`
	MagneticField        *RealisticMagneticField `json:"magneticField,omitempty"`
	HostStarTeff         float64                 `json:"hostStarTeff,omitempty"`
	HostStarCategory     string                  `json:"hostStarCategory,omitempty"`
	HostStarSpectralType string                  `json:"hostStarSpectralType,omitempty"`
	HostStarLabel        string                  `json:"hostStarLabel,omitempty"`
	HostStarColorHex     string                  `json:"hostStarColorHex,omitempty"`
	ZoneIdx              int                     `json:"zoneIdx,omitempty"`
}

type RealisticZoneProbs struct {
	A float64 `json:"A"`
	B float64 `json:"B"`
	C float64 `json:"C"`
	D float64 `json:"D"`
}

type RealisticPlanetaryZone struct {
	Title            string             `json:"title"`
	Mass             float64            `json:"mass"`
	Lum              float64            `json:"lum"`
	AIn              float64            `json:"a_in"`
	AOut             float64            `json:"a_out"`
	ASnow            float64            `json:"a_snow"`
	Archetype        string             `json:"archetype"`
	Probs            RealisticZoneProbs `json:"probs"`
	DiskMassEarth    float64            `json:"diskMassEarth"`
	Bodies           []RealisticBody    `json:"bodies"`
	StarTeff         float64            `json:"starTeff,omitempty"`
	StarCategory     string             `json:"starCategory,omitempty"`
	StarSpectralType string             `json:"starSpectralType,omitempty"`
	StarLabel        string             `json:"starLabel,omitempty"`
	StarColorHex     string             `json:"starColorHex,omitempty"`
}

type RealisticStarSystemResult struct {
	Roll            int                      `json:"roll"`
	SeedUsed        *int64                   `json:"seedUsed,omitempty"`
	Step1           RealisticStep1           `json:"step1"`
	Hierarchy       RealisticHierarchy       `json:"hierarchy"`
	Zones           []RealisticPlanetaryZone `json:"zones"`
	PlanetaryNebula any                      `json:"planetaryNebula,omitempty"`
}

func roundTo(v float64, decimals int) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v == 0 {
		return 0
	}
	s := strconv.FormatFloat(v, 'f', decimals, 64)
	out, err := strconv.ParseFloat(s, 64)
	if err != nil || out == 0 {
		return 0
	}
	return out
}

func ptrFloat(v float64) *float64 { return &v }
func ptrString(s string) *string  { return &s }

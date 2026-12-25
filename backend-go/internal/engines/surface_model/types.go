package surface_model

import (
	"fmt"
	"math"
	"sort"
)

// HydrosphereInput mirrors RealisticHydrosphere from frontend astrophysics types.
type HydrosphereInput struct {
	State       string  `json:"state"`
	Solvent     string  `json:"solvent"`
	CoveragePct float64 `json:"coveragePct"`
	Biosphere   string  `json:"biosphere"`
	LiqKm       float64 `json:"liqKm"`
	ScKm        float64 `json:"scKm"`
	IceKm       float64 `json:"iceKm"`
	SiKm        float64 `json:"siKm"`
}

// RingSystemInput mirrors RealisticRingSystem fields used by surface generation.
type RingSystemInput struct {
	InnerRadiusRp    float64 `json:"innerRadiusRp"`
	OuterRadiusRp    float64 `json:"outerRadiusRp"`
	CompositionLabel string  `json:"compositionLabel"`
	OpticalDepth     float64 `json:"opticalDepth"`
}

// MoonInput mirrors RealisticMoon fields used by surface generation.
type MoonInput struct {
	ID             string             `json:"id,omitempty"`
	Name           string             `json:"name"`
	MoonClass      string             `json:"moonClass"`
	AKm            float64            `json:"a_km"`
	MassEarth      float64            `json:"massEarth"`
	RadiusKm       float64            `json:"radiusKm"`
	DensityGcm3    float64            `json:"densityGcm3"`
	GravityG       float64            `json:"gravityG"`
	RockFrac       float64            `json:"rockFrac"`
	IceFrac        float64            `json:"iceFrac"`
	TEq            float64            `json:"T_eq"`
	SurfaceTempK   float64            `json:"surfaceTempK"`
	Albedo         float64            `json:"albedo"`
	PressureBar    *float64           `json:"pressureBar"`
	Gases          map[string]float64 `json:"gases"`
	Hydrosphere    *HydrosphereInput  `json:"hydrosphere"`
	RotationHours  float64            `json:"rotationHours"`
	AxialTiltDeg   *float64           `json:"axialTiltDeg"`
	TidalW         float64            `json:"tidalW,omitempty"`
}

// PlanetInput mirrors RealisticPlanetBody fields used by surface generation.
type PlanetInput struct {
	Kind                 string             `json:"kind,omitempty"`
	Role                 string             `json:"role,omitempty"`
	A                    float64            `json:"a"`
	MassEarth            float64            `json:"massEarth"`
	RadiusEarth          float64            `json:"radiusEarth"`
	DensityGcm3          float64            `json:"densityGcm3"`
	GravityG             float64            `json:"gravityG"`
	RockFrac             *float64           `json:"rockFrac"`
	IceFrac              *float64           `json:"iceFrac"`
	GasFrac              float64            `json:"gasFrac"`
	TEq                  float64            `json:"T_eq"`
	SurfaceTempK         float64            `json:"surfaceTempK"`
	Albedo               float64            `json:"albedo"`
	PressureBar          *float64           `json:"pressureBar"`
	SudarskyClass        *string            `json:"sudarskyClass"`
	PlanetClass          string             `json:"planetClass"`
	Gases                map[string]float64 `json:"gases"`
	Hydrosphere          *HydrosphereInput  `json:"hydrosphere"`
	RingSystem           *RingSystemInput   `json:"ringSystem"`
	Moons                []MoonInput        `json:"moons"`
	RotationHours        float64            `json:"rotationHours"`
	SpinState            string             `json:"spinState"`
	AxialTiltDeg         *float64           `json:"axialTiltDeg"`
	TidalW               float64            `json:"tidalW,omitempty"`
	HostStarTeff         float64            `json:"hostStarTeff,omitempty"`
	HostStarCategory     string             `json:"hostStarCategory,omitempty"`
	HostStarSpectralType string             `json:"hostStarSpectralType,omitempty"`
	HostStarLabel        string             `json:"hostStarLabel,omitempty"`
	HostStarColorHex     string             `json:"hostStarColorHex,omitempty"`
	ZoneIdx              *int               `json:"zoneIdx,omitempty"`
}

// ZoneInput mirrors RealisticPlanetaryZone fields used by surface generation.
type ZoneInput struct {
	Title        string   `json:"title,omitempty"`
	AIn          float64  `json:"a_in,omitempty"`
	Age          *float64 `json:"age,omitempty"`
	StarTeff     float64  `json:"starTeff,omitempty"`
	StarLabel    string   `json:"starLabel,omitempty"`
	StarColorHex string   `json:"starColorHex,omitempty"`
}

// StarNodeInput mirrors RealisticStarNode fields used by surface generation.
type StarNodeInput struct {
	Label        string  `json:"label"`
	Category     string  `json:"category"`
	Mass         float64 `json:"mass"`
	Lum          any     `json:"lum,omitempty"`
	LumNum       float64 `json:"lumNum"`
	Radius       float64 `json:"radius"`
	Teff         float64 `json:"Teff"`
	Logg         float64 `json:"logg"`
	Tau          any     `json:"tau,omitempty"`
	SpectralType string  `json:"spectralType"`
	ColorHex     string  `json:"colorHex"`
}

// SurfacePointTelemetry mirrors surfaceModelData.SurfacePointTelemetry 1:1.
type SurfacePointTelemetry struct {
	Lat             float64 `json:"lat"`
	Lon             float64 `json:"lon"`
	ElevationMeters int     `json:"elevationMeters"`
	ElevationKm     float64 `json:"elevationKm"`
	IsOcean         bool    `json:"isOcean"`
	TemperatureK    int     `json:"temperatureK"`
	TemperatureC    int     `json:"temperatureC"`
	PressureBar     float64 `json:"pressureBar"`
	Biome           string  `json:"biome"`
	BiomeColor      string  `json:"biomeColor"`
	FeatureName     string  `json:"featureName"`
}

// SolventSeaPalette mirrors surfaceModelData.SolventSeaPalette 1:1.
type SolventSeaPalette struct {
	SolventKey     string  `json:"solventKey"`
	DisplayName    string  `json:"displayName"`
	FreezingPointK float64 `json:"freezingPointK"`
	IceBiomeName   string  `json:"iceBiomeName"`
	TrenchRgb      [3]int  `json:"trenchRgb"`
	DeepRgb        [3]int  `json:"deepRgb"`
	ShallowRgb     [3]int  `json:"shallowRgb"`
	HorizonTopHex  string  `json:"horizonTopHex"`
	HorizonBotHex  string  `json:"horizonBotHex"`
}

// FloraPigmentPalette mirrors surfaceModelData.FloraPigmentPalette 1:1.
type FloraPigmentPalette struct {
	HasWaterLife bool   `json:"hasWaterLife"`
	HasAnyLife   bool   `json:"hasAnyLife"`
	PigmentName  string `json:"pigmentName"`
	PlainsHex    string `json:"plainsHex"`
	WoodlandHex  string `json:"woodlandHex"`
	TaigaHex     string `json:"taigaHex"`
	MarshHex     string `json:"marshHex"`
	LowRgb       [3]int `json:"lowRgb"`
	HighRgb      [3]int `json:"highRgb"`
}

// AtmosphereCloudPalette mirrors surfaceModelData.AtmosphereCloudPalette 1:1.
type AtmosphereCloudPalette struct {
	ClassLabel   string `json:"classLabel"`
	AtmoRgb      [3]int `json:"atmoRgb"`
	BandLightRgb [3]int `json:"bandLightRgb"`
	BandDarkRgb  [3]int `json:"bandDarkRgb"`
	CloudRgb     [3]int `json:"cloudRgb"`
}

// CrustCompositionPalette mirrors surfaceModelData.CrustCompositionPalette 1:1.
type CrustCompositionPalette struct {
	CompositionLabel string  `json:"compositionLabel"`
	CraterlandHex    string  `json:"craterlandHex"`
	AlluvialHex      string  `json:"alluvialHex"`
	LowlandHex       string  `json:"lowlandHex"`
	BasinHex         string  `json:"basinHex"`
	SteppeHex        string  `json:"steppeHex"`
	AridHex          string  `json:"aridHex"`
	DuneHex          string  `json:"duneHex"`
	PlateauHex       string  `json:"plateauHex"`
	MountainHex      string  `json:"mountainHex"`
	PeakHex          string  `json:"peakHex"`
	TundraHex        string  `json:"tundraHex"`
	IceHex           string  `json:"iceHex"`
	CryoPlainsHex    string  `json:"cryoPlainsHex"`
	BasaltHex        string  `json:"basaltHex"`
	LowlandRgb       [3]int  `json:"lowlandRgb"`
	PlateauRgb       [3]int  `json:"plateauRgb"`
	MountainRgb      [3]int  `json:"mountainRgb"`
	PeakRgb          [3]int  `json:"peakRgb"`
	IceEjectaBoost   float64 `json:"iceEjectaBoost"`
}

// GasGiantStormPalette mirrors surfaceModelData.GasGiantStormPalette.
type GasGiantStormPalette struct {
	GreatOvalName string `json:"greatOvalName"`
	CoreRgb       [3]int `json:"coreRgb"`
	CollarRgb     [3]int `json:"collarRgb"`
	SupercellRgb  [3]int `json:"supercellRgb"`
	PolarRgb      [3]int `json:"polarRgb"`
}

// MoonInSky mirrors surfaceModelData.PlanetarySurfaceModel['moonsInSky'][number].
type MoonInSky struct {
	Name               string  `json:"name"`
	AngularDiameterDeg float64 `json:"angularDiameterDeg"`
	VisualColor        string  `json:"visualColor"`
	AltitudeDeg        int     `json:"altitudeDeg"`
	AzimuthDeg         float64 `json:"azimuthDeg"`
	Phase              float64 `json:"phase"`
	IsParentPlanet     bool    `json:"isParentPlanet,omitempty"`
	HasRings           bool    `json:"hasRings,omitempty"`
	RingColorHex       string  `json:"ringColorHex,omitempty"`
}

// SurfaceTelemetrySummary contains all scalar & palette telemetry matching surface_telemetry.json.
type SurfaceTelemetrySummary struct {
	Seed                   uint32                  `json:"seed"`
	IsGasGiant             bool                    `json:"isGasGiant"`
	IsIceGiant             bool                    `json:"isIceGiant"`
	IsSupercritical        bool                    `json:"isSupercritical"`
	IsNoSurface            bool                    `json:"isNoSurface"`
	IsIcyWorld             bool                    `json:"isIcyWorld"`
	IsMoltenWorld          bool                    `json:"isMoltenWorld"`
	HasActiveGeology       bool                    `json:"hasActiveGeology"`
	HasBiosphere           bool                    `json:"hasBiosphere"`
	IsMulticellularLife    bool                    `json:"isMulticellularLife"`
	IsUnicellularOnly      bool                    `json:"isUnicellularOnly"`
	HasWaterLife           bool                    `json:"hasWaterLife"`
	FloraPalette           FloraPigmentPalette     `json:"floraPalette"`
	CompositionPalette     CrustCompositionPalette `json:"compositionPalette"`
	HasLiquid              bool                    `json:"hasLiquid"`
	SeaLevelNormalized     float64                 `json:"seaLevelNormalized"`
	MinElevationKm         float64                 `json:"minElevationKm"`
	MaxElevationKm         float64                 `json:"maxElevationKm"`
	CraterProminence       float64                 `json:"craterProminence"`
	VolcanoCount           int                     `json:"volcanoCount"`
	CloudOpacity           float64                 `json:"cloudOpacity"`
	WeatherRegime          string                  `json:"weatherRegime"`
	AxialTiltDeg           float64                 `json:"axialTiltDeg"`
	EffectiveObliquityDeg  float64                 `json:"effectiveObliquityDeg"`
	ClimateRegime          string                  `json:"climateRegime"`
	IsInvertedInsolation   bool                    `json:"isInvertedInsolation"`
	AtmospherePalette      AtmosphereCloudPalette  `json:"atmospherePalette"`
	PlatesCount            int                     `json:"platesCount"`
	Solvent                string                  `json:"solvent"`
	SolventColorHex        string                  `json:"solventColorHex"`
	SeaPalette             SolventSeaPalette       `json:"seaPalette"`
	SkyColorHex            string                  `json:"skyColorHex"`
	SkyHorizonHex          string                  `json:"skyHorizonHex"`
	StarAngularDiameterDeg float64                 `json:"starAngularDiameterDeg"`
	StarColorHex           string                  `json:"starColorHex"`
	StarTeff               float64                 `json:"starTeff"`
	AmbientIllumination    float64                 `json:"ambientIllumination"`
	HasRings               bool                    `json:"hasRings"`
	RingInnerRp            float64                 `json:"ringInnerRp"`
	RingOuterRp            float64                 `json:"ringOuterRp"`
	RingColorHex           string                  `json:"ringColorHex"`
	RingTau                float64                 `json:"ringTau"`
	MoonsInSky             []MoonInSky             `json:"moonsInSky"`
}

// PlanetarySurfaceModel holds telemetry plus full 360x180 grids for sampling & xenobiology.
type PlanetarySurfaceModel struct {
	SurfaceTelemetrySummary
	Hypsometry        []float32 `json:"-"`
	TemperatureGrid   []float32 `json:"-"`
	MoistureGrid      []float32 `json:"-"`
	BiomeGrid         []uint8   `json:"-"`
	BlendedLandRgb    []uint8   `json:"-"`
	CraterGrid        []float32 `json:"-"`
	FractureGrid      []float32 `json:"-"`
	VolcanoGrid       []float32 `json:"-"`
	CloudGrid         []float32 `json:"-"`
	TectonicPlateGrid []uint8   `json:"-"`
}

// BiomeDef defines a canonical surface biome entry.
type BiomeDef struct {
	ID      int    `json:"id"`
	Name    string `json:"name"`
	Color   string `json:"color"`
	IsWater bool   `json:"isWater"`
}

// Biomes mirrors BIOMES from surfaceModelData.ts 1:1.
var Biomes = []BiomeDef{
	{ID: 0, Name: "Abyssal Trench", Color: "#041230", IsWater: true},
	{ID: 1, Name: "Deep Ocean", Color: "#0a306c", IsWater: true},
	{ID: 2, Name: "Continental Shelf / Shallows", Color: "#1880c6", IsWater: true},
	{ID: 3, Name: "Coastal Alluvial Basin", Color: "#6b5b47", IsWater: false},
	{ID: 4, Name: "Lowland Silicate Plains", Color: "#8c7355", IsWater: false},
	{ID: 5, Name: "Temperate Continental Basin", Color: "#786248", IsWater: false},
	{ID: 6, Name: "High-Latitude Rocky Steppe", Color: "#6c5a49", IsWater: false},
	{ID: 7, Name: "Tundra / Permafrost", Color: "#706b63", IsWater: false},
	{ID: 8, Name: "Polar Glacial Ice", Color: "#dce8f5", IsWater: false},
	{ID: 9, Name: "Arid Steppe / Scrub", Color: "#9d7c44", IsWater: false},
	{ID: 10, Name: "Hyper-Arid Dunes / Desert", Color: "#c49a4f", IsWater: false},
	{ID: 11, Name: "High Plateau / Badlands", Color: "#885834", IsWater: false},
	{ID: 12, Name: "Mountain Cordillera", Color: "#605553", IsWater: false},
	{ID: 13, Name: "Alpine Glacial Peaks", Color: "#edf2f7", IsWater: false},
	{ID: 14, Name: "Basalt Volcanic Crust", Color: "#261914", IsWater: false},
	{ID: 15, Name: "Active Lava Caldera & Fissure", Color: "#ffa21a", IsWater: false},
	{ID: 16, Name: "Regolith Impact Craterlands", Color: "#5b6472", IsWater: false},
	{ID: 17, Name: "Hydrocarbon Methane Sea", Color: "#4a260b", IsWater: true},
	{ID: 18, Name: "Cryovolcanic Nitrogen Plains", Color: "#c8d3e0", IsWater: false},
	{ID: 19, Name: "Supercritical Water Cloud Deck (Class II)", Color: "#dbeafe", IsWater: false},
	{ID: 20, Name: "Gas Giant Cloud Deck (Continuous Envelope)", Color: "#b88656", IsWater: false},
	{ID: 21, Name: "Cryotectonic Ice Fissure (Linea)", Color: "#3b7ea1", IsWater: false},
	{ID: 22, Name: "Active Volcanic Shield & Lava Caldera", Color: "#f97316", IsWater: false},
	{ID: 23, Name: "Algal Sea", Color: "#1b7a5e", IsWater: true},
	{ID: 24, Name: "Abyssal Magma Trench", Color: "#7a1204", IsWater: false},
	{ID: 25, Name: "Deep Magma Ocean", Color: "#c82d08", IsWater: false},
	{ID: 26, Name: "Shallow Magma Sea", Color: "#f56a12", IsWater: false},
}

// FindBiome looks up a BiomeDef by numeric ID, falling back to Biome 4.
func FindBiome(id int) BiomeDef {
	if id >= 0 && id < len(Biomes) && Biomes[id].ID == id {
		return Biomes[id]
	}
	for _, b := range Biomes {
		if b.ID == id {
			return b
		}
	}
	return Biomes[4]
}

// IsLavaOceanBiomeID reports whether id is a liquid silicate magma ocean biome.
func IsLavaOceanBiomeID(id int) bool {
	return id == 24 || id == 25 || id == 26
}

// IsWaterOceanBiomeID reports whether id is a liquid ocean/sea biome.
func IsWaterOceanBiomeID(id int) bool {
	return id == 0 || id == 1 || id == 2 || id == 17 || id == 23
}

// GridSummary summarizes a 360x180 float32 grid identically to capture-parity-fixtures.ts.
type GridSummary struct {
	Length    int       `json:"length"`
	Min       float64   `json:"min"`
	Max       float64   `json:"max"`
	Mean      float64   `json:"mean"`
	Samples16 []float64 `json:"samples16"`
}

// GridSummaries aggregates all canonical float grid statistics and the biome histogram.
type GridSummaries struct {
	Hypsometry     GridSummary    `json:"hypsometry"`
	TemperatureK   GridSummary    `json:"temperatureK"`
	Moisture       GridSummary    `json:"moisture"`
	Cloud          GridSummary    `json:"cloud"`
	Crater         GridSummary    `json:"crater"`
	Fracture       GridSummary    `json:"fracture"`
	Volcano        GridSummary    `json:"volcano"`
	BiomeHistogram map[string]int `json:"biomeHistogram"`
}

// SummarizeFloatGrid computes min, max, mean, and 16 evenly spaced samples rounded to 5 decimals.
func SummarizeFloatGrid(arr []float32) GridSummary {
	if len(arr) == 0 {
		return GridSummary{Samples16: []float64{}}
	}
	minV := math.Inf(1)
	maxV := math.Inf(-1)
	sum := 0.0
	for _, v32 := range arr {
		v := float64(v32)
		if v < minV {
			minV = v
		}
		if v > maxV {
			maxV = v
		}
		sum += v
	}
	samples := make([]float64, 0, 16)
	step := len(arr) / 16
	if step < 1 {
		step = 1
	}
	for i := 0; i < len(arr) && len(samples) < 16; i += step {
		samples = append(samples, toFixed(float64(arr[i]), 5))
	}
	return GridSummary{
		Length:    len(arr),
		Min:       toFixed(minV, 5),
		Max:       toFixed(maxV, 5),
		Mean:      toFixed(sum/float64(len(arr)), 5),
		Samples16: samples,
	}
}

// BuildBiomeHistogram counts pixels per biome using canonical "<id>:<name>" keys.
func BuildBiomeHistogram(biomeGrid []uint8) map[string]int {
	counts := make(map[int]int)
	for _, id := range biomeGrid {
		counts[int(id)]++
	}
	ids := make([]int, 0, len(counts))
	for id := range counts {
		ids = append(ids, id)
	}
	sort.Ints(ids)
	out := make(map[string]int, len(ids))
	for _, id := range ids {
		name := fmt.Sprintf("Biome_%d", id)
		for _, b := range Biomes {
			if b.ID == id {
				name = b.Name
				break
			}
		}
		out[fmt.Sprintf("%d:%s", id, name)] = counts[id]
	}
	return out
}

// SummarizeGrids builds the complete GridSummaries payload for a PlanetarySurfaceModel.
func SummarizeGrids(m *PlanetarySurfaceModel) GridSummaries {
	return GridSummaries{
		Hypsometry:     SummarizeFloatGrid(m.Hypsometry),
		TemperatureK:   SummarizeFloatGrid(m.TemperatureGrid),
		Moisture:       SummarizeFloatGrid(m.MoistureGrid),
		Cloud:          SummarizeFloatGrid(m.CloudGrid),
		Crater:         SummarizeFloatGrid(m.CraterGrid),
		Fracture:       SummarizeFloatGrid(m.FractureGrid),
		Volcano:        SummarizeFloatGrid(m.VolcanoGrid),
		BiomeHistogram: BuildBiomeHistogram(m.BiomeGrid),
	}
}

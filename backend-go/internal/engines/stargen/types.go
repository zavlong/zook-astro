package stargen

import (
	"encoding/json"
	"strconv"
)

// NumberOrString represents JS `number | string` (used by StarNode.Lum).
type NumberOrString struct {
	IsString bool
	Num      float64
	Str      string
}

// NewNum creates a numeric NumberOrString.
func NewNum(v float64) NumberOrString {
	return NumberOrString{IsString: false, Num: v}
}

// NewStr creates a string NumberOrString.
func NewStr(s string) NumberOrString {
	return NumberOrString{IsString: true, Str: s}
}

// MarshalJSON encodes as JSON number or JSON string.
func (n NumberOrString) MarshalJSON() ([]byte, error) {
	if n.IsString {
		return json.Marshal(n.Str)
	}
	return json.Marshal(n.Num)
}

// UnmarshalJSON decodes either JSON number or JSON string.
func (n *NumberOrString) UnmarshalJSON(data []byte) error {
	if len(data) > 0 && data[0] == '"' {
		var s string
		if err := json.Unmarshal(data, &s); err != nil {
			return err
		}
		n.IsString = true
		n.Str = s
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			n.Num = f
		}
		return nil
	}
	var f float64
	if err := json.Unmarshal(data, &f); err != nil {
		return err
	}
	n.IsString = false
	n.Num = f
	n.Str = ""
	return nil
}

// CustomStarInput configures a user-supplied star in CustomStellarConfig.
type CustomStarInput struct {
	Label        string   `json:"label,omitempty"`
	Mass         float64  `json:"mass"`
	OverrideMode string   `json:"overrideMode,omitempty"`
	Category     string   `json:"category,omitempty"`
	SpectralType string   `json:"spectralType,omitempty"`
	LumNum       *float64 `json:"lumNum,omitempty"`
	Radius       *float64 `json:"radius,omitempty"`
	Teff         *float64 `json:"Teff,omitempty"`
	ColorHex     string   `json:"colorHex,omitempty"`
}

// CustomBinarySplitInput configures an explicit binary separation and eccentricity.
type CustomBinarySplitInput struct {
	AAU float64  `json:"a_AU"`
	E   *float64 `json:"e,omitempty"`
}

// CustomStellarConfig enables pre-programmed stellar hierarchies.
type CustomStellarConfig struct {
	Enabled         bool                     `json:"enabled"`
	NStars          int                      `json:"nStars"`
	TrinaryTopology string                   `json:"trinaryTopology,omitempty"`
	Stars           []CustomStarInput        `json:"stars"`
	Splits          []CustomBinarySplitInput `json:"splits"`
}

// StarGenParams defines inputs for Generate(params).
type StarGenParams struct {
	SysMass             float64              `json:"sysMass"`
	Age                 float64              `json:"age"`
	FeH                 float64              `json:"feh"`
	ForcedMult          string               `json:"forcedMult"`
	Seed                *int64               `json:"seed,omitempty"`
	ID                  string               `json:"id,omitempty"`
	Name                string               `json:"name,omitempty"`
	SectorSeed          *int64               `json:"sectorSeed,omitempty"`
	SectorColumns       *int                 `json:"sectorColumns,omitempty"`
	SectorRows          *int                 `json:"sectorRows,omitempty"`
	EmpireID            string               `json:"empireId,omitempty"`
	CustomStellarConfig *CustomStellarConfig `json:"customStellarConfig,omitempty"`
}

// StarNode represents a generated stellar or substellar component.
type StarNode struct {
	Label        string         `json:"label"`
	Category     string         `json:"category"`
	Mass         float64        `json:"mass"`
	Lum          NumberOrString `json:"lum"`
	LumNum       float64        `json:"lumNum"`
	Radius       float64        `json:"radius"`
	Teff         int            `json:"Teff"`
	LogG         float64        `json:"logg"`
	Tau          float64        `json:"tau"`
	SpectralType string         `json:"spectralType"`
	ColorHex     string         `json:"colorHex"`
}

// BinarySplit describes a binary orbital hierarchy node and Holman-Wiegert limits.
type BinarySplit struct {
	Pair   string  `json:"pair"`
	AAU    float64 `json:"a_AU"`
	E      float64 `json:"e"`
	Regime string  `json:"regime"`
	SMaxA  float64 `json:"sMaxA"`
	SMaxB  float64 `json:"sMaxB"`
	PMin   float64 `json:"pMin"`
}

// ZoneInput defines stability boundaries and host properties for a planetary zone.
type ZoneInput struct {
	Title                string  `json:"title"`
	Mass                 float64 `json:"mass"`
	Lum                  float64 `json:"lum"`
	Age                  float64 `json:"age"`
	FeH                  float64 `json:"feh"`
	AIn                  float64 `json:"a_in"`
	AOut                 float64 `json:"a_out"`
	StarTeff             *int    `json:"starTeff,omitempty"`
	StarCategory         string  `json:"starCategory,omitempty"`
	StarSpectralType     string  `json:"starSpectralType,omitempty"`
	StarLabel            string  `json:"starLabel,omitempty"`
	StarColorHex         string  `json:"starColorHex,omitempty"`
	RemnantType          *string `json:"remnantType"`
	SystemHasNeutronStar *bool   `json:"systemHasNeutronStar,omitempty"`
	SystemHasWhiteDwarf  *bool   `json:"systemHasWhiteDwarf,omitempty"`
	omitRemnantType      bool
}

// MarshalJSON omits remnantType only for SMBH ZoneInput (matching TS undefined vs null).
func (z ZoneInput) MarshalJSON() ([]byte, error) {
	if z.omitRemnantType {
		type smbhZoneInput struct {
			Title string  `json:"title"`
			Mass  float64 `json:"mass"`
			Lum   float64 `json:"lum"`
			Age   float64 `json:"age"`
			FeH   float64 `json:"feh"`
			AIn   float64 `json:"a_in"`
			AOut  float64 `json:"a_out"`
		}
		return json.Marshal(smbhZoneInput{
			Title: z.Title, Mass: z.Mass, Lum: z.Lum,
			Age: z.Age, FeH: z.FeH, AIn: z.AIn, AOut: z.AOut,
		})
	}
	type alias ZoneInput
	return json.Marshal(alias(z))
}

// HierarchyResult captures Step 2–5 stellar hierarchy and stability zones.
type HierarchyResult struct {
	ArchName string        `json:"archName"`
	Stars    []StarNode    `json:"stars"`
	Splits   []BinarySplit `json:"splits"`
	Zones    []ZoneInput   `json:"zones"`
}

// PlanetaryNebulaData describes an optional planetary nebula or supernova remnant shell.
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

// StarSystemResult is the complete output of Generate(params).
type StarSystemResult struct {
	Roll                int                  `json:"roll"`
	Step1               StarGenParams        `json:"step1"`
	Hierarchy           HierarchyResult      `json:"hierarchy"`
	Zones               []PlanetaryZone      `json:"zones"`
	SeedUsed            *int64               `json:"seedUsed,omitempty"`
	PlanetaryNebula     *PlanetaryNebulaData `json:"planetaryNebula"`
	omitPlanetaryNebula bool
}

// MarshalJSON omits planetaryNebula on SMBH systems while preserving explicit null on standard systems.
func (r StarSystemResult) MarshalJSON() ([]byte, error) {
	if r.omitPlanetaryNebula {
		type smbhResult struct {
			Roll      int             `json:"roll"`
			Step1     StarGenParams   `json:"step1"`
			Hierarchy HierarchyResult `json:"hierarchy"`
			Zones     []PlanetaryZone `json:"zones"`
			SeedUsed  *int64          `json:"seedUsed,omitempty"`
		}
		return json.Marshal(smbhResult{
			Roll: r.Roll, Step1: r.Step1, Hierarchy: r.Hierarchy,
			Zones: r.Zones, SeedUsed: r.SeedUsed,
		})
	}
	type alias StarSystemResult
	return json.Marshal(alias(r))
}

// StarColorData holds RGB, CSS glow, hex color, and spectral bucket for a star.
type StarColorData struct {
	R    int    `json:"r"`
	G    int    `json:"g"`
	B    int    `json:"b"`
	Glow string `json:"glow"`
	Hex  string `json:"hex"`
	Cat  string `json:"cat"`
}

// MorganKeenanResult holds MK spectral classification and description.
type MorganKeenanResult struct {
	Full      string `json:"full"`
	Sub       string `json:"sub"`
	PillColor string `json:"pillColor,omitempty"`
}

// StellarEvolutionState holds evolutionary track telemetry from evolution.ts.
type StellarEvolutionState struct {
	Phase             string  `json:"phase"`
	SpectralMK        string  `json:"spectralMK"`
	SpectralDesc      string  `json:"spectralDesc"`
	AgeGyr            float64 `json:"ageGyr"`
	AgeText           string  `json:"ageText"`
	L                 float64 `json:"L"`
	Teff              float64 `json:"Teff"`
	CurrentMass       float64 `json:"currentMass"`
	RadiusRsun        float64 `json:"radiusRsun"`
	RadiusAU          float64 `json:"radiusAU"`
	RadiusKm          float64 `json:"radiusKm"`
	RInHZ             float64 `json:"rInHZ"`
	ROutHZ            float64 `json:"rOutHZ"`
	SnowLineAU        float64 `json:"snowLineAU"`
	IsPulsating       bool    `json:"isPulsating"`
	IsSupernova       bool    `json:"isSupernova"`
	IsPlanetaryNebula bool    `json:"isPlanetaryNebula"`
	NebulaRadiusAU    float64 `json:"nebulaRadiusAU"`
	SNShockRadiusAU   float64 `json:"snShockRadiusAU"`
	IsRemnant         bool    `json:"isRemnant"`
	RemnantType       *string `json:"remnantType"`
}

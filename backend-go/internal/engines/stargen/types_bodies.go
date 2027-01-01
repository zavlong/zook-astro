package stargen

import (
	"encoding/json"
	"fmt"
)

// MagneticField captures planetary/lunar dynamo and magnetosphere telemetry.
type MagneticField struct {
	SurfaceFieldGauss      float64 `json:"surfaceFieldGauss"`
	SurfaceFieldMicroTesla float64 `json:"surfaceFieldMicroTesla"`
	MagneticMomentEarth    float64 `json:"magneticMomentEarth"`
	DynamoStatus           string  `json:"dynamoStatus"`
	HasActiveDynamo        bool    `json:"hasActiveDynamo"`
	CoreState              string  `json:"coreState"`
	MagnetopauseRadiusRp   float64 `json:"magnetopauseRadiusRp"`
	BowShockRadiusRp       float64 `json:"bowShockRadiusRp"`
	ShieldingEfficiencyPct int     `json:"shieldingEfficiencyPct"`
	RadiationLevel         string  `json:"radiationLevel"`
	AuroraDescription      string  `json:"auroraDescription"`
	AuroralOvalLatDeg      float64 `json:"auroralOvalLatDeg,omitempty"`
	DipoleTiltDeg          float64 `json:"dipoleTiltDeg,omitempty"`
	AuroraPowerIndex       float64 `json:"auroraPowerIndex,omitempty"`
	BiosphereImplication   string  `json:"biosphereImplication"`
}

// Hydrosphere captures surface/subsurface liquid and ice mantle layers.
type Hydrosphere struct {
	State       string  `json:"state"`
	Solvent     string  `json:"solvent,omitempty"`
	CoveragePct *int    `json:"coveragePct,omitempty"`
	Biosphere   *string `json:"biosphere"`
	LiqKm       int     `json:"liqKm"`
	ScKm        int     `json:"scKm"`
	IceKm       int     `json:"iceKm"`
	SiKm        int     `json:"siKm"`
	CrustKm     *int    `json:"crustKm,omitempty"`
}

// RingSystem describes a planetary ring disk.
type RingSystem struct {
	RingClass        string  `json:"ringClass"`
	InnerRadiusRp    float64 `json:"innerRadiusRp"`
	OuterRadiusRp    float64 `json:"outerRadiusRp"`
	InnerRadiusKm    int     `json:"innerRadiusKm"`
	OuterRadiusKm    int     `json:"outerRadiusKm"`
	MassLunar        float64 `json:"massLunar"`
	MassTt           int     `json:"massTt"`
	RockFrac         float64 `json:"rockFrac"`
	IceFrac          float64 `json:"iceFrac"`
	MetalFrac        float64 `json:"metalFrac"`
	CompositionLabel string  `json:"compositionLabel"`
	OpticalDepth     float64 `json:"opticalDepth"`
}

// Moon represents a natural satellite orbiting a planet.
type Moon struct {
	ID             string             `json:"id"`
	Name           string             `json:"name"`
	MoonClass      string             `json:"moonClass"`
	Origin         string             `json:"origin"`
	ARp            float64            `json:"a_Rp"`
	AKm            int                `json:"a_km"`
	E              float64            `json:"e"`
	IncDeg         float64            `json:"incDeg"`
	PeriodDays     float64            `json:"periodDays"`
	MassEarth      float64            `json:"massEarth"`
	MassLunar      float64            `json:"massLunar"`
	RadiusEarth    float64            `json:"radiusEarth"`
	RadiusKm       int                `json:"radiusKm"`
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
	HostStarTeff   *int               `json:"hostStarTeff,omitempty"`
}

// BeltBody represents an asteroid/debris belt in a planetary zone.
type BeltBody struct {
	Kind             string  `json:"kind"`
	Role             string  `json:"role"`
	A                float64 `json:"a"`
	ABirth           float64 `json:"a_birth"`
	BeltWidth        float64 `json:"beltWidth"`
	RawSlotMassEarth float64 `json:"rawSlotMassEarth"`
	MassEarth        float64 `json:"massEarth"`
	IncDeg           float64 `json:"incDeg"`
	OmegaNodeDeg     float64 `json:"omegaNodeDeg"`
}

// PlanetBody represents a generated planet in a planetary zone.
type PlanetBody struct {
	Kind                 string             `json:"kind"`
	Role                 string             `json:"role,omitempty"`
	A                    float64            `json:"a"`
	ABirth               float64            `json:"a_birth"`
	E                    float64            `json:"e"`
	IncDeg               float64            `json:"incDeg"`
	OmegaNodeDeg         float64            `json:"omegaNodeDeg"`
	ArgPeriDeg           float64            `json:"argPeriDeg"`
	MigrationHistory     string             `json:"migrationHistory"`
	MassEarth            float64            `json:"massEarth"`
	MassJup              float64            `json:"massJup"`
	RadiusEarth          float64            `json:"radiusEarth"`
	DensityGcm3          float64            `json:"densityGcm3"`
	GravityG             float64            `json:"gravityG"`
	RockFrac             float64            `json:"rockFrac"`
	IceFrac              float64            `json:"iceFrac"`
	GasFrac              float64            `json:"gasFrac"`
	TEq                  float64            `json:"T_eq"`
	TAtm                 float64            `json:"T_atm"`
	SurfaceTempK         float64            `json:"surfaceTempK"`
	GreenhouseK          float64            `json:"greenhouseK"`
	MuMin                float64            `json:"muMin"`
	Albedo               float64            `json:"albedo"`
	PressureBar          *float64           `json:"pressureBar"`
	SudarskyClass        *string            `json:"sudarskyClass"`
	PlanetClass          string             `json:"planetClass"`
	AtmosphereType       string             `json:"atmosphereType"`
	Gases                map[string]float64 `json:"gases"`
	Hydrosphere          *Hydrosphere       `json:"hydrosphere"`
	Rings                *string            `json:"rings"`
	RingSystem           *RingSystem        `json:"ringSystem"`
	RocheLimitRp         float64            `json:"rocheLimitRp"`
	Moons                []Moon             `json:"moons"`
	OrbitalPeriodDays    float64            `json:"orbitalPeriodDays"`
	RotationHours        float64            `json:"rotationHours"`
	SpinState            string             `json:"spinState"`
	AxialTiltDeg         float64            `json:"axialTiltDeg"`
	MagneticField        MagneticField      `json:"magneticField"`
	HostStarTeff         *int               `json:"hostStarTeff,omitempty"`
	HostStarCategory     string             `json:"hostStarCategory,omitempty"`
	HostStarSpectralType string             `json:"hostStarSpectralType,omitempty"`
	HostStarLabel        string             `json:"hostStarLabel,omitempty"`
	HostStarColorHex     string             `json:"hostStarColorHex,omitempty"`
	ZoneIdx              *int               `json:"zoneIdx,omitempty"`
}

// BodyOrBelt is a tagged union of PlanetBody ("planet") and BeltBody ("belt").
type BodyOrBelt struct {
	Kind   string
	Planet *PlanetBody
	Belt   *BeltBody
}

// MarshalJSON encodes the active union member.
func (b BodyOrBelt) MarshalJSON() ([]byte, error) {
	if b.Kind == "belt" && b.Belt != nil {
		return json.Marshal(b.Belt)
	}
	if b.Planet != nil {
		return json.Marshal(b.Planet)
	}
	return []byte("null"), nil
}

// UnmarshalJSON decodes a belt or planet based on the "kind" discriminator.
func (b *BodyOrBelt) UnmarshalJSON(data []byte) error {
	var disc struct {
		Kind string `json:"kind"`
	}
	if err := json.Unmarshal(data, &disc); err != nil {
		return err
	}
	b.Kind = disc.Kind
	if disc.Kind == "belt" {
		var belt BeltBody
		if err := json.Unmarshal(data, &belt); err != nil {
			return err
		}
		b.Belt = &belt
		b.Planet = nil
		return nil
	}
	if disc.Kind == "planet" {
		var planet PlanetBody
		if err := json.Unmarshal(data, &planet); err != nil {
			return err
		}
		b.Planet = &planet
		b.Belt = nil
		return nil
	}
	return fmt.Errorf("stargen: unknown body kind %q", disc.Kind)
}

// ArchetypeProbs holds normalized probabilities for disk archetypes A, B, C, D.
type ArchetypeProbs struct {
	A float64 `json:"A"`
	B float64 `json:"B"`
	C float64 `json:"C"`
	D float64 `json:"D"`
}

// PlanetaryZone is a fully realized circumstellar or circumbinary planetary zone.
type PlanetaryZone struct {
	Title            string         `json:"title"`
	Mass             float64        `json:"mass"`
	Lum              float64        `json:"lum"`
	AIn              float64        `json:"a_in"`
	AOut             float64        `json:"a_out"`
	ASnow            float64        `json:"a_snow"`
	Archetype        string         `json:"archetype"`
	Probs            ArchetypeProbs `json:"probs"`
	DiskMassEarth    float64        `json:"diskMassEarth"`
	Bodies           []BodyOrBelt   `json:"bodies"`
	StarTeff         *int           `json:"starTeff,omitempty"`
	StarCategory     string         `json:"starCategory,omitempty"`
	StarSpectralType string         `json:"starSpectralType,omitempty"`
	StarLabel        string         `json:"starLabel,omitempty"`
	StarColorHex     string         `json:"starColorHex,omitempty"`
	RemnantType      *string        `json:"remnantType"`
	omitRemnantType  bool
}

// MarshalJSON omits remnantType only for SMBH PlanetaryZone (matching TS).
func (z PlanetaryZone) MarshalJSON() ([]byte, error) {
	if z.omitRemnantType {
		type smbhZone struct {
			Title         string         `json:"title"`
			Mass          float64        `json:"mass"`
			Lum           float64        `json:"lum"`
			AIn           float64        `json:"a_in"`
			AOut          float64        `json:"a_out"`
			ASnow         float64        `json:"a_snow"`
			Archetype     string         `json:"archetype"`
			Probs         ArchetypeProbs `json:"probs"`
			DiskMassEarth float64        `json:"diskMassEarth"`
			Bodies        []BodyOrBelt   `json:"bodies"`
		}
		return json.Marshal(smbhZone{
			Title: z.Title, Mass: z.Mass, Lum: z.Lum, AIn: z.AIn, AOut: z.AOut,
			ASnow: z.ASnow, Archetype: z.Archetype, Probs: z.Probs,
			DiskMassEarth: z.DiskMassEarth, Bodies: z.Bodies,
		})
	}
	type alias PlanetaryZone
	return json.Marshal(alias(z))
}

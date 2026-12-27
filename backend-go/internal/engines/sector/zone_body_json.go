package sector

import "encoding/json"

type zoneBeltJSON struct {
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

type zonePlanetJSON struct {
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
	MagneticField        *MagneticField       `json:"magneticField,omitempty"`
	CustomPalette        *PlanetCustomPalette `json:"customPalette,omitempty"`
	IceCapSize           *float64             `json:"iceCapSize,omitempty"`
	HostStarTeff         float64              `json:"hostStarTeff,omitempty"`
	HostStarCategory     string             `json:"hostStarCategory,omitempty"`
	HostStarSpectralType string             `json:"hostStarSpectralType,omitempty"`
	HostStarLabel        string             `json:"hostStarLabel,omitempty"`
	HostStarColorHex     string             `json:"hostStarColorHex,omitempty"`
	ZoneIdx              *int               `json:"zoneIdx,omitempty"`
}

// MarshalJSON preserves stargen's exact belt vs planet JSON shape so planets
// never drop empty `moons`/`gases` or zero-valued numeric physics fields.
func (b ZoneBody) MarshalJSON() ([]byte, error) {
	if b.Kind == "belt" {
		return json.Marshal(zoneBeltJSON{
			Kind:             b.Kind,
			Role:             b.Role,
			A:                b.A,
			ABirth:           b.ABirth,
			BeltWidth:        b.BeltWidth,
			RawSlotMassEarth: b.RawSlotMassEarth,
			MassEarth:        b.MassEarth,
			IncDeg:           b.IncDeg,
			OmegaNodeDeg:     b.OmegaNodeDeg,
		})
	}

	moons := b.Moons
	if moons == nil {
		moons = []Moon{}
	}
	gases := b.Gases
	if gases == nil {
		gases = map[string]float64{}
	}

	return json.Marshal(zonePlanetJSON{
		Kind:                 b.Kind,
		Role:                 b.Role,
		A:                    b.A,
		ABirth:               b.ABirth,
		E:                    b.E,
		IncDeg:               b.IncDeg,
		OmegaNodeDeg:         b.OmegaNodeDeg,
		ArgPeriDeg:           b.ArgPeriDeg,
		MigrationHistory:     b.MigrationHistory,
		MassEarth:            b.MassEarth,
		MassJup:              b.MassJup,
		RadiusEarth:          b.RadiusEarth,
		DensityGcm3:          b.DensityGcm3,
		GravityG:             b.GravityG,
		RockFrac:             b.RockFrac,
		IceFrac:              b.IceFrac,
		GasFrac:              b.GasFrac,
		TEq:                  b.TEq,
		TAtm:                 b.TAtm,
		SurfaceTempK:         b.SurfaceTempK,
		GreenhouseK:          b.GreenhouseK,
		MuMin:                b.MuMin,
		Albedo:               b.Albedo,
		PressureBar:          b.PressureBar,
		SudarskyClass:        b.SudarskyClass,
		PlanetClass:          b.PlanetClass,
		AtmosphereType:       b.AtmosphereType,
		Gases:                gases,
		Hydrosphere:          b.Hydrosphere,
		Rings:                b.Rings,
		RingSystem:           b.RingSystem,
		RocheLimitRp:         b.RocheLimitRp,
		Moons:                moons,
		OrbitalPeriodDays:    b.OrbitalPeriodDays,
		RotationHours:        b.RotationHours,
		SpinState:            b.SpinState,
		AxialTiltDeg:         b.AxialTiltDeg,
		MagneticField:        b.MagneticField,
		CustomPalette:        b.CustomPalette,
		IceCapSize:           b.IceCapSize,
		HostStarTeff:         b.HostStarTeff,
		HostStarCategory:     b.HostStarCategory,
		HostStarSpectralType: b.HostStarSpectralType,
		HostStarLabel:        b.HostStarLabel,
		HostStarColorHex:     b.HostStarColorHex,
		ZoneIdx:              b.ZoneIdx,
	})
}

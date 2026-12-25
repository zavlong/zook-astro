package stargen

// Astrophysical and astronomical constants in SI, Solar, and terrestrial units.
const (
	RSunKm         = 696340.0
	RSunAU         = 0.00465047
	REarthKm       = 6371.0
	MEarthKg       = 5.972e24
	MJupEarth      = 317.8
	RJupEarth      = 11.2
	TSun           = 5778.0
	SolarFluxEarth = 1361.0

	// Kopparapu et al. (2013, 2014) empirical stellar flux limits for liquid water HZ.
	SEffInner = 1.25 // Moist / Runaway Greenhouse Limit
	SEffOuter = 0.38 // Maximum Greenhouse Limit

	// Realistic StarGen exact constants matching realisticStarGen.ts.
	MSunEarth        = 332946.0
	MJupEarthStarGen = 317.83
	RJupEarthStarGen = 11.209
	AUREarth         = 23454.8
	DeutMin          = 13.0 / 1047.56

	// Orbital mechanics & orrery speed constants.
	DaysPerYear          = 365.25
	MinOrrerySpeedDPS    = 1.0
	MaxOrrerySpeedDPS    = 1000.0
	DefaultOrrerySpeedDS = 30.0
)

// BenchmarkPreset defines a named StarGen calibration system.
type BenchmarkPreset struct {
	Key        string  `json:"key"`
	Label      string  `json:"label"`
	SysMass    float64 `json:"sysMass"`
	Age        float64 `json:"age"`
	FeH        float64 `json:"feh"`
	ForcedMult string  `json:"forcedMult"`
}

// BenchmarkPresets mirrors STARGEN_BENCHMARK_PRESETS in realisticStarGen.ts.
var BenchmarkPresets = []BenchmarkPreset{
	{
		Key:        "sol",
		Label:      "Sol / 55 Cnc (1.0 M☉, 4.6 Gyr, 0.0 dex)",
		SysMass:    1.0,
		Age:        4.6,
		FeH:        0.0,
		ForcedMult: "1",
	},
	{
		Key:        "kepler90",
		Label:      "Kepler-90 Caboose (1.2 M☉, 2.0 Gyr, +0.1 dex)",
		SysMass:    1.2,
		Age:        2.0,
		FeH:        0.1,
		ForcedMult: "1",
	},
	{
		Key:        "trappist",
		Label:      "Low-Mass Trinary (0.22 M☉, 7.6 Gyr, 0.0 dex)",
		SysMass:    0.22,
		Age:        7.6,
		FeH:        0.0,
		ForcedMult: "3",
	},
	{
		Key:        "40eri",
		Label:      "40 Eridani Triple w/ WD (2.3 M☉, 5.5 Gyr, -0.2 dex)",
		SysMass:    2.3,
		Age:        5.5,
		FeH:        -0.2,
		ForcedMult: "3",
	},
	{
		Key:        "hr8799",
		Label:      "HR 8799 Young Giants (1.6 M☉, 0.06 Gyr, +0.25 dex)",
		SysMass:    1.6,
		Age:        0.06,
		FeH:        0.25,
		ForcedMult: "1",
	},
	{
		Key:        "halo",
		Label:      "Halo Subdwarf (0.85 M☉, 11.8 Gyr, -1.6 dex)",
		SysMass:    0.85,
		Age:        11.8,
		FeH:        -1.6,
		ForcedMult: "1",
	},
	{
		Key:        "smbh",
		Label:      "Sagittarius A* SMBH (1,000,000 M☉, 8.0 Gyr, +0.25 dex)",
		SysMass:    1000000,
		Age:        8.0,
		FeH:        0.25,
		ForcedMult: "auto",
	},
}

// BenchmarkPresetsMap returns the presets keyed by identifier (matching JS record shape).
func BenchmarkPresetsMap() map[string]BenchmarkPreset {
	out := make(map[string]BenchmarkPreset, len(BenchmarkPresets))
	for _, p := range BenchmarkPresets {
		out[p.Key] = p
	}
	return out
}

package architect

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

type atmoPreset struct {
	PressureBar float64
	Gases       OrderedGasMap
}

var atmospherePresets = map[string]atmoPreset{
	"Airless Vacuum":                         {0, OrderedGasMap{}},
	"Trace / Exosphere":                      {0.001, OrderedGasMap{Entries: []OrderedGasEntry{{"CO2", 0.6}, {"N2", 0.25}, {"Ar", 0.15}}}},
	"Thin Carbon Dioxide (Martian)":          {0.008, OrderedGasMap{Entries: []OrderedGasEntry{{"CO2", 0.953}, {"N2", 0.027}, {"Ar", 0.016}, {"O2", 0.004}}}},
	"Nitrogen-Oxygen (Earth-like)":           {1.013, OrderedGasMap{Entries: []OrderedGasEntry{{"N2", 0.7808}, {"O2", 0.2095}, {"Ar", 0.0093}, {"CO2", 0.0004}}}},
	"Dense Carbon Dioxide (Venusian)":        {92.0, OrderedGasMap{Entries: []OrderedGasEntry{{"CO2", 0.965}, {"N2", 0.035}}}},
	"Hydrogen-Helium (Jovian)":               {10.0, OrderedGasMap{Entries: []OrderedGasEntry{{"H2", 0.75}, {"He", 0.24}, {"CH4", 0.01}}}},
	"Primary Neptunian Envelope":             {15.0, OrderedGasMap{Entries: []OrderedGasEntry{{"H2", 0.72}, {"He", 0.23}, {"CH4", 0.035}, {"NH3", 0.015}}}},
	"Sulfur Dioxide & Volcanic":              {1.8, OrderedGasMap{Entries: []OrderedGasEntry{{"SO2", 0.58}, {"CO2", 0.3}, {"N2", 0.08}, {"H2S", 0.04}}}},
	"Silicate & Alkali Rock-Vapor Exosphere": {0.08, OrderedGasMap{Entries: []OrderedGasEntry{{"SiO", 0.48}, {"O2", 0.25}, {"Na_K", 0.22}, {"Fe_Mg", 0.05}}}},
}

type stargenProfile struct {
	PlanetClass    string
	AtmosphereType string
	Albedo         float64
	Hydrosphere    *RealisticHydrosphere
}

func mapStellarisPlanetClassToStargenProfile(stClass string) stargenProfile {
	c := strings.ToLower(stClass)
	if c == "" {
		c = "pc_barren"
	}
	switch {
	case strings.Contains(c, "continental") || strings.Contains(c, "gaia") || strings.Contains(c, "city") || strings.Contains(c, "relic"):
		return stargenProfile{"Temperate Aquatic Terrestrial World", "Nitrogen-Oxygen (Earth-like)", 0.3, &RealisticHydrosphere{State: "Liquid Oceans", Solvent: "Water (H2O)", CoveragePct: ptrFloat(68), Biosphere: ptrString("Terrestrial Flora & Fauna"), LiqKm: 3.8, CrustKm: ptrFloat(35)}}
	case strings.Contains(c, "ocean") || strings.Contains(c, "aquatic"):
		return stargenProfile{"Temperate Aquatic Ocean World", "Nitrogen-Oxygen (Earth-like)", 0.26, &RealisticHydrosphere{State: "Global Surface Liquid Ocean (100% Coverage)", Solvent: "Water (H2O)", CoveragePct: ptrFloat(98), Biosphere: ptrString("Multicellular Marine Ecosystem"), LiqKm: 42.0, SiKm: 5.0, CrustKm: ptrFloat(25)}}
	case strings.Contains(c, "tropical") || strings.Contains(c, "hive"):
		return stargenProfile{"Temperate Aquatic Terrestrial World", "Nitrogen-Oxygen (Earth-like)", 0.24, &RealisticHydrosphere{State: "Liquid Oceans", Solvent: "Water (H2O)", CoveragePct: ptrFloat(75), Biosphere: ptrString("Terrestrial Flora & Fauna"), LiqKm: 4.5, CrustKm: ptrFloat(32)}}
	case strings.Contains(c, "desert") || strings.Contains(c, "arid") || strings.Contains(c, "savannah"):
		cov := 14.0
		if strings.Contains(c, "savannah") {
			cov = 32
		}
		return stargenProfile{"Desert World", "Nitrogen-Oxygen (Earth-like)", 0.35, &RealisticHydrosphere{State: "Shallow Seas & Endorheic Lakes", Solvent: "Water (H2O)", CoveragePct: ptrFloat(cov), Biosphere: ptrString("Terrestrial Flora & Fauna"), LiqKm: 0.6, CrustKm: ptrFloat(40)}}
	case strings.Contains(c, "arctic") || strings.Contains(c, "tundra") || strings.Contains(c, "alpine"):
		return stargenProfile{"Temperate Terrestrial World", "Nitrogen-Oxygen (Earth-like)", 0.48, &RealisticHydrosphere{State: "Liquid Oceans", Solvent: "Water (H2O)", CoveragePct: ptrFloat(45), Biosphere: ptrString("Terrestrial Flora & Fauna"), LiqKm: 2.1, IceKm: 1.8, CrustKm: ptrFloat(36)}}
	case strings.Contains(c, "toxic") || strings.Contains(c, "nuked"):
		pc, at := "Venusian World", "Dense Carbon Dioxide (Venusian)"
		if strings.Contains(c, "nuked") {
			pc, at = "Terrestrial World", "Sulfur Dioxide & Volcanic"
		}
		return stargenProfile{pc, at, 0.68, &RealisticHydrosphere{State: "Dry / Desiccated", Solvent: "None (No Ocean / Dry)", CoveragePct: ptrFloat(0), Biosphere: ptrString("Barren / Sterile"), CrustKm: ptrFloat(38)}}
	case strings.Contains(c, "molten"):
		return stargenProfile{"Lava World", "Silicate & Alkali Rock-Vapor Exosphere", 0.1, &RealisticHydrosphere{State: "Surface Liquid Silicate Lava Seas", Solvent: "Silicate Magma", CoveragePct: ptrFloat(55), Biosphere: ptrString("Barren / Sterile"), LiqKm: 1.5, CrustKm: ptrFloat(18)}}
	case strings.Contains(c, "frozen"):
		return stargenProfile{"Ice World", "Trace / Exosphere", 0.58, &RealisticHydrosphere{State: "Subsurface Ocean (Ice Shell)", Solvent: "Water (H2O)", CoveragePct: ptrFloat(0), Biosphere: ptrString("Barren / Sterile"), LiqKm: 15, IceKm: 25, CrustKm: ptrFloat(30)}}
	case strings.Contains(c, "gas_giant"):
		return stargenProfile{"Class I Gas Giant", "Hydrogen-Helium (Jovian)", 0.5, nil}
	case strings.Contains(c, "ice_giant"):
		return stargenProfile{"Ice Giant", "Primary Neptunian Envelope", 0.35, nil}
	case strings.Contains(c, "barren_cold"):
		return stargenProfile{"Frozen World", "Thin Carbon Dioxide (Martian)", 0.25, &RealisticHydrosphere{State: "Frozen Surface Ice Sheet", Solvent: "None (No Ocean / Dry)", CoveragePct: ptrFloat(0), Biosphere: ptrString("Barren / Sterile"), IceKm: 1.2, CrustKm: ptrFloat(42)}}
	default:
		return stargenProfile{"Terrestrial World", "Airless Vacuum", 0.15, &RealisticHydrosphere{State: "Dry / Desiccated", Solvent: "None (No Ocean / Dry)", CoveragePct: ptrFloat(0), Biosphere: ptrString("Barren / Sterile"), CrustKm: ptrFloat(40)}}
	}
}

func buildImportedBodies(
	planetBlocks []trackedImportBlock,
	belts []ParsedStellarisBelt,
	primaryStar RealisticStarNode,
	hostMass, hostLum float64,
	cfg StellarisImportConversionConfig,
) []RealisticBody {
	var bodies []RealisticBody
	hasNearbyBelt := func(aBelt float64) bool {
		for _, b := range bodies {
			if b.Kind == "belt" && math.Abs(b.A-aBelt) < math.Max(0.15, aBelt*0.12) {
				return true
			}
		}
		return false
	}

	for _, pe := range planetBlocks {
		pb := pe.block
		tel := pb.CommentTelemetry
		clsLow := strings.ToLower(pb.StellarisClass)
		if strings.Contains(clsLow, "asteroid") {
			aBelt := ConvertStellarisDistanceToAU(pe.dist, cfg)
			if cfg.PreferCommentedStargenTelemetry {
				if v, err := strconv.ParseFloat(tel["semi_major_axis_au"], 64); err == nil && v > 0 {
					aBelt = v
				}
			}
			if !hasNearbyBelt(aBelt) {
				role := "Main Asteroid Belt"
				if strings.Contains(clsLow, "ice") {
					role = "Kuiper / Outer Debris Belt"
				}
				bodies = append(bodies, RealisticBody{
					Kind: "belt", Role: role, A: aBelt, ABirth: aBelt,
					BeltWidth: roundTo(aBelt*0.18, 3), RawSlotMassE: 0.05, MassEarth: 0.002, IncDeg: 4.2, OmegaNodeDeg: 45,
				})
			}
			continue
		}

		aAU := ConvertStellarisDistanceToAU(pe.dist, cfg)
		if cfg.PreferCommentedStargenTelemetry {
			if v, err := strconv.ParseFloat(tel["semi_major_axis_au"], 64); err == nil && v > 0 {
				aAU = v
			}
		}
		rE, mE, rockF, iceF, gasF := ConvertStellarisSizeToRadiusAndMass(pb.Size, pb.StellarisClass, false, cfg)
		if cfg.PreferCommentedStargenTelemetry {
			if v, err := strconv.ParseFloat(tel["radius_earth"], 64); err == nil && v > 0 {
				rE = v
			}
			if v, err := strconv.ParseFloat(tel["mass_earth"], 64); err == nil && v > 0 {
				mE = v
			}
		}
		prof := mapStellarisPlanetClassToStargenProfile(pb.StellarisClass)
		preset, ok := atmospherePresets[prof.AtmosphereType]
		if !ok {
			preset = atmospherePresets["Airless Vacuum"]
		}
		isGiant := gasF > 0.05
		ecc := 0.02
		if v, err := strconv.ParseFloat(tel["eccentricity"], 64); err == nil && v > 0 {
			ecc = v
		}
		inc := 1.1
		if v, err := strconv.ParseFloat(tel["inclination_deg"], 64); err == nil && v > 0 {
			inc = v
		}
		role := pb.Name
		if role == "" {
			role = "Imported World"
		}
		var pBar *float64
		var sudarsky *string
		muMin, rotHrs := 16.0, 24.0
		if isGiant {
			sudarsky = ptrString("Class I (Ammonia Clouds)")
			muMin, rotHrs = 2.0, 10.5
		} else {
			pBar = ptrFloat(preset.PressureBar)
		}
		var rings *string
		var ringSys *RealisticRingSystem
		if pb.HasRing {
			rings = ptrString("Prominent Planetary Ring System")
			ringSys = &RealisticRingSystem{
				RingClass: "Silicate-Ice Ring System", InnerRadiusRp: 1.35, OuterRadiusRp: 2.25,
				InnerRadiusKm: math.Round(rE * 6371 * 1.35), OuterRadiusKm: math.Round(rE * 6371 * 2.25),
				MassLunar: 0.002, MassTt: 150, RockFrac: 0.35, IceFrac: 0.6, MetalFrac: 0.05,
				CompositionLabel: "Water Ice & Silicate Dust", OpticalDepth: 0.65,
			}
		}
		mag := buildDefaultMagneticField(isGiant, mE)

		rawP := RealisticBody{
			Kind: "planet", Role: role, A: aAU, ABirth: aAU, E: ecc, IncDeg: inc,
			OmegaNodeDeg: roundTo(pb.OrbitAngle, 1), MigrationHistory: "In-Situ Accretion (Stellaris Import)",
			MassEarth: mE, MassJup: roundTo(mE/317.83, 5), RadiusEarth: rE,
			DensityGcm3: roundTo((5.514*mE)/math.Pow(rE, 3), 2), GravityG: roundTo(mE/(rE*rE), 3),
			RockFrac: rockF, IceFrac: iceF, GasFrac: gasF, TEq: 255, TAtm: 255, SurfaceTempK: 288, GreenhouseK: 33,
			MuMin: muMin, Albedo: prof.Albedo, PressureBar: pBar, SudarskyClass: sudarsky,
			PlanetClass: prof.PlanetClass, AtmosphereType: prof.AtmosphereType, Gases: preset.Gases.Clone(),
			Hydrosphere: prof.Hydrosphere, Rings: rings, RingSystem: ringSys, RocheLimitRp: ptrFloat(2.44),
			OrbitalPeriodDays: 365.25, RotationHours: rotHrs, SpinState: "Prograde Asynchronous", AxialTiltDeg: 21.5,
			MagneticField: mag, HostStarTeff: primaryStar.Teff, HostStarCategory: primaryStar.Category,
			HostStarSpectralType: primaryStar.SpectralType, HostStarLabel: primaryStar.Label, HostStarColorHex: primaryStar.ColorHex,
		}
		calcP := autoCalculatePlanetPhysics(rawP, hostMass, hostLum)

		runningMoon := 0.0
		calcP.Moons = make([]RealisticMoon, 0, len(pb.Moons))
		for mIdx, mb := range pb.Moons {
			mTel := mb.CommentTelemetry
			step := mb.OrbitDistance
			if step == 0 {
				step = 6
			}
			runningMoon += mb.ChangeOrbitBefore + step
			aRp := math.Max(3.5, roundTo(runningMoon*1.6, 1))
			if cfg.PreferCommentedStargenTelemetry {
				if v, err := strconv.ParseFloat(mTel["semi_major_axis_rp"], 64); err == nil && v > 0 {
					aRp = v
				}
			}
			mRad, mMass, mRock, mIce, _ := ConvertStellarisSizeToRadiusAndMass(mb.Size, mb.StellarisClass, true, cfg)
			if cfg.PreferCommentedStargenTelemetry {
				if v, err := strconv.ParseFloat(mTel["radius_earth"], 64); err == nil && v > 0 {
					mRad = v
				}
				if v, err := strconv.ParseFloat(mTel["mass_earth"], 64); err == nil && v > 0 {
					mMass = v
				}
			}
			mProf := mapStellarisPlanetClassToStargenProfile(mb.StellarisClass)
			mPreset, ok := atmospherePresets[mProf.AtmosphereType]
			if !ok {
				mPreset = atmospherePresets["Airless Vacuum"]
			}
			mName := mb.Name
			if mName == "" {
				mName = fmt.Sprintf("Moon %d", mIdx+1)
			}
			mClass := "Silicate Rocky Moon"
			if mIce >= 0.45 {
				mClass = "Ice Moon"
			}
			rawM := RealisticMoon{
				ID: fmt.Sprintf("moon-%s-%d", calcP.Role, mIdx+1), Name: mName, Origin: "Co-Accretion Disk",
				MoonClass: mClass, ARp: aRp, AKm: math.Round(aRp * calcP.RadiusEarth * 6371),
				PeriodDays: 5.0, E: 0.008, IncDeg: 0.5, MassLunar: roundTo(mMass/0.0123, 3),
				MassEarth: mMass, RadiusKm: math.Round(mRad * 6371), RadiusEarth: mRad,
				DensityGcm3: roundTo((5.514*mMass)/math.Pow(mRad, 3), 2), GravityG: roundTo(mMass/(mRad*mRad), 3),
				RockFrac: mRock, IceFrac: mIce, Albedo: mProf.Albedo, TEq: calcP.TEq, TAtm: calcP.TEq, SurfaceTempK: calcP.TEq,
				TidalW: 1e11, TidalFluxWm2: 0.02, MuMin: 28, PressureBar: ptrFloat(mPreset.PressureBar),
				AtmosphereType: mProf.AtmosphereType, Gases: mPreset.Gases.Clone(), Hydrosphere: mProf.Hydrosphere,
				RotationHours: 72, SpinState: "1:1 Tidally Locked", AxialTiltDeg: 1.5, MagneticField: mag,
			}
			calcP.Moons = append(calcP.Moons, autoCalculateMoonPhysics(rawM, calcP, hostLum))
		}
		bodies = append(bodies, calcP)
	}

	for _, belt := range belts {
		aBelt := ConvertStellarisDistanceToAU(belt.Radius, cfg)
		if cfg.PreferCommentedStargenTelemetry {
			if v, err := strconv.ParseFloat(belt.CommentTelemetry["semi_major_axis_au"], 64); err == nil && v > 0 {
				aBelt = v
			}
		}
		if !hasNearbyBelt(aBelt) {
			role := "Main Asteroid Belt"
			if strings.Contains(belt.Type, "icy") {
				role = "Kuiper / Outer Debris Belt"
			}
			bodies = append(bodies, RealisticBody{
				Kind: "belt", Role: role, A: aBelt, ABirth: aBelt,
				BeltWidth: roundTo(aBelt*0.18, 3), RawSlotMassE: 0.05, MassEarth: 0.002, IncDeg: 4.2, OmegaNodeDeg: 45,
			})
		}
	}
	return bodies
}

func buildDefaultMagneticField(isGiant bool, massEarth float64) *RealisticMagneticField {
	if isGiant {
		return &RealisticMagneticField{
			SurfaceFieldGauss: 4.2, SurfaceFieldMicroTesla: 420, MagneticMomentEarth: roundTo(math.Pow(massEarth, 0.8), 2),
			DynamoStatus: "Metallic-Hydrogen Dynamo", HasActiveDynamo: true, CoreState: "Liquid Metallic Hydrogen",
			MagnetopauseRadiusRp: 28, BowShockRadiusRp: 35, ShieldingEfficiencyPct: 99,
			RadiationLevel: "Extreme", AuroraDescription: "Intense Polar Curtains", BiosphereImplication: "Protects Atmospheric Envelope",
		}
	}
	if massEarth > 0.4 {
		return &RealisticMagneticField{
			SurfaceFieldGauss: 0.45, SurfaceFieldMicroTesla: 45, MagneticMomentEarth: roundTo(math.Pow(massEarth, 0.8), 2),
			DynamoStatus: "Active Core Dynamo", HasActiveDynamo: true, CoreState: "Convecting Molten Outer Core",
			MagnetopauseRadiusRp: 9.5, BowShockRadiusRp: 12.8, ShieldingEfficiencyPct: 85,
			RadiationLevel: "Minimal", AuroraDescription: "Moderate", BiosphereImplication: "Protects Atmospheric Envelope",
		}
	}
	return &RealisticMagneticField{
		SurfaceFieldGauss: 0.01, SurfaceFieldMicroTesla: 1, MagneticMomentEarth: roundTo(math.Pow(massEarth, 0.8), 2),
		DynamoStatus: "Remnant Crustal", HasActiveDynamo: false, CoreState: "Solidified Inactive Core",
		MagnetopauseRadiusRp: 9.5, BowShockRadiusRp: 12.8, ShieldingEfficiencyPct: 15,
		RadiationLevel: "High", AuroraDescription: "Moderate", BiosphereImplication: "Vulnerable to Stellar Winds",
	}
}

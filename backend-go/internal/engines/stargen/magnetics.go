package stargen

import (
	"math"
	"regexp"
)

var dwarfOrErraticRoleRe = regexp.MustCompile(`(?i)scattered|erratic|dwarf|kuiper|trans-neptunian|oort|isolated`)

// ComputeOrbitalInclination calculates Rayleigh-sampled 3D orbital inclination,
// longitude of ascending node, and argument of periapsis.
func ComputeOrbitalInclination(
	bodyKind string,
	role string,
	a float64,
	e float64,
	massEarth float64,
	systemNodeDeg float64,
	h rngHelpers,
) (incDeg, omegaNodeDeg, argPeriDeg float64) {
	sampleRayleigh := func(sigma float64) float64 {
		u := math.Max(1e-6, math.Min(1-1e-6, h.random()))
		return jsToFixed(sigma*math.Sqrt(-2*math.Log(1-u)), 2)
	}

	isDwarfOrErratic := (role != "" && dwarfOrErraticRoleRe.MatchString(role)) || (a > 30 && massEarth < 0.25)

	sigmaDeg := 0.95
	nodeDispersion := 20.0

	if bodyKind == "belt" {
		sigmaDeg = 1.8
		nodeDispersion = 35
	} else if isDwarfOrErratic {
		sigmaDeg = h.rand(8.0, 16.0)
		nodeDispersion = 180
	} else if e > 0.1 {
		sigmaDeg = jsToFixed(1.2+e*22, 2)
		nodeDispersion = math.Min(180, jsToFixed(25+e*180, 1))
	}

	incDeg = sampleRayleigh(sigmaDeg)
	if isDwarfOrErratic {
		incDeg = math.Min(55, incDeg)
	} else if e > 0.1 {
		incDeg = math.Min(35, incDeg)
	} else {
		incDeg = math.Min(4.5, incDeg)
	}

	if nodeDispersion >= 180 {
		omegaNodeDeg = jsToFixed(h.rand(0, 360), 1)
	} else {
		deltaNode := (h.random() - 0.5) * 2 * nodeDispersion
		omegaNodeDeg = jsToFixed(math.Mod(systemNodeDeg+deltaNode+360, 360), 1)
	}

	argPeriDeg = jsToFixed(h.rand(0, 360), 1)
	return incDeg, omegaNodeDeg, argPeriDeg
}

type magneticFieldParams struct {
	massEarth           float64
	radiusEarth         float64
	densityGcm3         float64
	rockFrac            float64
	iceFrac             float64
	gasFrac             float64
	aAU                 float64
	starLum             float64
	starMass            float64
	sysAgeGyr           float64
	rotHours            float64
	isMoon              bool
	tidalW              float64
	hostPlanetMassEarth float64
}

// computePlanetaryMagneticField simulates intrinsic dipolar, ionic, and tidal dynamos.
func computePlanetaryMagneticField(p magneticFieldParams, h rngHelpers) MagneticField {
	var (
		surfaceFieldGauss    float64
		dynamoStatus         string
		hasActiveDynamo      bool
		coreState            string
		radiationLevel       = "Moderate"
		auroraDescription    string
		biosphereImplication string
	)

	hasEnv := p.gasFrac >= 0.015 || p.massEarth >= 12
	isGasGiant := p.gasFrac >= 0.15 || p.massEarth >= 40
	isIceGiant := (hasEnv && !isGasGiant) || (p.iceFrac >= 0.35 && p.massEarth >= 4)

	if isGasGiant {
		hasActiveDynamo = true
		var baseField float64
		if p.massEarth >= 150 {
			baseField = h.rand(3.5, 9.5)
		} else {
			baseField = h.rand(1.2, 3.8)
		}
		spinFactor := math.Sqrt(14.0 / math.Max(6, p.rotHours))
		surfaceFieldGauss = jsToFixed(baseField*spinFactor, 2)
		dynamoStatus = "Active (Metallic Hydrogen Dynamo)"
		coreState = "Convective Metallic Hydrogen"
		radiationLevel = "Minimal"
		auroraDescription = "Relativistic Polar Ovals"
		biosphereImplication = "Traps intense radiation belts; upper envelope protected from solar wind."
	} else if isIceGiant {
		hasActiveDynamo = true
		surfaceFieldGauss = jsToFixed(h.rand(0.18, 0.65), 2)
		dynamoStatus = "Active (Ionic Mantle Dynamo)"
		coreState = "Convective Superionic H2O-NH3"
		radiationLevel = "Minimal"
		auroraDescription = "Off-Axis Auroral Arcs"
		biosphereImplication = "Multipolar field deflects stellar wind erosion."
	} else if p.isMoon {
		hasTidalDynamo := p.tidalW >= 0.35 && p.massEarth >= 0.003
		hasLiquidCore := p.massEarth >= 0.02 && p.sysAgeGyr < 3.5*math.Pow(p.massEarth/0.02, 1.25)

		if hasTidalDynamo || hasLiquidCore {
			hasActiveDynamo = true
			surfaceFieldGauss = jsToFixed(h.rand(0.004, 0.018)*(1+p.tidalW*0.4), 3)
			dynamoStatus = "Active (Tidal Dynamo)"
			coreState = "Partially Molten Fe-S Core"
			radiationLevel = "Moderate"
			auroraDescription = "Faint Polar Filaments"
			biosphereImplication = "Mini-magnetosphere provides localized cosmic ray deflection."
		} else {
			hasActiveDynamo = false
			surfaceFieldGauss = jsToFixed(h.rand(0.00005, 0.0006), 5)
			dynamoStatus = "Extinct (Frozen Solid Core)"
			coreState = "Solidified Silicate / Fe-Ni"
			radiationLevel = "Extreme"
			auroraDescription = "None"
			biosphereImplication = "Unshielded surface; relies on host magnetosphere or ice crust."
		}
	} else {
		coreFreezeTauGyr := 4.2 * math.Pow(p.massEarth, 1.25) * (1 + p.tidalW*0.3)
		isCoreLiquid := p.sysAgeGyr <= coreFreezeTauGyr
		isFastSpin := p.rotHours <= 96

		if isCoreLiquid && isFastSpin {
			hasActiveDynamo = true
			massScale := math.Pow(p.massEarth, 0.5)
			spinScale := math.Sqrt(24.0 / math.Max(6, p.rotHours))
			surfaceFieldGauss = jsToFixed(clamp(h.rand(0.28, 0.62)*massScale*spinScale, 0.08, 2.5), 2)
			dynamoStatus = "Active (Molten Fe-Ni Core)"
			coreState = "Convective Molten Fe-Ni"
			radiationLevel = "Minimal"
			auroraDescription = "Dynamic Polar Curtains"
			biosphereImplication = "Shields atmosphere from stellar wind and enables surface land life."
		} else if isCoreLiquid && !isFastSpin {
			hasActiveDynamo = false
			surfaceFieldGauss = jsToFixed(h.rand(0.001, 0.025), 3)
			dynamoStatus = "Collapsed (Slow Rotation)"
			coreState = "Molten Core (Weak Coriolis)"
			radiationLevel = "Moderate"
			auroraDescription = "Weak Airglow"
			biosphereImplication = "Weak shielding leads to atmospheric stripping unless surface pressure is high."
		} else {
			hasActiveDynamo = false
			surfaceFieldGauss = jsToFixed(h.rand(0.0001, 0.0015), 4)
			dynamoStatus = "Extinct (Frozen Solid Core)"
			coreState = "Solidified Fe-Ni Core"
			radiationLevel = "Extreme"
			auroraDescription = "None (Crustal Remnants)"
			biosphereImplication = "Unshielded surface; stellar wind strips light gases, though radiotolerant unicellular microbial crusts and algal mats can thrive across landmasses."
		}
	}

	surfaceFieldMicroTesla := jsToFixed(surfaceFieldGauss*100, 1)
	magneticMomentEarth := jsToFixed(surfaceFieldGauss*math.Pow(math.Max(0.1, p.radiusEarth), 3)/0.5, 2)

	var magnetopauseRadiusRp float64
	if hasActiveDynamo && surfaceFieldGauss >= 0.05 {
		windPressureFactor := math.Max(0.05, p.starLum/math.Pow(math.Max(0.05, p.aAU), 2))
		magnetopauseRadiusRp = jsToFixed(
			clamp(1.0+8.5*math.Pow(surfaceFieldGauss/0.5, 0.33)*math.Pow(1/windPressureFactor, 0.167), 1.2, 120),
			1,
		)
	} else {
		magnetopauseRadiusRp = jsToFixed(1.0+math.Min(0.25, surfaceFieldGauss*2.0), 2)
	}

	bowShockRadiusRp := jsToFixed(magnetopauseRadiusRp*1.32, 1)

	var shieldingEfficiencyPct int
	if hasActiveDynamo {
		shieldingEfficiencyPct = clampInt(
			jsRoundInt(80+math.Log10(math.Max(0.1, surfaceFieldGauss/0.5)*10)*12+h.rand(-2, 3)),
			65,
			99,
		)
		if isGasGiant {
			shieldingEfficiencyPct = 99
		}
	} else if surfaceFieldGauss >= 0.01 {
		shieldingEfficiencyPct = clampInt(jsRoundInt(18+surfaceFieldGauss*600), 12, 45)
	} else {
		shieldingEfficiencyPct = clampInt(jsRoundInt(surfaceFieldGauss*3000), 1, 8)
	}

	switch {
	case shieldingEfficiencyPct >= 85:
		radiationLevel = "Minimal"
	case shieldingEfficiencyPct >= 50:
		radiationLevel = "Moderate"
	case shieldingEfficiencyPct >= 15:
		radiationLevel = "High"
	default:
		radiationLevel = "Extreme"
	}

	return MagneticField{
		SurfaceFieldGauss:      surfaceFieldGauss,
		SurfaceFieldMicroTesla: surfaceFieldMicroTesla,
		MagneticMomentEarth:    magneticMomentEarth,
		DynamoStatus:           dynamoStatus,
		HasActiveDynamo:        hasActiveDynamo,
		CoreState:              coreState,
		MagnetopauseRadiusRp:   magnetopauseRadiusRp,
		BowShockRadiusRp:       bowShockRadiusRp,
		ShieldingEfficiencyPct: shieldingEfficiencyPct,
		RadiationLevel:         radiationLevel,
		AuroraDescription:      auroraDescription,
		BiosphereImplication:   biosphereImplication,
	}
}

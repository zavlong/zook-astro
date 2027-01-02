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
	isMoon                bool
	tidalW                float64
	hostPlanetMassEarth   float64
	hostMagnetopauseRp    float64
	hostSurfaceFieldGauss float64
	moonOrbitRp           float64
}

// computeWindStripPenalty returns the non-thermal stellar-wind atmospheric stripping
// multiplier for Jeans escape muMin, driven by magnetopause standoff, shielding, XUV, and age.
func computeWindStripPenalty(magField MagneticField, xuv, ageGyr float64, hostProtected bool) float64 {
	effMp := magField.MagnetopauseRadiusRp
	effShield := float64(magField.ShieldingEfficiencyPct)
	if hostProtected {
		effMp = math.Max(effMp, 6.5)
		effShield = math.Max(effShield, 75.0)
	}
	mpExposure := clamp((5.0-effMp)/4.0, 0.0, 1.0)
	shieldDeficit := clamp((100.0-effShield)/100.0, 0.0, 1.0)
	ageWindFactor := math.Min(2.4, 4.5/math.Max(0.3, ageGyr))
	xuvWindBoost := 1.0 + 0.10*clamp(math.Pow(math.Max(0.05, xuv), 0.18), 0.0, 2.0)
	return 1.0 + (0.11*mpExposure+0.08*shieldDeficit*mpExposure)*ageWindFactor*xuvWindBoost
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
		coreFreezeTauGyr := 6.8 * math.Pow(p.massEarth, 1.25) * (1 + p.tidalW*0.3)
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
			biosphereImplication = "Weak dipole shielding; a substantial atmosphere (>= 0.35 bar) still filters radiation enough for complex surface life."
		} else {
			hasActiveDynamo = false
			surfaceFieldGauss = jsToFixed(h.rand(0.0001, 0.0015), 4)
			dynamoStatus = "Extinct (Frozen Solid Core)"
			coreState = "Solidified Fe-Ni Core"
			radiationLevel = "Extreme"
			auroraDescription = "None (Crustal Remnants)"
			biosphereImplication = "No active dipole; thin atmospheres stay exposed to radiation, while substantial atmospheres (>= 0.35 bar) still shield complex surface ecosystems."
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

	inHostMagnetosphere := p.isMoon && p.hostMagnetopauseRp > 2.0 && p.moonOrbitRp > 0 && p.moonOrbitRp < p.hostMagnetopauseRp

	if p.isMoon && !hasActiveDynamo && inHostMagnetosphere {
		auroraDescription = "Host-Magnetosphere Plasma Arcs"
		biosphereImplication = "Shielded from stellar wind inside host magnetosphere; exposed to trapped plasma belts."
		beltFactor := clamp((p.moonOrbitRp-2.0)/6.0, 0.0, 1.0)
		shieldingEfficiencyPct = clampInt(jsRoundInt(42+26*beltFactor), 42, 68)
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

	var auroralOvalLatDeg float64
	if hasActiveDynamo && magnetopauseRadiusRp > 1.15 {
		sinTheta := math.Sqrt(1.0 / math.Max(1.15, magnetopauseRadiusRp))
		auroralOvalLatDeg = jsToFixed(clamp(math.Acos(sinTheta)*180.0/math.Pi, 35.0, 84.5), 1)
	} else if inHostMagnetosphere {
		auroralOvalLatDeg = jsToFixed(clamp(58.0+14.0*(1.0-p.moonOrbitRp/p.hostMagnetopauseRp), 52.0, 76.0), 1)
	} else if !hasActiveDynamo && surfaceFieldGauss >= 0.01 {
		auroralOvalLatDeg = 42.0
	}

	var dipoleTiltDeg float64
	switch {
	case isGasGiant:
		dipoleTiltDeg = jsToFixed(clamp(2.5+math.Mod(surfaceFieldGauss*3.7+p.rotHours*0.31, 8.5), 1.5, 11.0), 1)
	case isIceGiant:
		dipoleTiltDeg = jsToFixed(clamp(32.0+math.Mod(surfaceFieldGauss*47.0+p.rotHours*0.73, 26.0), 32.0, 58.0), 1)
	case p.isMoon && hasActiveDynamo:
		dipoleTiltDeg = jsToFixed(clamp(6.0+math.Mod(surfaceFieldGauss*410.0+p.tidalW*3.1, 14.0), 5.0, 20.0), 1)
	case p.isMoon && inHostMagnetosphere:
		dipoleTiltDeg = 12.0
	case hasActiveDynamo:
		dipoleTiltDeg = jsToFixed(clamp(5.0+math.Mod(surfaceFieldGauss*19.3+p.rotHours*0.17, 16.0), 4.5, 21.5), 1)
	default:
		dipoleTiltDeg = 0.0
	}

	windFlux := clamp(p.starLum/math.Pow(math.Max(0.05, p.aAU), 2), 0.01, 250.0)
	var auroraPowerIndex float64
	switch {
	case isGasGiant:
		auroraPowerIndex = jsToFixed(clamp(0.58+0.36*math.Log10(1.0+surfaceFieldGauss*2.2)+0.14*math.Log10(1.0+windFlux), 0.35, 1.45), 2)
	case isIceGiant:
		auroraPowerIndex = jsToFixed(clamp(0.32+0.34*math.Log10(1.0+surfaceFieldGauss*3.0)+0.12*math.Log10(1.0+windFlux), 0.20, 1.05), 2)
	case p.isMoon && hasActiveDynamo:
		hostDrive := 0.0
		if inHostMagnetosphere {
			hostDrive = clamp(0.35*math.Pow(p.hostMagnetopauseRp/math.Max(1.5, p.moonOrbitRp), 0.4), 0.0, 0.75)
		}
		auroraPowerIndex = jsToFixed(clamp((0.28+0.45*math.Log10(1.0+surfaceFieldGauss*35.0))*(1.0+hostDrive), 0.20, 1.25), 2)
	case p.isMoon && inHostMagnetosphere:
		auroraPowerIndex = jsToFixed(clamp(0.18+0.28*math.Pow(p.hostMagnetopauseRp/math.Max(1.5, p.moonOrbitRp), 0.45), 0.15, 0.85), 2)
	case p.isMoon:
		auroraPowerIndex = 0.0
	case hasActiveDynamo:
		auroraPowerIndex = jsToFixed(clamp((0.30+0.42*math.Log10(1.0+surfaceFieldGauss*3.5))*math.Pow(windFlux, 0.18), 0.15, 1.45), 2)
	case surfaceFieldGauss >= 0.01:
		auroraPowerIndex = jsToFixed(clamp(0.08+surfaceFieldGauss*4.5*math.Pow(windFlux, 0.12), 0.05, 0.24), 2)
	default:
		auroraPowerIndex = 0.0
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
		AuroralOvalLatDeg:      auroralOvalLatDeg,
		DipoleTiltDeg:          dipoleTiltDeg,
		AuroraPowerIndex:       auroraPowerIndex,
		BiosphereImplication:   biosphereImplication,
	}
}

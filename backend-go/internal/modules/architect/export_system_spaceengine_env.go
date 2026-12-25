package architect

import (
	"fmt"
	"math"
	"strings"
)

func appendSpaceEngineEnvAndOrbitBlocks(lines []string, p spaceEngineBodyParams, st spaceEngineDerivedState) []string {
	add := func(s string) { lines = append(lines, s) }
	addf := func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }

	pVal := 0.0
	if p.PressureBar != nil {
		pVal = *p.PressureBar
	}
	hasAtmo := st.isNoSurface || (p.PressureBar != nil && *p.PressureBar > 0.001)
	cp := "// "
	if hasAtmo {
		cp = ""
	}
	cloudCov := 0.0
	if st.isNoSurface {
		cloudCov = 1.0
	} else if hasAtmo {
		cloudCov = roundTo(math.Min(0.96, math.Max(0.05, 1.0-math.Exp(-0.55*math.Pow(pVal, 0.58)))), 6)
	}
	cHeight, cVel, cStripeZ, cStripeF, cStripeT := 4.36572, 117.481, 1.14778, 0.0, 0.0
	if st.isNoSurface {
		cHeight, cVel, cStripeZ, cStripeF, cStripeT = 45.0, 320.0, 6.2, 0.32, 0.42
	}
	add(cp + "Clouds")
	add(cp + "{")
	add(cp)
	addf("%sHeight          %s", cp, fmtJSFloat(cHeight))
	addf("%sVelocity        %s", cp, fmtJSFloat(cVel))
	addf("%sBumpHeight      4.36566", cp)
	addf("%sHapke           0.2", cp)
	addf("%sSpotBright      2", cp)
	addf("%sSpotWidth       0.15", cp)
	addf("%sDayAmbient      2", cp)
	addf("%smainFreq        1.11873", cp)
	addf("%smainOctaves     10", cp)
	addf("%sCoverage        %s", cp, fmtJSFloat(cloudCov))
	addf("%sstripeZones     %s", cp, fmtJSFloat(cStripeZ))
	addf("%sstripeFluct     %s", cp, fmtJSFloat(cStripeF))
	addf("%sstripeTwist     %s", cp, fmtJSFloat(cStripeT))
	add(cp + "}")
	add(``)

	op := "// "
	if st.hasLiquid {
		op = ""
	}
	add(op + "Ocean")
	add(op + "{")
	add(op)
	addf("%sHeight          %s", op, fmtJSFloat(st.oceanHeight))
	addf("%sHapke           0", op)
	addf("%sSpotBright      2", op)
	addf("%sSpotWidth       0.15", op)
	addf("%sDayAmbient      2", op)
	if p.Hydrosphere != nil && p.Hydrosphere.Solvent != "" {
		addf(`// Solvent "%s"`, p.Hydrosphere.Solvent)
	}
	add(op + "}")
	add(``)
	if st.isMolten || st.lavaTidal > 0 {
		add("NoLava          false")
	} else {
		add("NoLava          true")
	}
	add(``)

	ap := "// "
	if hasAtmo {
		ap = ""
	}
	pAtm := roundTo(pVal, 5)
	if st.isNoSurface {
		pAtm = 100.0
	}
	scaleH := math.Max(4.0, (8.314*math.Max(50, p.SurfaceTempK))/(0.029*math.Max(0.1, p.GravityG)*9.81*1000))
	atmoHeight := roundTo(scaleH*8.5, 2)
	atmoDens := roundTo(pAtm*1.225, 5)
	atmoModel := "Earth"
	if pAtm > 1.5 {
		atmoModel = "Thick"
	}
	add(ap + "Atmosphere")
	add(ap + "{")
	add(ap)
	addf(`%sModel          "%s"`, ap, atmoModel)
	addf("%sHeight          %s", ap, fmtJSFloat(atmoHeight))
	addf("%sDensity         %s", ap, fmtJSFloat(atmoDens))
	addf("%sPressure        %s", ap, fmtJSFloat(pAtm))
	addf("%sGreenhouse      %s", ap, fmtFixedTrim(p.GreenhouseK, 4))
	addf("%sBright          10", ap)
	addf("%sOpacity         1", ap)
	addf("%sSkyLight        3.33333", ap)
	addf("%sHue             0.428571", ap)
	addf("%sSaturation      1", ap)
	addf(`// StargenAtmosphereType "%s"`, p.AtmosphereType)
	add(ap + "Composition")
	add(ap + "{")
	gasCount := 0
	for _, e := range p.Gases.Entries {
		if e.Value <= 0 {
			continue
		}
		gasCount++
		pad := e.Key
		if len(pad) < 10 {
			pad += strings.Repeat(" ", 10-len(pad))
		}
		addf("%s%s%s", ap, pad, fmtFixedTrim(e.Value*100.0, 6))
	}
	if gasCount == 0 {
		add("// Vacuum     0")
	}
	add(ap + "}")
	add(``)
	add(ap + "}")
	add(``)

	hasAurora := hasAtmo && p.MagneticField != nil && p.MagneticField.HasActiveDynamo
	aup := "// "
	if hasAurora {
		aup = ""
	}
	aurRadius := roundTo(p.RadiusKm*0.2, 2)
	aurWidth := roundTo(p.RadiusKm*0.045, 3)
	aurBright := 0.3
	if p.MagneticField != nil {
		aurBright = math.Min(1.0, roundTo(p.MagneticField.SurfaceFieldGauss*0.35, 2))
	}
	add(aup + "Aurora")
	add(aup + "{")
	add(aup)
	addf("%sHeight      %s", aup, fmtFixedTrim(atmoHeight*0.45, 4))
	addf("%sNorthLat    57.4894", aup)
	addf("%sNorthLon    88.7206", aup)
	addf("%sNorthRadius %s", aup, fmtJSFloat(aurRadius))
	addf("%sNorthWidth  %s", aup, fmtJSFloat(aurWidth))
	addf("%sNorthRings  4", aup)
	addf("%sNorthBright %s", aup, fmtJSFloat(aurBright))
	addf("%sNorthParticles 0", aup)
	addf("%sSouthLat    -57.5165", aup)
	addf("%sSouthLon    273.482", aup)
	addf("%sSouthRadius %s", aup, fmtJSFloat(aurRadius))
	addf("%sSouthWidth  %s", aup, fmtJSFloat(aurWidth))
	addf("%sSouthRings  3", aup)
	addf("%sSouthBright %s", aup, fmtJSFloat(aurBright))
	addf("%sSouthParticles 0", aup)
	addf("%sTopColor    (1.000 1.000 1.000)", aup)
	addf("%sBottomColor (0.000 1.000 0.000)", aup)
	add(aup + "}")
	add(``)

	if p.RingSystem != nil {
		rs := p.RingSystem
		add("Rings")
		add("{")
		addf("InnerRadius     %s", fmtFixedTrim(rs.InnerRadiusKm, 2))
		addf("OuterRadius     %s", fmtFixedTrim(rs.OuterRadiusKm, 2))
		addf("EdgeRadius      %s", fmtFixedTrim((rs.InnerRadiusKm+rs.OuterRadiusKm)*0.5, 2))
		addf("MeanDensity     %s", fmtFixedTrim(math.Min(1.0, rs.OpticalDepth), 4))
		addf(`// RingClass    "%s"`, rs.RingClass)
		addf(`// Composition  "%s"`, rs.CompositionLabel)
		addf("// MassLunar    %s", fmtJSFloat(rs.MassLunar))
		add("}")
	} else {
		add("NoRings         true")
		if p.Rings != nil && *p.Rings != "" {
			addf(`// RingsNote    "%s"`, *p.Rings)
		}
	}
	add(``)
	add("NoAccretionDisk true")
	add(``)
	add("NoCometTail     true")
	add(``)

	var smaVal float64
	if p.BlockType == "Moon" {
		akm := 100000.0
		if p.AKm != nil && *p.AKm != 0 {
			akm = *p.AKm
		}
		smaVal = roundTo(akm/149597870.7, 8)
	} else {
		aau := 1.0
		if p.AAU != nil && *p.AAU != 0 {
			aau = *p.AAU
		}
		smaVal = roundTo(aau, 6)
	}
	add("Orbit")
	add("{")
	add(``)
	add(`RefPlane        "Equator"`)
	addf("SemiMajorAxis   %s", fmtJSFloat(smaVal))
	addf("Period          %s", fmtFixedTrim(p.PeriodYr, 6))
	addf("Eccentricity    %s", fmtFixedTrim(p.E, 5))
	addf("Inclination     %s", fmtFixedTrim(p.IncDeg, 6))
	addf("AscendingNode   %s", fmtFixedTrim(p.OmegaNodeDeg, 4))
	addf("ArgOfPericenter %s", fmtFixedTrim(p.ArgPeriDeg, 4))
	addf("MeanAnomaly     %s", fmtJSFloat(st.meanAnomaly))
	if p.BlockType == "Moon" {
		if p.AKm != nil {
			addf("// SemiMajorAxisKm %s", fmtJSFloat(*p.AKm))
		}
		if p.ARp != nil {
			addf("// SemiMajorAxisRp %s", fmtJSFloat(*p.ARp))
		}
		addf("// PeriodDays      %s", fmtJSFloat(p.PeriodDays))
	} else {
		addf("// PeriodDays      %s", fmtJSFloat(p.PeriodDays))
	}
	add("}")
	add(``)
	add("}")
	return lines
}

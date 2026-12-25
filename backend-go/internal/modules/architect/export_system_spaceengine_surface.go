package architect

import (
	"fmt"
	"math"
	"strings"
)

func appendSpaceEngineTelemetryAndLife(lines []string, p spaceEngineBodyParams, st spaceEngineDerivedState) []string {
	add := func(s string) { lines = append(lines, s) }
	addf := func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }

	add(`// --- Stargen Astrophysical Telemetry (Unused by SpaceEngine) ---`)
	addf(`// StargenClass        "%s"`, p.CleanClass)
	if p.Role != "" {
		addf(`// OrbitalRole         "%s"`, p.Role)
	}
	if p.Origin != "" {
		addf(`// MoonOrigin          "%s"`, p.Origin)
	}
	if p.MigrationHistory != "" {
		addf(`// MigrationHistory    "%s"`, p.MigrationHistory)
	}
	if p.ABirthAU != nil {
		addf(`// BirthSemiMajorAxis  %s AU`, fmtJSFloat(*p.ABirthAU))
	}
	if p.MassJup != nil {
		addf(`// MassJupiter         %s`, fmtJSFloat(*p.MassJup))
	}
	if p.MassLunar != nil {
		addf(`// MassLunar           %s`, fmtJSFloat(*p.MassLunar))
	}
	addf(`// RadiusEarth         %s`, fmtJSFloat(p.RadiusEarth))
	addf(`// BulkDensityGcm3     %s`, fmtJSFloat(p.DensityGcm3))
	addf(`// SurfaceGravityG     %s`, fmtJSFloat(p.GravityG))
	addf(`// EscapeVelocityKmS   %s`, fmtFixedTrim(math.Sqrt(p.MassEarth/math.Max(0.01, p.RadiusEarth))*11.186, 2))
	addf(`// BulkComposition     { RockFrac %s IceFrac %s GasFrac %s }`, fmtJSFloat(p.RockFrac), fmtJSFloat(p.IceFrac), fmtJSFloat(p.GasFrac))
	addf(`// EquilibriumTempK    %s`, fmtJSFloat(p.TEq))
	addf(`// TropopauseTempK     %s`, fmtJSFloat(p.TAtm))
	addf(`// SurfaceTempK        %s`, fmtJSFloat(p.SurfaceTempK))
	addf(`// GreenhouseDeltaK    %s`, fmtJSFloat(p.GreenhouseK))
	addf(`// MinMolecularWeight  %s`, fmtJSFloat(p.MuMin))
	addf(`// SpinState           "%s"`, p.SpinState)
	if p.SudarskyClass != nil && *p.SudarskyClass != "" {
		addf(`// SudarskyClass       "%s"`, *p.SudarskyClass)
	}
	if p.RocheLimitRp != nil {
		addf(`// RocheLimitRp        %s`, fmtJSFloat(*p.RocheLimitRp))
	}
	if p.TidalW != nil {
		addf(`// TidalHeatingW       %s`, fmtJSFloat(*p.TidalW))
	}
	if p.TidalFluxWm2 != nil {
		addf(`// TidalFluxWm2        %s`, fmtJSFloat(*p.TidalFluxWm2))
	}
	if p.Hydrosphere != nil {
		h := p.Hydrosphere
		solv := h.Solvent
		if solv == "" {
			solv = "None"
		}
		crustKm := 0.0
		if h.CrustKm != nil {
			crustKm = *h.CrustKm
		}
		addf(`// HydrosphereLayers   { State "%s" Solvent "%s" CoveragePct %s LiqKm %s SupercritKm %s IceIShellKm %s HighPressIceKm %s CrustKm %s }`,
			h.State, solv, fmtJSFloat(st.coveragePct), fmtJSFloat(h.LiqKm), fmtJSFloat(h.ScKm), fmtJSFloat(h.IceKm), fmtJSFloat(h.SiKm), fmtJSFloat(crustKm))
	}
	if p.MagneticField != nil {
		mf := p.MagneticField
		addf(`// MagneticField       { SurfaceGauss %s MicroTesla %s MomentEarth %s Dynamo "%s" MagnetopauseRp %s ShieldingPct %s Radiation "%s" }`,
			fmtJSFloat(mf.SurfaceFieldGauss), fmtJSFloat(mf.SurfaceFieldMicroTesla), fmtJSFloat(mf.MagneticMomentEarth),
			mf.DynamoStatus, fmtJSFloat(mf.MagnetopauseRadiusRp), fmtJSFloat(mf.ShieldingEfficiencyPct), mf.RadiationLevel)
	}
	add(``)

	bioLower := strings.ToLower(st.bioStrRaw)
	lifeClass := "Organic"
	if p.Hydrosphere != nil && p.Hydrosphere.Solvent != "" && p.Hydrosphere.Solvent != "H2O" && p.Hydrosphere.Solvent != "H2O + CO2" {
		lifeClass = "Exotic"
	}
	lifeType := "Multicellular"
	if strings.Contains(bioLower, "unicellular") || strings.Contains(bioLower, "microb") {
		lifeType = "Unicellular"
	}
	lifeBiome := "None"
	if st.hasBiosphere {
		if st.coveragePct >= 92 {
			lifeBiome = "Marine"
		} else {
			lifeBiome = "Terrestrial / Marine"
		}
	}
	lp := "// "
	if st.hasBiosphere {
		lp = ""
	}
	add(lp + "Life")
	add(lp + "{")
	add(lp)
	addf(`%sClass   "%s"`, lp, lifeClass)
	addf(`%sType    "%s"`, lp, lifeType)
	addf(`%sBiome   "%s"`, lp, lifeBiome)
	if st.bioStrRaw != "" {
		addf(`// StargenBiosphere "%s"`, st.bioStrRaw)
	}
	add(lp + "}")
	add(``)
	return lines
}

func appendSpaceEngineSurfaceBlock(lines []string, p spaceEngineBodyParams, st spaceEngineDerivedState) []string {
	add := func(s string) { lines = append(lines, s) }
	addf := func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }

	pVal := 0.0
	if p.PressureBar != nil {
		pVal = *p.PressureBar
	}
	randX := roundTo(hashFloat(p.BodyName, 301)*2-1, 3)
	randY := roundTo(hashFloat(p.BodyName, 302)*2-1, 3)
	randZ := roundTo(hashFloat(p.BodyName, 303)*2-1, 3)

	seaLevelNorm := 0.0
	if st.hasLiquid {
		seaLevelNorm = roundTo(st.coveragePct/100.0, 6)
	}
	snowLevel := 0.84
	if p.SurfaceTempK < 250 {
		snowLevel = 0.15
	} else if p.SurfaceTempK > 330 {
		snowLevel = 0.98
	}
	icecapLat := roundTo(math.Max(0.35, math.Min(0.95, (p.SurfaceTempK-240)/75.0)), 6)
	if p.SurfaceTempK < 245 {
		icecapLat = 0.0
	} else if p.SurfaceTempK > 315 {
		icecapLat = 0.96
	}
	craterDens := 0.0
	if pVal < 0.02 {
		craterDens = 0.85
	} else if pVal < 0.5 {
		craterDens = 0.32
	}
	volcAct := 0.08
	if st.isMolten {
		volcAct = 0.95
	} else if p.RockFrac > 0.3 && p.MassEarth > 0.25 {
		volcAct = 0.35
	}
	sp := ""
	if st.isNoSurface {
		sp = "// "
	}
	erosion := 0.0
	if st.hasLiquid {
		erosion = 0.24
	} else if pVal > 0.1 {
		erosion = 0.08
	}
	venusMagn := 0.0
	if pVal > 15 {
		venusMagn = 0.65
	}
	dunesFrac := 0.85
	riversMagn, riversOct := 0.0, 0
	if st.hasLiquid {
		dunesFrac, riversMagn, riversOct = 0.25, 58.1157, 2
	}
	cracksMagn, cracksOct := 0.0824855, 0
	if p.IceFrac >= 0.15 {
		cracksMagn, cracksOct = 0.14, 3
	}
	craterOct, craterRayed := 0, 0.0
	if craterDens > 0 {
		craterOct, craterRayed = 4, 0.35
	}
	stripeZones, stripeFluct, stripeTwist := 1.14778, 0.0, 0.0
	if st.isGasGiant {
		stripeZones, stripeFluct, stripeTwist = 6.5, 0.35, 0.45
	}
	cycMagn, cycDens, cycOct := 2.40332, 0.419004, 2
	if st.isNoSurface {
		cycMagn, cycDens, cycOct = 3.4, 0.65, 3
	}
	diffMap := "Ice"
	if st.hasLiquid {
		diffMap = "Water"
	}
	hapke := 0.0
	if pVal < 0.01 {
		hapke = 0.85
	}

	add(sp + "Surface")
	add(sp + "{")
	add(sp)
	addf("%sSurfStyle       %s", sp, fmtFixedTrim(0.02+hashFloat(p.BodyName, 401)*0.65, 6))
	addf("%sOceanStyle      %s", sp, fmtFixedTrim(0.45+hashFloat(p.BodyName, 402)*0.45, 5))
	addf("%sRandomize      (%s, %s, %s)", sp, fmtJSFloat(randX), fmtJSFloat(randY), fmtJSFloat(randZ))
	addf("%scolorDistMagn   %s", sp, fmtFixedTrim(0.035+hashFloat(p.BodyName, 403)*0.045, 7))
	addf("%scolorDistFreq   %s", sp, fmtFixedTrim(550+hashFloat(p.BodyName, 404)*450, 3))
	addf("%sdetailScale     %s", sp, fmtFixedTrim(p.RadiusKm*2.57, 1))
	addf("%scolorConversion true", sp)
	addf("%sdrivenDarkening -1", sp)
	addf("%sseaLevel        %s", sp, fmtJSFloat(seaLevelNorm))
	addf("%ssnowLevel       %s", sp, fmtJSFloat(snowLevel))
	addf("%stropicLatitude  %s", sp, fmtFixedTrim(math.Sin(p.AxialTiltDeg*math.Pi/180.0), 7))
	addf("%sicecapLatitude  %s", sp, fmtJSFloat(icecapLat))
	addf("%sicecapHeight    %s", sp, fmtFixedTrim(0.42+p.IceFrac*0.35, 6))
	addf("%sclimatePole     0.9375", sp)
	addf("%sclimateTropic   0.522706", sp)
	addf("%sclimateEquator  0.6875", sp)
	addf("%sheightTempGrad  0.414794", sp)
	addf("%stropicWidth     0.374003", sp)
	addf("%smainFreq        %s", sp, fmtFixedTrim(0.95+hashFloat(p.BodyName, 405)*0.45, 4))
	addf("%svenusFreq       0.653746", sp)
	addf("%svenusMagn       %s", sp, fmtJSFloat(venusMagn))
	addf("%smareFreq        3.10486", sp)
	addf("%smareDensity     %s", sp, fmtFixedTrim(craterDens*0.18, 6))
	addf("%sterraceProb     0.253474", sp)
	addf("%serosion         %s", sp, fmtJSFloat(erosion))
	addf("%smontesMagn      %s", sp, fmtFixedTrim(0.12+p.RockFrac*0.08, 6))
	addf("%smontesFreq      %s", sp, fmtFixedTrim(280+hashFloat(p.BodyName, 406)*160, 3))
	addf("%smontesSpiky     0.894682", sp)
	addf("%smontesFraction  0.519249", sp)
	addf("%sdunesMagn       0.0468856", sp)
	addf("%sdunesFreq       54.408", sp)
	addf("%sdunesFraction   %s", sp, fmtJSFloat(dunesFrac))
	addf("%shillsMagn       0.130191", sp)
	addf("%shillsFreq       980.783", sp)
	addf("%shillsFraction   0.0357427", sp)
	addf("%shills2Fraction  0.817134", sp)
	addf("%sriversMagn      %s", sp, fmtJSFloat(riversMagn))
	addf("%sriversFreq      2.85878", sp)
	addf("%sriversSin       7.62415", sp)
	addf("%sriversOctaves   %d", sp, riversOct)
	addf("%scanyonsMagn     0.0632909", sp)
	addf("%scanyonsFreq     100", sp)
	addf("%scanyonFraction  0.0454924", sp)
	addf("%scracksMagn      %s", sp, fmtJSFloat(cracksMagn))
	addf("%scracksFreq      0.811998", sp)
	addf("%scracksOctaves   %d", sp, cracksOct)
	addf("%scraterMagn      0.752975", sp)
	addf("%scraterFreq      25.728", sp)
	addf("%scraterDensity   %s", sp, fmtJSFloat(craterDens))
	addf("%scraterOctaves   %d", sp, craterOct)
	addf("%scraterRayedFactor %s", sp, fmtJSFloat(craterRayed))
	addf("%svolcanoMagn     0.712696", sp)
	addf("%svolcanoFreq     0.703719", sp)
	addf("%svolcanoDensity  %s", sp, fmtFixedTrim(volcAct*0.65, 6))
	addf("%svolcanoOctaves  3", sp)
	addf("%svolcanoActivity %s", sp, fmtJSFloat(volcAct))
	addf("%svolcanoFlows    0.479296", sp)
	addf("%svolcanoRadius   0.552217", sp)
	addf("%svolcanoTemp     %s", sp, fmtJSFloat(math.Max(1250, p.SurfaceTempK+600)))
	addf("%slavaCoverTidal  %s", sp, fmtJSFloat(st.lavaTidal))
	addf("%slavaCoverSun    %s", sp, fmtJSFloat(st.lavaSun))
	addf("%slavaCoverYoung  0", sp)
	addf("%sstripeZones     %s", sp, fmtJSFloat(stripeZones))
	addf("%sstripeFluct     %s", sp, fmtJSFloat(stripeFluct))
	addf("%sstripeTwist     %s", sp, fmtJSFloat(stripeTwist))
	addf("%scycloneMagn     %s", sp, fmtJSFloat(cycMagn))
	addf("%scycloneFreq     0.639954", sp)
	addf("%scycloneDensity  %s", sp, fmtJSFloat(cycDens))
	addf("%scycloneOctaves  %d", sp, cycOct)
	addf("%scolorSea       %s", sp, fmtRgba4(st.seaPalette.DeepRGB, 1.0))
	addf("%scolorShelf     %s", sp, fmtRgba4(st.seaPalette.ShallowRGB, 1.0))
	addf("%scolorBeach     %s", sp, fmtRgba4(st.crustPalette.LowlandRGB, 0.0))
	addf("%scolorDesert    %s", sp, fmtRgba4(st.crustPalette.PlateauRGB, 0.0))
	addf("%scolorLowland   %s", sp, fmtRgba4(st.crustPalette.LowlandRGB, 0.0))
	addf("%scolorUpland    %s", sp, fmtRgba4(st.crustPalette.PlateauRGB, 0.0))
	addf("%scolorRock      %s", sp, fmtRgba4(st.crustPalette.MountainRGB, 0.0))
	addf("%scolorSnow      %s", sp, fmtRgba4(st.crustPalette.PeakRGB, 1.308))
	addf("%scolorLowPlants %s", sp, fmtRgba4(st.floraPalette.LowRGB, 0.0))
	addf("%scolorUpPlants  %s", sp, fmtRgba4(st.floraPalette.HighRGB, 0.0))
	addf("%sBumpHeight      %s", sp, fmtJSFloat(st.bumpHeight))
	addf("%sBumpOffset      %s", sp, fmtJSFloat(st.oceanHeight))
	addf(`%sDiffMapAlpha   "%s"`, sp, diffMap)
	addf("%sSpecBrightWater 0.65", sp)
	addf("%sSpecBrightIce   0.85", sp)
	addf("%sSpecularPower   55", sp)
	addf("%sHapke           %s", sp, fmtJSFloat(hapke))
	addf("%sSpotBright      4", sp)
	addf("%sSpotWidth       0.05", sp)
	addf("%sDayAmbient      0.07", sp)
	add(sp + "}")
	add(``)
	return lines
}

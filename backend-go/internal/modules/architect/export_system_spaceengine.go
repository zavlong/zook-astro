package architect

import (
	"fmt"
	"math"
	"strings"
)

func resolveSpaceEngineClass(cleanClass string, massEarth, gasFrac, iceFrac, tSurf float64, hasLiquid bool, pBar *float64) string {
	c := strings.ToLower(cleanClass)
	p := 0.0
	if pBar != nil {
		p = *pBar
	}
	if gasFrac >= 0.015 || massEarth >= 15 {
		if strings.Contains(c, "ice giant") || strings.Contains(c, "neptune") || (iceFrac > gasFrac && massEarth < 65) {
			return "Neptune"
		}
		return "Jupiter"
	}
	if strings.Contains(c, "supercritical") || strings.Contains(c, "water giant") || strings.Contains(c, "steam") ||
		strings.Contains(c, "ocean") || strings.Contains(c, "pelagic") || strings.Contains(c, "aquatic") {
		if hasLiquid || strings.Contains(c, "supercritical") {
			return "Oceania"
		}
		return "Terra"
	}
	if iceFrac >= 0.15 && tSurf < 260 {
		if p > 0.05 {
			return "Titan"
		}
		return "Aquaria"
	}
	if p < 0.005 {
		if tSurf > 450 {
			return "Ferria"
		}
		return "Selena"
	}
	if strings.Contains(c, "arid") || strings.Contains(c, "desert") || strings.Contains(c, "martian") || !hasLiquid {
		return "Desert"
	}
	return "Terra"
}

type spaceEngineBodyParams struct {
	BlockType        string // "Planet" | "Moon"
	BodyName         string
	ParentName       string
	CleanClass       string
	Role             string
	Origin           string
	MigrationHistory string
	AAU              *float64
	ABirthAU         *float64
	AKm              *float64
	ARp              *float64
	PeriodYr         float64
	PeriodDays       float64
	E                float64
	IncDeg           float64
	OmegaNodeDeg     float64
	ArgPeriDeg       float64
	Retrograde       bool
	MassEarth        float64
	MassJup          *float64
	MassLunar        *float64
	RadiusEarth      float64
	RadiusKm         float64
	DensityGcm3      float64
	GravityG         float64
	RockFrac         float64
	IceFrac          float64
	GasFrac          float64
	Albedo           float64
	TEq              float64
	TAtm             float64
	SurfaceTempK     float64
	GreenhouseK      float64
	TidalW           *float64
	TidalFluxWm2     *float64
	MuMin            float64
	PressureBar      *float64
	SudarskyClass    *string
	AtmosphereType   string
	Gases            OrderedGasMap
	Hydrosphere      *RealisticHydrosphere
	Rings            *string
	RingSystem       *RealisticRingSystem
	RocheLimitRp     *float64
	RotationHours    float64
	SpinState        string
	AxialTiltDeg     float64
	MagneticField    *RealisticMagneticField
	VisualHex        string
	StarTeff         float64
}

type spaceEngineDerivedState struct {
	isGasGiant   bool
	isNoSurface  bool
	isMolten     bool
	hasLiquid    bool
	hasBiosphere bool
	coveragePct  float64
	bioStrRaw    string
	bumpHeight   float64
	oceanHeight  float64
	lavaTidal    float64
	lavaSun      float64
	meanAnomaly  float64
	seaPalette   solventSeaPalette
	crustPalette crustCompositionPalette
	floraPalette floraPigmentPalette
}

func computeSpaceEngineDerived(p spaceEngineBodyParams) spaceEngineDerivedState {
	starTeff := p.StarTeff
	if starTeff == 0 {
		starTeff = 5778
	}
	isGasGiant := p.GasFrac >= 0.015 || p.MassEarth >= 15
	isSupercritical := !isGasGiant &&
		((p.Hydrosphere != nil && (strings.Contains(p.Hydrosphere.Solvent, "Supercritical") || strings.Contains(p.Hydrosphere.State, "Supercritical"))) ||
			strings.Contains(p.CleanClass, "Supercritical") ||
			strings.Contains(p.CleanClass, "Water Giant") ||
			strings.Contains(p.CleanClass, "Steam"))
	isNoSurface := isGasGiant || isSupercritical
	isMolten := !isNoSurface && (p.SurfaceTempK >= 800 || strings.Contains(p.CleanClass, "Molten") || strings.Contains(p.CleanClass, "Lava"))
	coveragePct := 0.0
	if p.Hydrosphere != nil && p.Hydrosphere.CoveragePct != nil {
		coveragePct = *p.Hydrosphere.CoveragePct
	}
	hasLiquid := !isNoSurface && coveragePct > 0 && p.Hydrosphere != nil && p.Hydrosphere.Solvent != "None"
	bioStrRaw := ""
	if p.Hydrosphere != nil && p.Hydrosphere.Biosphere != nil {
		bioStrRaw = *p.Hydrosphere.Biosphere
	}
	hasBiosphere := !isNoSurface && bioStrRaw != "" && bioStrRaw != "none"

	solvInput := ""
	if isMolten {
		solvInput = "Silicate Magma"
	} else if p.Hydrosphere != nil {
		solvInput = p.Hydrosphere.Solvent
	}
	seaPalette := getSolventSeaPalette(solvInput)
	tidalW := 0.0
	if p.TidalW != nil {
		tidalW = *p.TidalW
	}
	crustPalette := deriveCrustCompositionPalette(crustPaletteParams{
		RockFrac: p.RockFrac, IceFrac: p.IceFrac, DensityGcm3: p.DensityGcm3, TidalW: tidalW,
		PressureBar: p.PressureBar, Gases: p.Gases, SolventKey: seaPalette.SolventKey,
		CoverageFrac: coveragePct / 100.0, Tbase: p.SurfaceTempK, BodyClassLower: strings.ToLower(p.CleanClass),
		IsIcyWorld: p.IceFrac >= 0.15 && p.SurfaceTempK < 273, IsMoltenWorld: isMolten, HasBiosphere: hasBiosphere,
	})
	floraPalette := getFloraPigmentPalette(hasBiosphere, seaPalette.SolventKey, starTeff, crustPalette)

	bumpHeight := 0.0
	if !isNoSurface {
		bumpHeight = roundTo(math.Max(2.5, (14.5/math.Max(0.25, p.GravityG))*(0.6+p.RockFrac*0.5)), 4)
	}
	oceanHeight := roundTo(bumpHeight*0.45, 5)
	if hasLiquid {
		liqKm := 4.0
		if p.Hydrosphere != nil && p.Hydrosphere.LiqKm != 0 {
			liqKm = p.Hydrosphere.LiqKm
		}
		oceanHeight = roundTo(math.Max(1.5, math.Min(bumpHeight*0.85, liqKm*1.2)), 5)
	}
	lavaSun := 0.0
	if isMolten {
		lavaSun = roundTo(math.Min(1, math.Max(0.1, (p.SurfaceTempK-750)/750.0)), 4)
	}
	lavaTidal := 0.0
	if p.TidalFluxWm2 != nil && *p.TidalFluxWm2 > 1.5 {
		lavaTidal = roundTo(math.Min(1, *p.TidalFluxWm2/25.0), 4)
	}
	return spaceEngineDerivedState{
		isGasGiant: isGasGiant, isNoSurface: isNoSurface, isMolten: isMolten,
		hasLiquid: hasLiquid, hasBiosphere: hasBiosphere, coveragePct: coveragePct,
		bioStrRaw: bioStrRaw, bumpHeight: bumpHeight, oceanHeight: oceanHeight,
		lavaTidal: lavaTidal, lavaSun: lavaSun, meanAnomaly: roundTo(hashFloat(p.BodyName, 202)*360, 3),
		seaPalette: seaPalette, crustPalette: crustPalette, floraPalette: floraPalette,
	}
}

func formatBodyAsSpaceEngineSc(p spaceEngineBodyParams) string {
	st := computeSpaceEngineDerived(p)
	seClass := resolveSpaceEngineClass(p.CleanClass, p.MassEarth, p.GasFrac, p.IceFrac, p.SurfaceTempK, st.hasLiquid, p.PressureBar)

	inertiaMoment := roundTo(0.315+p.RockFrac*0.025+p.IceFrac*0.015, 6)
	if st.isGasGiant {
		inertiaMoment = roundTo(0.245+p.RockFrac*0.08, 6)
	}
	rotInput := p.RotationHours
	if rotInput == 0 {
		rotInput = 24
	}
	rotHrsAbs := math.Max(2, math.Abs(rotInput))
	obMult := 1.0
	if st.isGasGiant {
		obMult = 2.4
	}
	oblateness := roundTo(math.Min(0.12, math.Max(0.00001, (18.5/(rotHrsAbs*rotHrsAbs*math.Max(0.6, p.DensityGcm3)))*obMult)), 8)
	eqAscendNode := roundTo(hashFloat(p.BodyName, 101)*360-180, 4)
	albedoBond := roundTo(math.Max(0.01, math.Min(0.95, p.Albedo)), 6)
	albedoGeom := roundTo(math.Max(0.01, math.Min(0.99, p.Albedo*1.2)), 6)
	rgb01 := hexToRgb01(p.VisualHex)
	rotVal := p.RotationHours
	if p.Retrograde {
		rotVal = -math.Abs(p.RotationHours)
	}

	var lines []string
	add := func(s string) { lines = append(lines, s) }
	addf := func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }

	addf(`%s    "%s"`, p.BlockType, p.BodyName)
	add(`{`)
	add(``)
	addf(`ParentBody     "%s"`, p.ParentName)
	addf(`Class          "%s"`, seClass)
	addf(`Mass            %s`, fmtFixedTrim(p.MassEarth, 6))
	addf(`Radius          %s`, fmtFixedTrim(p.RadiusKm, 2))
	addf(`InertiaMoment   %s`, fmtJSFloat(inertiaMoment))
	addf(`Oblateness      %s`, fmtJSFloat(oblateness))
	add(``)
	addf(`RotationPeriod  %s`, fmtFixedTrim(rotVal, 4))
	addf(`Obliquity       %s`, fmtFixedTrim(p.AxialTiltDeg, 4))
	addf(`EqAscendNode    %s`, fmtJSFloat(eqAscendNode))
	add(``)
	addf(`AlbedoBond      %s`, fmtJSFloat(albedoBond))
	addf(`AlbedoGeom      %s`, fmtJSFloat(albedoGeom))
	add(`Brightness      2`)
	addf(`Color          %s`, fmtRgb3(rgb01[0], rgb01[1], rgb01[2]))
	add(``)

	lines = appendSpaceEngineTelemetryAndLife(lines, p, st)
	lines = appendSpaceEngineSurfaceBlock(lines, p, st)
	lines = appendSpaceEngineEnvAndOrbitBlocks(lines, p, st)
	return strings.Join(lines, "\n")
}

// ExportSystemAsSpaceEngineSc exports a RealisticStarSystemResult to SpaceEngine (.sc) format.
func ExportSystemAsSpaceEngineSc(systemResult RealisticStarSystemResult) string {
	sanitizeRealisticSystem(&systemResult)
	sysName := systemResult.Step1.Name
	if sysName == "" {
		sysName = systemResult.Step1.ID
	}
	if sysName == "" {
		sysName = fmt.Sprintf("Stargen-%d", systemResult.Roll)
	}
	stars := systemResult.Hierarchy.Stars
	primaryTeff := 5778.0
	if len(stars) > 0 && stars[0].Teff > 0 {
		primaryTeff = stars[0].Teff
	}

	var out []string
	out = append(out,
		"// ============================================================================",
		"// SpaceEngine (.sc) System Catalog Export — Generated by Zook Astro",
		fmt.Sprintf(`// System: "%s" (Roll #%d)`, sysName, systemResult.Roll),
		fmt.Sprintf("// Architecture: %s", systemResult.Hierarchy.ArchName),
		fmt.Sprintf("// Progenitor System Mass: %s M_sun | Age: %s Gyr | [Fe/H]: %s",
			fmtJSFloat(systemResult.Step1.SysMass), fmtJSFloat(systemResult.Step1.Age), fmtJSFloat(systemResult.Step1.FeH)),
	)
	if systemResult.SeedUsed != nil {
		out = append(out, fmt.Sprintf("// Deterministic Seed: %d", *systemResult.SeedUsed))
	}
	out = append(out, "// ============================================================================", "")

	for sIdx, st := range stars {
		starName := sysName
		if len(stars) > 1 {
			starName = sysName + " " + st.Label
		}
		parentBody := sysName
		if sIdx == 0 {
			if len(stars) > 1 {
				parentBody = sysName + " Barycenter"
			} else {
				parentBody = "Milky Way"
			}
		}
		radiusKm := roundTo(st.Radius*695700, 1)
		clsTok := strings.Split(st.SpectralType, " ")[0]
		lines := []string{
			fmt.Sprintf(`Star    "%s"`, starName), "{",
			fmt.Sprintf(`ParentBody     "%s"`, parentBody),
			fmt.Sprintf(`Class          "%s"`, clsTok),
			fmt.Sprintf("MassSol         %s", fmtFixedTrim(st.Mass, 4)),
			fmt.Sprintf("RadSol          %s", fmtFixedTrim(st.Radius, 4)),
			fmt.Sprintf("Lum             %s", fmtFixedTrim(st.LumNum, 6)),
			fmt.Sprintf("Teff            %d", int(math.Round(st.Teff))),
			fmt.Sprintf("Age             %s", fmtFixedTrim(systemResult.Step1.Age, 3)),
			fmt.Sprintf("FeH             %s", fmtFixedTrim(systemResult.Step1.FeH, 3)),
			"// --- Stargen Stellar Telemetry (Unused by SpaceEngine) ---",
			fmt.Sprintf(`// Category     "%s"`, st.Category),
			fmt.Sprintf("// RadiusKm     %s", fmtJSFloat(radiusKm)),
			fmt.Sprintf("// SurfaceLogG  %s", fmtJSFloat(st.LogG)),
			fmt.Sprintf("// MainSeqTau   %s", fmtJSFloat(st.Tau)),
			fmt.Sprintf(`// ColorHex     "%s"`, st.ColorHex),
		}
		if sIdx > 0 && sIdx-1 < len(systemResult.Hierarchy.Splits) {
			sp := systemResult.Hierarchy.Splits[sIdx-1]
			lines = append(lines, "Orbit", "{",
				fmt.Sprintf("SemiMajorAxis   %s", fmtJSFloat(sp.AAU)),
				fmt.Sprintf("Eccentricity    %s", fmtJSFloat(sp.E)),
				fmt.Sprintf(`// Pair         "%s"`, sp.Pair),
				fmt.Sprintf(`// Regime       "%s"`, sp.Regime),
				fmt.Sprintf("// sMaxA_AU     %s", fmtJSFloat(sp.SMaxA)),
				fmt.Sprintf("// sMaxB_AU     %s", fmtJSFloat(sp.SMaxB)),
				fmt.Sprintf("// pMin_AU      %s", fmtJSFloat(sp.PMin)), "}")
		}
		lines = append(lines, "}", "")
		out = append(out, strings.Join(lines, "\n"))
	}

	for zIdx, zone := range systemResult.Zones {
		hostStarName := sysName
		if len(stars) > 1 {
			if strings.Contains(zone.Title, "Star B") && len(stars) > 1 {
				hostStarName = sysName + " " + stars[1].Label
			} else if strings.Contains(zone.Title, "Star C") && len(stars) > 2 {
				hostStarName = sysName + " " + stars[2].Label
			} else {
				lbl := "A"
				if stars[0].Label != "" {
					lbl = stars[0].Label
				}
				hostStarName = sysName + " " + lbl
			}
		}
		out = append(out,
			"// ----------------------------------------------------------------------------",
			fmt.Sprintf("// Zone %d: %s", zIdx+1, zone.Title),
			fmt.Sprintf("// Archetype: Type %s | Disk Mass: %s M_earth | Snow Line: %s AU", zone.Archetype, fmtJSFloat(zone.DiskMassEarth), fmtJSFloat(zone.ASnow)),
			fmt.Sprintf("// Zone Stability Bounds: %s AU – %s AU | Probabilities: A=%s B=%s C=%s D=%s",
				fmtJSFloat(zone.AIn), fmtJSFloat(zone.AOut), fmtJSFloat(zone.Probs.A), fmtJSFloat(zone.Probs.B), fmtJSFloat(zone.Probs.C), fmtJSFloat(zone.Probs.D)),
			"// ----------------------------------------------------------------------------", "",
		)
		planetCounter := 0
		for bIdx, body := range zone.Bodies {
			if body.Kind == "belt" {
				out = append(out,
					fmt.Sprintf(`AsteroidBelt    "%s Belt %d"`, hostStarName, bIdx+1), "{",
					fmt.Sprintf(`ParentBody      "%s"`, hostStarName),
					fmt.Sprintf("SemiMajorAxis   %s", fmtJSFloat(body.A)),
					fmt.Sprintf("Width           %s", fmtJSFloat(body.BeltWidth)),
					fmt.Sprintf("Inclination     %s", fmtJSFloat(body.IncDeg)),
					fmt.Sprintf("AscendingNode   %s", fmtJSFloat(body.OmegaNodeDeg)),
					fmt.Sprintf(`// Role             "%s"`, body.Role),
					fmt.Sprintf("// BirthSMA_AU      %s", fmtJSFloat(body.ABirth)),
					fmt.Sprintf("// RetainedMassM_E  %s", fmtJSFloat(body.MassEarth)),
					fmt.Sprintf("// RawSlotMassM_E   %s", fmtJSFloat(body.RawSlotMassE)), "}", "",
				)
				continue
			}
			letter := string(rune(98 + planetCounter))
			planetCounter++
			planetName := hostStarName + " " + letter
			effT := body.SurfaceTempK
			if effT == 0 {
				effT = body.TAtm
			}
			if effT == 0 {
				effT = body.TEq
			}
			cleanPClass := resolvePlanetClass(body.PlanetClass, effT, body.Hydrosphere, body.MassEarth, body.IceFrac, body.GasFrac >= 0.015 || body.MassEarth >= 15, body.PressureBar, body.Gases)
			out = append(out, formatBodyAsSpaceEngineSc(spaceEngineBodyParams{
				BlockType: "Planet", BodyName: planetName, ParentName: hostStarName, CleanClass: cleanPClass,
				Role: body.Role, MigrationHistory: body.MigrationHistory, AAU: ptrFloat(body.A), ABirthAU: ptrFloat(body.ABirth),
				PeriodYr: roundTo(body.OrbitalPeriodDays/365.25, 6), PeriodDays: body.OrbitalPeriodDays,
				E: body.E, IncDeg: body.IncDeg, OmegaNodeDeg: body.OmegaNodeDeg, ArgPeriDeg: body.ArgPeriDeg,
				MassEarth: body.MassEarth, MassJup: ptrFloat(body.MassJup), RadiusEarth: body.RadiusEarth, RadiusKm: roundTo(body.RadiusEarth*6371.0, 2),
				DensityGcm3: body.DensityGcm3, GravityG: body.GravityG, RockFrac: body.RockFrac, IceFrac: body.IceFrac, GasFrac: body.GasFrac, Albedo: body.Albedo,
				TEq: body.TEq, TAtm: body.TAtm, SurfaceTempK: body.SurfaceTempK, GreenhouseK: body.GreenhouseK, MuMin: body.MuMin,
				PressureBar: body.PressureBar, SudarskyClass: body.SudarskyClass, AtmosphereType: body.AtmosphereType, Gases: body.Gases, Hydrosphere: body.Hydrosphere,
				Rings: body.Rings, RingSystem: body.RingSystem, RocheLimitRp: body.RocheLimitRp, RotationHours: body.RotationHours, SpinState: body.SpinState,
				AxialTiltDeg: body.AxialTiltDeg, MagneticField: body.MagneticField, VisualHex: getPlanetVisualColor(body), StarTeff: primaryTeff,
			}), "")

			for mIdx, m := range body.Moons {
				moonName := fmt.Sprintf("%s.%d (%s)", planetName, mIdx+1, m.Name)
				mEffT := m.SurfaceTempK
				if mEffT == 0 {
					mEffT = m.TAtm
				}
				if mEffT == 0 {
					mEffT = m.TEq
				}
				cleanMClass := resolveMoonClass(m.MoonClass, mEffT, m.Hydrosphere, m.IceFrac, m.MassEarth, m.PressureBar, m.Gases)
				out = append(out, formatBodyAsSpaceEngineSc(spaceEngineBodyParams{
					BlockType: "Moon", BodyName: moonName, ParentName: planetName, CleanClass: cleanMClass, Origin: m.Origin,
					AKm: ptrFloat(m.AKm), ARp: ptrFloat(m.ARp), PeriodYr: roundTo(m.PeriodDays/365.25, 7), PeriodDays: m.PeriodDays,
					E: m.E, IncDeg: m.IncDeg, OmegaNodeDeg: roundTo(hashFloat(moonName, 501)*360-180, 3), ArgPeriDeg: roundTo(hashFloat(moonName, 502)*360, 3),
					Retrograde: m.Retrograde, MassEarth: m.MassEarth, MassLunar: ptrFloat(m.MassLunar), RadiusEarth: m.RadiusEarth, RadiusKm: m.RadiusKm,
					DensityGcm3: m.DensityGcm3, GravityG: m.GravityG, RockFrac: m.RockFrac, IceFrac: m.IceFrac, GasFrac: m.GasFrac, Albedo: m.Albedo,
					TEq: m.TEq, TAtm: m.TAtm, SurfaceTempK: m.SurfaceTempK, GreenhouseK: m.GreenhouseK, TidalW: ptrFloat(m.TidalW), TidalFluxWm2: ptrFloat(m.TidalFluxWm2),
					MuMin: m.MuMin, PressureBar: m.PressureBar, AtmosphereType: m.AtmosphereType, Gases: m.Gases, Hydrosphere: m.Hydrosphere,
					RotationHours: m.RotationHours, SpinState: m.SpinState, AxialTiltDeg: m.AxialTiltDeg, MagneticField: m.MagneticField,
					VisualHex: getMoonVisualColor(m), StarTeff: primaryTeff,
				}), "")
			}
		}
	}
	return strings.Join(out, "\n")
}

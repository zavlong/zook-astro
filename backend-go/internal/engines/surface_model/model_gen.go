package surface_model

import (
	"fmt"
	"math"
	"strings"
)

// GeneratePlanetarySurfaceModel builds the canonical 360x180 planetary surface model
// matching surfaceGenMath.ts generatePlanetarySurfaceModel 1:1.
func GeneratePlanetarySurfaceModel(
	planet PlanetInput,
	moon *MoonInput,
	zone *ZoneInput,
	stars []StarNodeInput,
	iconFastMode bool,
) *PlanetarySurfaceModel {
	isMoon := moon != nil
	ab := extractActiveBody(planet, moon)
	resolved := ResolveHostStarForBody(&planet, zone, stars)

	starTeff := resolved.StarTeff
	starRadius := resolved.StarRadius
	starColorHex := resolved.StarColorHex
	if resolved.Star != nil {
		if resolved.Star.Teff != 0 {
			starTeff = resolved.Star.Teff
		}
		if resolved.Star.Radius != 0 {
			starRadius = resolved.Star.Radius
		}
		if resolved.Star.ColorHex != "" {
			starColorHex = resolved.Star.ColorHex
		}
	}
	if starTeff == 0 {
		starTeff = 5778
	}
	if starRadius == 0 {
		starRadius = 1.0
	}
	if starColorHex == "" {
		starColorHex = "#fff4e6"
	}

	bodyClass := planet.PlanetClass
	if isMoon {
		bodyClass = moon.MoonClass
	}
	bodyClassLower := strings.ToLower(bodyClass)

	isClassGiant := strings.Contains(bodyClassLower, "gas giant") ||
		strings.Contains(bodyClassLower, "ice giant") ||
		strings.Contains(bodyClassLower, "neptune") ||
		strings.Contains(bodyClassLower, "jupiter") ||
		strings.Contains(bodyClassLower, "gas dwarf") ||
		strings.Contains(bodyClassLower, "sub-neptune")
	isGasGiant := !isMoon && (isClassGiant || planet.GasFrac >= 0.015 || planet.MassEarth >= 15)
	isIceGiant := isGasGiant &&
		(strings.Contains(bodyClassLower, "ice giant") ||
			strings.Contains(bodyClassLower, "neptune") ||
			strings.Contains(bodyClassLower, "gas dwarf") ||
			strings.Contains(bodyClassLower, "sub-neptune") ||
			(ab.iceFrac > planet.GasFrac && planet.MassEarth < 65))

	hydro := ab.hydrosphere
	solventRaw := "None"
	if hydro != nil && hydro.Solvent != "" {
		solventRaw = hydro.Solvent
	}
	solventLower := strings.ToLower(solventRaw)

	isSupercritical := !isGasGiant &&
		(strings.Contains(solventLower, "supercritical") ||
			strings.Contains(bodyClassLower, "supercritical") ||
			strings.Contains(bodyClassLower, "steam world") ||
			strings.Contains(bodyClassLower, "water giant") ||
			(ab.pressureBar == nil && !isMoon))
	isNoSurface := isGasGiant || isSupercritical

	Tbase := ab.surfaceTempK
	if Tbase == 0 {
		Tbase = ab.tEq
	}
	if Tbase == 0 {
		Tbase = 288
	}

	isMoltenWorld := !isNoSurface &&
		(Tbase >= 800 ||
			strings.Contains(bodyClassLower, "molten") ||
			strings.Contains(bodyClassLower, "lava") ||
			strings.Contains(solventLower, "magma") ||
			strings.Contains(solventLower, "lava") ||
			strings.Contains(solventLower, "silicate"))

	tempPropMagmaPct := 0.0
	if Tbase >= 800 {
		tempPropMagmaPct = clampF(float64(jsRound(1.0+((Tbase-800.0)/700.0)*99.0)), 1, 100)
	}
	hydroCov := 0.0
	if hydro != nil {
		hydroCov = hydro.CoveragePct
	}
	effectiveCoveragePct := hydroCov
	if isMoltenWorld && (hydroCov == 0 || strings.Contains(solventLower, "magma")) {
		if tempPropMagmaPct != 0 {
			effectiveCoveragePct = tempPropMagmaPct
		}
	}

	hasLiquid := !isNoSurface &&
		((hydro != nil && effectiveCoveragePct > 0 && hydro.Solvent != "None") ||
			(isMoltenWorld && effectiveCoveragePct > 0))
	coverageFrac := 0.0
	if hasLiquid {
		coverageFrac = effectiveCoveragePct / 100.0
	}

	hasSubsurfaceOcean := !isNoSurface && !isMoltenWorld && !hasLiquid && Tbase < 273.15 &&
		hydro != nil &&
		((hydro.IceKm > 0 && hydro.LiqKm > 0) || strings.Contains(strings.ToLower(hydro.State), "subsurface"))

	isWarmGlobalOcean := Tbase >= 273.15 && hasLiquid && coverageFrac >= 0.85 &&
		!strings.Contains(bodyClassLower, "icy") && !strings.Contains(bodyClassLower, "frozen")

	hydroState := ""
	hydroIceKm := 0.0
	if hydro != nil {
		hydroState = hydro.State
		hydroIceKm = hydro.IceKm
	}
	isContinentalAmmoniaWorld := !isNoSurface && !isMoltenWorld &&
		(strings.Contains(solventLower, "nh3") || strings.Contains(solventLower, "ammonia") || strings.Contains(bodyClassLower, "ammonia")) &&
		(ab.iceFrac < 0.04 || strings.Contains(hydroState, "Cryo-Continent"))

	isIcyWorld := !isNoSurface && !isMoltenWorld && !isWarmGlobalOcean && !isContinentalAmmoniaWorld &&
		!strings.Contains(bodyClassLower, "venusian") &&
		((Tbase < 273.15 &&
			(ab.iceFrac >= 0.15 || hasSubsurfaceOcean || hydroIceKm > 0.5 ||
				strings.Contains(bodyClassLower, "ice") || strings.Contains(bodyClassLower, "icy") ||
				strings.Contains(bodyClassLower, "frozen") ||
				(strings.Contains(bodyClassLower, "cryo") && !isContinentalAmmoniaWorld) ||
				strings.Contains(bodyClassLower, "glacial") ||
				(Tbase < 225 && ab.rockFrac < 0.85))) ||
			strings.Contains(bodyClassLower, "icy") || strings.Contains(bodyClassLower, "frozen") ||
			(ab.iceFrac >= 0.15 && Tbase < 290 && !hasLiquid))

	starDistAU := math.Max(0.02, planet.A)
	starRadiusAU := starRadius * 0.00465047
	starAngularDiameterDeg := toFixed(2.0*math.Atan(starRadiusAU/(2.0*starDistAU))*(180.0/math.Pi), 2)

	var bodyKey string
	if isMoon {
		mName := moon.ID
		if mName == "" {
			mName = moon.Name
		}
		if mName == "" {
			mName = "moon"
		}
		bodyKey = fmt.Sprintf("%s_%s_%s", mName, jsFloatStr(moon.RadiusKm), jsFloatStr(moon.SurfaceTempK))
	} else {
		bodyKey = fmt.Sprintf("%s_%s_%s_%s_%s",
			planet.PlanetClass,
			jsFloatStr(planet.A),
			jsFloatStr(planet.RadiusEarth),
			jsFloatStr(planet.MassEarth),
			jsFloatStr(planet.SurfaceTempK),
		)
	}
	var seed uint32 = 1337
	for i := 0; i < len(bodyKey); i++ {
		seed = seed*31 + uint32(bodyKey[i])
	}
	prng := createPrng(seed)
	colorPrng := createPrng(seed ^ 0x6c8e9cf5)

	isHotDryWorldWithDaysideMelt := !isNoSurface && !hasLiquid && !isIcyWorld && Tbase >= 520
	seaSolventArg := ""
	if isMoltenWorld || isHotDryWorldWithDaysideMelt {
		seaSolventArg = "Silicate Magma"
	} else if hydro != nil {
		seaSolventArg = hydro.Solvent
	}
	seaPalette := perturbSeaPalette(GetSolventSeaPalette(seaSolventArg), colorPrng)

	hasBiosphere := !isNoSurface && hydro != nil && hydro.Biosphere != ""
	bioDesc := ""
	if hydro != nil {
		bioDesc = strings.ToLower(hydro.Biosphere)
	}
	zoneAge := 4.5
	if zone != nil && zone.Age != nil {
		zoneAge = *zone.Age
	}
	isMulticellularLife := hasBiosphere &&
		(strings.Contains(bioDesc, "multicellular") ||
			(!strings.Contains(bioDesc, "unicellular") && !strings.Contains(bioDesc, "microbial") && zoneAge >= 3.0))
	isUnicellularOnly := hasBiosphere && !isMulticellularLife

	rawComp := DeriveCrustCompositionPalette(CrustPaletteParams{
		RockFrac: ab.rockFrac, IceFrac: ab.iceFrac, DensityGcm3: ab.densityGcm3, Albedo: ab.albedo,
		TidalW: ab.tidalW, PressureBar: ab.pressureBar, Gases: ab.gases,
		SolventKey: seaPalette.SolventKey, CoverageFrac: coverageFrac, Tbase: Tbase,
		BodyClassLower: bodyClassLower, IsIcyWorld: isIcyWorld, IsMoltenWorld: isMoltenWorld, HasBiosphere: hasBiosphere,
	})
	compositionPalette := perturbCrustPalette(rawComp, colorPrng)
	floraPalette := perturbFloraPalette(GetFloraPigmentPalette(hasBiosphere, seaPalette.SolventKey, starTeff, &compositionPalette), colorPrng)

	isDeepWaterOrIceShell := !isNoSurface && !isMoltenWorld && !isContinentalAmmoniaWorld &&
		(seaPalette.SolventKey == "H2O" || seaPalette.SolventKey == "H2O + CO2" || seaPalette.SolventKey == "NH3-H2O") &&
		((hasLiquid && (coverageFrac >= 0.85 || ab.iceFrac >= 0.015)) || ab.iceFrac >= 0.08 || isIcyWorld)

	platesCount := 0
	if !isNoSurface && !isDeepWaterOrIceShell && !isIcyWorld && ab.iceFrac < 0.08 && ab.rockFrac > 0.4 && ab.gravityG > 0.38 {
		platesCount = 7 + int(math.Floor(prng()*6.0))
	}

	isExtremeVolcanic := isMoltenWorld || ab.tidalW >= 0.4 ||
		strings.Contains(bodyClassLower, "volcanic") || strings.Contains(bodyClassLower, "io") ||
		strings.Contains(bodyClassLower, "venusian") || strings.Contains(bodyClassLower, "sulfur")

	hasActiveGeology := !isNoSurface && !isDeepWaterOrIceShell && !isIcyWorld && ab.iceFrac < 0.08 &&
		(isExtremeVolcanic || platesCount > 0 || ab.tidalW >= 0.1 || (ab.massEarth >= 0.35 && ab.rockFrac >= 0.45))

	gClamped := math.Max(0.05, ab.gravityG)
	elevRand := 0.86 + prng()*0.28
	var maxElevKm, minElevKm float64
	if !isNoSurface {
		switch {
		case isDeepWaterOrIceShell:
			maxElevKm = toFixed(math.Min(2.8, (1.55/math.Sqrt(gClamped))*elevRand), 2)
			minElevKm = -toFixed(math.Min(9.5, math.Max(2.6, (4.2/math.Sqrt(gClamped))*elevRand)), 2)
		case isIcyWorld:
			maxElevKm = toFixed(math.Min(6.5, (3.2/math.Sqrt(gClamped))*elevRand), 1)
			mult := 0.65
			if hasLiquid {
				mult = 0.82
			}
			minElevKm = toFixed(-maxElevKm*mult, 1)
		default:
			maxElevKm = toFixed(math.Min(19.5, (8.4/math.Sqrt(gClamped))*elevRand), 1)
			mult := 0.65
			if hasLiquid {
				mult = 0.82
			}
			minElevKm = toFixed(-maxElevKm*mult, 1)
		}
	}
	thermalRefElevKm := 0.0
	if !isNoSurface {
		thermalRefElevKm = math.Min(9.5, maxElevKm*0.85)
	}

	bodyRadiusKm := planet.RadiusEarth * 6371.0
	if bodyRadiusKm == 0 {
		bodyRadiusKm = 6371.0
	}
	if isMoon {
		bodyRadiusKm = moon.RadiusKm
		if bodyRadiusKm == 0 {
			bodyRadiusKm = 1500.0
		}
	}
	bodyGravityG := ab.gravityG
	if bodyGravityG == 0 {
		bodyGravityG = 0.2
	}
	bodyGravityG = math.Max(0.01, bodyGravityG)
	radiusScale := math.Pow(2800.0/clampF(bodyRadiusKm, 300, 10000), 0.56)
	gravScale := math.Pow(0.35/clampF(bodyGravityG, 0.015, 2.2), 0.28)
	craterProminence := clampF(radiusScale*0.65+gravScale*0.35, 0.38, 2.35)

	craterPBar := ab.pressureBar
	if hasSubsurfaceOcean || isMoltenWorld || (isDeepWaterOrIceShell && hasLiquid) {
		p := 0.0
		if ab.pressureBar != nil {
			p = *ab.pressureBar
		}
		v := math.Max(0.42, p)
		craterPBar = &v
	}
	craters := generateSphericalCraters(seed, craterPBar, isNoSurface, craterProminence)
	surfaceCracks := generateSphericalSurfaceCracks(
		seed,
		isIcyWorld || isMoltenWorld || isDeepWaterOrIceShell,
		hasSubsurfaceOcean || isMoltenWorld || isDeepWaterOrIceShell,
	)
	volcanoes := generateSphericalVolcanoes(seed, hasActiveGeology, isExtremeVolcanic)

	var sudarskyClass *string
	if !isMoon {
		sudarskyClass = planet.SudarskyClass
	}
	rawAtmoPalette, cloudOpacity := DeriveAtmosphereAndCloudPalette(
		ab.pressureBar, ab.gases, isGasGiant, isIceGiant, isSupercritical, isMoltenWorld, sudarskyClass, Tbase,
		starTeff, ab.gravityG, hasLiquid,
	)
	atmospherePalette := perturbAtmospherePalette(rawAtmoPalette, isNoSurface, colorPrng)
	ggBandFreqScale, ggBandPhase, ggStorms := generateGasGiantStorms(colorPrng, isNoSurface)
	plateCenters := generateTectonicPlates(prng, platesCount, hasLiquid, coverageFrac)

	spinLower := strings.ToLower(planet.SpinState)
	isTidallyLocked := !isMoon && (strings.Contains(spinLower, "locked") || strings.Contains(planet.SpinState, "1:1"))
	obliquityProfile := ComputeObliquityClimateProfile(ab.axialTiltDeg, isTidallyLocked)

	pBarAtmo := 0.0
	if ab.pressureBar != nil {
		pBarAtmo = *ab.pressureBar
	}
	tEq := ab.tEq
	if tEq <= 0 {
		tEq = Tbase
	}
	if Tbase >= tEq {
		tEq = clampF(tEq, 15.0, Tbase)
	} else {
		tEq = clampF(tEq, 15.0, 4200.0)
	}
	deltaTGH := Tbase - tEq
	tauIR := 0.0
	if Tbase > tEq && tEq > 10.0 {
		tauIR = math.Max(0.01, (4.0/3.0)*(math.Pow(Tbase/tEq, 4.0)-1.0))
	}
	lightGasFrac := 0.0
	if len(ab.gases) > 0 {
		tot, h2, he := 0.0, 0.0, 0.0
		for k, raw := range ab.gases {
			if raw > 0 {
				tot += raw
				uk := strings.ToUpper(k)
				if uk == "H2" {
					h2 += raw
				} else if uk == "HE" {
					he += raw
				}
			}
		}
		if tot > 0 {
			scale := 1.0
			if tot > 1.5 {
				scale = 1.0 / tot
			}
			lightGasFrac = clampF((h2+0.5*he)*scale, 0.0, 1.0)
		}
	}
	oceanCovForDamp := 0.0
	if hasLiquid {
		oceanCovForDamp = clampF(coverageFrac, 0.0, 1.0)
	}
	pEff := math.Max(0.0, pBarAtmo) * (1.0 + 3.2*lightGasFrac)
	horizDamping := 1.0 / (1.0 + 0.45*pEff + 0.025*pEff*pEff + 0.65*math.Log1p(tauIR) + 0.45*oceanCovForDamp)
	rotHours := math.Abs(ab.rotationHours)
	if rotHours == 0 {
		rotHours = 24
	}
	pass1Step := 1
	if iconFastMode {
		pass1Step = 4
	}

	b := &modelBuildCtx{
		seed: seed, isMoon: isMoon, isGasGiant: isGasGiant, isIceGiant: isIceGiant,
		isSupercritical: isSupercritical, isNoSurface: isNoSurface, isIcyWorld: isIcyWorld,
		isMoltenWorld: isMoltenWorld, isDeepWaterOrIceShell: isDeepWaterOrIceShell,
		isTidallyLocked: isTidallyLocked, hasLiquid: hasLiquid, hasBiosphere: hasBiosphere,
		hasActiveGeology: hasActiveGeology, iconFastMode: iconFastMode, pass1Step: pass1Step,
		Tbase: Tbase, tEq: tEq, deltaTGH: deltaTGH, tauIR: tauIR, lightGasFrac: lightGasFrac, horizDamping: horizDamping, coverageFrac: coverageFrac, gravityG: ab.gravityG, iceFrac: ab.iceFrac,
		pBarAtmo: pBarAtmo, rotHours: rotHours, bodyClassLower: bodyClassLower,
		craterProminence: craterProminence, cloudOpacity: cloudOpacity, platesCount: platesCount,
		thermalRefElevKm: thermalRefElevKm, ggBandFreqScale: ggBandFreqScale, ggBandPhase: ggBandPhase,
		gases: ab.gases, seaPalette: seaPalette, floraPalette: floraPalette,
		compositionPalette: compositionPalette, obliquityProfile: obliquityProfile,
		ggStorms: ggStorms, plateCenters: plateCenters, craters: craters,
		surfaceCracks: surfaceCracks, volcanoes: volcanoes,
		hypsometry: make([]float32, gridSize), rawBaseElevGrid: make([]float32, gridSize),
		craterDeltaGrid: make([]float32, gridSize), crackDeltaGrid: make([]float32, gridSize),
		volcDeltaGrid: make([]float32, gridSize), temperatureGrid: make([]float32, gridSize),
		moistureGrid: make([]float32, gridSize), biomeGrid: make([]uint8, gridSize),
		blendedLandRgb: make([]uint8, gridSize*3), craterGrid: make([]float32, gridSize),
		fractureGrid: make([]float32, gridSize), volcanoGrid: make([]float32, gridSize),
		cloudGrid: make([]float32, gridSize), tectonicPlateGrid: make([]uint8, gridSize),
		rawBaseMin: math.Inf(1), rawBaseMax: math.Inf(-1),
	}

	b.runPass1()
	b.normalizeHypsometryAndSeaLevel()
	weatherRegime := b.runPass2()
	b.runPostSmoothAndLandRgb()

	effectiveHasLiquid := hasLiquid || b.meltwaterPatchCount > 0
	skyZenith, skyHorizon, _ := DeriveAtmosphericSkyColors(
		ab.pressureBar, ab.gases, isGasGiant, isSupercritical, isMoltenWorld, starTeff,
		ab.gravityG, Tbase, effectiveHasLiquid, isIceGiant, sudarskyClass,
	)
	moonsInSky := buildMoonsInSky(planet, moon)

	ringSys := planet.RingSystem
	hasRings := !isMoon && ringSys != nil
	ringInner, ringOuter, ringColor, ringTau := 1.25, 2.1, "#ca8a04", 0.45
	if ringSys != nil {
		if ringSys.InnerRadiusRp != 0 {
			ringInner = ringSys.InnerRadiusRp
		}
		if ringSys.OuterRadiusRp != 0 {
			ringOuter = ringSys.OuterRadiusRp
		}
		if strings.Contains(ringSys.CompositionLabel, "Ice") {
			ringColor = "#dbeafe"
		}
		if ringSys.OpticalDepth != 0 {
			ringTau = ringSys.OpticalDepth
		}
	}

	solventOut := "None"
	if isMoltenWorld && effectiveHasLiquid {
		solventOut = "Silicate Magma"
	} else if b.meltwaterPatchCount > 0 && (hydro == nil || hydro.Solvent == "" || hydro.Solvent == "None") {
		solventOut = "H2O"
	} else if hydro != nil && hydro.Solvent != "" {
		solventOut = hydro.Solvent
	}

	zoneAIn := 1.0
	if zone != nil && zone.AIn != 0 {
		zoneAIn = zone.AIn
	}
	planetA := planet.A
	if planetA == 0 {
		planetA = 1.0
	}
	ambientIllum := math.Min(1.0, math.Max(0.1, zoneAIn/planetA))

	return &PlanetarySurfaceModel{
		SurfaceTelemetrySummary: SurfaceTelemetrySummary{
			Seed: seed, IsGasGiant: isGasGiant, IsIceGiant: isIceGiant,
			IsSupercritical: isSupercritical, IsNoSurface: isNoSurface,
			IsIcyWorld: isIcyWorld, IsMoltenWorld: isMoltenWorld,
			HasActiveGeology: hasActiveGeology, HasBiosphere: hasBiosphere,
			IsMulticellularLife: isMulticellularLife, IsUnicellularOnly: isUnicellularOnly,
			HasWaterLife: floraPalette.HasWaterLife, FloraPalette: floraPalette,
			CompositionPalette: compositionPalette, HasLiquid: effectiveHasLiquid,
			SeaLevelNormalized: b.seaLevelNormalized, MinElevationKm: minElevKm,
			MaxElevationKm: maxElevKm, CraterProminence: craterProminence,
			VolcanoCount: len(volcanoes), CloudOpacity: cloudOpacity,
			WeatherRegime: weatherRegime, AxialTiltDeg: ab.axialTiltDeg,
			EffectiveObliquityDeg: obliquityProfile.EffectiveObliquityDeg,
			ClimateRegime: obliquityProfile.ClimateRegime,
			IsInvertedInsolation: obliquityProfile.IsInvertedInsolation,
			AtmospherePalette: atmospherePalette, PlatesCount: platesCount,
			Solvent: solventOut, SolventColorHex: seaPalette.HorizonTopHex,
			SeaPalette: seaPalette, SkyColorHex: skyZenith, SkyHorizonHex: skyHorizon,
			StarAngularDiameterDeg: starAngularDiameterDeg, StarColorHex: starColorHex,
			StarTeff: starTeff, AmbientIllumination: ambientIllum,
			HasRings: hasRings, RingInnerRp: ringInner, RingOuterRp: ringOuter,
			RingColorHex: ringColor, RingTau: ringTau, MoonsInSky: moonsInSky,
		},
		Hypsometry: b.hypsometry, TemperatureGrid: b.temperatureGrid,
		MoistureGrid: b.moistureGrid, BiomeGrid: b.biomeGrid,
		BlendedLandRgb: b.blendedLandRgb, CraterGrid: b.craterGrid,
		FractureGrid: b.fractureGrid, VolcanoGrid: b.volcanoGrid,
		CloudGrid: b.cloudGrid, TectonicPlateGrid: b.tectonicPlateGrid,
	}
}

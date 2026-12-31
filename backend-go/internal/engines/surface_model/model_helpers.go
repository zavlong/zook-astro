package surface_model

import (
	"math"
	"sort"
	"strings"
)

const (
	gridWidth  = 360
	gridHeight = 180
	gridSize   = gridWidth * gridHeight
)

type modelBuildCtx struct {
	seed                  uint32
	isMoon                bool
	isGasGiant            bool
	isIceGiant            bool
	isSupercritical       bool
	isNoSurface           bool
	isIcyWorld            bool
	isMoltenWorld         bool
	isDeepWaterOrIceShell bool
	isWaterIceDominated   bool
	isTidallyLocked       bool
	hasLiquid             bool
	hasBiosphere          bool
	hasActiveGeology      bool
	iconFastMode          bool
	pass1Step             int

	Tbase              float64
	tEq                float64
	deltaTGH           float64
	tauIR              float64
	lightGasFrac       float64
	horizDamping       float64
	coverageFrac       float64
	gravityG           float64
	iceFrac            float64
	pBarAtmo           float64
	rotHours           float64
	bodyClassLower     string
	craterProminence   float64
	cloudOpacity       float64
	platesCount        int
	seaLevelNormalized float64
	thermalRefElevKm   float64
	ggBandFreqScale    float64
	ggBandPhase        float64

	gases              map[string]float64
	seaPalette         SolventSeaPalette
	floraPalette       FloraPigmentPalette
	compositionPalette CrustCompositionPalette
	obliquityProfile   ObliquityClimateProfile

	ggStorms      []ggStorm
	plateCenters  []plateCenter
	craters       []sphericalCrater
	surfaceCracks []sphericalIceCrack
	volcanoes     []sphericalVolcano

	hypsometry        []float32
	rawBaseElevGrid   []float32
	craterDeltaGrid   []float32
	crackDeltaGrid    []float32
	volcDeltaGrid     []float32
	temperatureGrid   []float32
	moistureGrid      []float32
	biomeGrid         []uint8
	blendedLandRgb    []uint8
	craterGrid        []float32
	fractureGrid      []float32
	volcanoGrid       []float32
	cloudGrid         []float32
	tectonicPlateGrid []uint8
	allElevations     []float64

	rawBaseMin          float64
	rawBaseMax          float64
	meltwaterPatchCount int
}

type activeBodyProps struct {
	massEarth     float64
	densityGcm3   float64
	gravityG      float64
	rockFrac      float64
	iceFrac       float64
	tEq           float64
	surfaceTempK  float64
	albedo        float64
	pressureBar   *float64
	gases         map[string]float64
	hydrosphere   *HydrosphereInput
	rotationHours float64
	axialTiltDeg  float64
	tidalW        float64
}

func extractActiveBody(planet PlanetInput, moon *MoonInput) activeBodyProps {
	if moon != nil {
		tilt := 0.0
		if moon.AxialTiltDeg != nil {
			tilt = *moon.AxialTiltDeg
		}
		dens := moon.DensityGcm3
		if dens == 0 {
			dens = 5.0
		}
		alb := moon.Albedo
		if alb == 0 {
			alb = 0.25
		}
		return activeBodyProps{
			massEarth:     moon.MassEarth,
			densityGcm3:   dens,
			gravityG:      moon.GravityG,
			rockFrac:      moon.RockFrac,
			iceFrac:       moon.IceFrac,
			tEq:           moon.TEq,
			surfaceTempK:  moon.SurfaceTempK,
			albedo:        alb,
			pressureBar:   moon.PressureBar,
			gases:         moon.Gases,
			hydrosphere:   moon.Hydrosphere,
			rotationHours: moon.RotationHours,
			axialTiltDeg:  tilt,
			tidalW:        moon.TidalW,
		}
	}
	rock := 1.0
	if planet.RockFrac != nil {
		rock = *planet.RockFrac
	}
	ice := 0.0
	if planet.IceFrac != nil {
		ice = *planet.IceFrac
	}
	dens := planet.DensityGcm3
	if dens == 0 {
		dens = 5.0
	}
	alb := planet.Albedo
	if alb == 0 {
		alb = 0.25
	}
	tilt := 0.0
	if planet.AxialTiltDeg != nil {
		tilt = *planet.AxialTiltDeg
	}
	return activeBodyProps{
		massEarth:     planet.MassEarth,
		densityGcm3:   dens,
		gravityG:      planet.GravityG,
		rockFrac:      rock,
		iceFrac:       ice,
		tEq:           planet.TEq,
		surfaceTempK:  planet.SurfaceTempK,
		albedo:        alb,
		pressureBar:   planet.PressureBar,
		gases:         planet.Gases,
		hydrosphere:   planet.Hydrosphere,
		rotationHours: planet.RotationHours,
		axialTiltDeg:  tilt,
		tidalW:        planet.TidalW,
	}
}

func buildMoonsInSky(planet PlanetInput, moon *MoonInput) []MoonInSky {
	planetRadiusKm := planet.RadiusEarth * 6371.0
	if planetRadiusKm == 0 {
		planetRadiusKm = 6371.0
	}
	resolvePlanetSkyColor := func() string {
		cls := strings.ToLower(planet.PlanetClass)
		if strings.Contains(cls, "gas giant") {
			return "#d8b484"
		}
		if strings.Contains(cls, "ice giant") {
			return "#6fc3e8"
		}
		if strings.Contains(cls, "lava") || strings.Contains(cls, "molten") {
			return "#e86128"
		}
		if planet.Hydrosphere != nil && planet.Hydrosphere.CoveragePct > 45 {
			return "#4b86c9"
		}
		if planet.IceFrac != nil && *planet.IceFrac > 0.5 {
			return "#d8ecfa"
		}
		return "#b59c82"
	}

	out := make([]MoonInSky, 0)
	if moon == nil {
		for mIdx, m := range planet.Moons {
			aKm := m.AKm
			if aKm == 0 {
				aKm = 384400
			}
			orbitKm := math.Max(m.RadiusKm*1.25, aKm)
			angDiam := (2.0 * math.Atan(m.RadiusKm/orbitKm) * 180.0) / math.Pi
			mAngle := math.Mod(float64(mIdx)*(math.Pi*0.65)+0.3, math.Pi*2.0)
			alt := 16 + ((mIdx * 23) % 52)
			az := math.Mod((mAngle*180.0)/math.Pi, 360.0)
			col := "#9aa3b0"
			if m.IceFrac > 0.5 {
				col = "#d0e5f5"
			}
			out = append(out, MoonInSky{
				Name:               m.Name,
				AngularDiameterDeg: math.Max(0.22, math.Min(32, toFixed(angDiam, 2))),
				VisualColor:        col,
				AltitudeDeg:        alt,
				AzimuthDeg:         az,
				Phase:              0.25 + math.Mod(float64(mIdx)*0.3, 0.7),
			})
		}
		return out
	}

	aKm := moon.AKm
	if aKm == 0 {
		aKm = 384400
	}
	orbitKm := math.Max(planetRadiusKm*1.5, aKm)
	parentAngDiam := (2.0 * math.Atan(planetRadiusKm/orbitKm) * 180.0) / math.Pi
	pName := planet.PlanetClass
	if pName == "" {
		pName = "Parent Planet"
	}
	out = append(out, MoonInSky{
		Name:               pName,
		AngularDiameterDeg: math.Max(0.65, math.Min(52, toFixed(parentAngDiam, 2))),
		VisualColor:        resolvePlanetSkyColor(),
		AltitudeDeg:        34,
		AzimuthDeg:         215,
		Phase:              0.65,
		IsParentPlanet:     true,
		HasRings:           planet.RingSystem != nil,
		RingColorHex:       "#d6c7b2",
	})

	sIdx := 0
	for _, sib := range planet.Moons {
		if sib.Name == moon.Name {
			continue
		}
		sibA := sib.AKm
		if sibA == 0 {
			sibA = 500000
		}
		sepKm := math.Max(sib.RadiusKm*2.0, math.Abs(sibA-orbitKm)+planetRadiusKm*2.0)
		sibAngDiam := (2.0 * math.Atan(sib.RadiusKm/sepKm) * 180.0) / math.Pi
		col := "#9aa3b0"
		if sib.IceFrac > 0.5 {
			col = "#d0e5f5"
		}
		out = append(out, MoonInSky{
			Name:               sib.Name,
			AngularDiameterDeg: math.Max(0.18, math.Min(18, toFixed(sibAngDiam, 2))),
			VisualColor:        col,
			AltitudeDeg:        18 + ((sIdx * 19) % 48),
			AzimuthDeg:         float64((48 + sIdx*95) % 360),
			Phase:              0.4 + math.Mod(float64(sIdx)*0.25, 0.5),
		})
		sIdx++
	}
	return out
}

func (b *modelBuildCtx) normalizeHypsometryAndSeaLevel() {
	if !b.isNoSurface {
		b.allElevations = make([]float64, gridSize)
		rawSpan := math.Max(0.05, b.rawBaseMax-b.rawBaseMin)
		for i := 0; i < gridSize; i++ {
			uNorm := clampF((float64(b.rawBaseElevGrid[i])-b.rawBaseMin)/rawSpan, 0, 1)
			var shaped float64
			if uNorm < 0.5 {
				shaped = 0.5 * math.Pow(uNorm*2.0, 1.12)
			} else {
				shaped = 1.0 - 0.5*math.Pow((1.0-uNorm)*2.0, 1.18)
			}
			b.rawBaseElevGrid[i] = float32(shaped)
			elev := 0.05 + shaped*0.88 + float64(b.craterDeltaGrid[i]) + float64(b.crackDeltaGrid[i])
			if b.volcanoGrid[i] > 0 {
				elev = math.Max(elev+float64(b.volcDeltaGrid[i]), 0.58+float64(b.volcDeltaGrid[i])*0.82)
			}
			h32 := float32(clampF(elev, 0.01, 0.99))
			b.hypsometry[i] = h32
			b.allElevations[i] = float64(h32)
		}
		sort.Float64s(b.allElevations)
	}

	b.isWaterIceDominated = b.isIcyWorld && !b.isDeepWaterOrIceShell &&
		b.seaPalette.SolventKey != "CH4-C2H6" && b.seaPalette.SolventKey != "NH3-H2O" &&
		b.seaPalette.SolventKey != "SO2" && b.seaPalette.SolventKey != "CO2"

	b.seaLevelNormalized = 0.42
	if b.isDeepWaterOrIceShell {
		b.seaLevelNormalized = 0.5
	} else if b.isWaterIceDominated {
		b.seaLevelNormalized = 0.38
	} else if !b.isNoSurface && b.hasLiquid && len(b.allElevations) > 0 {
		splitIdx := int(math.Floor(float64(len(b.allElevations)) * b.coverageFrac))
		if splitIdx >= len(b.allElevations) {
			splitIdx = len(b.allElevations) - 1
		}
		b.seaLevelNormalized = b.allElevations[splitIdx]
	}
}

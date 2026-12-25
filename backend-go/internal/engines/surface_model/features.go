package surface_model

import "math"

type sphericalCrater struct {
	cx             float64
	cy             float64
	cz             float64
	radiusRad      float64
	cosMaxRadius   float64
	depth          float64
	hasCentralPeak bool
}

type sphericalVolcano struct {
	cx            float64
	cy            float64
	cz            float64
	coneRadiusRad float64
	cosConeRadius float64
	coneHeight    float64
}

type sphericalIceCrack struct {
	px, py, pz     float64
	ux, uy, uz     float64
	vx, vy, vz     float64
	planeOffset    float64
	arcHalfSpanRad float64
	halfWidthRad   float64
	depth          float64
	warpAmp        float64
	warpFreq       float64
	warpPhase      float64
}

type ggStorm struct {
	lat         float64
	lon         float64
	rxLon       float64
	ryLat       float64
	isGreatOval bool
	spinDir     float64
	wakeDir     float64
	strength    float64
}

type plateCenter struct {
	cx, cy, cz    float64
	vx, vy, vz    float64
	isContinental bool
	baseBuoyancy  float64
}

func generateSphericalCraters(seed uint32, pressureBar *float64, isNoSurface bool, craterProminence float64) []sphericalCrater {
	if isNoSurface {
		return nil
	}
	pBar := 0.0
	if pressureBar != nil {
		pBar = *pressureBar
	}
	if pBar >= 0.6 {
		return nil
	}

	craterPrng := createPrng(seed ^ 0x9e3779b9)
	retentionFactor := 1.0
	if pBar >= 0.01 {
		retentionFactor = math.Max(0.25, 1.0-(pBar/0.6)*0.72)
	}
	count := jsRound((52.0 + 108.0*craterProminence) * retentionFactor)
	angularScale := clampF(0.06+0.24*craterProminence, 0.14, 0.56)
	depthScale := math.Pow(craterProminence, 0.88)
	craters := make([]sphericalCrater, 0, count)

	for i := 0; i < count; i++ {
		u := craterPrng()*2.0 - 1.0
		theta := craterPrng() * 2.0 * math.Pi
		rxy := math.Sqrt(math.Max(0, 1.0-u*u))
		cx := rxy * math.Cos(theta)
		cy := u
		cz := rxy * math.Sin(theta)

		sizeRoll := math.Pow(craterPrng(), 2.65)
		minBase := 0.010
		if pBar < 0.01 {
			minBase = 0.007
		}
		minRad := minBase + 0.017*angularScale
		maxRad := 0.21 * angularScale
		radiusRad := minRad + sizeRoll*(maxRad-minRad)
		maxEffectRad := radiusRad * 1.28
		cosMaxRadius := math.Cos(maxEffectRad)

		erosionScale := 0.78
		if pBar < 0.01 {
			erosionScale = 1.0
		}
		depth := (0.068 + sizeRoll*0.15) * erosionScale * depthScale
		hasCentralPeak := radiusRad > 0.042

		craters = append(craters, sphericalCrater{
			cx: cx, cy: cy, cz: cz,
			radiusRad: radiusRad, cosMaxRadius: cosMaxRadius,
			depth: depth, hasCentralPeak: hasCentralPeak,
		})
	}
	return craters
}

func generateSphericalVolcanoes(seed uint32, hasActiveGeology, isExtremeVolcanic bool) []sphericalVolcano {
	if !hasActiveGeology {
		return nil
	}
	volcPrng := createPrng(seed ^ 0x7f4a7c15)
	count := 18
	if isExtremeVolcanic {
		count = 34
	}
	volcanoes := make([]sphericalVolcano, 0, count)

	for i := 0; i < count; i++ {
		u := (volcPrng()*2.0 - 1.0) * 0.92
		theta := volcPrng() * math.Pi * 2.0
		rxy := math.Sqrt(math.Max(0, 1.0-u*u))
		cx := rxy * math.Cos(theta)
		cy := u
		cz := rxy * math.Sin(theta)

		coneRadiusRad := 0.042 + volcPrng()*0.038
		coneHeight := 0.22 + volcPrng()*0.18

		volcanoes = append(volcanoes, sphericalVolcano{
			cx: cx, cy: cy, cz: cz,
			coneRadiusRad: coneRadiusRad,
			cosConeRadius: math.Cos(coneRadiusRad),
			coneHeight:    coneHeight,
		})
	}
	return volcanoes
}

func generateSphericalSurfaceCracks(seed uint32, hasCracks, isHighDensity bool) []sphericalIceCrack {
	if !hasCracks {
		return nil
	}
	crackPrng := createPrng(seed ^ 0x517cc1b7)
	count := 16
	if isHighDensity {
		count = 26
	}
	cracks := make([]sphericalIceCrack, 0, count)

	for i := 0; i < count; i++ {
		u := crackPrng()*2.0 - 1.0
		theta := crackPrng() * math.Pi * 2.0
		rxy := math.Sqrt(math.Max(0, 1.0-u*u))
		px := rxy * math.Cos(theta)
		py := u
		pz := rxy * math.Sin(theta)

		refX, refY := 0.0, 1.0
		if math.Abs(px) < 0.8 {
			refX, refY = 1.0, 0.0
		}
		ux := -pz * refY
		uy := pz * refX
		uz := px*refY - py*refX
		uLen := math.Sqrt(ux*ux + uy*uy + uz*uz)
		if uLen == 0 {
			uLen = 1
		}
		ux /= uLen
		uy /= uLen
		uz /= uLen

		vx := py*uz - pz*uy
		vy := pz*ux - px*uz
		vz := px*uy - py*ux

		rot := crackPrng() * math.Pi * 2.0
		cosR := math.Cos(rot)
		sinR := math.Sin(rot)
		rUx := ux*cosR + vx*sinR
		rUy := uy*cosR + vy*sinR
		rUz := uz*cosR + vz*sinR
		rVx := -ux*sinR + vx*cosR
		rVy := -uy*sinR + vy*cosR
		rVz := -uz*sinR + vz*cosR

		planeOffset := (crackPrng() - 0.5) * 0.45
		arcHalfSpanRad := 0.45 + crackPrng()*1.15
		halfWidthRad := 0.012 + crackPrng()*0.011
		depth := 0.10 + crackPrng()*0.11
		warpAmp := 0.018 + crackPrng()*0.032
		warpFreq := 2.5 + crackPrng()*4.5
		warpPhase := crackPrng() * math.Pi * 2.0

		cracks = append(cracks, sphericalIceCrack{
			px: px, py: py, pz: pz,
			ux: rUx, uy: rUy, uz: rUz,
			vx: rVx, vy: rVy, vz: rVz,
			planeOffset: planeOffset, arcHalfSpanRad: arcHalfSpanRad,
			halfWidthRad: halfWidthRad, depth: depth,
			warpAmp: warpAmp, warpFreq: warpFreq, warpPhase: warpPhase,
		})
	}
	return cracks
}

func generateGasGiantStorms(colorPrng PRNG, isNoSurface bool) (bandFreqScale, bandPhase float64, storms []ggStorm) {
	bandFreqScale = 0.88 + colorPrng()*0.24
	bandPhase = colorPrng() * math.Pi * 2.0
	latSign := 1.0
	if colorPrng() < 0.5 {
		latSign = -1.0
	}
	primaryLat := latSign * (15.0 + colorPrng()*13.0)
	primaryLon := (colorPrng() - 0.5) * 260.0
	primaryWakeDir := -1.0
	if colorPrng() < 0.5 {
		primaryWakeDir = 1.0
	}

	if !isNoSurface {
		return bandFreqScale, bandPhase, nil
	}

	spin0 := 1.0
	spin1 := -1.0
	if primaryLat >= 0 {
		spin0 = -1.0
		spin1 = 1.0
	}
	pSign := 1.0
	if primaryLat < 0 {
		pSign = -1.0
	}

	s0Rx := 16.5 + colorPrng()*6.5
	s0Ry := 8.2 + colorPrng()*3.2

	s1Lat := -pSign * (24.0 + colorPrng()*16.0)
	s1Lon := math.Mod(primaryLon+115.0+colorPrng()*130.0+540.0, 360.0) - 180.0
	s1Rx := 10.5 + colorPrng()*4.5
	s1Ry := 5.8 + colorPrng()*2.2

	s2Lat := (colorPrng() - 0.5) * 26.0
	s2Lon := math.Mod(primaryLon-75.0-colorPrng()*60.0+540.0, 360.0) - 180.0
	s2Rx := 8.5 + colorPrng()*4.0
	s2Ry := 4.4 + colorPrng()*1.8

	s3Sign := 1.0
	if colorPrng() < 0.5 {
		s3Sign = -1.0
	}
	s3Lat := s3Sign * (36.0 + colorPrng()*16.0)
	s3Lon := (colorPrng() - 0.5) * 320.0
	s3Rx := 8.0 + colorPrng()*3.8
	s3Ry := 4.2 + colorPrng()*1.8

	s4Sign := 1.0
	if colorPrng() < 0.5 {
		s4Sign = -1.0
	}
	s4Lat := s4Sign * (10.0 + colorPrng()*38.0)
	s4Lon := (colorPrng() - 0.5) * 320.0
	s4Rx := 7.2 + colorPrng()*3.5
	s4Ry := 3.8 + colorPrng()*1.6

	storms = []ggStorm{
		{lat: primaryLat, lon: primaryLon, rxLon: s0Rx, ryLat: s0Ry, isGreatOval: true, spinDir: spin0, wakeDir: primaryWakeDir, strength: 1.0},
		{lat: s1Lat, lon: s1Lon, rxLon: s1Rx, ryLat: s1Ry, isGreatOval: true, spinDir: spin1, wakeDir: -primaryWakeDir, strength: 0.86},
		{lat: s2Lat, lon: s2Lon, rxLon: s2Rx, ryLat: s2Ry, isGreatOval: false, spinDir: 1, wakeDir: primaryWakeDir, strength: 0.78},
		{lat: s3Lat, lon: s3Lon, rxLon: s3Rx, ryLat: s3Ry, isGreatOval: false, spinDir: -1, wakeDir: -primaryWakeDir, strength: 0.74},
		{lat: s4Lat, lon: s4Lon, rxLon: s4Rx, ryLat: s4Ry, isGreatOval: false, spinDir: 1, wakeDir: primaryWakeDir, strength: 0.70},
	}
	return bandFreqScale, bandPhase, storms
}

func generateTectonicPlates(prng PRNG, platesCount int, hasLiquid bool, coverageFrac float64) []plateCenter {
	centers := make([]plateCenter, 0, platesCount)
	targetContRatio := 0.45
	if hasLiquid && coverageFrac < 0.92 {
		targetContRatio = math.Max(0.15, 1.0-coverageFrac)
	}
	contCutoff := jsRound(float64(platesCount) * targetContRatio)
	if contCutoff < 1 {
		contCutoff = 1
	}

	for p := 0; p < platesCount; p++ {
		u := prng()*2.0 - 1.0
		theta := prng() * math.Pi * 2.0
		r := math.Sqrt(math.Max(0, 1.0-u*u))
		cx := r * math.Cos(theta)
		cy := u
		cz := r * math.Sin(theta)

		rx := prng() - 0.5
		ry := prng() - 0.5
		rz := prng() - 0.5
		dot := rx*cx + ry*cy + rz*cz
		tx := rx - dot*cx
		ty := ry - dot*cy
		tz := rz - dot*cz
		tLen := math.Sqrt(tx*tx + ty*ty + tz*tz)
		if tLen == 0 {
			tLen = 1
		}
		isCont := p < contCutoff
		var buoy float64
		if isCont {
			buoy = 0.09 + prng()*0.06
		} else {
			buoy = -0.09 - prng()*0.06
		}
		centers = append(centers, plateCenter{
			cx: cx, cy: cy, cz: cz,
			vx: tx / tLen, vy: ty / tLen, vz: tz / tLen,
			isContinental: isCont,
			baseBuoyancy:  buoy,
		})
	}
	return centers
}

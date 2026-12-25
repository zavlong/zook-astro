package galaxy

import (
	"fmt"
	"math"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
	"github.com/zookastro/backend-go/internal/engines/sector"
)

// GenerateGalaxyGrid mirrors generateGalaxyGrid in galaxyGen.ts.
func GenerateGalaxyGrid(config GalaxyConfig) GalaxyGridData {
	galaxySeedInt := prng.SeedFromInt(config.Seed)
	rng := prng.New(galaxySeedInt)

	sectors := make([]GalaxySectorHex, 0, config.Columns*config.Rows)
	centerX := float64(config.Columns+1) / 2.0
	centerY := float64(config.Rows+1) / 2.0
	maxRadiusCells := math.Min(centerX-1, centerY-1)

	const gridKpcMax = 50.0
	diskRadiusCells := (math.Max(5, config.RadiusKpc) / gridKpcMax) * maxRadiusCells

	var totalDensity, totalAge, totalFeh float64
	var activeCount, totalEstimatedStars, nebulaCount int

	armWidthMult := config.ArmWidth
	if armWidthMult == 0 {
		armWidthMult = 1.0
	}
	armStrengthMult := config.ArmStrength
	if armStrengthMult == 0 {
		armStrengthMult = 1.0
	}
	armWinding := sector.Clamp(config.ArmWinding, 0.5, 5.0)

	for c := 1; c <= config.Columns; c++ {
		for r := 1; r <= config.Rows; r++ {
			sectorSeedNum := int(math.Floor(rng.Next()*99999)) + 1000
			sec := generateGalaxySectorCell(config, c, r, sectorSeedNum, centerX, centerY, diskRadiusCells, armWidthMult, armStrengthMult, armWinding)
			if sec.Density >= 0.05 {
				activeCount++
				totalDensity += sec.Density
				totalAge += sec.MeanAge
				totalFeh += sec.MetallicityMean
				totalEstimatedStars += sec.EstimatedStars50x50
			}
			if sec.HasNebula {
				nebulaCount++
			}
			sectors = append(sectors, sec)
		}
	}

	avgDensity, avgAge, avgMetallicity := 0.0, 0.0, 0.0
	if activeCount > 0 {
		avgDensity = sector.RoundFixed(totalDensity/float64(activeCount), 2)
		avgAge = sector.RoundFixed(totalAge/float64(activeCount), 2)
		avgMetallicity = sector.RoundFixed(totalFeh/float64(activeCount), 2)
	}

	return GalaxyGridData{
		Config:  config,
		Sectors: sectors,
		Stats: GalaxyStats{
			TotalSectors:        config.Columns * config.Rows,
			ActiveSectors:       activeCount,
			AvgDensity:          avgDensity,
			AvgAge:              avgAge,
			AvgMetallicity:      avgMetallicity,
			TotalEstimatedStars: totalEstimatedStars,
			NebulaCount:         nebulaCount,
		},
	}
}

// GenerateAdjacentGalaxySectors computes ONLY the up-to-6 odd-r pointy-topped neighbor sectors
// around coord, preserving bit-exact PRNG seed parity with GenerateGalaxyGrid.
func GenerateAdjacentGalaxySectors(config GalaxyConfig, coord string) []GalaxySectorHex {
	col, row := 25, 25
	trimmed := strings.TrimSpace(coord)
	if len(trimmed) == 4 {
		cParsed := 0
		rParsed := 0
		ok := true
		for i := 0; i < 4; i++ {
			ch := trimmed[i]
			if ch < '0' || ch > '9' {
				ok = false
				break
			}
			if i < 2 {
				cParsed = cParsed*10 + int(ch-'0')
			} else {
				rParsed = rParsed*10 + int(ch-'0')
			}
		}
		if ok && cParsed >= 1 && cParsed <= config.Columns && rParsed >= 1 && rParsed <= config.Rows {
			col, row = cParsed, rParsed
		}
	}
	if col > config.Columns {
		col = config.Columns
	}
	if row > config.Rows {
		row = config.Rows
	}
	if col < 1 {
		col = 1
	}
	if row < 1 {
		row = 1
	}

	isOdd := row%2 == 1
	seDC, swDC, nwDC, neDC := 0, -1, -1, 0
	if isOdd {
		seDC, swDC, nwDC, neDC = 1, 0, 0, 1
	}
	offsets := [6][2]int{
		{1, 0},     // E
		{seDC, 1},  // SE
		{swDC, 1},  // SW
		{-1, 0},    // W
		{nwDC, -1}, // NW
		{neDC, -1}, // NE
	}

	orderedCoords := make([]string, 0, 6)
	targetSet := make(map[string]bool, 6)
	for _, off := range offsets {
		nc, nr := col+off[0], row+off[1]
		if nc >= 1 && nc <= config.Columns && nr >= 1 && nr <= config.Rows {
			k := fmt.Sprintf("%02d%02d", nc, nr)
			orderedCoords = append(orderedCoords, k)
			targetSet[k] = true
		}
	}
	if len(orderedCoords) == 0 {
		return []GalaxySectorHex{}
	}

	centerX := float64(config.Columns+1) / 2.0
	centerY := float64(config.Rows+1) / 2.0
	maxRadiusCells := math.Min(centerX-1, centerY-1)
	const gridKpcMax = 50.0
	diskRadiusCells := (math.Max(5, config.RadiusKpc) / gridKpcMax) * maxRadiusCells
	armWidthMult := config.ArmWidth
	if armWidthMult == 0 {
		armWidthMult = 1.0
	}
	armStrengthMult := config.ArmStrength
	if armStrengthMult == 0 {
		armStrengthMult = 1.0
	}
	armWinding := sector.Clamp(config.ArmWinding, 0.5, 5.0)

	// Advance the galaxy PRNG in exact (c, r) loop order so every neighbor receives its canonical seed.
	rng := prng.New(prng.SeedFromInt(config.Seed))
	byCoord := make(map[string]GalaxySectorHex, len(orderedCoords))
	for c := 1; c <= config.Columns; c++ {
		for r := 1; r <= config.Rows; r++ {
			sectorSeedNum := int(math.Floor(rng.Next()*99999)) + 1000
			k := fmt.Sprintf("%02d%02d", c, r)
			if targetSet[k] {
				byCoord[k] = generateGalaxySectorCell(config, c, r, sectorSeedNum, centerX, centerY, diskRadiusCells, armWidthMult, armStrengthMult, armWinding)
			}
		}
	}

	out := make([]GalaxySectorHex, 0, len(orderedCoords))
	for _, k := range orderedCoords {
		if sec, ok := byCoord[k]; ok {
			out = append(out, sec)
		}
	}
	return out
}

func generateGalaxySectorCell(
	config GalaxyConfig,
	c, r int,
	sectorSeedNum int,
	centerX, centerY, diskRadiusCells, armWidthMult, armStrengthMult, armWinding float64,
) GalaxySectorHex {
	coord := fmt.Sprintf("%02d%02d", c, r)
	dx := float64(c) - centerX
	dy := float64(r) - centerY
	distCells := math.Sqrt(dx*dx + dy*dy)

	rNorm := distCells / math.Max(1, diskRadiusCells)
	rKpc := sector.RoundFixed(rNorm*config.RadiusKpc, 1)
	theta := math.Atan2(dy, dx)

	seedString := fmt.Sprintf("GAL-%d-SEC-%s", config.Seed, coord)
	secRng := prng.New(prng.SeedFromString(seedString))

	baseDensity, baseAge, ageRange, baseFeh := 0.0, 5.0, 3.5, 0.0
	ageDistribution := "normal"
	isArmSector := false
	armSignal := 0.0
	noise := secRng.NextGaussian(0, 0.035)

	switch config.Morphology {
	case MorphologySpiral, MorphologyBarredSpiral:
		bulgeR := config.CoreRadiusFraction
		bulgeWeight := math.Exp(-(rNorm * rNorm) / (2 * bulgeR * bulgeR))

		barWeight := 0.0
		if config.Morphology == MorphologyBarredSpiral {
			barAngle := math.Pi / 4
			rotX := dx*math.Cos(barAngle) + dy*math.Sin(barAngle)
			rotY := -dx*math.Sin(barAngle) + dy*math.Cos(barAngle)
			barLen := diskRadiusCells * 0.40
			barWid := diskRadiusCells * 0.14
			barWeight = math.Exp(-math.Pow(rotX/math.Max(1, barLen), 4)) * math.Exp(-math.Pow(rotY/math.Max(1, barWid), 2))
		}

		N := config.ArmCount
		minArmDist := 999.0
		for k := 0; k < N; k++ {
			armOff := (2 * math.Pi * float64(k)) / float64(N)
			expTheta := armWinding*math.Log(math.Max(0.04, rNorm)/0.14) + armOff
			dTheta := math.Mod(theta-expTheta, 2*math.Pi)
			if dTheta > math.Pi {
				dTheta -= 2 * math.Pi
			}
			if dTheta < -math.Pi {
				dTheta += 2 * math.Pi
			}
			if ad := math.Abs(dTheta); ad < minArmDist {
				minArmDist = ad
			}
		}
		effArmW := (0.36 * armWidthMult) / math.Sqrt(math.Max(0.12, rNorm))
		armAngFalloff := math.Exp(-(minArmDist * minArmDist) / (2 * effArmW * effArmW))
		armRadEnv := (1 - math.Exp(-rNorm/0.14)) * math.Exp(-math.Pow(math.Max(0, rNorm-0.70)/0.44, 2))
		armWeight := armAngFalloff * armRadEnv
		armSignal = armWeight
		if armWeight > 0.32 && rNorm >= 0.12 {
			isArmSector = true
		}

		diskDecay := math.Exp(-rNorm / 0.40)
		rawDensity := 0.82*bulgeWeight + 0.48*barWeight + 0.36*diskDecay + 0.38*armStrengthMult*armWeight + noise
		edgeTaper := 1.0
		if rNorm > 0.85 {
			edgeTaper = math.Exp(-math.Pow((rNorm-0.85)/0.38, 1.8))
		}
		baseDensity = sector.Clamp(rawDensity*edgeTaper*config.OverallDensityScale, 0.01, 3.5)

		if bulgeWeight > 0.35 || rNorm < 0.16 {
			baseAge = 6.8 + secRng.NextGaussian(0, 0.35)
			ageRange = 11.6
			ageDistribution = "uniform"
		} else if isArmSector {
			baseAge = 1.4 + 2.0*math.Min(1.2, rNorm) + secRng.NextGaussian(0, 0.25)
			ageRange = 6.8 + 2.8*math.Min(1.2, rNorm)
		} else if rNorm > 0.92 {
			baseAge = 10.4 + secRng.NextGaussian(0, 0.25)
			ageRange = 5.6
		} else {
			baseAge = 4.2 + 3.8*rNorm + secRng.NextGaussian(0, 0.4)
			ageRange = 7.6 + 2.8*rNorm
		}
		armFeh := 0.0
		if isArmSector {
			armFeh = 0.12
		}
		baseFeh = 0.32 - 0.95*rNorm + armFeh + secRng.NextGaussian(0, 0.08)

	case MorphologyElliptical:
		sersic := math.Exp(-3.2 * (math.Pow(math.Max(0.02, rNorm), 0.25) - 1))
		edgeTaper := 1.0
		if rNorm > 0.85 {
			edgeTaper = math.Exp(-math.Pow((rNorm-0.85)/0.42, 1.6))
		}
		baseDensity = sector.Clamp((0.75*sersic+noise)*edgeTaper*config.OverallDensityScale, 0.01, 3.5)
		baseAge = 10.2 + secRng.NextGaussian(0, 0.4)
		ageRange = 5.8
		baseFeh = 0.25 - 0.70*rNorm + secRng.NextGaussian(0, 0.1)

	case MorphologyLenticular:
		bulge := math.Exp(-(rNorm * rNorm) / 0.035)
		disk := math.Exp(-rNorm / 0.36)
		edgeTaper := 1.0
		if rNorm > 0.85 {
			edgeTaper = math.Exp(-math.Pow((rNorm-0.85)/0.38, 1.8))
		}
		baseDensity = sector.Clamp((0.75*bulge+0.35*disk+noise)*edgeTaper*config.OverallDensityScale, 0.01, 3.5)
		if rNorm < 0.20 {
			baseAge = 7.0 + secRng.NextGaussian(0, 0.4)
			ageRange = 11.2
			ageDistribution = "uniform"
		} else {
			baseAge = 8.2 + 2.2*rNorm + secRng.NextGaussian(0, 0.4)
			ageRange = 6.5
		}
		baseFeh = 0.20 - 0.75*rNorm + secRng.NextGaussian(0, 0.1)

	case MorphologyRing:
		nucleus := math.Exp(-(rNorm * rNorm) / 0.028)
		ringDist := math.Abs(rNorm - 0.72)
		ringWeight := math.Exp(-(ringDist * ringDist) / (2 * 0.09 * 0.09))
		armSignal = ringWeight
		interGap := math.Exp(-rNorm/0.5) * 0.12
		edgeTaper := 1.0
		if rNorm > 0.88 {
			edgeTaper = math.Exp(-math.Pow((rNorm-0.88)/0.36, 1.8))
		}
		baseDensity = sector.Clamp((0.70*nucleus+0.65*ringWeight+interGap+noise)*edgeTaper*config.OverallDensityScale, 0.01, 3.5)
		if ringWeight > 0.35 {
			isArmSector = true
			baseAge = 1.0 + secRng.NextGaussian(0, 0.2)
			ageRange = 6.2
			baseFeh = 0.18 + secRng.NextGaussian(0, 0.06)
		} else if rNorm < 0.20 {
			baseAge = 6.8 + secRng.NextGaussian(0, 0.35)
			ageRange = 11.5
			ageDistribution = "uniform"
			baseFeh = 0.30 + secRng.NextGaussian(0, 0.08)
		} else {
			baseAge = 10.5 + secRng.NextGaussian(0, 0.3)
			ageRange = 5.5
			baseFeh = -0.10 - 0.5*rNorm
		}

	case MorphologyEmpty:
		baseDensity, baseAge, ageRange, baseFeh = 0, 4.6, 4.0, 0.0

	default:
		c1 := math.Exp(-(math.Pow(dx-diskRadiusCells*0.25, 2) + math.Pow(dy-diskRadiusCells*0.15, 2)) / (diskRadiusCells * 1.5))
		c2 := math.Exp(-(math.Pow(dx+diskRadiusCells*0.22, 2) + math.Pow(dy-diskRadiusCells*0.30, 2)) / (diskRadiusCells * 2.0))
		c3 := math.Exp(-(math.Pow(dx+diskRadiusCells*0.10, 2) + math.Pow(dy+diskRadiusCells*0.28, 2)) / (diskRadiusCells * 2.2))
		armSignal = math.Max(c1, math.Max(c2, c3))
		diffuse := math.Exp(-rNorm / 0.48)
		edgeTaper := 1.0
		if rNorm > 0.85 {
			edgeTaper = math.Exp(-math.Pow((rNorm-0.85)/0.42, 1.6))
		}
		baseDensity = sector.Clamp((0.50*(c1+c2+c3)+0.25*diffuse+noise)*edgeTaper*config.OverallDensityScale, 0.01, 3.5)
		if c1 > 0.35 || c2 > 0.35 || c3 > 0.35 {
			isArmSector = true
			baseAge = 0.8 + secRng.NextGaussian(0, 0.2)
			ageRange = 6.0
			baseFeh = -0.15 + secRng.NextGaussian(0, 0.1)
		} else {
			baseAge = 4.2 + 3.0*rNorm + secRng.NextGaussian(0, 0.5)
			ageRange = 8.5
			ageDistribution = "uniform"
			baseFeh = -0.45 - 0.5*rNorm
		}
	}

	isEmptyMorph := config.Morphology == MorphologyEmpty || baseDensity <= 0
	density := 0.0
	if !isEmptyMorph {
		density = sector.RoundFixed(sector.Clamp(baseDensity, 0.01, 3.5), 2)
	}
	meanAge := sector.RoundFixed(sector.Clamp(baseAge, 0.2, 12.8), 2)
	metallicityMean := sector.RoundFixed(sector.Clamp(baseFeh, -1.7, 0.52), 2)
	ageRangeClamped := sector.RoundFixed(sector.Clamp(ageRange, 0.5, 12.5), 2)
	ageMin := sector.RoundFixed(math.Max(0.1, meanAge-ageRangeClamped/2), 1)
	ageMax := sector.RoundFixed(math.Min(13.5, meanAge+ageRangeClamped/2), 1)

	colorHex := "#0f172a"
	opacity := 0.04
	if !isEmptyMorph {
		colorHex = ComputeSectorConstituentColor(int64(sectorSeedNum), meanAge, ageRangeClamped, ageDistribution, metallicityMean, density)
		opacity = GetSectorOpacityByDensity(density)
	}

	region := getRegionName(config.Morphology, rNorm, density, isArmSector)
	estimatedStars := 0
	if !isEmptyMorph {
		if density <= 1.0 {
			estimatedStars = int(sector.JSRound(2500 * density))
		} else {
			estimatedStars = int(sector.JSRound(2500 * (1.0 + (density-1.0)*1.4)))
		}
	}

	sectorName := fmt.Sprintf("Sector %s (Empty)", coord)
	if !isEmptyMorph {
		firstWord := strings.SplitN(region, " ", 2)[0]
		sectorName = fmt.Sprintf("Sector %s (%s)", coord, firstWord)
	}

	giantStars := []GalaxyGiantStar{}
	if !isEmptyMorph {
		giantStars = GenerateGalaxyGiantStars(density, meanAge, sectorSeedNum, 26)
	}

	hasNebula := false
	if !isEmptyMorph && density >= 0.08 {
		if meanAge < 1.2 {
			hasNebula = secRng.Next() < 0.58
		} else if isArmSector && density >= 0.14 {
			armProb := sector.Clamp(0.16+math.Max(0, armSignal-0.32)*0.45, 0.14, 0.44)
			hasNebula = secRng.Next() < armProb
		}
	}
	nebulaName := ""
	if hasNebula {
		nebulaName = galaxyNebulaNames[int(math.Floor(secRng.Next()*float64(len(galaxyNebulaNames))))]
	}

	return GalaxySectorHex{
		Col:                 c,
		Row:                 r,
		Coord:               coord,
		Name:                sectorName,
		Seed:                sectorSeedNum,
		SeedString:          seedString,
		RNorm:               sector.RoundFixed(rNorm, 3),
		RKpc:                rKpc,
		ThetaRad:            sector.RoundFixed(theta, 3),
		Density:             density,
		MeanAge:             meanAge,
		AgeRange:            ageRangeClamped,
		AgeDistribution:     ageDistribution,
		AgeMin:              ageMin,
		AgeMax:              ageMax,
		MetallicityMean:     metallicityMean,
		ColorHex:            colorHex,
		Opacity:             opacity,
		Region:              region,
		EstimatedStars50x50: estimatedStars,
		GiantStars:          giantStars,
		HasNebula:           hasNebula,
		NebulaName:          nebulaName,
	}
}

package sector

import (
	"fmt"
	"math"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// GenerateSectorHexGrid builds a full sector using the registered default StarGen.
func GenerateSectorHexGrid(config SectorHexConfig) SectorHexGridData {
	return GenerateSectorHexGridWithStarGen(config, GetDefaultStarGen())
}

// GenerateSectorHexGridWithStarGen mirrors generateSectorHexGrid in sectorHex.ts.
func GenerateSectorHexGridWithStarGen(config SectorHexConfig, starGen StarGenFunc) SectorHexGridData {
	if starGen == nil {
		starGen = GetDefaultStarGen()
	}
	sectorSeedInt := prng.SeedFromInt(config.Seed)
	rng := prng.New(sectorSeedInt)

	sectorWidth := math.Max(800, float64(config.Columns)*54)
	sectorHeight := math.Max(600, float64(config.Rows)*54)
	parsecWidth := RoundFixed(float64(config.Columns)*2.5, 1)
	parsecHeight := RoundFixed(float64(config.Rows)*2.5, 1)

	densityPct := int(JSRound(config.Density * 100))
	numGiantSystems := densityPct / 10

	effectiveDensity := config.Density * 0.5
	targetStarCount := 0
	if config.Density > 0.001 {
		minCount := numGiantSystems
		if minCount < 1 {
			minCount = 1
		}
		calc := int(JSRound(float64(config.Columns*config.Rows) * effectiveDensity))
		if calc > minCount {
			targetStarCount = calc
		} else {
			targetStarCount = minCount
		}
	}

	const padding = 55.0
	usableW := sectorWidth - padding*2
	usableH := sectorHeight - padding*2

	hexCenterX := JSRound(sectorWidth / 2)
	hexCenterY := JSRound(sectorHeight / 2)
	hexRadius := JSRound(math.Min((sectorWidth-80)/math.Sqrt(3), (sectorHeight-80)/2))
	innerRadius := JSRound(hexRadius * 0.985)

	hexVertices := make([]Point2D, 0, 6)
	hexPointsArr := make([]string, 0, 6)
	hexInnerArr := make([]string, 0, 6)
	for i := 0; i < 6; i++ {
		angle := (math.Pi / 180.0) * float64(60*i-30)
		vx := JSRound(hexCenterX + hexRadius*math.Cos(angle))
		vy := JSRound(hexCenterY + hexRadius*math.Sin(angle))
		hexVertices = append(hexVertices, Point2D{X: vx, Y: vy})
		hexPointsArr = append(hexPointsArr, fmt.Sprintf("%d,%d", int(vx), int(vy)))

		ivx := JSRound(hexCenterX + innerRadius*math.Cos(angle))
		ivy := JSRound(hexCenterY + innerRadius*math.Sin(angle))
		hexInnerArr = append(hexInnerArr, fmt.Sprintf("%d,%d", int(ivx), int(ivy)))
	}
	hexPoints := strings.Join(hexPointsArr, " ")
	hexInnerPoints := strings.Join(hexInnerArr, " ")

	isInsideSectorHex := func(x, y, margin float64) bool {
		dx := math.Abs(x - hexCenterX)
		dy := math.Abs(y - hexCenterY)
		effR := hexRadius - margin
		wR := effR * (math.Sqrt(3) / 2)
		if dx > wR || dy > effR {
			return false
		}
		return (dx/math.Sqrt(3) + dy) <= effR
	}

	hexArea := ((3 * math.Sqrt(3)) / 2) * math.Pow(math.Max(100, hexRadius-48), 2)
	avgArea := hexArea / math.Max(1, float64(targetStarCount))
	idealDist := math.Sqrt(avgArea)
	minSpacing := math.Max(26, math.Min(65, idealDist*0.70))
	minDistSq := minSpacing * minSpacing

	placedCoords := make([]Point2D, 0, targetStarCount)
	hexHalfW := (hexRadius - 48) * (math.Sqrt(3) / 2)
	hexHalfH := hexRadius - 48

	for i := 0; i < targetStarCount; i++ {
		bestX := hexCenterX
		bestY := hexCenterY
		bestMinDistSq := -1.0

		for attempt := 0; attempt < 8; attempt++ {
			candX := hexCenterX + (rng.Next()*2-1)*hexHalfW
			candY := hexCenterY + (rng.Next()*2-1)*hexHalfH
			if !isInsideSectorHex(candX, candY, 48) {
				continue
			}
			nearestSq := math.Inf(1)
			for _, p := range placedCoords {
				dx := candX - p.X
				dy := candY - p.Y
				dSq := dx*dx + dy*dy
				if dSq < nearestSq {
					nearestSq = dSq
				}
			}
			if nearestSq >= minDistSq {
				bestX = candX
				bestY = candY
				break
			}
			if nearestSq > bestMinDistSq {
				bestMinDistSq = nearestSq
				bestX = candX
				bestY = candY
			}
		}
		placedCoords = append(placedCoords, Point2D{X: JSRound(bestX), Y: JSRound(bestY)})
	}

	cells := make([]SectorHexCell, 0, targetStarCount+1)
	systems := make([]SectorHexSystem, 0, targetStarCount+1)

	var obCount, afCount, gCount, kmCount, remnantCount int
	var multipleSystemCount, heavyMassCount, giantCount, habitableCount int
	var sumSectorR, sumSectorG, sumSectorB, totalSectorLum float64

	for i, pt := range placedCoords {
		c := int(math.Min(float64(config.Columns), math.Max(1, math.Floor(((pt.X-padding)/usableW)*float64(config.Columns))+1)))
		r := int(math.Min(float64(config.Rows), math.Max(1, math.Floor(((pt.Y-padding)/usableH)*float64(config.Rows))+1)))
		coord := FormatHexCoord(c, r)

		cellSeedNum := int(math.Floor(rng.Next()*8999)) + 1000
		systemID := fmt.Sprintf("SYS-%s-%X", coord, cellSeedNum)
		sysRng := prng.New(prng.SeedFromString(systemID))

		isGiantSystem := i < numGiantSystems
		var mass, age float64

		if isGiantSystem {
			mass = RoundFixed(10.0+sysRng.Next()*40.0, 3)
			Lz := 1.15 * math.Pow(mass, 3.5)
			tMS := math.Max(0.005, 10.0*(mass/Lz)*math.Pow(mass, 1.35))
			lifeRoll := sysRng.Next()
			if lifeRoll < 0.60 {
				age = RoundFixed(sysRng.Next()*tMS*0.90, 4)
			} else if lifeRoll < 0.85 {
				age = RoundFixed(tMS*(1.01+sysRng.Next()*0.12), 4)
			} else {
				age = RoundFixed(tMS*(1.18+sysRng.Next()*0.50), 4)
			}
			heavyMassCount++
			giantCount++
		} else {
			mass = sampleSystemMass(sysRng, config.Density)
			if mass >= 3.0 {
				heavyMassCount++
			}
			var rawAge float64
			if config.AgeDistribution == "uniform" && config.AgeRange > 0 {
				rawAge = config.MeanAge + (sysRng.Next()-0.5)*config.AgeRange
			} else {
				sigma := config.AgeSigma
				if sigma == 0 {
					if config.AgeRange > 0 {
						sigma = config.AgeRange / 2.2
					} else {
						sigma = 2.0
					}
				}
				if config.AgeRange > 0 && sysRng.Next() < 0.28 {
					rawAge = config.MeanAge + (sysRng.Next()-0.5)*config.AgeRange
				} else {
					rawAge = config.MeanAge + sysRng.NextGaussian(0, sigma)
				}
			}
			age = RoundFixed(Clamp(rawAge, 0.1, 12.8), 2)
		}

		ageDrift := -0.04 * (age - config.MeanAge)
		rawFeh := config.MetallicityMean + ageDrift + sysRng.NextGaussian(0, config.MetallicitySigma)
		metallicity := RoundFixed(Clamp(rawFeh, -1.8, 0.55), 2)

		name := generateStarName(c, r, sysRng)

		forcedMult := "auto"
		if config.Density > 1.0 {
			multRoll := sysRng.Next()
			multChance := math.Min(0.90, 0.38+(config.Density-1.0)*0.26)
			if multRoll < multChance {
				mPick := sysRng.Next()
				if mPick < 0.40 {
					forcedMult = "2"
				} else if mPick < 0.75 {
					forcedMult = "3"
				} else {
					forcedMult = "4"
				}
			}
		}

		sysResult := starGen(StarGenParams{
			SysMass:    mass,
			Age:        age,
			Feh:        metallicity,
			ID:         systemID,
			Name:       name,
			ForcedMult: forcedMult,
		})

		primaryStar := sysResult.Hierarchy.Stars[0]
		companionStars := make([]StarNode, len(sysResult.Hierarchy.Stars)-1)
		copy(companionStars, sysResult.Hierarchy.Stars[1:])
		nStars := len(sysResult.Hierarchy.Stars)
		if nStars > 1 {
			multipleSystemCount++
		}

		isRemnant, spectralCat := classifyPrimarySpectral(primaryStar)
		switch spectralCat {
		case SpectralRemnant:
			remnantCount++
		case SpectralOB:
			obCount++
		case SpectralAF:
			afCount++
		case SpectralG:
			gCount++
		default:
			kmCount++
		}

		planetCount, beltCount, candidateHabitable, habitableWorldCount, habitableTypes :=
			inspectSystemHabitability(sysResult, false)
		if candidateHabitable {
			habitableCount++
		}

		lumNum := primaryStar.LumNum
		const minBDR = 0.08
		rSolar := math.Max(minBDR, primaryStar.Radius)
		if isRemnant {
			rSolar = minBDR
		} else if primaryStar.Radius == 0 {
			rSolar = 1.0
		}
		rBase := 24.0 + 4.5*math.Sqrt(rSolar)
		rMulti := 0.0
		if nStars > 1 {
			if nStars == 2 {
				rMulti = 4
			} else {
				rMulti = 7
			}
		}
		influenceRadius := int(JSRound(Clamp(rBase+rMulti, 24, 46)))

		parsecX := RoundFixed(((pt.X-padding)/usableW)*parsecWidth-parsecWidth/2, 1)
		parsecY := RoundFixed(((pt.Y-padding)/usableH)*parsecHeight-parsecHeight/2, 1)

		var remType *string
		if isRemnant {
			rt := primaryStar.SpectralType
			remType = &rt
		}

		maxZ := hexRadius * 0.091
		zVal := RoundFixed(Clamp(sysRng.NextGaussian(0, hexRadius*0.038), -maxZ, maxZ), 1)

		sys := SectorHexSystem{
			Age:                 age,
			Mass:                mass,
			Metallicity:         metallicity,
			ID:                  systemID,
			X:                   pt.X,
			Y:                   pt.Y,
			Z:                   &zVal,
			InfluenceRadius:     influenceRadius,
			ParsecX:             parsecX,
			ParsecY:             parsecY,
			Name:                name,
			Col:                 c,
			Row:                 r,
			Coord:               coord,
			PrimaryClass:        primaryStar.SpectralType,
			PrimaryMass:         primaryStar.Mass,
			SpectralCat:         spectralCat,
			ColorHex:            primaryStar.ColorHex,
			GlowColor:           primaryStar.ColorHex,
			Teff:                primaryStar.Teff,
			LumLsun:             RoundFixed(lumNum, 3),
			IsRemnant:           isRemnant,
			RemnantType:         remType,
			NStars:              nStars,
			ArchName:            sysResult.Hierarchy.ArchName,
			CompanionStars:      companionStars,
			PlanetCount:         planetCount,
			BeltCount:           beltCount,
			CandidateHabitable:  candidateHabitable,
			HabitableWorldCount: habitableWorldCount,
			HabitableTypes:      habitableTypes,
			IsGiantSystem:       isGiantSystem,
			PlanetaryNebula:     sysResult.PlanetaryNebula,
			SysResult:           sysResult,
		}

		for _, st := range sysResult.Hierarchy.Stars {
			lum := math.Max(1e-4, st.LumNum)
			hexCol := st.ColorHex
			if hexCol == "" {
				hexCol = "#ffffff"
			}
			rr, gg, bb := HexToRGB(hexCol)
			sumSectorR += lum * float64(rr)
			sumSectorG += lum * float64(gg)
			sumSectorB += lum * float64(bb)
			totalSectorLum += lum
		}

		systems = append(systems, sys)
		sysCopy := sys
		cells = append(cells, SectorHexCell{Col: c, Row: r, Coord: coord, System: &sysCopy})
	}

	var addedSMBH bool
	systems, cells, addedSMBH = prependSector2525SMBH(config, starGen, sectorWidth, sectorHeight, padding, usableW, usableH, systems, cells)
	if addedSMBH {
		remnantCount++
		multipleSystemCount++
		heavyMassCount++
	}

	integratedColorHex := "#60a5fa"
	if totalSectorLum > 0 {
		integratedColorHex = RGBToHex(
			JSRound(sumSectorR/totalSectorLum),
			JSRound(sumSectorG/totalSectorLum),
			JSRound(sumSectorB/totalSectorLum),
		)
		if config.Density > 1.0 {
			factor := math.Min(0.96, math.Pow((config.Density-1.0)/2.0, 0.85)*0.95)
			integratedColorHex = DesaturateToWhite(integratedColorHex, factor)
		}
	}

	hyperlanes := GenerateProceduralHyperlanes(systems, hexVertices)

	totalHexes := config.Columns * config.Rows
	occupiedHexes := len(systems)
	occupancyPct := 0.0
	if totalHexes > 0 {
		occupancyPct = RoundFixed((float64(occupiedHexes)/float64(totalHexes))*100, 1)
	}

	nonMsCount := 0
	for _, s := range systems {
		if IsNonMainSequenceSystem(s) {
			nonMsCount++
		}
	}

	hasNebula := false
	if config.HasNebula != nil {
		hasNebula = *config.HasNebula
	} else {
		hasNebula = config.MeanAge < 1.0 && config.Density >= 0.08
	}

	var nebula *SectorNebula
	if hasNebula {
		baseCol := config.GalaxyColorHex
		if baseCol == "" {
			baseCol = integratedColorHex
		}
		nebula = GenerateSectorNebula(config.Seed, sectorWidth, sectorHeight, config.MeanAge, true, baseCol)
	}

	outCfg := config
	outCfg.HasNebula = &hasNebula

	return SectorHexGridData{
		Config:             outCfg,
		SectorWidth:        sectorWidth,
		SectorHeight:       sectorHeight,
		ParsecWidth:        parsecWidth,
		ParsecHeight:       parsecHeight,
		Cells:              cells,
		Systems:            systems,
		Hyperlanes:         hyperlanes,
		IntegratedColorHex: integratedColorHex,
		HasNebula:          hasNebula,
		Nebula:             nebula,
		HexRadius:          hexRadius,
		HexCenterX:         hexCenterX,
		HexCenterY:         hexCenterY,
		HexPoints:          hexPoints,
		HexInnerPoints:     hexInnerPoints,
		HexVertices:        hexVertices,
		Stats: SectorStats{
			TotalHexes:          totalHexes,
			OccupiedHexes:       occupiedHexes,
			OccupancyPct:        occupancyPct,
			TotalStars:          len(systems),
			HyperlaneCount:      len(hyperlanes),
			OBCount:             obCount,
			AFCount:             afCount,
			GCount:              gCount,
			KMCount:             kmCount,
			RemnantCount:        remnantCount,
			MultipleSystemCount: multipleSystemCount,
			HeavyMassCount:      heavyMassCount,
			GiantCount:          giantCount,
			HabitableCount:      habitableCount,
			NonMsCount:          nonMsCount,
		},
	}
}

package sector

import (
	"fmt"
	"math"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// GenerateSectorHexGrid builds a full sector using the registered default StarGen.
func GenerateSectorHexGrid(config SectorHexConfig) SectorHexGridData {
	return generateSectorHexGrid(config, GetDefaultStarGen(), true)
}

// GenerateSectorHexGridFast builds a Stage 1 sector skeleton (stars, spectral types, colors,
// planetary nebulae, and hyperlanes) using the registered fast stars-only StarGen.
func GenerateSectorHexGridFast(config SectorHexConfig) SectorHexGridData {
	return generateSectorHexGrid(config, GetFastStarGen(), true)
}

// GenerateSectorHexGridWithStarGen mirrors generateSectorHexGrid in sectorHex.ts.
func GenerateSectorHexGridWithStarGen(config SectorHexConfig, starGen StarGenFunc) SectorHexGridData {
	return generateSectorHexGrid(config, starGen, false)
}

func generateSectorHexGrid(config SectorHexConfig, starGen StarGenFunc, allowParallel bool) SectorHexGridData {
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

	// Incremental 2D spatial grid with cellSize == minSpacing guarantees any point
	// closer than minDistSq sits inside the 3x3 neighborhood (100% exact parity).
	pMinX := hexCenterX - hexHalfW - 1
	pMinY := hexCenterY - hexHalfH - 1
	pInvCell := 1.0 / minSpacing
	pGridW := int(math.Floor((hexHalfW*2+2)*pInvCell)) + 2
	pGridH := int(math.Floor((hexHalfH*2+2)*pInvCell)) + 2
	pHeads := make([]int, pGridW*pGridH)
	for i := range pHeads {
		pHeads[i] = -1
	}
	pNext := make([]int, targetStarCount)
	pCellOf := func(x, y float64) (int, int) {
		cx := int(math.Floor((x - pMinX) * pInvCell))
		if cx < 0 {
			cx = 0
		} else if cx >= pGridW {
			cx = pGridW - 1
		}
		cy := int(math.Floor((y - pMinY) * pInvCell))
		if cy < 0 {
			cy = 0
		} else if cy >= pGridH {
			cy = pGridH - 1
		}
		return cx, cy
	}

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
			ccx, ccy := pCellOf(candX, candY)
			cy0, cy1 := ccy-1, ccy+1
			if cy0 < 0 {
				cy0 = 0
			}
			if cy1 >= pGridH {
				cy1 = pGridH - 1
			}
			cx0, cx1 := ccx-1, ccx+1
			if cx0 < 0 {
				cx0 = 0
			}
			if cx1 >= pGridW {
				cx1 = pGridW - 1
			}

			nearestSq := math.Inf(1)
			for cy := cy0; cy <= cy1; cy++ {
				rowOff := cy * pGridW
				for cx := cx0; cx <= cx1; cx++ {
					for pIdx := pHeads[rowOff+cx]; pIdx >= 0; pIdx = pNext[pIdx] {
						p := placedCoords[pIdx]
						dx := candX - p.X
						dy := candY - p.Y
						dSq := dx*dx + dy*dy
						if dSq < nearestSq {
							nearestSq = dSq
						}
					}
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
		px := JSRound(bestX)
		py := JSRound(bestY)
		pIdx := len(placedCoords)
		placedCoords = append(placedCoords, Point2D{X: px, Y: py})
		cx, cy := pCellOf(px, py)
		ci := cy*pGridW + cx
		pNext[pIdx] = pHeads[ci]
		pHeads[ci] = pIdx
	}

	jobs := make([]sectorStarJob, len(placedCoords))
	for i, pt := range placedCoords {
		c := int(math.Min(float64(config.Columns), math.Max(1, math.Floor(((pt.X-padding)/usableW)*float64(config.Columns))+1)))
		r := int(math.Min(float64(config.Rows), math.Max(1, math.Floor(((pt.Y-padding)/usableH)*float64(config.Rows))+1)))
		coord := FormatHexCoord(c, r)
		cellSeedNum := int(math.Floor(rng.Next()*8999)) + 1000
		jobs[i] = sectorStarJob{
			idx:      i,
			pt:       pt,
			col:      c,
			row:      r,
			coord:    coord,
			systemID: fmt.Sprintf("SYS-%s-%X", coord, cellSeedNum),
			isGiant:  i < numGiantSystems,
		}
	}

	outputs := runSectorStarJobs(jobs, config, starGen, hexRadius, padding, usableW, usableH, parsecWidth, parsecHeight, allowParallel)

	cells := make([]SectorHexCell, 0, targetStarCount+1)
	systems := make([]SectorHexSystem, 0, targetStarCount+1)

	var obCount, afCount, gCount, kmCount, remnantCount int
	var multipleSystemCount, heavyMassCount, giantCount, habitableCount int
	var sumSectorR, sumSectorG, sumSectorB, totalSectorLum float64

	for _, out := range outputs {
		switch out.spectralCat {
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
		if out.isMultiple {
			multipleSystemCount++
		}
		if out.isHeavyMass {
			heavyMassCount++
		}
		if out.isGiant {
			giantCount++
		}
		if out.isHabitable {
			habitableCount++
		}
		sumSectorR += out.sumR
		sumSectorG += out.sumG
		sumSectorB += out.sumB
		totalSectorLum += out.sumLum

		sys := out.sys
		systems = append(systems, sys)
		sysCopy := sys
		cells = append(cells, SectorHexCell{Col: sys.Col, Row: sys.Row, Coord: sys.Coord, System: &sysCopy})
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

package galaxy

import (
	"fmt"
	"math"

	"github.com/zookastro/backend-go/internal/engines/prng"
	"github.com/zookastro/backend-go/internal/engines/sector"
)

func buildCompactSceneBuffers(
	galaxyData GalaxyGridData,
	gridData *sector.SectorHexGridData,
	nodePositions3D []sector.Coordinates3D,
) (sector.Sector3DSceneData, []sector.SectorHyperlane) {
	systems := gridData.Systems
	hyperlanes := gridData.Hyperlanes
	cfg := galaxyData.Config

	systems3D := make([]sector.Sector3DSystemNode, len(systems))
	byID := make(map[string]sector.Sector3DSystemNode, len(systems))
	primaryCls := make([]sector.StarVisualClassification, len(systems))

	var totalStars, totalBH, totalGiants int
	for i, sys := range systems {
		pos := nodePositions3D[i]
		var hStars []sector.StarNode
		if sys.SysResult != nil {
			hStars = sys.SysResult.Hierarchy.Stars
		}
		sp, cat, col, teff, rad, mass := sys.PrimaryClass, "", sys.ColorHex, sys.Teff, 0.0, sys.PrimaryMass
		if mass == 0 {
			mass = sys.Mass
		}
		if len(hStars) > 0 {
			p := hStars[0]
			if p.SpectralType != "" {
				sp = p.SpectralType
			}
			cat = p.Category
			if p.ColorHex != "" {
				col = p.ColorHex
			}
			if p.Teff != 0 {
				teff = p.Teff
			}
			rad = p.Radius
			if p.Mass != 0 {
				mass = p.Mass
			}
		}
		isSMBH := sys.Mass > 999999
		pCls := sector.ClassifyStarVisual(sp, cat, col, teff, rad, mass, sys.IsGiantSystem, isSMBH)
		primaryCls[i] = pCls
		if pCls.IsBH || pCls.IsSMBH {
			totalBH++
		} else {
			totalStars++
		}

		for c := range sys.CompanionStars {
			comp := sys.CompanionStars[c]
			if c+1 < len(hStars) {
				comp = hStars[c+1]
			}
			cCol := comp.ColorHex
			if cCol == "" {
				cCol = sys.ColorHex
			}
			cTeff := comp.Teff
			if cTeff == 0 {
				cTeff = 4500
			}
			cMass := comp.Mass
			if cMass == 0 {
				cMass = 0.5
			}
			cCls := sector.ClassifyStarVisual(comp.SpectralType, comp.Category, cCol, cTeff, comp.Radius, cMass, false, false)
			if cCls.IsBH || cCls.IsSMBH {
				totalBH++
			} else {
				totalStars++
			}
		}
		if pCls.Kind == 5 || (pCls.Kind == 6 && sys.LumLsun > 40) {
			totalGiants++
		}

		pickRadius := 3.8
		if !isSMBH {
			lum := sys.LumLsun
			if lum == 0 {
				lum = 1
			}
			pickRadius = sector.Clamp(1.25+math.Log10(math.Max(0.1, lum)+1)*0.32, 1.2, 2.8)
		}
		node := sector.Sector3DSystemNode{
			System:     sys,
			X:          pos.X,
			Y:          pos.Y,
			Z:          pos.Z,
			PickRadius: pickRadius,
			IsSMBH:     pCls.IsSMBH,
			IsBH:       pCls.IsBH,
		}
		systems3D[i] = node
		byID[sys.ID] = node
	}

	starPositions := make([]float32, totalStars*3)
	starColors := make([]float32, totalStars*3)
	starSizes := make([]float32, totalStars)
	starKinds := make([]float32, totalStars)
	starSysIdx := make([]int32, totalStars)

	bhPositions := make([]float32, totalBH*3)
	bhColors := make([]float32, totalBH*3)
	bhSizes := make([]float32, totalBH)
	bhTilts := make([]float32, totalBH)
	bhSysIdx := make([]int32, totalBH)

	giantPositions := make([]float32, totalGiants*3)
	giantColors := make([]float32, totalGiants*3)
	giantSizes := make([]float32, totalGiants)
	giantSysIdx := make([]int32, totalGiants)

	dropStemPositions := make([]float32, len(systems3D)*6)
	var sPtr, bhPtr, gPtr, stemPtr int

	for i, node := range systems3D {
		sys := node.System
		var hStars []sector.StarNode
		if sys.SysResult != nil {
			hStars = sys.SysResult.Hierarchy.Stars
		}
		pCls := primaryCls[i]
		lum := sys.LumLsun
		if lum == 0 {
			lum = 1
		}
		lumLog := math.Log10(math.Max(0.01, lum) + 1)

		if pCls.IsBH || pCls.IsSMBH {
			bhPositions[bhPtr*3] = float32(node.X)
			bhPositions[bhPtr*3+1] = float32(node.Y)
			bhPositions[bhPtr*3+2] = float32(node.Z)
			bhColors[bhPtr*3] = float32(pCls.Color[0])
			bhColors[bhPtr*3+1] = float32(pCls.Color[1])
			bhColors[bhPtr*3+2] = float32(pCls.Color[2])
			bhSizes[bhPtr] = float32(pCls.Size * 0.9)
			if pCls.IsSMBH {
				bhTilts[bhPtr] = 0.35
			} else {
				bhTilts[bhPtr] = float32(math.Mod(float64(i)*1.37, math.Pi))
			}
			bhSysIdx[bhPtr] = int32(i)
			bhPtr++
		} else {
			starPositions[sPtr*3] = float32(node.X)
			starPositions[sPtr*3+1] = float32(node.Y)
			starPositions[sPtr*3+2] = float32(node.Z)
			starColors[sPtr*3] = float32(pCls.Color[0])
			starColors[sPtr*3+1] = float32(pCls.Color[1])
			starColors[sPtr*3+2] = float32(pCls.Color[2])
			starSizes[sPtr] = float32(pCls.Size * 0.78)
			starKinds[sPtr] = float32(pCls.Kind)
			starSysIdx[sPtr] = int32(i)
			sPtr++
		}

		for c := range sys.CompanionStars {
			comp := sys.CompanionStars[c]
			if c+1 < len(hStars) {
				comp = hStars[c+1]
			}
			ang := (float64(c)/math.Max(1, float64(len(sys.CompanionStars))))*math.Pi*2 + float64(i)*0.73
			offR := 0.85 + float64(c)*0.35
			offY := -0.3
			if c%2 == 0 {
				offY = 0.3
			}
			cCol := comp.ColorHex
			if cCol == "" {
				cCol = sys.ColorHex
			}
			cTeff := comp.Teff
			if cTeff == 0 {
				cTeff = 4500
			}
			cMass := comp.Mass
			if cMass == 0 {
				cMass = 0.5
			}
			cCls := sector.ClassifyStarVisual(comp.SpectralType, comp.Category, cCol, cTeff, comp.Radius, cMass, false, false)
			if cCls.IsBH || cCls.IsSMBH {
				bhPositions[bhPtr*3] = float32(node.X + math.Cos(ang)*offR)
				bhPositions[bhPtr*3+1] = float32(node.Y + offY)
				bhPositions[bhPtr*3+2] = float32(node.Z + math.Sin(ang)*offR)
				bhColors[bhPtr*3] = float32(cCls.Color[0])
				bhColors[bhPtr*3+1] = float32(cCls.Color[1])
				bhColors[bhPtr*3+2] = float32(cCls.Color[2])
				bhSizes[bhPtr] = float32(cCls.Size * 0.72)
				bhTilts[bhPtr] = float32(math.Mod(float64(i+c)*1.13, math.Pi))
				bhSysIdx[bhPtr] = int32(i)
				bhPtr++
			} else {
				starPositions[sPtr*3] = float32(node.X + math.Cos(ang)*offR)
				starPositions[sPtr*3+1] = float32(node.Y + offY)
				starPositions[sPtr*3+2] = float32(node.Z + math.Sin(ang)*offR)
				starColors[sPtr*3] = float32(cCls.Color[0])
				starColors[sPtr*3+1] = float32(cCls.Color[1])
				starColors[sPtr*3+2] = float32(cCls.Color[2])
				starSizes[sPtr] = float32(cCls.Size * 0.64)
				starKinds[sPtr] = float32(cCls.Kind)
				starSysIdx[sPtr] = int32(i)
				sPtr++
			}
		}

		if pCls.Kind == 5 || (pCls.Kind == 6 && sys.LumLsun > 40) {
			giantPositions[gPtr*3] = float32(node.X)
			giantPositions[gPtr*3+1] = float32(node.Y)
			giantPositions[gPtr*3+2] = float32(node.Z)
			giantColors[gPtr*3] = float32(pCls.Color[0])
			giantColors[gPtr*3+1] = float32(pCls.Color[1])
			giantColors[gPtr*3+2] = float32(pCls.Color[2])
			giantSizes[gPtr] = float32(sector.Clamp(8.2+lumLog*2.1, 9.0, 20.0))
			giantSysIdx[gPtr] = int32(i)
			gPtr++
		}

		dropStemPositions[stemPtr] = float32(node.X)
		dropStemPositions[stemPtr+1] = float32(node.Y)
		dropStemPositions[stemPtr+2] = float32(node.Z)
		dropStemPositions[stemPtr+3] = float32(node.X)
		dropStemPositions[stemPtr+4] = 0
		dropStemPositions[stemPtr+5] = float32(node.Z)
		stemPtr += 6
	}

	wormholeLanes, wormholePositions, wormholeColors, wormholeCount := buildCompactWormholes(cfg.Seed, gridData, systems3D)

	var validLanes []sector.SectorHyperlane
	for _, l := range hyperlanes {
		if _, ok1 := byID[l.SourceID]; ok1 {
			if _, ok2 := byID[l.TargetID]; ok2 {
				validLanes = append(validLanes, l)
			}
		}
	}
	hyperlanePositions := make([]float32, len(validLanes)*6)
	hyperlaneColors := make([]float32, len(validLanes)*6)
	lPtr := 0
	for _, lane := range validLanes {
		src := byID[lane.SourceID]
		tgt := byID[lane.TargetID]
		hyperlanePositions[lPtr*3] = float32(src.X)
		hyperlanePositions[lPtr*3+1] = float32(src.Y)
		hyperlanePositions[lPtr*3+2] = float32(src.Z)
		hyperlanePositions[(lPtr+1)*3] = float32(tgt.X)
		hyperlanePositions[(lPtr+1)*3+1] = float32(tgt.Y)
		hyperlanePositions[(lPtr+1)*3+2] = float32(tgt.Z)
		hyperlaneColors[lPtr*3] = 0.22
		hyperlaneColors[lPtr*3+1] = 0.68
		hyperlaneColors[lPtr*3+2] = 0.92
		hyperlaneColors[(lPtr+1)*3] = 0.22
		hyperlaneColors[(lPtr+1)*3+1] = 0.68
		hyperlaneColors[(lPtr+1)*3+2] = 0.92
		lPtr += 2
	}

	galaxyCloud := GenerateGalaxy3DPointCloud(galaxyData)

	return sector.Sector3DSceneData{
		Scale:              1,
		WorldRadius:        galaxyCloud.WorldRadius,
		Systems3D:          systems3D,
		StarPositions:      starPositions,
		StarColors:         starColors,
		StarSizes:          starSizes,
		StarKinds:          starKinds,
		StarSystemIndices:  starSysIdx,
		BHPositions:        bhPositions,
		BHColors:           bhColors,
		BHSizes:            bhSizes,
		BHTilts:            bhTilts,
		BHSystemIndices:    bhSysIdx,
		BHCount:            bhPtr,
		GiantPositions:     giantPositions,
		GiantColors:        giantColors,
		GiantSizes:         giantSizes,
		GiantSystemIndices: giantSysIdx,
		HyperlanePositions: hyperlanePositions,
		HyperlaneColors:    hyperlaneColors,
		HyperlaneCount:     len(validLanes),
		WormholePositions:  wormholePositions,
		WormholeColors:     wormholeColors,
		WormholeCount:      wormholeCount,
		DropStemPositions:  dropStemPositions,
		HexBorderPositions: []float32{},
		GasPositions:       galaxyCloud.GasPositions,
		GasColors:          galaxyCloud.GasColors,
		GasSizes:           galaxyCloud.GasSizes,
		GasSeeds:           galaxyCloud.GasSeeds,
		GasCount:           galaxyCloud.GasCount,
		DustPositions:      galaxyCloud.DustPositions,
		DustColors:         galaxyCloud.DustColors,
		DustSizes:          galaxyCloud.DustSizes,
		DustSeeds:          galaxyCloud.DustSeeds,
		DustCount:          galaxyCloud.DustCount,
	}, wormholeLanes
}

func buildCompactWormholes(
	seed int64,
	gridData *sector.SectorHexGridData,
	systems3D []sector.Sector3DSystemNode,
) ([]sector.SectorHyperlane, []float32, []float32, int) {
	var bhIndices []int
	for i, n := range systems3D {
		if n.IsBH || n.IsSMBH {
			bhIndices = append(bhIndices, i)
		}
	}
	if len(bhIndices) < 2 {
		return nil, []float32{}, []float32{}, 0
	}

	whRand := prng.NewMulberry32(uint32(seed) ^ 0x6b8b4567)
	shuffled := append([]int(nil), bhIndices...)
	for i := len(shuffled) - 1; i > 0; i-- {
		j := int(math.Floor(whRand.Next() * float64(i+1)))
		shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
	}
	var pairEdges [][2]int
	for i := 0; i+1 < len(shuffled); i += 2 {
		pairEdges = append(pairEdges, [2]int{shuffled[i], shuffled[i+1]})
	}
	if len(shuffled)%2 == 1 && len(shuffled) >= 3 {
		oddIdx := shuffled[len(shuffled)-1]
		partnerIdx := shuffled[0]
		for _, idx := range shuffled {
			if systems3D[idx].IsSMBH && idx != oddIdx {
				partnerIdx = idx
				break
			}
		}
		pairEdges = append(pairEdges, [2]int{oddIdx, partnerIdx})
	}

	lyPerPx := (gridData.ParsecWidth * 3.26156) / math.Max(1, gridData.SectorWidth)
	lanes := make([]sector.SectorHyperlane, 0, len(pairEdges))
	positions := make([]float32, len(pairEdges)*sector.WormholeArchSegments*6)
	colors := make([]float32, len(pairEdges)*sector.WormholeArchSegments*6)
	whPtr := 0

	for _, pair := range pairEdges {
		src := systems3D[pair[0]]
		tgt := systems3D[pair[1]]
		sysA, sysB := src.System, tgt.System
		az, bz := 0.0, 0.0
		if sysA.Z != nil {
			az = *sysA.Z
		}
		if sysB.Z != nil {
			bz = *sysB.Z
		}
		dx, dy, dz := sysB.X-sysA.X, sysB.Y-sysA.Y, bz-az
		lengthPx := math.Sqrt(dx*dx + dy*dy + dz*dz)
		lane := sector.SectorHyperlane{
			ID:          fmt.Sprintf("WH-%s-%s", sysA.Coord, sysB.Coord),
			SourceID:    sysA.ID,
			TargetID:    sysB.ID,
			SourceCoord: sysA.Coord,
			TargetCoord: sysB.Coord,
			X1:          sysA.X,
			Y1:          sysA.Y,
			X2:          sysB.X,
			Y2:          sysB.Y,
			LengthPx:    sector.RoundFixed(lengthPx, 1),
			LengthLy:    sector.RoundFixed(lengthPx*lyPerPx, 1),
			IsWormhole:  true,
		}
		lanes = append(lanes, lane)
		whPtr = sector.SampleWormholeArchSegments(
			sector.Coordinates3D{X: src.X, Y: src.Y, Z: src.Z},
			sector.Coordinates3D{X: tgt.X, Y: tgt.Y, Z: tgt.Z},
			lane.ID,
			positions,
			colors,
			whPtr,
			sector.WormholeArchSegments,
		)
	}
	return lanes, positions, colors, len(lanes)
}


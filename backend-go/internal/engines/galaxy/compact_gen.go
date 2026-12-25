package galaxy

import (
	"fmt"
	"math"

	"github.com/zookastro/backend-go/internal/engines/prng"
	"github.com/zookastro/backend-go/internal/engines/sector"
)

const (
	compactSVGHexRadius  = 28.0
	compactSVGRowSpacing = 42.0
)

var (
	compactSVGHexWidth   = math.Sqrt(3) * compactSVGHexRadius
	compactSVGColSpacing = compactSVGHexWidth

	compactGreekPrefix = []string{
		"Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta",
		"Iota", "Kappa", "Lambda", "Mu", "Nu", "Xi", "Omicron", "Pi",
		"Rho", "Sigma", "Tau", "Upsilon", "Phi", "Chi", "Psi", "Omega",
	}
	compactStarRoots = []string{
		"Aethel", "Boreal", "Cygni", "Dracon", "Eridan", "Fornax", "Gliese", "Helios",
		"Hyper", "Indus", "Juno", "Kepler", "Lyrae", "Mira", "Nadir", "Orion",
		"Polar", "Quasar", "Rigel", "Sirio", "Tauri", "Umbra", "Vega", "Wolf",
		"Xylar", "Zeph", "Altair", "Caelum", "Delph", "Elys", "Kael", "Nyx",
		"Ophir", "Pavo", "Pyro", "Rhea", "Sola", "Talos", "Vela", "Ymir",
	}
	compactStarSuffixes = []string{
		"is", "on", "ar", "us", "ia", "ex", "or", "en", "an", "ax", "ix", "um", "ea", "os",
	}
)

func sampleCompactMass(rand *prng.Mulberry32, density float64) float64 {
	u := rand.Next()
	if density > 0.45 && rand.Next() < math.Min(0.18, (density-0.35)*0.16) {
		return sector.RoundFixed(4.5+math.Pow(rand.Next(), 1.6)*26.0, 3)
	}
	if u < 0.06 {
		return sector.RoundFixed(0.04+rand.Next()*0.04, 3)
	}
	if u < 0.56 {
		return sector.RoundFixed(0.08+math.Pow(rand.Next(), 1.4)*0.42, 3)
	}
	if u < 0.80 {
		return sector.RoundFixed(0.50+rand.Next()*0.35, 3)
	}
	if u < 0.92 {
		return sector.RoundFixed(0.85+rand.Next()*0.45, 3)
	}
	if u < 0.975 {
		return sector.RoundFixed(1.30+rand.Next()*1.40, 3)
	}
	return sector.RoundFixed(2.70+math.Pow(rand.Next(), 2.0)*14.0, 3)
}

func generateCompactStarName(col, row int, rand *prng.Mulberry32) string {
	roll := rand.Next()
	if roll < 0.35 {
		pre := compactGreekPrefix[int(math.Floor(rand.Next()*float64(len(compactGreekPrefix))))]
		root := compactStarRoots[int(math.Floor(rand.Next()*float64(len(compactStarRoots))))]
		return pre + " " + root
	}
	if roll < 0.78 {
		root := compactStarRoots[int(math.Floor(rand.Next()*float64(len(compactStarRoots))))]
		suf := compactStarSuffixes[int(math.Floor(rand.Next()*float64(len(compactStarSuffixes))))]
		return root + suf
	}
	num := 100 + int(math.Floor(rand.Next()*899))
	return fmt.Sprintf("ZK-%02d%02d-%d", col, row, num)
}

// GenerateCompactGalaxy mirrors generateCompactGalaxy using the registered default StarGen.
func GenerateCompactGalaxy(galaxyData GalaxyGridData) CompactGalaxyResult {
	return GenerateCompactGalaxyWithStarGen(galaxyData, sector.GetDefaultStarGen())
}

// GenerateCompactGalaxyWithStarGen mirrors generateCompactGalaxy in compactGalaxyGen.ts.
func GenerateCompactGalaxyWithStarGen(galaxyData GalaxyGridData, starGen sector.StarGenFunc) CompactGalaxyResult {
	if starGen == nil {
		starGen = sector.GetDefaultStarGen()
	}
	cfg := galaxyData.Config
	sectors := galaxyData.Sectors

	sectorWidth := float64(cfg.Columns-1)*compactSVGColSpacing + compactSVGHexWidth*1.5 + 80
	sectorHeight := float64(cfg.Rows-1)*compactSVGRowSpacing + 2*compactSVGHexRadius + 80
	parsecWidth := cfg.RadiusKpc * 2000
	parsecHeight := cfg.RadiusKpc * 2000

	systems := make([]sector.SectorHexSystem, 0)
	nodePositions3D := make([]sector.Coordinates3D, 0)

	for _, s := range sectors {
		if cfg.Morphology == MorphologyEmpty || s.Density <= 0.005 {
			continue
		}
		rand := prng.NewMulberry32(uint32(s.Seed) ^ 0x4f1bbcdc)
		isCoreCell := s.Col == 25 && s.Row == 25

		wholeCount := int(math.Floor(s.Density))
		fracChance := s.Density - float64(wholeCount)
		spawnCount := wholeCount
		if rand.Next() < fracChance {
			spawnCount++
		}
		if spawnCount > 8 {
			spawnCount = 8
		}
		if isCoreCell && spawnCount < 1 {
			spawnCount = 1
		}
		if spawnCount <= 0 {
			continue
		}

		xOffset := 0.0
		if s.Row%2 == 1 {
			xOffset = compactSVGHexWidth * 0.5
		}
		svgCx := float64(s.Col-1)*compactSVGColSpacing + compactSVGHexRadius + xOffset + 40
		svgCy := float64(s.Row-1)*compactSVGRowSpacing + compactSVGHexRadius + 40
		worldCx, worldCz := SectorToWorldXZ(s.Col, s.Row, cfg.Columns, cfg.Rows)
		sigY := VerticalScaleHeight(s.RNorm, cfg.Morphology, cfg.CoreRadiusFraction)
		baseAngle := rand.Next() * math.Pi * 2

		sectorAge := sector.RoundFixed(sector.Clamp(s.MeanAge, 0.1, 12.8), 2)
		sectorFeh := sector.RoundFixed(sector.Clamp(s.MetallicityMean, -1.8, 0.55), 2)

		for k := 0; k < spawnCount; k++ {
			isCoreSMBH := isCoreCell && k == 0
			jAng, jMag := 0.0, 0.0
			if !isCoreSMBH {
				if spawnCount == 1 {
					jAng = rand.Next() * math.Pi * 2
					jMag = math.Sqrt(rand.Next()) * 0.42
				} else {
					jAng = baseAngle + (float64(k)/float64(spawnCount))*math.Pi*2 + (rand.Next()-0.5)*0.55
					jMag = 0.36 + rand.Next()*0.42
				}
			}

			svgX := sector.RoundFixed(svgCx+math.Cos(jAng)*jMag*compactSVGHexRadius, 1)
			svgY := sector.RoundFixed(svgCy+math.Sin(jAng)*jMag*compactSVGHexRadius, 1)

			wx := worldCx + math.Cos(jAng)*jMag*Galaxy3DHexRadius
			wz := worldCz + math.Sin(jAng)*jMag*Galaxy3DHexRadius
			wy := 0.0
			if !isCoreSMBH {
				wy = rand.NextGaussian() * sigY
			}

			mass := 1000000.0
			id := "COMPACT-2525-SMBH"
			coord := s.Coord
			name := "Sagittarius A* (Galactic SMBH)"
			if !isCoreSMBH {
				mass = sampleCompactMass(rand, s.Density)
				if k == 0 {
					id = fmt.Sprintf("CG-%d-%s", cfg.Seed, s.Coord)
				} else {
					id = fmt.Sprintf("CG-%d-%s-%d", cfg.Seed, s.Coord, k+1)
					coord = fmt.Sprintf("%s-%d", s.Coord, k+1)
				}
				name = generateCompactStarName(s.Col, s.Row, rand)
			}

			sysRes := starGen(sector.StarGenParams{
				SysMass:    mass,
				Age:        sectorAge,
				Feh:        sectorFeh,
				ID:         id,
				Name:       name,
				ForcedMult: "auto",
			})
			sys := sector.DeriveSectorSystemPropsFromSysResult(
				sysRes, s.Col, s.Row, svgX, svgY,
				sectorWidth, sectorHeight, parsecWidth, parsecHeight,
				id, name,
			)
			if k > 0 {
				sys.Coord = coord
			}
			zVal := 0.0
			if !isCoreSMBH {
				zVal = sector.RoundFixed(wy*(compactSVGHexRadius/Galaxy3DHexRadius), 1)
			}
			sys.Z = &zVal
			if isCoreSMBH {
				sys.InfluenceRadius = 36
				sys.GlowColor = "#a855f7"
			}

			systems = append(systems, sys)
			nodePositions3D = append(nodePositions3D, sector.Coordinates3D{X: wx, Y: wy, Z: wz})
		}
	}

	hyperlanes := sector.GenerateProceduralHyperlanes(systems, nil)
	hasNeb := cfg.Morphology != MorphologyEmpty
	gridConfig := sector.SectorHexConfig{
		Seed:             cfg.Seed,
		Name:             cfg.Name + " (Game Mode)",
		Columns:          cfg.Columns,
		Rows:             cfg.Rows,
		Density:          cfg.OverallDensityScale,
		MeanAge:          galaxyData.Stats.AvgAge,
		AgeSigma:         2.0,
		MetallicityMean:  galaxyData.Stats.AvgMetallicity,
		MetallicitySigma: 0.2,
		HasNebula:        &hasNeb,
	}

	gridData := sector.SectorHexGridData{
		Config:             gridConfig,
		SectorWidth:        sectorWidth,
		SectorHeight:       sectorHeight,
		ParsecWidth:        parsecWidth,
		ParsecHeight:       parsecHeight,
		Cells:              []sector.SectorHexCell{},
		Systems:            systems,
		Hyperlanes:         hyperlanes,
		IntegratedColorHex: sector.RecomputeSectorIntegratedColor(systems, 1.0),
		HasNebula:          hasNeb,
		Nebula:             nil,
		HexRadius:          math.Max(sectorWidth, sectorHeight) * 0.5,
		HexCenterX:         sectorWidth * 0.5,
		HexCenterY:         sectorHeight * 0.5,
		HexPoints:          "",
		HexInnerPoints:     "",
		HexVertices:        []sector.Point2D{},
		Stats:              sector.RecomputeSectorStats(systems, gridConfig, len(hyperlanes)),
	}

	sceneData, wormholeLanes := buildCompactSceneBuffers(galaxyData, &gridData, nodePositions3D)
	if len(wormholeLanes) > 0 {
		gridData.Hyperlanes = append(gridData.Hyperlanes, wormholeLanes...)
	}

	return CompactGalaxyResult{
		GridData:  gridData,
		SceneData: sceneData,
	}
}

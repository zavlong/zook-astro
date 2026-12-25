package galaxy

import (
	"math"

	"github.com/zookastro/backend-go/internal/engines/prng"
	"github.com/zookastro/backend-go/internal/engines/sector"
)

// GenerateGalaxy3DPointCloud mirrors generateGalaxy3DPointCloud in galaxy3DPointCloudGen.ts.
func GenerateGalaxy3DPointCloud(galaxyData GalaxyGridData) Galaxy3DPointCloudData {
	cfg := galaxyData.Config
	sectors := galaxyData.Sectors
	worldRadius := math.Max(float64(cfg.Columns)*colSpacing3D, float64(cfg.Rows)*rowSpacing3D) * 0.52

	starCounts := make([]int, len(sectors))
	gasCounts := make([]int, len(sectors))
	dustCounts := make([]int, len(sectors))
	var totalStars, totalGlows, totalNebula, totalGas, totalDust, totalGiants int

	isDiskGalaxy := cfg.Morphology == MorphologySpiral || cfg.Morphology == MorphologyBarredSpiral ||
		cfg.Morphology == MorphologyLenticular || cfg.Morphology == MorphologyRing

	for i, s := range sectors {
		if s.Density < 0.025 {
			continue
		}
		count := int(sector.Clamp(sector.JSRound(s.Density*14), 4, 36))
		starCounts[i] = count
		totalStars += count
		if s.HasNebula {
			totalGlows += 2
			totalNebula += 2
		} else {
			totalGlows++
		}
		totalGiants += len(s.GiantStars)

		if cfg.Morphology != MorphologyEmpty && s.Density >= 0.04 {
			gN := 2
			if s.Density >= 0.35 {
				gN = 3
			}
			if s.HasNebula {
				gN += 2
			}
			gasCounts[i] = gN
			totalGas += gN
		}

		if isDiskGalaxy && s.Density >= 0.24 && s.RNorm >= cfg.CoreRadiusFraction*0.92 {
			dN := 1
			if s.Density >= 0.58 {
				dN = 2
			}
			dustCounts[i] = dN
			totalDust += dN
		} else if cfg.Morphology == MorphologyIrregular && s.Density >= 0.24 {
			dustCounts[i] = 1
			totalDust++
		} else if cfg.Morphology == MorphologyElliptical && s.RNorm < 0.24 && s.Density >= 0.35 {
			dustCounts[i] = 1
			totalDust++
		}
	}

	extraCoreGlows, extraCoreGas, extraMidplaneDust := 0, 0, 0
	if cfg.Morphology != MorphologyEmpty {
		extraCoreGlows = 12
		extraCoreGas = 18
	}
	if isDiskGalaxy {
		extraMidplaneDust = 75
	}
	totalGlows += extraCoreGlows
	totalGas += extraCoreGas
	totalDust += extraMidplaneDust

	starPositions := make([]float32, totalStars*3)
	starColors := make([]float32, totalStars*3)
	starSizes := make([]float32, totalStars)
	glowPositions := make([]float32, totalGlows*3)
	glowColors := make([]float32, totalGlows*3)
	glowSizes := make([]float32, totalGlows)
	nebulaPositions := make([]float32, totalNebula*3)
	nebulaColors := make([]float32, totalNebula*3)
	nebulaSizes := make([]float32, totalNebula)
	gasPositions := make([]float32, totalGas*3)
	gasColors := make([]float32, totalGas*3)
	gasSizes := make([]float32, totalGas)
	gasSeeds := make([]float32, totalGas)
	dustPositions := make([]float32, totalDust*3)
	dustColors := make([]float32, totalDust*3)
	dustSizes := make([]float32, totalDust)
	dustSeeds := make([]float32, totalDust)
	giantPositions := make([]float32, totalGiants*3)
	giantColors := make([]float32, totalGiants*3)
	giantSizes := make([]float32, totalGiants)
	hexLinePositions := make([]float32, len(sectors)*12*3)

	var sPtr, gPtr, nPtr, gasPtr, dustPtr, giPtr, hPtr int

	coreRand := prng.NewMulberry32(uint32(cfg.Seed) ^ 0x9e3779b9)
	for k := 0; k < extraCoreGlows; k++ {
		gx, gz := coreRand.NextGaussianPair()
		gy, _ := coreRand.NextGaussianPair()
		spread := cfg.CoreRadiusFraction * worldRadius * 0.28
		yScale, cG, cB := 4.2, 0.78, 0.48
		if cfg.Morphology == MorphologyElliptical {
			yScale, cG, cB = 8.5, 0.72, 0.42
		}
		glowPositions[gPtr*3] = float32(gx * spread)
		glowPositions[gPtr*3+1] = float32(gy * yScale)
		glowPositions[gPtr*3+2] = float32(gz * spread)
		glowColors[gPtr*3] = 1.0
		glowColors[gPtr*3+1] = float32(cG)
		glowColors[gPtr*3+2] = float32(cB)
		glowSizes[gPtr] = float32(24 + coreRand.Next()*22)
		gPtr++
	}

	for k := 0; k < extraCoreGas; k++ {
		gx, gz := coreRand.NextGaussianPair()
		gy, _ := coreRand.NextGaussianPair()
		spread := cfg.CoreRadiusFraction * worldRadius * 0.34
		yScale := 3.6
		if cfg.Morphology == MorphologyElliptical {
			yScale = 9.5
		}
		gasPositions[gasPtr*3] = float32(gx * spread)
		gasPositions[gasPtr*3+1] = float32(gy * yScale)
		gasPositions[gasPtr*3+2] = float32(gz * spread)
		gasColors[gasPtr*3] = float32(0.96 + coreRand.Next()*0.04)
		gasColors[gasPtr*3+1] = float32(0.68 + coreRand.Next()*0.16)
		gasColors[gasPtr*3+2] = float32(0.36 + coreRand.Next()*0.2)
		gasSizes[gasPtr] = float32(30 + coreRand.Next()*22)
		gasSeeds[gasPtr] = float32(coreRand.Next() * 100.0)
		gasPtr++
	}

	dustBandRand := prng.NewMulberry32(uint32(cfg.Seed) ^ 0x517cc1b7)
	for k := 0; k < extraMidplaneDust; k++ {
		rNorm := 0.14 + math.Pow(dustBandRand.Next(), 0.9)*0.68
		theta := dustBandRand.Next() * math.Pi * 2
		rWorld := rNorm * worldRadius * 0.96
		g0, _ := dustBandRand.NextGaussianPair()
		yClamped := sector.Clamp(g0*0.38, -0.85, 0.85)
		dustPositions[dustPtr*3] = float32(math.Cos(theta) * rWorld)
		dustPositions[dustPtr*3+1] = float32(yClamped)
		dustPositions[dustPtr*3+2] = float32(math.Sin(theta) * rWorld)
		dustColors[dustPtr*3] = float32(0.025 + dustBandRand.Next()*0.032)
		dustColors[dustPtr*3+1] = float32(0.014 + dustBandRand.Next()*0.022)
		dustColors[dustPtr*3+2] = float32(0.018 + dustBandRand.Next()*0.026)
		dustSizes[dustPtr] = float32(8 + dustBandRand.Next()*6)
		dustSeeds[dustPtr] = float32(dustBandRand.Next() * 100.0)
		dustPtr++
	}

	for i, s := range sectors {
		cx, cz := SectorToWorldXZ(s.Col, s.Row, cfg.Columns, cfg.Rows)
		for e := 0; e < 6; e++ {
			a0 := float64(60*e-30) * math.Pi / 180.0
			a1 := float64(60*(e+1)-30) * math.Pi / 180.0
			hexLinePositions[hPtr] = float32(cx + Galaxy3DHexRadius*math.Cos(a0))
			hexLinePositions[hPtr+1] = 0.05
			hexLinePositions[hPtr+2] = float32(cz + Galaxy3DHexRadius*math.Sin(a0))
			hexLinePositions[hPtr+3] = float32(cx + Galaxy3DHexRadius*math.Cos(a1))
			hexLinePositions[hPtr+4] = 0.05
			hexLinePositions[hPtr+5] = float32(cz + Galaxy3DHexRadius*math.Sin(a1))
			hPtr += 6
		}

		starN := starCounts[i]
		if starN <= 0 {
			continue
		}

		rand := prng.NewMulberry32(uint32(s.Seed) ^ uint32(int64(i)*2654435761))
		cr, cg, cb := hexToRGB01(s.ColorHex)
		sigY := VerticalScaleHeight(s.RNorm, cfg.Morphology, cfg.CoreRadiusFraction)

		glowPositions[gPtr*3] = float32(cx + (rand.Next()-0.5)*1.6)
		g0, _ := rand.NextGaussianPair()
		glowPositions[gPtr*3+1] = float32(g0 * sigY * 0.45)
		glowPositions[gPtr*3+2] = float32(cz + (rand.Next()-0.5)*1.6)
		glowBright := math.Min(1.0, 0.24+s.Opacity*0.68)
		glowColors[gPtr*3] = float32(cr * glowBright)
		glowColors[gPtr*3+1] = float32(cg * glowBright)
		glowColors[gPtr*3+2] = float32(cb * glowBright)
		glowSizes[gPtr] = float32(10.5 + math.Min(16, s.Density*6.5))
		gPtr++

		if s.HasNebula {
			nr, ng, nb := mixSectorWithMagenta(cr, cg, cb, 0.62)
			glowPositions[gPtr*3] = float32(cx + (rand.Next()-0.5)*2.2)
			gy0, _ := rand.NextGaussianPair()
			glowPositions[gPtr*3+1] = float32(gy0 * sigY * 0.35)
			glowPositions[gPtr*3+2] = float32(cz + (rand.Next()-0.5)*2.2)
			glowColors[gPtr*3] = float32(nr)
			glowColors[gPtr*3+1] = float32(ng)
			glowColors[gPtr*3+2] = float32(nb)
			glowSizes[gPtr] = float32(16 + rand.Next()*8)
			gPtr++

			k0r, k0g, k0b := mixSectorWithMagenta(cr, cg, cb, 0.58)
			nebulaPositions[nPtr*3] = float32(cx + (rand.Next()-0.5)*1.4)
			ny0, _ := rand.NextGaussianPair()
			nebulaPositions[nPtr*3+1] = float32(ny0 * sigY * 0.28)
			nebulaPositions[nPtr*3+2] = float32(cz + (rand.Next()-0.5)*1.4)
			nebulaColors[nPtr*3] = float32(math.Min(1.0, k0r*1.12))
			nebulaColors[nPtr*3+1] = float32(math.Min(1.0, k0g*1.12))
			nebulaColors[nPtr*3+2] = float32(math.Min(1.0, k0b*1.12))
			nebulaSizes[nPtr] = float32(12.5 + rand.Next()*5.0)
			nPtr++

			k1r, k1g, k1b := mixSectorWithMagenta(cr, cg, cb, 0.72)
			nebulaPositions[nPtr*3] = float32(cx + (rand.Next()-0.5)*2.8)
			ny1, _ := rand.NextGaussianPair()
			nebulaPositions[nPtr*3+1] = float32(ny1 * sigY * 0.38)
			nebulaPositions[nPtr*3+2] = float32(cz + (rand.Next()-0.5)*2.8)
			nebulaColors[nPtr*3] = float32(k1r)
			nebulaColors[nPtr*3+1] = float32(k1g)
			nebulaColors[nPtr*3+2] = float32(k1b)
			nebulaSizes[nPtr] = float32(20.5 + rand.Next()*8.5)
			nPtr++
		}

		if gasN := gasCounts[i]; gasN > 0 {
			baseGasCount := gasN
			if s.HasNebula {
				baseGasCount -= 2
			}
			isOuterYoung := s.RNorm > 0.45 && s.MeanAge < 6.0
			isInnerCore := s.RNorm < 0.25
			tintR, tintG, tintB, mixAmt := cr, cg, cb, 0.0
			if isOuterYoung {
				tintR, tintG, tintB, mixAmt = 0.38, 0.78, 1.0, 0.48
			} else if isInnerCore {
				tintR, tintG, tintB, mixAmt = 1.0, 0.74, 0.36, 0.42
			}
			baseR := cr*(1-mixAmt) + tintR*mixAmt
			baseG := cg*(1-mixAmt) + tintG*mixAmt
			baseB := cb*(1-mixAmt) + tintB*mixAmt
			gasBoost := math.Min(1.0, 0.38+s.Density*0.62)

			for g := 0; g < baseGasCount; g++ {
				gasPositions[gasPtr*3] = float32(cx + (rand.Next()-0.5)*Galaxy3DHexRadius*1.9)
				gy, _ := rand.NextGaussianPair()
				gasPositions[gasPtr*3+1] = float32(gy * sigY * 0.42)
				gasPositions[gasPtr*3+2] = float32(cz + (rand.Next()-0.5)*Galaxy3DHexRadius*1.9)
				j := (rand.Next() - 0.5) * 0.14
				gasColors[gasPtr*3] = float32(sector.Clamp((baseR+j)*gasBoost, 0.05, 1.0))
				gasColors[gasPtr*3+1] = float32(sector.Clamp((baseG+j*0.5)*gasBoost, 0.05, 1.0))
				gasColors[gasPtr*3+2] = float32(sector.Clamp((baseB-j*0.5)*gasBoost, 0.05, 1.0))
				gasSizes[gasPtr] = float32(14 + rand.Next()*11 + math.Min(5, s.Density*5))
				gasSeeds[gasPtr] = float32(rand.Next() * 100.0)
				gasPtr++
			}
			if s.HasNebula {
				for g := 0; g < 2; g++ {
					gasPositions[gasPtr*3] = float32(cx + (rand.Next()-0.5)*Galaxy3DHexRadius*2.2)
					gy, _ := rand.NextGaussianPair()
					gasPositions[gasPtr*3+1] = float32(gy * sigY * 0.42)
					gasPositions[gasPtr*3+2] = float32(cz + (rand.Next()-0.5)*Galaxy3DHexRadius*2.2)
					mw := 0.72
					if g == 0 {
						mw = 0.56
					}
					pr, pg, pb := mixSectorWithMagenta(baseR, baseG, baseB, mw)
					gasColors[gasPtr*3] = float32(pr)
					gasColors[gasPtr*3+1] = float32(pg)
					gasColors[gasPtr*3+2] = float32(pb)
					gasSizes[gasPtr] = float32(20 + rand.Next()*14)
					gasSeeds[gasPtr] = float32(rand.Next() * 100.0)
					gasPtr++
				}
			}
		}

		if dustN := dustCounts[i]; dustN > 0 {
			sigYDust := 0.75 + 0.55*math.Exp(-s.RNorm*2.2)
			if cfg.Morphology == MorphologyIrregular {
				sigYDust = 2.6
			} else if cfg.Morphology == MorphologyElliptical {
				sigYDust = 1.6
			}
			cosOff, sinOff := 1.0, 0.0
			if isDiskGalaxy {
				cosOff = math.Cos(-0.07)
				sinOff = math.Sin(-0.07)
			}
			dustCx := cx*cosOff - cz*sinOff
			dustCz := cx*sinOff + cz*cosOff
			for d := 0; d < dustN; d++ {
				dustPositions[dustPtr*3] = float32(dustCx + (rand.Next()-0.5)*Galaxy3DHexRadius*1.8)
				dy, _ := rand.NextGaussianPair()
				dustPositions[dustPtr*3+1] = float32(dy * sigYDust)
				dustPositions[dustPtr*3+2] = float32(dustCz + (rand.Next()-0.5)*Galaxy3DHexRadius*1.8)
				dustColors[dustPtr*3] = float32(0.025 + rand.Next()*0.035)
				dustColors[dustPtr*3+1] = float32(0.014 + rand.Next()*0.02)
				dustColors[dustPtr*3+2] = float32(0.018 + rand.Next()*0.024)
				dustSizes[dustPtr] = float32(8 + rand.Next()*7)
				dustSeeds[dustPtr] = float32(rand.Next() * 100.0)
				dustPtr++
			}
		}

		for k := 0; k < starN; k++ {
			ang := rand.Next() * math.Pi * 2
			rad := math.Sqrt(rand.Next()) * Galaxy3DHexRadius * 1.08
			gy, _ := rand.NextGaussianPair()
			starPositions[sPtr*3] = float32(cx + math.Cos(ang)*rad)
			starPositions[sPtr*3+1] = float32(gy * sigY)
			starPositions[sPtr*3+2] = float32(cz + math.Sin(ang)*rad)

			tempJitter := (rand.Next() - 0.5) * 0.22
			lum := 0.58 + rand.Next()*0.42
			starColors[sPtr*3] = float32(sector.Clamp((cr+tempJitter)*lum, 0.1, 1.0))
			starColors[sPtr*3+1] = float32(sector.Clamp((cg+tempJitter*0.35)*lum, 0.1, 1.0))
			starColors[sPtr*3+2] = float32(sector.Clamp((cb-tempJitter)*lum, 0.1, 1.0))

			if rand.Next() > 0.94 {
				starSizes[sPtr] = float32(3.2 + rand.Next()*1.8)
			} else {
				starSizes[sPtr] = float32(1.3 + rand.Next()*1.4)
			}
			sPtr++
		}

		for _, gs := range s.GiantStars {
			gr, gg, gb := hexToRGB01(gs.ColorHex)
			scaleOff := Galaxy3DHexRadius / 28.0
			giantPositions[giPtr*3] = float32(cx + gs.RelX*scaleOff)
			gy, _ := rand.NextGaussianPair()
			giantPositions[giPtr*3+1] = float32(gy * sigY * 0.3)
			giantPositions[giPtr*3+2] = float32(cz + gs.RelY*scaleOff)
			giantColors[giPtr*3] = float32(math.Min(1, gr*1.15))
			giantColors[giPtr*3+1] = float32(math.Min(1, gg*1.15))
			giantColors[giPtr*3+2] = float32(math.Min(1, gb*1.15))
			giantSizes[giPtr] = float32(5.5 + math.Min(5.0, gs.Size*1.1))
			giPtr++
		}
	}

	return Galaxy3DPointCloudData{
		StarPositions:    starPositions,
		StarColors:       starColors,
		StarSizes:        starSizes,
		GlowPositions:    glowPositions,
		GlowColors:       glowColors,
		GlowSizes:        glowSizes,
		NebulaPositions:  nebulaPositions,
		NebulaColors:     nebulaColors,
		NebulaSizes:      nebulaSizes,
		GasPositions:     gasPositions,
		GasColors:        gasColors,
		GasSizes:         gasSizes,
		GasSeeds:         gasSeeds,
		DustPositions:    dustPositions,
		DustColors:       dustColors,
		DustSizes:        dustSizes,
		DustSeeds:        dustSeeds,
		GiantPositions:   giantPositions,
		GiantColors:      giantColors,
		GiantSizes:       giantSizes,
		HexLinePositions: hexLinePositions,
		StarCount:        totalStars,
		GlowCount:        totalGlows,
		NebulaCount:      nPtr,
		GasCount:         gasPtr,
		DustCount:        dustPtr,
		GiantCount:       totalGiants,
		WorldRadius:      worldRadius,
	}
}

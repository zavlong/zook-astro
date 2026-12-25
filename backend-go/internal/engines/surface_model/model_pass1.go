package surface_model

import "math"

func (b *modelBuildCtx) fbmOct(n int) int {
	if b.iconFastMode {
		if n-1 < 2 {
			return 2
		}
		return n - 1
	}
	return n
}

func (b *modelBuildCtx) runPass1() {
	plateScores := make([]float64, b.platesCount)

	for y := 0; y < gridHeight; {
		lat := float64(90 - y)
		latRad := (lat * math.Pi) / 180.0
		phi := ((90.0 - lat) * math.Pi) / 180.0
		sinPhi := math.Sin(phi)
		cosPhi := math.Cos(phi)

		for x := 0; x < gridWidth; x += b.pass1Step {
			lon := float64(x - 180)
			idx := y*gridWidth + x

			if b.isNoSurface {
				b.evalNoSurfaceCell(idx, lat, lon, latRad)
				continue
			}

			theta := (lon * math.Pi) / 180.0
			nx := sinPhi * math.Cos(theta)
			ny := cosPhi
			nz := sinPhi * math.Sin(theta)

			tectonicOffset := 0.0
			if b.platesCount > 0 {
				tectonicOffset = b.evalTectonicOffset(idx, lat, lon, nx, ny, nz, plateScores)
			}

			var baseElev float64
			if b.isDeepWaterOrIceShell {
				macroGlacial := sphericalFbm(lat*0.75, lon*0.75, b.seed+19, b.fbmOct(4))
				mesoGlacial := sphericalFbm(lat*1.85, lon*1.85, b.seed+83, b.fbmOct(3))
				baseElev = macroGlacial*0.72 + mesoGlacial*0.28
			} else {
				macroContinents := sphericalFbm(lat*0.85, lon*0.85, b.seed, b.fbmOct(5))
				mesoHills := sphericalFbm(lat*2.3, lon*2.3, b.seed+73, b.fbmOct(4))
				rawRidge := math.Max(0, 1.0-math.Abs(sphericalFbm(lat*1.65, lon*1.65, b.seed+499, b.fbmOct(4))-0.5)*3.4)
				ridgeChains := rawRidge * rawRidge * (3.0 - 2.0*rawRidge)
				baseElev = macroContinents*0.64 + mesoHills*0.24 + ridgeChains*0.12 + tectonicOffset*0.30
				if len(b.craters) > 0 {
					topoSmoothing := clampF(1.02/math.Pow(b.craterProminence, 0.48), 0.45, 1.0)
					baseElev = 0.5 + (baseElev-0.5)*topoSmoothing
				}
			}

			b.rawBaseElevGrid[idx] = float32(baseElev)
			if baseElev < b.rawBaseMin {
				b.rawBaseMin = baseElev
			}
			if baseElev > b.rawBaseMax {
				b.rawBaseMax = baseElev
			}

			if len(b.craters) > 0 && !b.isDeepWaterOrIceShell {
				b.evalCraters(idx, nx, ny, nz)
			}
			if len(b.surfaceCracks) > 0 {
				b.evalSurfaceCracks(idx, lat, lon, nx, ny, nz)
			}
			if len(b.volcanoes) > 0 {
				b.evalVolcanoes(idx, nx, ny, nz)
			}
		}

		if y < gridHeight-1 && y+b.pass1Step >= gridHeight {
			y = gridHeight - 1
		} else {
			y += b.pass1Step
		}
	}

	if b.pass1Step > 1 {
		b.interpolatePass1Grids()
	}
}

func (b *modelBuildCtx) evalNoSurfaceCell(idx int, lat, lon, latRad float64) {
	baseFreq := 14.0
	if b.isSupercritical {
		baseFreq = 9.0
	} else if b.isIceGiant {
		baseFreq = 8.0
	}
	bandFreq := baseFreq * b.ggBandFreqScale
	swirl := sphericalFbm(lat*1.4, lon*0.9, b.seed+701, b.fbmOct(4))
	fineSwirl := sphericalFbm(lat*3.2, lon*2.4, b.seed+1103, b.fbmOct(3))

	deflectedLatRad := latRad
	bestStormInt := 0.0
	bestStormCode := 0.0
	stormCloudMod := 0.0

	for _, st := range b.ggStorms {
		dLatRaw := lat - st.lat
		dLonRaw := math.Mod(lon-st.lon+540.0, 360.0) - 180.0
		if math.Abs(dLatRaw) > st.ryLat*2.8 || math.Abs(dLonRaw) > st.rxLon*4.2 {
			continue
		}

		dLat := dLatRaw + (swirl-0.5)*st.ryLat*0.28
		dLon := dLonRaw + (fineSwirl-0.5)*st.rxLon*0.25
		nx := dLon / st.rxLon
		ny := dLat / st.ryLat
		rNorm := math.Hypot(nx, ny)

		if rNorm < 2.2 {
			deflectEnv := math.Exp(-rNorm*rNorm*0.65) * st.strength
			sign := -1.0
			if dLatRaw >= 0 {
				sign = 1.0
			}
			deflectedLatRad += (sign * deflectEnv * 0.14) / math.Max(1.0, bandFreq*0.12)
		}

		if rNorm < 1.32 {
			theta := math.Atan2(ny, nx)
			spiralArms := math.Sin(theta*2.0+st.spinDir*rNorm*8.5+swirl*3.8+fineSwirl*2.2)*0.5 + 0.5
			coreDome := 0.0
			if rNorm < 0.92 {
				coreDome = math.Pow(1.0-rNorm/0.92, 1.35)
			}
			collarRing := math.Exp(-math.Pow((rNorm-0.84)/0.19, 2))

			if st.isGreatOval {
				ovalInt := math.Min(1.0, (coreDome*(0.76+0.24*spiralArms)+collarRing*0.62)*st.strength)
				if ovalInt > bestStormInt {
					bestStormInt = ovalInt
					if rNorm < 0.78 {
						bestStormCode = 0.85
					} else {
						bestStormCode = 0.62
					}
				}
				eyeBoost := 0.0
				if rNorm < 0.28 {
					eyeBoost = 0.12
				}
				stormCloudMod += coreDome*(0.22+0.28*spiralArms) - collarRing*0.18 + eyeBoost
			} else {
				plumePulse := math.Sin(theta*3.0-st.spinDir*rNorm*6.5+fineSwirl*4.5)*0.5 + 0.5
				supercellInt := math.Min(1.0, (coreDome*(0.72+0.28*plumePulse)+collarRing*0.45)*st.strength)
				if supercellInt > bestStormInt {
					bestStormInt = supercellInt
					bestStormCode = 0.42
				}
				stormCloudMod += coreDome * (0.32 + 0.22*plumePulse)
			}
		}

		wakeDist := (dLonRaw * st.wakeDir) / st.rxLon
		if wakeDist > 0.75 && wakeDist < 3.8 && math.Abs(ny) < 1.25 {
			wakeDecay := (1.0 - (wakeDist-0.75)/3.05) * math.Max(0, 1.0-math.Abs(ny)/1.25)
			wakeEddy := math.Sin(wakeDist*5.2+ny*3.6+swirl*5.0+fineSwirl*3.0)*0.5 + 0.5
			wakeInt := wakeDecay * (0.35 + 0.65*wakeEddy) * 0.68 * st.strength
			if wakeInt > bestStormInt {
				bestStormInt = wakeInt
				if st.isGreatOval {
					bestStormCode = 0.58
				} else {
					bestStormCode = 0.38
				}
			}
			stormCloudMod += wakeDecay * (wakeEddy - 0.45) * 0.36
		}
	}

	absLat := math.Abs(lat)
	if absLat > 71.0 {
		lonRad := (lon * math.Pi) / 180.0
		polyWave := math.Sin(lonRad*6.0+b.ggBandPhase) * 1.8
		polarDist := (absLat - (73.5 + polyWave)) / 15.0
		if polarDist > 0 {
			polarSwirl := math.Sin(lonRad*8.0-polarDist*9.0+swirl*4.2)*0.5 + 0.5
			polarInt := math.Min(0.85, polarDist*(0.65+0.35*polarSwirl))
			if polarInt > bestStormInt {
				bestStormInt = polarInt
				bestStormCode = 0.20
			}
			stormCloudMod += polarDist * (polarSwirl - 0.5) * 0.32
		}
	}

	ggTiltDamp := 1.0 - 0.35*b.obliquityProfile.InversionBlend
	rawJetWave := math.Sin(deflectedLatRad*bandFreq+b.ggBandPhase+(swirl-0.5)*3.6)*0.5 + 0.5
	jetWave := 0.5 + (rawJetWave-0.5)*ggTiltDamp
	fineBands := math.Cos(deflectedLatRad*bandFreq*2.1-b.ggBandPhase*0.6-swirl*2.4) * 0.22 * ggTiltDamp
	polarHoodBoost := 0.0
	if b.obliquityProfile.InversionBlend > 0.01 {
		polarHoodBoost = math.Max(0, (absLat-48.0)/42.0) * 0.14 * b.obliquityProfile.InversionBlend
	}

	b.cloudGrid[idx] = float32(clampF(jetWave*0.72+fineBands+swirl*0.28+stormCloudMod+polarHoodBoost, 0, 1))
	b.fractureGrid[idx] = float32(bestStormInt)
	b.craterGrid[idx] = float32(bestStormCode)
	b.hypsometry[idx] = 0.5
}

func (b *modelBuildCtx) evalTectonicOffset(idx int, lat, lon, nx, ny, nz float64, plateScores []float64) float64 {
	boundaryWarpA := (sphericalFbm(lat*1.15, lon*1.15, b.seed+211, b.fbmOct(3)) - 0.5) * 0.18
	boundaryWarpB := 0.0
	if !b.iconFastMode {
		boundaryWarpB = (sphericalFbm(lat*2.4, lon*2.4, b.seed+263, 2) - 0.5) * 0.05
	}
	bestPlate, secondPlate := 0, 0
	bestScore, secondScore := -1e9, -1e9

	for p := 0; p < b.platesCount; p++ {
		pc := b.plateCenters[p]
		pJitter := (sphericalFbm(lat*1.05+float64(p*19), lon*1.05-float64(p*23), b.seed+101+uint32(p*37), b.fbmOct(3)) - 0.5) * 0.13
		score := nx*pc.cx + ny*pc.cy + nz*pc.cz + pJitter + boundaryWarpA*0.35 + boundaryWarpB*0.2
		plateScores[p] = score
		if score > bestScore {
			secondScore = bestScore
			secondPlate = bestPlate
			bestScore = score
			bestPlate = p
		} else if score > secondScore {
			secondScore = score
			secondPlate = p
		}
	}
	b.tectonicPlateGrid[idx] = uint8(bestPlate)

	if b.isDeepWaterOrIceShell {
		return 0
	}

	weightSum := 0.0
	blendedBuoyancy := 0.0
	for p := 0; p < b.platesCount; p++ {
		w := math.Exp((plateScores[p] - bestScore) * 5.2)
		weightSum += w
		blendedBuoyancy += b.plateCenters[p].baseBuoyancy * w
	}
	tectonicOffset := b.plateCenters[bestPlate].baseBuoyancy
	if weightSum > 0 {
		tectonicOffset = blendedBuoyancy / weightSum
	}

	p1 := b.plateCenters[bestPlate]
	p2 := b.plateCenters[secondPlate]
	borderDist := math.Max(0, bestScore-secondScore)
	boundaryProximity := math.Exp(-math.Pow(borderDist/0.12, 2))
	if boundaryProximity > 0.01 {
		dx := p2.cx - p1.cx
		dy := p2.cy - p1.cy
		dz := p2.cz - p1.cz
		dvx := p1.vx - p2.vx
		dvy := p1.vy - p2.vy
		dvz := p1.vz - p2.vz
		convergence := clampF(dx*dvx+dy*dvy+dz*dvz, -1, 1)
		rawFold := math.Max(0, 1.0-math.Abs(sphericalFbm(lat*1.9, lon*1.9, b.seed+499, b.fbmOct(4))-0.5)*3.2)
		orogenyFold := rawFold * rawFold * (3.0 - 2.0*rawFold)
		signedSide := math.Tanh(borderDist/0.075) * math.Tanh((p1.baseBuoyancy-p2.baseBuoyancy)*8.0)
		meanCont := 0.0
		if p1.isContinental {
			meanCont += 0.5
		}
		if p2.isContinental {
			meanCont += 0.5
		}
		if convergence > 0 {
			symUplift := (0.04 + 0.07*orogenyFold) * (0.45 + 0.55*meanCont)
			asymDip := signedSide * (0.045 + 0.035*orogenyFold)
			tectonicOffset += boundaryProximity * convergence * (symUplift + asymDip)
		} else {
			riftProfile := meanCont*-0.045 + (1.0-meanCont)*(0.035*orogenyFold)
			tectonicOffset += boundaryProximity * math.Abs(convergence) * riftProfile
		}
	}
	return tectonicOffset
}

func (b *modelBuildCtx) evalCraters(idx int, nx, ny, nz float64) {
	craterDelta := 0.0
	craterIntensity := 0.0
	for _, c := range b.craters {
		dot := nx*c.cx + ny*c.cy + nz*c.cz
		if dot > c.cosMaxRadius {
			angDist := math.Acos(clampF(dot, -1, 1))
			u := angDist / c.radiusRad
			if u < 0.85 {
				bowlNorm := u / 0.85
				delta := -c.depth * (1.0 - math.Pow(bowlNorm, 2.2))
				if c.hasCentralPeak && u < 0.24 {
					peakNorm := 1.0 - u/0.24
					delta += c.depth * 0.58 * peakNorm * peakNorm
					craterIntensity = math.Max(craterIntensity, peakNorm*0.95*math.Pow(b.craterProminence, 0.55))
				} else {
					craterIntensity = math.Max(craterIntensity, (0.35+bowlNorm*0.45)*(c.depth/0.14)*math.Pow(b.craterProminence, 0.5))
				}
				craterDelta += delta
			} else if u < 1.28 {
				rimFactor := 0.0
				if u <= 1.0 {
					rimFactor = (u - 0.85) / 0.15
				} else {
					ejectaNorm := 1.0 - (u-1.0)/0.28
					rimFactor = ejectaNorm * ejectaNorm
				}
				craterDelta += c.depth * 0.52 * rimFactor
				craterIntensity = math.Max(craterIntensity, rimFactor*1.15*math.Pow(b.craterProminence, 0.6))
			}
		}
	}
	b.craterDeltaGrid[idx] = float32(craterDelta)
	b.craterGrid[idx] = float32(math.Min(1.8, craterIntensity))
}

func (b *modelBuildCtx) evalSurfaceCracks(idx int, lat, lon, nx, ny, nz float64) {
	crackDelta := 0.0
	crackIntensity := 0.0
	for _, ic := range b.surfaceCracks {
		rawPlaneDist := nx*ic.px + ny*ic.py + nz*ic.pz - ic.planeOffset
		if math.Abs(rawPlaneDist) < ic.halfWidthRad*2.5+ic.warpAmp*1.6 {
			projU := nx*ic.ux + ny*ic.uy + nz*ic.uz
			projV := nx*ic.vx + ny*ic.vy + nz*ic.vz
			alpha := math.Atan2(projV, projU)
			absAlpha := math.Abs(alpha)
			if absAlpha < ic.arcHalfSpanRad {
				taper := math.Min(1.0, (ic.arcHalfSpanRad-absAlpha)/0.20)
				warp := ic.warpAmp*math.Sin(alpha*ic.warpFreq+ic.warpPhase) +
					ic.warpAmp*0.45*math.Cos(alpha*ic.warpFreq*2.3-ic.warpPhase)
				d := math.Abs(rawPlaneDist - warp)
				w := d / ic.halfWidthRad
				if w < 1.0 {
					chasm := 1.0 - w
					crackDelta -= ic.depth * taper * math.Pow(chasm, 1.5)
					crackIntensity = math.Max(crackIntensity, chasm*taper)
				} else if w < 2.15 {
					ridgeNorm := 1.0 - math.Abs(w-1.38)/0.77
					if ridgeNorm > 0 {
						crackDelta += ic.depth * 0.36 * taper * ridgeNorm * ridgeNorm
					}
				}
			}
		}
	}
	if !b.iconFastMode {
		crevasseField := math.Abs(sphericalFbm(lat*2.4, lon*2.4, b.seed+1319, 3) - 0.5)
		if crevasseField < 0.018 {
			fineIntensity := (1.0 - crevasseField/0.018) * 0.65
			crackDelta -= 0.065 * fineIntensity
			crackIntensity = math.Max(crackIntensity, fineIntensity)
		}
	}
	b.crackDeltaGrid[idx] = float32(crackDelta)
	b.fractureGrid[idx] = float32(math.Min(1.5, crackIntensity))
}

func (b *modelBuildCtx) evalVolcanoes(idx int, nx, ny, nz float64) {
	volcDelta := 0.0
	volcVal := 0.0
	for _, v := range b.volcanoes {
		dot := nx*v.cx + ny*v.cy + nz*v.cz
		if dot > v.cosConeRadius {
			angDist := math.Acos(clampF(dot, -1, 1))
			u := angDist / v.coneRadiusRad
			if u < 1.0 {
				if u < 0.24 {
					calderaNorm := u / 0.24
					volcDelta += v.coneHeight * (0.76 + 0.24*calderaNorm*calderaNorm)
					volcVal = math.Max(volcVal, 1.5+(1.0-calderaNorm)*0.5)
				} else {
					slopeNorm := 1.0 - (u-0.24)/0.76
					volcDelta += v.coneHeight * math.Pow(slopeNorm, 1.55)
					volcVal = math.Max(volcVal, slopeNorm*0.95)
				}
			}
		}
	}
	if volcVal > 0 {
		b.volcDeltaGrid[idx] = float32(volcDelta)
		b.volcanoGrid[idx] = float32(volcVal)
	}
}

func (b *modelBuildCtx) interpolatePass1Grids() {
	step := b.pass1Step
	for y0 := 0; y0 < gridHeight-1; y0 += step {
		y1 := y0 + step
		if y1 > gridHeight-1 {
			y1 = gridHeight - 1
		}
		ySpan := float64(y1 - y0)
		for x0 := 0; x0 < gridWidth; x0 += step {
			x1 := (x0 + step) % gridWidth
			i00, i10, i01, i11 := y0*gridWidth+x0, y0*gridWidth+x1, y1*gridWidth+x0, y1*gridWidth+x1
			for dy := 0; dy <= y1-y0; dy++ {
				fy := float64(dy) / ySpan
				yRow := (y0 + dy) * gridWidth
				for dx := 0; dx < step; dx++ {
					if (dy == 0 || dy == y1-y0) && dx == 0 {
						continue
					}
					fx := float64(dx) / float64(step)
					w00, w10, w01, w11 := (1-fx)*(1-fy), fx*(1-fy), (1-fx)*fy, fx*fy
					idx := yRow + x0 + dx
					lerpG := func(g []float32) float32 {
						return float32(float64(g[i00])*w00 + float64(g[i10])*w10 + float64(g[i01])*w01 + float64(g[i11])*w11)
					}
					if b.isNoSurface {
						b.cloudGrid[idx] = lerpG(b.cloudGrid)
						b.fractureGrid[idx] = lerpG(b.fractureGrid)
						b.craterGrid[idx] = lerpG(b.craterGrid)
						b.hypsometry[idx] = 0.5
					} else {
						b.rawBaseElevGrid[idx] = lerpG(b.rawBaseElevGrid)
						b.craterDeltaGrid[idx] = lerpG(b.craterDeltaGrid)
						b.crackDeltaGrid[idx] = lerpG(b.crackDeltaGrid)
						b.volcDeltaGrid[idx] = lerpG(b.volcDeltaGrid)
						b.craterGrid[idx] = lerpG(b.craterGrid)
						b.fractureGrid[idx] = lerpG(b.fractureGrid)
						b.volcanoGrid[idx] = lerpG(b.volcanoGrid)
						b.tectonicPlateGrid[idx] = b.tectonicPlateGrid[i00]
					}
				}
			}
		}
	}
}

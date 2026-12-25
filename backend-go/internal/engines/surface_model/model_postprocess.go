package surface_model

import "strconv"

func (b *modelBuildCtx) buildFastClimateGrids(waveAtmoScale float64) (wLat, wLon, cWave, mNoise []float32) {
	wLat = make([]float32, gridSize)
	wLon = make([]float32, gridSize)
	cWave = make([]float32, gridSize)
	mNoise = make([]float32, gridSize)
	step := b.pass1Step

	for y := 0; y < gridHeight; {
		lat := float64(90 - y)
		for x := 0; x < gridWidth; x += step {
			lon := float64(x - 180)
			idx := y*gridWidth + x
			wl := (sphericalFbm(lat*1.15, lon*1.15, b.seed+401, 3) - 0.5) * 32.0
			wn := (sphericalFbm(lat*1.15+37, lon*1.15-53, b.seed+419, 3) - 0.5) * 44.0
			cw := (sphericalFbm(lat*1.25, lon*1.25, b.seed+313, 3) - 0.5) * 8.0 * waveAtmoScale
			mn := sphericalFbm(lat*1.05+wl*0.38, lon*1.05+wn*0.38, b.seed+509, 3)*0.74 +
				sphericalFbm(lat*2.35, lon*2.35, b.seed+547, 2)*0.26
			wLat[idx], wLon[idx], cWave[idx], mNoise[idx] = float32(wl), float32(wn), float32(cw), float32(mn)
		}
		if y < gridHeight-1 && y+step >= gridHeight {
			y = gridHeight - 1
		} else {
			y += step
		}
	}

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
					wLat[idx], wLon[idx], cWave[idx], mNoise[idx] = lerpG(wLat), lerpG(wLon), lerpG(cWave), lerpG(mNoise)
				}
			}
		}
	}
	return wLat, wLon, cWave, mNoise
}

func (b *modelBuildCtx) interpolateCloudGrid() {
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
					idx := yRow + x0 + dx
					b.cloudGrid[idx] = float32(
						float64(b.cloudGrid[i00])*(1-fx)*(1-fy) +
							float64(b.cloudGrid[i10])*fx*(1-fy) +
							float64(b.cloudGrid[i01])*(1-fx)*fy +
							float64(b.cloudGrid[i11])*fx*fy,
					)
				}
			}
		}
	}
}

func (b *modelBuildCtx) runPostSmoothAndLandRgb() {
	if !b.isNoSurface && !b.iconFastMode {
		tempBiomes := make([]uint8, gridSize)
		var counts [27]uint8
		for pass := 0; pass < 2; pass++ {
			copy(tempBiomes, b.biomeGrid)
			for y := 0; y < gridHeight; y++ {
				yUp := maxInt(0, y-1)
				yDown := y + 1
				if yDown >= gridHeight {
					yDown = gridHeight - 1
				}
				for x := 0; x < gridWidth; x++ {
					idx := y*gridWidth + x
					bCenter := tempBiomes[idx]
					if bCenter <= 2 || bCenter == 23 || bCenter == 15 || bCenter == 21 || bCenter == 22 || b.volcanoGrid[idx] > 0.35 {
						continue
					}
					counts = [27]uint8{}
					sameCount := 0
					bestBiome := bCenter
					bestCount := uint8(0)
					for ny := yUp; ny <= yDown; ny++ {
						for dx := -1; dx <= 1; dx++ {
							nx := (x + dx + gridWidth) % gridWidth
							nb := tempBiomes[ny*gridWidth+nx]
							if IsWaterOceanBiomeID(int(nb)) || IsLavaOceanBiomeID(int(nb)) || nb == 21 || nb == 22 {
								continue
							}
							weight := uint8(1)
							if dx == 0 && ny == y {
								weight = 2
							}
							counts[nb] += weight
							if nb == bCenter && !(dx == 0 && ny == y) {
								sameCount++
							}
							if counts[nb] > bestCount {
								bestCount = counts[nb]
								bestBiome = nb
							}
						}
					}
					if sameCount < 3 && bestBiome != bCenter {
						b.biomeGrid[idx] = bestBiome
					}
				}
			}
		}
	}

	rawRgb := make([]float32, gridSize*3)
	pingRgb := make([]float32, gridSize*3)
	for y := 0; y < gridHeight; y++ {
		lat := float64(90 - y)
		for x := 0; x < gridWidth; x++ {
			lon := float64(x - 180)
			i := y*gridWidth + x
			bID := int(b.biomeGrid[i])
			Tlocal := float64(b.temperatureGrid[i])
			h := float64(b.hypsometry[i])
			if bID == 15 && b.volcanoGrid[i] <= 1.1 {
				meltHeat := clampF((Tlocal-800.0)/420.0+(1.0-h)*0.25, 0, 1)
				if meltHeat < 0.45 {
					t := meltHeat / 0.45
					rawRgb[i*3] = float32(215 + (248-215)*t)
					rawRgb[i*3+1] = float32(78 + (138-78)*t)
					rawRgb[i*3+2] = float32(8 + (14-8)*t)
				} else {
					t := (meltHeat - 0.45) / 0.55
					rawRgb[i*3] = float32(248 + (255-248)*t)
					rawRgb[i*3+1] = float32(138 + (214-138)*t)
					rawRgb[i*3+2] = float32(14 + (46-14)*t)
				}
			} else {
				hex := ResolveSolidBiomeColorHex(bID, b.floraPalette, b.compositionPalette)
				baseR, _ := strconv.ParseInt(hex[1:3], 16, 32)
				baseG, _ := strconv.ParseInt(hex[3:5], 16, 32)
				baseB, _ := strconv.ParseInt(hex[5:7], 16, 32)
				if b.iconFastMode {
					rawRgb[i*3], rawRgb[i*3+1], rawRgb[i*3+2] = float32(baseR), float32(baseG), float32(baseB)
				} else {
					regTint := sphericalFbm(lat*2.1, lon*2.1, b.seed+947, 3) - 0.5
					fineTint := sphericalFbm(lat*5.2, lon*5.2, b.seed+1319, 2) - 0.5
					varMult := 1.0
					if bID == 8 || bID == 13 || bID == 18 || bID == 21 {
						varMult = 0.55
					}
					lScale := 1.0 + (regTint*0.085+fineTint*0.045)*varMult
					warmShift := (regTint*5.5 - fineTint*3.0) * varMult
					rawRgb[i*3] = float32(clampF(float64(baseR)*lScale+warmShift, 0, 255))
					rawRgb[i*3+1] = float32(clampF(float64(baseG)*lScale+warmShift*0.2, 0, 255))
					rawRgb[i*3+2] = float32(clampF(float64(baseB)*lScale-warmShift*0.75, 0, 255))
				}
			}
		}
	}

	blurPasses := 3
	if b.iconFastMode {
		blurPasses = 1
	}
	for pass := 0; pass < blurPasses; pass++ {
		src, dst := rawRgb, pingRgb
		if pass%2 == 1 {
			src, dst = pingRgb, rawRgb
		}
		for y := 0; y < gridHeight; y++ {
			yUp := maxInt(0, y-1)
			yDown := y + 1
			if yDown >= gridHeight {
				yDown = gridHeight - 1
			}
			for x := 0; x < gridWidth; x++ {
				idx := y*gridWidth + x
				bCenter := int(b.biomeGrid[idx])
				isLiquidCenter := !b.isNoSurface && (IsWaterOceanBiomeID(bCenter) || IsLavaOceanBiomeID(bCenter))
				if isLiquidCenter || b.volcanoGrid[idx] > 1.1 {
					dst[idx*3], dst[idx*3+1], dst[idx*3+2] = src[idx*3], src[idx*3+1], src[idx*3+2]
					continue
				}
				var sumR, sumG, sumB, sumW float64
				for ny := yUp; ny <= yDown; ny++ {
					dy := ny - y
					for dx := -1; dx <= 1; dx++ {
						nx := (x + dx + gridWidth) % gridWidth
						nIdx := ny*gridWidth + nx
						nBiome := int(b.biomeGrid[nIdx])
						isLiquidNeighbor := !b.isNoSurface && (nBiome <= 2 || nBiome == 23 || IsLavaOceanBiomeID(nBiome))
						if isLiquidNeighbor || b.volcanoGrid[nIdx] > 1.1 {
							continue
						}
						w := 1.0
						if dx == 0 && dy == 0 {
							w = 4.0
						} else if dx == 0 || dy == 0 {
							w = 2.0
						}
						sumR += float64(src[nIdx*3]) * w
						sumG += float64(src[nIdx*3+1]) * w
						sumB += float64(src[nIdx*3+2]) * w
						sumW += w
					}
				}
				if sumW > 0 {
					dst[idx*3], dst[idx*3+1], dst[idx*3+2] = float32(sumR/sumW), float32(sumG/sumW), float32(sumB/sumW)
				} else {
					dst[idx*3], dst[idx*3+1], dst[idx*3+2] = src[idx*3], src[idx*3+1], src[idx*3+2]
				}
			}
		}
	}

	for i := 0; i < gridSize*3; i++ {
		b.blendedLandRgb[i] = uint8(clampInt(jsRound(float64(pingRgb[i])), 0, 255))
	}
}

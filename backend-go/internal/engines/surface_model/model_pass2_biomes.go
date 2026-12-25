package surface_model

import (
	"math"
	"strings"
)

func (b *modelBuildCtx) assignBiomeCell(
	idx int,
	lat, lon, warpLat, warpLon, hNorm, volcVal, altRatio, Tlocal, Tclimate float64,
	moistNoise, localMoisture, circulationMoistTerm, topoVar, localPressureBar float64,
	freezingPointK, approxTminOnGlobe, approxTmaxOnGlobe, localMagmaLevel float64,
	isBelowSeaLevel, isMoltenLavaPool, isBelowFreezing, isAboveBoiling bool,
	hasIceBoundaryOnDeepWaterWorld, hasPrecipitatedNH3Icebergs bool,
	warmMeltCandidates *[]meltCandidate,
) float64 {
	pBarAtmo := b.pBarAtmo

	switch {
	case b.isSupercritical:
		b.biomeGrid[idx] = 19
	case b.isGasGiant:
		b.biomeGrid[idx] = 20
	case volcVal > 1.1:
		b.biomeGrid[idx] = 15
	case isMoltenLavaPool:
		b.fractureGrid[idx] = 0
		b.craterGrid[idx] = 0
		magmaDepthRatio := (localMagmaLevel - hNorm) / math.Max(0.001, localMagmaLevel)
		if magmaDepthRatio > 0.6 {
			b.biomeGrid[idx] = 24
		} else if magmaDepthRatio > 0.25 {
			b.biomeGrid[idx] = 25
		} else {
			b.biomeGrid[idx] = 26
		}
	case volcVal > 0.38:
		b.biomeGrid[idx] = 22
	case b.isMoltenWorld || b.seaPalette.SolventKey == "Silicate Magma" || Tclimate >= 800:
		magmaAltRatio := altRatio
		if localMagmaLevel > 0 {
			magmaAltRatio = math.Max(0, (hNorm-localMagmaLevel)/math.Max(0.001, 1.0-localMagmaLevel))
		}
		if magmaAltRatio > 0.72+topoVar {
			b.biomeGrid[idx] = 12
		} else if magmaAltRatio > 0.42+topoVar {
			b.biomeGrid[idx] = 11
		} else if float64(b.craterGrid[idx]) > 0.35 && pBarAtmo < 0.3 {
			b.biomeGrid[idx] = 16
		} else {
			b.biomeGrid[idx] = 14
		}
	case b.isDeepWaterOrIceShell:
		bathyNorm := float64(b.rawBaseElevGrid[idx])
		canHaveLiquidHere := b.hasLiquid && pBarAtmo >= 0.0061 && !isBelowFreezing
		coolingSupersat := 0.0
		if hasPrecipitatedNH3Icebergs {
			coolingSupersat = clampF((218.0-Tlocal)/360.0, -0.06, 0.14)
		}
		icebergScore := bathyNorm + coolingSupersat
		isFloatingNH3Iceberg := canHaveLiquidHere && hasPrecipitatedNH3Icebergs && icebergScore > b.seaLevelNormalized

		if !canHaveLiquidHere || isFloatingNH3Iceberg {
			if isFloatingNH3Iceberg {
				bergMargin := math.Max(0.001, icebergScore-b.seaLevelNormalized)
				bergSpan := math.Max(0.06, 1.0-b.seaLevelNormalized)
				bergProgress := math.Min(1.0, math.Pow(bergMargin/bergSpan, 0.65))
				crackTaper := clampF(bergMargin/0.07, 0.0, 1.0)
				b.fractureGrid[idx] = float32(float64(b.fractureGrid[idx]) * crackTaper)
				b.craterGrid[idx] = float32(float64(b.craterGrid[idx]) * 0.25)
				crackVal := float64(b.fractureGrid[idx])

				iceAltRatio := clampF(0.06+0.88*bergProgress-math.Min(0.26, crackVal*0.24), 0.02, 0.96)
				hNorm = math.Min(0.99, 0.5+0.5*iceAltRatio)
				b.hypsometry[idx] = float32(hNorm)

				bergCoastalBoost := math.Max(0, (0.24-iceAltRatio)*0.78)
				bergInteriorDry := math.Max(0, (iceAltRatio-0.2)*0.42)
				rawBergMoist := (moistNoise-0.5)*1.38 + 0.5 + circulationMoistTerm + bergCoastalBoost - bergInteriorDry
				localMoisture = clampF(rawBergMoist, 0.04, 0.96)
				b.moistureGrid[idx] = float32(localMoisture)

				if crackVal > 0.28 {
					b.biomeGrid[idx] = 21
				} else if iceAltRatio > 0.72+topoVar*0.5 {
					b.biomeGrid[idx] = 13
				} else if b.hasBiosphere && iceAltRatio <= 0.54+topoVar*0.5 && Tlocal >= freezingPointK+3 {
					if Tlocal < freezingPointK+14 {
						if localMoisture >= 0.24 {
							b.biomeGrid[idx] = 6
						} else {
							b.biomeGrid[idx] = 18
						}
					} else if localMoisture < 0.20 {
						b.biomeGrid[idx] = 18
					} else if iceAltRatio < 0.14 && localMoisture > 0.62 {
						b.biomeGrid[idx] = 3
					} else if localMoisture >= 0.44 {
						b.biomeGrid[idx] = 5
					} else {
						b.biomeGrid[idx] = 4
					}
				} else if iceAltRatio < 0.26+topoVar*0.5 {
					b.biomeGrid[idx] = 18
				} else {
					b.biomeGrid[idx] = 8
				}
			} else if b.hasLiquid {
				crackTaper := 1.0
				if hasIceBoundaryOnDeepWaterWorld {
					crackTaper = clampF((freezingPointK-Tlocal)/5.5, 0.0, 1.0)
				}
				b.fractureGrid[idx] = float32(float64(b.fractureGrid[idx]) * crackTaper)
				crackVal := float64(b.fractureGrid[idx])

				freezeSpan := math.Max(8.0, freezingPointK-approxTminOnGlobe)
				freezeProgress := 1.0
				if hasIceBoundaryOnDeepWaterWorld {
					freezeProgress = math.Min(1.0, math.Pow(math.Max(0.02, (freezingPointK-Tlocal)/freezeSpan), 0.62))
				}
				iceAltRatio := clampF((0.04+0.96*freezeProgress)*(0.22+0.78*bathyNorm)-math.Min(0.28, crackVal*0.26), 0.01, 0.98)
				hNorm = math.Min(0.99, 0.5+0.5*iceAltRatio)
				b.hypsometry[idx] = float32(hNorm)
				localMoisture = math.Min(0.92, localMoisture*0.7)
				b.moistureGrid[idx] = float32(localMoisture)

				if crackVal > 0.28 {
					b.biomeGrid[idx] = 21
				} else if iceAltRatio < 0.25+topoVar*0.5 {
					b.biomeGrid[idx] = 18
				} else if iceAltRatio > 0.76+topoVar*0.5 {
					b.biomeGrid[idx] = 13
				} else {
					b.biomeGrid[idx] = 8
				}
			} else {
				crackVal := float64(b.fractureGrid[idx])
				if crackVal > 0.28 {
					b.biomeGrid[idx] = 21
				} else if Tlocal < 95 || hNorm < 0.28+topoVar*0.5 {
					b.biomeGrid[idx] = 18
				} else if hNorm > 0.74+topoVar*0.5 {
					b.biomeGrid[idx] = 13
				} else {
					b.biomeGrid[idx] = 8
				}
			}
		} else {
			b.fractureGrid[idx] = 0
			b.craterGrid[idx] = 0
			meltSpan := math.Max(6.0, (approxTmaxOnGlobe-freezingPointK)*0.68)
			coastalShoaling := 1.0
			if hasIceBoundaryOnDeepWaterWorld {
				coastalShoaling = math.Min(1.0, math.Pow(math.Max(0.02, (Tlocal-freezingPointK)/meltSpan), 0.72))
			}
			var seafloorDepth, waterDepthRatio float64
			if hasPrecipitatedNH3Icebergs {
				seafloorDepth = math.Pow(math.Max(0.02, (b.seaLevelNormalized-icebergScore)/math.Max(0.06, b.seaLevelNormalized)), 0.72)
				waterDepthRatio = clampF(coastalShoaling*seafloorDepth, 0.02, 0.98)
			} else {
				seafloorDepth = 1.0 - bathyNorm
				waterDepthRatio = clampF(coastalShoaling*(0.14+0.86*seafloorDepth), 0.02, 0.98)
			}
			hNorm = math.Max(0.01, 0.5*(1.0-waterDepthRatio))
			b.hypsometry[idx] = float32(hNorm)

			algalBloom := 0.0
			if b.hasBiosphere {
				if b.iconFastMode {
					algalBloom = moistNoise
				} else {
					algalBloom = sphericalFbm(lat*2.5+warpLat*0.4, lon*2.5+warpLon*0.4, b.seed+1483, 4)
				}
			}
			if waterDepthRatio > 0.62 {
				b.biomeGrid[idx] = 0
			} else if b.hasBiosphere && (waterDepthRatio <= 0.36 || (waterDepthRatio <= 0.58 && algalBloom > 0.45)) {
				b.biomeGrid[idx] = 23
			} else if waterDepthRatio > 0.24 {
				b.biomeGrid[idx] = 1
			} else {
				b.biomeGrid[idx] = 2
			}
			b.meltwaterPatchCount++
		}
	case b.isWaterIceDominated:
		if Tlocal <= 250.0 {
			if float64(b.fractureGrid[idx]) > 0.28 {
				b.biomeGrid[idx] = 21
			} else if Tlocal < 95 && !b.hasLiquid {
				b.biomeGrid[idx] = 18
			} else if altRatio > 0.72+topoVar {
				b.biomeGrid[idx] = 13
			} else if altRatio < 0.26+topoVar {
				b.biomeGrid[idx] = 18
			} else {
				b.biomeGrid[idx] = 8
			}
		} else if isAboveBoiling {
			b.biomeGrid[idx] = 10
		} else {
			rockBiome := uint8(7)
			if altRatio > 0.66+topoVar {
				rockBiome = 12
			} else if altRatio > 0.38+topoVar {
				rockBiome = 11
			} else if float64(b.craterGrid[idx]) > 0.28 && pBarAtmo < 0.5 {
				rockBiome = 16
			} else if altRatio < 0.22+topoVar && float64(b.craterGrid[idx]) < 0.22 {
				rockBiome = 14
			} else if Tlocal >= 268 {
				rockBiome = 9
			}
			hasSuffAtmo := pBarAtmo >= 0.0061 && localPressureBar >= 0.0061
			if Tlocal >= 273.0 && hasSuffAtmo {
				pondField := moistNoise
				if !b.iconFastMode {
					pondField = sphericalFbm(lat*3.2+warpLat*0.25, lon*3.2+warpLon*0.25, b.seed+677, 3)*0.64 + moistNoise*0.36
				}
				basinFavor := math.Max(0, 0.62-hNorm) * 0.42
				if float64(b.craterGrid[idx]) > 0.15 && hNorm < 0.52 {
					basinFavor += 0.14
				}
				meltFavor := math.Min(0.1, (Tlocal-273.0)*0.0045)
				waterPatchScore := pondField + basinFavor + meltFavor
				*warmMeltCandidates = append(*warmMeltCandidates, meltCandidate{idx: idx, score: waterPatchScore, rockBiome: rockBiome})
				if waterPatchScore > 0.67 && altRatio < 0.58 {
					if waterPatchScore > 0.75 {
						b.biomeGrid[idx] = 1
					} else if b.hasBiosphere {
						b.biomeGrid[idx] = 23
					} else {
						b.biomeGrid[idx] = 2
					}
					b.meltwaterPatchCount++
				} else {
					b.biomeGrid[idx] = rockBiome
				}
			} else {
				b.biomeGrid[idx] = rockBiome
			}
		}
	case isBelowFreezing:
		if float64(b.fractureGrid[idx]) > 0.28 && (b.isIcyWorld || isBelowSeaLevel) {
			b.biomeGrid[idx] = 21
		} else if b.isIcyWorld && Tlocal < 95 && !b.hasLiquid {
			b.biomeGrid[idx] = 18
		} else if !isBelowSeaLevel && altRatio > 0.72+topoVar {
			b.biomeGrid[idx] = 13
		} else {
			b.biomeGrid[idx] = 8
		}
	case isAboveBoiling && !(b.coverageFrac >= 0.95 && isBelowSeaLevel):
		b.biomeGrid[idx] = 10
	case isBelowSeaLevel:
		waterDepthRatio := (b.seaLevelNormalized - hNorm) / math.Max(0.001, b.seaLevelNormalized)
		algalBloom := 0.0
		if b.hasBiosphere {
			if b.iconFastMode {
				algalBloom = moistNoise
			} else {
				algalBloom = sphericalFbm(lat*2.5+warpLat*0.4, lon*2.5+warpLon*0.4, b.seed+1483, 4)
			}
		}
		if waterDepthRatio > 0.6 {
			b.biomeGrid[idx] = 0
		} else if b.hasBiosphere && (waterDepthRatio <= 0.34 || (waterDepthRatio <= 0.56 && algalBloom > 0.47)) {
			b.biomeGrid[idx] = 23
		} else if waterDepthRatio > 0.25 {
			b.biomeGrid[idx] = 1
		} else {
			b.biomeGrid[idx] = 2
		}
	default:
		pBar := pBarAtmo
		bioFreezeOffset := 14.0
		if b.hasBiosphere {
			bioFreezeOffset = 8.0
		}
		if pBar < 0.005 {
			if Tlocal > 650 || strings.Contains(b.bodyClassLower, "volcanic") || strings.Contains(b.bodyClassLower, "io") {
				if altRatio > 0.68+topoVar {
					b.biomeGrid[idx] = 13
				} else if altRatio > 0.36+topoVar {
					b.biomeGrid[idx] = 11
				} else {
					b.biomeGrid[idx] = 4
				}
			} else if Tlocal < 100 {
				b.biomeGrid[idx] = 18
			} else if altRatio > 0.74+topoVar {
				b.biomeGrid[idx] = 13
			} else if altRatio < 0.28+topoVar && float64(b.craterGrid[idx]) < 0.25 {
				b.biomeGrid[idx] = 5
			} else {
				b.biomeGrid[idx] = 16
			}
		} else if freezingPointK > 0 && Tlocal < freezingPointK+bioFreezeOffset && b.Tbase < 380 {
			if float64(b.craterGrid[idx]) > 0.35 && pBar < 0.3 {
				b.biomeGrid[idx] = 16
			} else if altRatio > 0.48+topoVar {
				b.biomeGrid[idx] = 11
			} else if b.hasBiosphere && localMoisture >= 0.28 {
				b.biomeGrid[idx] = 6
			} else {
				b.biomeGrid[idx] = 7
			}
		} else if Tlocal > 370 || b.Tbase > 420 {
			if altRatio > 0.76+topoVar {
				b.biomeGrid[idx] = 13
			} else if altRatio > 0.52+topoVar {
				b.biomeGrid[idx] = 12
			} else if altRatio > 0.32+topoVar {
				b.biomeGrid[idx] = 11
			} else {
				b.biomeGrid[idx] = 10
			}
		} else {
			isAqueousOrAmmonia := b.seaPalette.SolventKey == "H2O" || b.seaPalette.SolventKey == "H2O + CO2" || b.seaPalette.SolventKey == "NH3-H2O"
			plateauCutoff := 0.36 + topoVar
			mountainCutoff := 0.54 + topoVar
			if b.hasBiosphere {
				plateauCutoff = 0.46 + topoVar
				mountainCutoff = 0.62 + topoVar
			}
			if altRatio > mountainCutoff {
				b.biomeGrid[idx] = 12
			} else if altRatio > plateauCutoff {
				b.biomeGrid[idx] = 11
			} else if !isAqueousOrAmmonia && !b.hasBiosphere {
				if localMoisture < 0.46 {
					b.biomeGrid[idx] = 10
				} else {
					b.biomeGrid[idx] = 9
				}
			} else if freezingPointK > 0 && Tlocal < freezingPointK+22 {
				moistCut := 0.3
				if b.hasBiosphere {
					moistCut = 0.22
				}
				if localMoisture < moistCut {
					b.biomeGrid[idx] = 9
				} else {
					b.biomeGrid[idx] = 6
				}
			} else if b.hasBiosphere {
				if localMoisture < 0.18 {
					b.biomeGrid[idx] = 10
				} else if localMoisture < 0.25 {
					b.biomeGrid[idx] = 9
				} else if altRatio < 0.06 && localMoisture > 0.68 {
					b.biomeGrid[idx] = 3
				} else if localMoisture >= 0.46 {
					b.biomeGrid[idx] = 5
				} else {
					b.biomeGrid[idx] = 4
				}
			} else if localMoisture < 0.27 {
				b.biomeGrid[idx] = 10
			} else if localMoisture < 0.41 {
				b.biomeGrid[idx] = 9
			} else if b.hasLiquid {
				b.biomeGrid[idx] = 4
			} else {
				b.biomeGrid[idx] = 9
			}
		}
	}

	return localMoisture
}


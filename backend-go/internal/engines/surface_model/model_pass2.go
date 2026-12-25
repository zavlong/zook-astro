package surface_model

import (
	"math"
	"sort"
)

type meltCandidate struct {
	idx       int
	score     float64
	rockBiome uint8
}

type midCyclone struct {
	lat    float64
	lon    float64
	radius float64
	spin   float64
}

func (b *modelBuildCtx) deriveWeatherRegime() string {
	switch {
	case b.isNoSurface:
		if b.isSupercritical {
			return "Supercritical Convective Jet Bands & Deep Vortices"
		}
		if b.isIceGiant {
			return "Supersonic Zonal Methane-Cloud Jet Streams & Dark Spot Vortices"
		}
		return "Multi-Band Zonal Jet Streams, Equatorial Superrotation & Anticyclonic Ovals"
	case b.pBarAtmo < 0.001:
		return "Airless / Ballistic Exosphere (No Tropospheric Weather)"
	case b.isTidallyLocked:
		if b.pBarAtmo >= 2.0 {
			return "Tidally Locked Superrotating Jet & Massive Dayside Substellar Megastorm"
		}
		if b.hasLiquid {
			return "Tidally Locked Dayside Eyeball Megastorm & Equatorial Kelvin-Rossby Jet"
		}
		return "Tidally Locked Dayside Convective Updraft & Nightside Cold-Trap Subsidence"
	case b.rotHours < 16:
		if b.obliquityProfile.IsInvertedInsolation {
			return "Rapid-Rotator Inverted-Insolation Jets & Polar Convergence"
		}
		return "Rapid-Rotator Multi-Cell Zonal Jet Streams & Baroclinic Cyclone Tracks"
	case b.rotHours > 96:
		if b.obliquityProfile.IsInvertedInsolation {
			return "Slow-Rotator Inverted Pole-to-Pole Hadley Cell & Equatorial Clearing"
		}
		return "Slow-Rotator Global Hadley Cell & Superrotating Equatorial Cloud Chevrons"
	case b.obliquityProfile.IsInvertedInsolation:
		return "Inverted-Insolation Pole-to-Pole Monsoon & Equatorial Subsidence"
	case b.obliquityProfile.EffectiveObliquityDeg >= 36:
		return "High-Obliquity Broadened Monsoon & Weakened Subtropical Belts"
	case b.obliquityProfile.EffectiveObliquityDeg < 8:
		return "Low-Obliquity Steep-Gradient Three-Cell Circulation & Permanent Polar Caps"
	case b.hasLiquid:
		return "Three-Cell Hadley/Ferrel Circulation, ITCZ Squall Belt & Mid-Latitude Cyclones"
	default:
		return "Three-Cell Baroclinic Frontal Waves & Subtropical Subsidence Belts"
	}
}

func (b *modelBuildCtx) runPass2() string {
	pBarAtmo := b.pBarAtmo
	baseScaleHeightKm := math.Max(2.0, (8.314*b.Tbase)/(0.029*math.Max(0.05, b.gravityG)*9.81*1000.0))
	thermalDiffFactor := 0.72 / (1.0 + 1.32*math.Pow(math.Max(0, pBarAtmo), 0.78))
	lockedThermalFactor := 1.0 / (1.0 + 0.36*math.Pow(math.Max(0, pBarAtmo), 0.66))
	waveAtmoScale := clampF(thermalDiffFactor/0.31, 0.12, 1.4)
	atmoLapseFactor := math.Min(1.0, math.Pow(math.Max(0, pBarAtmo)/0.15, 0.45))

	waterBrineFreezingK := b.seaPalette.FreezingPointK
	if b.seaPalette.SolventKey == "H2O" && b.hasLiquid && b.Tbase < 280 && b.Tbase >= 175 {
		offset := 15.0
		if b.Tbase < 252 {
			offset = 18.0
		}
		waterBrineFreezingK = math.Min(b.seaPalette.FreezingPointK, math.Max(204.0, float64(jsRound(b.Tbase-offset))))
	}

	gas := func(k string) float64 {
		if b.gases == nil {
			return 0
		}
		return b.gases[k]
	}

	freezingPointK := 0.0
	switch {
	case b.isDeepWaterOrIceShell:
		freezingPointK = waterBrineFreezingK
	case b.isWaterIceDominated:
		freezingPointK = 250.0
	case b.hasLiquid:
		freezingPointK = waterBrineFreezingK
	case b.isIcyWorld:
		freezingPointK = 250.0
	case gas("CO2") >= 0.25 && pBarAtmo >= 0.001 && pBarAtmo < 1.5:
		freezingPointK = 195.0
	case pBarAtmo >= 0.01 && (b.iceFrac > 0.01 || gas("H2O") > 0.0005):
		freezingPointK = 273.15
	}

	minInsolAnomaly := (b.obliquityProfile.MinInsol - 1.0) * 1.05
	maxInsolAnomaly := (b.obliquityProfile.MaxInsol - 1.0) * 1.05
	var approxTminOnGlobe, approxTmaxOnGlobe float64
	if b.isTidallyLocked {
		approxTminOnGlobe = b.Tbase*(1.0-0.82*lockedThermalFactor) - 4.0*waveAtmoScale
		approxTmaxOnGlobe = b.Tbase*(1.0+0.50*lockedThermalFactor) + 4.0*waveAtmoScale
	} else {
		approxTminOnGlobe = b.Tbase*(1.0+minInsolAnomaly*thermalDiffFactor) - 4.0*waveAtmoScale
		approxTmaxOnGlobe = b.Tbase*(1.0+maxInsolAnomaly*thermalDiffFactor) + 4.0*waveAtmoScale
	}
	hasIceBoundaryOnDeepWaterWorld := b.isDeepWaterOrIceShell && b.hasLiquid && approxTminOnGlobe <= freezingPointK
	hasPrecipitatedNH3Icebergs := b.isDeepWaterOrIceShell && b.hasLiquid && b.seaPalette.SolventKey == "NH3-H2O" && b.coverageFrac > 0 && b.coverageFrac < 0.96

	weatherRegime := b.deriveWeatherRegime()

	seedU := uint64(b.seed)
	subStormLat := float64(int(seedU%11)-5) * 0.75
	subStormLon := float64(7 + int(seedU%9))

	cycBaseLat := clampF(46.0+(b.obliquityProfile.EffectiveObliquityDeg-23.4)*0.25, 36.0, 68.0)
	// Note: JS `(seed >> 3)` uses signed 32-bit shift! Match ToInt32(seed) >> k.
	sInt32 := int32(b.seed)
	midCyclones := []midCyclone{
		{lat: cycBaseLat + float64(seedU%11), lon: float64((seedU*37)%360) - 180.0, radius: float64(18 + (seedU % 7)), spin: 1},
		{lat: math.Min(78, cycBaseLat+5) + float64((sInt32>>3)%8), lon: float64((seedU*37+165)%360) - 180.0, radius: float64(16 + ((sInt32 >> 2) % 6)), spin: 1},
		{lat: -(cycBaseLat + float64((sInt32>>4)%11)), lon: float64((seedU*53+80)%360) - 180.0, radius: float64(18 + ((sInt32 >> 3) % 7)), spin: -1},
		{lat: -(math.Min(78, cycBaseLat+5) + float64((sInt32>>5)%8)), lon: float64((seedU*53+255)%360) - 180.0, radius: float64(17 + ((sInt32 >> 4) % 6)), spin: -1},
	}

	var fastWarpLat, fastWarpLon, fastClimateWave, fastMoistNoise []float32
	if b.iconFastMode {
		fastWarpLat, fastWarpLon, fastClimateWave, fastMoistNoise = b.buildFastClimateGrids(waveAtmoScale)
	}

	warmMeltCandidates := make([]meltCandidate, 0)

	for y := 0; y < gridHeight; y++ {
		lat := float64(90 - y)
		absLat := math.Abs(lat)
		latRad := (lat * math.Pi) / 180.0
		insolAtLat := SampleObliquityInsolation(b.obliquityProfile, absLat)
		isAnchorRow := !b.iconFastMode || y%b.pass1Step == 0 || y == gridHeight-1

		for x := 0; x < gridWidth; x++ {
			lon := float64(x - 180)
			idx := y*gridWidth + x
			hNorm := float64(b.hypsometry[idx])
			volcVal := float64(b.volcanoGrid[idx])
			isBelowSeaLevel := !b.isNoSurface &&
				(b.isDeepWaterOrIceShell ||
					(!b.isWaterIceDominated && b.hasLiquid && hNorm <= b.seaLevelNormalized && (volcVal < 0.35 || b.coverageFrac >= 0.98)))

			var warpLat, warpLon, climateWave, moistNoise float64
			if b.iconFastMode {
				warpLat = float64(fastWarpLat[idx])
				warpLon = float64(fastWarpLon[idx])
				climateWave = float64(fastClimateWave[idx])
				moistNoise = float64(fastMoistNoise[idx])
			} else {
				warpLat = (sphericalFbm(lat*1.15, lon*1.15, b.seed+401, 4) - 0.5) * 32.0
				warpLon = (sphericalFbm(lat*1.15+37, lon*1.15-53, b.seed+419, 4) - 0.5) * 44.0
				climateWave = ((sphericalFbm(lat*1.25, lon*1.25, b.seed+313, 4)-0.5)*8.0 +
					(sphericalFbm(lat*2.6, lon*2.6, b.seed+353, 3)-0.5)*3.0) * waveAtmoScale
				moistNoise = sphericalFbm(lat*1.05+warpLat*0.38, lon*1.05+warpLon*0.38, b.seed+509, 4)*0.74 +
					sphericalFbm(lat*2.35, lon*2.35, b.seed+547, 3)*0.26
			}
			effLat := clampF(lat+warpLat, -90, 90)
			effAbsLat := math.Abs(effLat)
			insolAtEffLat := SampleObliquityInsolation(b.obliquityProfile, effAbsLat)
			blendedInsol := insolAtLat*0.62 + insolAtEffLat*0.38

			Tlocal := b.Tbase
			distFromSubstellar := 0.5
			if b.isTidallyLocked {
				wLatRad := ((lat + warpLat*0.42) * math.Pi) / 180.0
				wLonRad := ((lon + warpLon*0.42) * math.Pi) / 180.0
				cosPsi := clampF(math.Cos(latRad)*math.Cos((lon*math.Pi)/180.0)*0.74+math.Cos(wLatRad)*math.Cos(wLonRad)*0.26, -1, 1)
				distFromSubstellar = math.Acos(cosPsi) / math.Pi
				var lockedAnomaly float64
				if distFromSubstellar <= 0.5 {
					lockedAnomaly = 0.50*math.Pow(1.0-distFromSubstellar*2.0, 0.82) - 0.16*(distFromSubstellar*2.0)
				} else {
					lockedAnomaly = -0.16 - 0.66*math.Pow((distFromSubstellar-0.5)*2.0, 0.85)
				}
				Tlocal = b.Tbase*(1.0+lockedAnomaly*lockedThermalFactor) + climateWave
			} else {
				Tlocal = b.Tbase*(1.0+(blendedInsol-1.0)*1.05*thermalDiffFactor) + climateWave
			}
			Tclimate := Tlocal

			altitudeKm := 0.0
			if !isBelowSeaLevel && !b.isNoSurface {
				altitudeRatio := math.Max(-0.08, (hNorm-b.seaLevelNormalized)/math.Max(0.01, 1.0-b.seaLevelNormalized))
				altitudeKm = altitudeRatio * b.thermalRefElevKm
				baseLapse := 5.4 * b.gravityG * atmoLapseFactor
				lapse := baseLapse
				if b.isMoltenWorld || Tclimate >= 800 {
					lapse = math.Max(baseLapse, 6.2)
				}
				Tlocal -= altitudeKm * lapse
			}
			if volcVal > 1.1 {
				Tlocal = math.Max(Tlocal, 1150)
			}
			Tlocal = math.Max(15, Tlocal)
			b.temperatureGrid[idx] = float32(Tlocal)

			altRatio := 0.0
			if !isBelowSeaLevel {
				altRatio = math.Max(0, (hNorm-b.seaLevelNormalized)/math.Max(0.001, 1.0-b.seaLevelNormalized))
			}

			var circulationMoistTerm float64
			if b.isTidallyLocked {
				substellarConv := math.Exp(-math.Pow(distFromSubstellar/0.34, 2)) * 0.42
				eastJetPlume := 0.0
				if lon > -15 && lon < 105 {
					eastJetPlume = math.Exp(-math.Pow(effAbsLat/22.0, 2)) * math.Exp(-math.Pow((lon-38.0)/54.0, 2)) * 0.24
				}
				nightSubsidenceDry := 0.0
				if distFromSubstellar > 0.48 {
					nightSubsidenceDry = math.Min(0.46, (distFromSubstellar-0.48)*0.92)
				}
				circulationMoistTerm = substellarConv + eastJetPlume - nightSubsidenceDry
			} else {
				circulationMoistTerm = ComputeObliquityCirculationMoisture(effAbsLat, b.rotHours, b.obliquityProfile)
			}

			coastalBoost := 0.0
			if b.hasLiquid {
				coastalBoost = math.Max(0, (0.22-altRatio)*0.82)
			}
			continentalDry := math.Max(0, (altRatio-0.18)*0.45)
			var rawMoist float64
			if !b.hasLiquid && !b.isDeepWaterOrIceShell && !(b.isWaterIceDominated && Tlocal >= 273.0 && pBarAtmo >= 0.0061) {
				rawMoist = moistNoise * 0.32
			} else {
				rawMoist = (moistNoise-0.5)*1.42 + 0.52 + circulationMoistTerm + coastalBoost - continentalDry
			}
			localMoisture := clampF(rawMoist, 0.02, 0.98)
			if isBelowSeaLevel {
				localMoisture = 1.0
			}
			b.moistureGrid[idx] = float32(localMoisture)

			topoVar := (moistNoise - 0.5) * 0.1
			localPressureBar := pBarAtmo * math.Exp(-altitudeKm/baseScaleHeightKm)
			localBoilingPointK := ComputeLocalBoilingPointK(b.seaPalette, localPressureBar)

			localMeltFrac := 0.0
			if !b.isNoSurface && (b.isMoltenWorld || b.seaPalette.SolventKey == "Silicate Magma" || Tclimate >= 800) {
				if Tclimate >= 800 {
					localMeltFrac = clampF(0.01+((Tclimate-800.0)/700.0)*0.99, 0.01, 1.0)
					if b.isMoltenWorld || b.seaPalette.SolventKey == "Silicate Magma" {
						localMeltFrac = math.Max(localMeltFrac*0.65+b.coverageFrac*0.35, b.coverageFrac*0.85)
					}
				} else if (b.isMoltenWorld || b.seaPalette.SolventKey == "Silicate Magma") && Tclimate >= 765 {
					localMeltFrac = b.coverageFrac * ((Tclimate - 765.0) / 35.0)
				}
			}
			localMagmaLevel := -1.0
			if localMeltFrac > 0 && len(b.allElevations) > 0 {
				mIdx := int(math.Floor(float64(len(b.allElevations)-1) * localMeltFrac))
				if mIdx >= len(b.allElevations) {
					mIdx = len(b.allElevations) - 1
				}
				localMagmaLevel = b.allElevations[mIdx]
			}
			isMoltenLavaPool := !b.isNoSurface && localMeltFrac > 0 && hNorm <= localMagmaLevel && (volcVal < 0.35 || localMeltFrac >= 0.98)
			isBelowFreezing := freezingPointK > 0 && Tlocal <= freezingPointK
			isAboveBoiling := !b.isNoSurface && !b.isMoltenWorld && !isMoltenLavaPool && Tclimate < 800 && (b.hasLiquid || pBarAtmo >= 0.005) && Tlocal > localBoilingPointK

			localMoisture = b.assignBiomeCell(
				idx, lat, lon, warpLat, warpLon, hNorm, volcVal, altRatio, Tlocal, Tclimate,
				moistNoise, localMoisture, circulationMoistTerm, topoVar, localPressureBar,
				freezingPointK, approxTminOnGlobe, approxTmaxOnGlobe, localMagmaLevel,
				isBelowSeaLevel, isMoltenLavaPool, isBelowFreezing, isAboveBoiling,
				hasIceBoundaryOnDeepWaterWorld, hasPrecipitatedNH3Icebergs, &warmMeltCandidates,
			)

			if !b.isNoSurface && b.cloudOpacity > 0 && isAnchorRow && (!b.iconFastMode || x%b.pass1Step == 0) {
				b.evalTroposphericCloudCell(
					idx, lat, lon, absLat, latRad, effAbsLat, warpLat, warpLon,
					distFromSubstellar, localMoisture, isMoltenLavaPool,
					subStormLat, subStormLon, midCyclones,
				)
			}
		}
	}

	if b.iconFastMode && !b.isNoSurface && b.cloudOpacity > 0 {
		b.interpolateCloudGrid()
	}

	if b.isWaterIceDominated && len(warmMeltCandidates) >= 4 {
		sort.SliceStable(warmMeltCandidates, func(i, j int) bool {
			return warmMeltCandidates[i].score > warmMeltCandidates[j].score
		})
		minPatches := maxInt(3, int(math.Floor(float64(len(warmMeltCandidates))*0.16)))
		maxPatches := maxInt(minPatches+2, int(math.Floor(float64(len(warmMeltCandidates))*0.30)))
		if b.meltwaterPatchCount < minPatches {
			targetPatches := maxInt(3, int(math.Floor(float64(len(warmMeltCandidates))*0.20)))
			deepCutoff := maxInt(1, int(math.Floor(float64(targetPatches)*0.25)))
			for i := 0; i < targetPatches && i < len(warmMeltCandidates); i++ {
				cand := warmMeltCandidates[i]
				if b.biomeGrid[cand.idx] > 2 && b.biomeGrid[cand.idx] != 23 {
					b.meltwaterPatchCount++
				}
				if i < deepCutoff {
					b.biomeGrid[cand.idx] = 1
				} else if b.hasBiosphere {
					b.biomeGrid[cand.idx] = 23
				} else {
					b.biomeGrid[cand.idx] = 2
				}
			}
		} else if b.meltwaterPatchCount > maxPatches {
			for i := maxPatches; i < len(warmMeltCandidates); i++ {
				cand := warmMeltCandidates[i]
				if b.biomeGrid[cand.idx] <= 2 || b.biomeGrid[cand.idx] == 23 {
					b.biomeGrid[cand.idx] = cand.rockBiome
					b.meltwaterPatchCount--
				}
			}
		}
	}

	return weatherRegime
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

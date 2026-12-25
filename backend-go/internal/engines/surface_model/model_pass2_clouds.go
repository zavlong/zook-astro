package surface_model

import "math"

func (b *modelBuildCtx) evalTroposphericCloudCell(
	idx int,
	lat, lon, absLat, latRad, effAbsLat, warpLat, warpLon float64,
	distFromSubstellar, localMoisture float64,
	isMoltenLavaPool bool,
	subStormLat, subStormLon float64,
	midCyclones []midCyclone,
) {
	isLiquidOceanCell := (b.biomeGrid[idx] <= 2 || b.biomeGrid[idx] == 23) && !isMoltenLavaPool
	evapBoost := 0.88
	if isLiquidOceanCell {
		evapBoost = 1.18
	} else if b.hasLiquid {
		evapBoost = 0.74 + 0.38*localMoisture
	}
	baseDeck := 0.0
	if b.cloudOpacity > 0.78 {
		baseDeck = 0.54
	}

	if b.isTidallyLocked {
		dLatS := lat - subStormLat + warpLat*0.22
		dLonS := (math.Mod(lon-subStormLon+540.0, 360.0)-180.0)*math.Cos(latRad*0.68) + warpLon*0.22
		rDeg := math.Hypot(dLatS, dLonS)
		az := math.Atan2(dLatS, dLonS)

		hemiSpin := -1.0
		if lat >= 0 {
			hemiSpin = 1.0
		}
		spiralTurb := sphericalFbm(lat*2.1, lon*1.9, b.seed+887, b.fbmOct(3))
		spiralPhase := az*2.0*hemiSpin + rDeg*0.088 + spiralTurb*2.8
		spiralRainbands := math.Pow(0.5+0.5*math.Cos(spiralPhase), 1.55)

		substellarAnvil := math.Exp(-math.Pow(rDeg/35.0, 1.8))
		substellarSpiralComplex := math.Exp(-math.Pow(rDeg/68.0, 2.0)) * (0.38 + 0.62*spiralRainbands)

		chevronLon := math.Mod(lon-subStormLon-absLat*1.15+540.0, 360.0) - 180.0
		eastJetEnv := 0.0
		if chevronLon > -12 && chevronLon < 120 {
			eastJetEnv = math.Exp(-math.Pow((chevronLon-42.0)/56.0, 2)) * math.Exp(-math.Pow(absLat/22.0, 2))
		}
		jetStreaks := sphericalFbm(lat*3.0-absLat*0.35, lon*1.2-absLat*1.35, b.seed+991, b.fbmOct(4))
		eastJetClouds := eastJetEnv * (0.36 + 0.64*jetStreaks)

		daysideConvEnv := 1.0
		if distFromSubstellar > 0.52 {
			floorEnv := 0.06
			if b.cloudOpacity > 0.78 {
				floorEnv = 0.42
			}
			daysideConvEnv = math.Max(floorEnv, math.Exp(-math.Pow((distFromSubstellar-0.52)/0.22, 2)))
		}
		bgWisps := sphericalFbm(lat*1.8+warpLat*0.35, lon*1.5+warpLon*0.35, b.seed+937, b.fbmOct(4)) * 0.34 * daysideConvEnv
		rawLockedStorm := math.Max(substellarAnvil*0.98, math.Max(substellarSpiralComplex*0.88, eastJetClouds*0.78)) + bgWisps
		scaledStorm := math.Max(0, (rawLockedStorm*evapBoost-0.18)/0.82)
		b.cloudGrid[idx] = float32(clampF(baseDeck+scaledStorm*(1.0-baseDeck*0.46), 0, 1))
		return
	}

	atmoSwirl := sphericalFbm(lat*1.6, lon*1.2, b.seed+887, b.fbmOct(4))
	rawRotCloud := 0.0
	if b.rotHours < 16 {
		zonalShear := sphericalFbm(lat*3.2+(atmoSwirl-0.5)*18.0, lon*0.85+math.Cos(latRad*6.0)*38.0, b.seed+991, b.fbmOct(5))
		multiBandBelt := 0.78 + 0.28*math.Cos(latRad*6.5+(atmoSwirl-0.5)*1.4)
		rawRotCloud = math.Max(0, (zonalShear*multiBandBelt*evapBoost-0.34)/0.66)
	} else if b.rotHours > 96 {
		chevronShift := lon*1.15 - absLat*1.65 + (atmoSwirl-0.5)*32.0
		globalHadleyWave := sphericalFbm(lat*1.45+warpLat*0.25, chevronShift, b.seed+991, b.fbmOct(5))
		eqAndPolarHood := ComputeObliquityCloudEnvelope(effAbsLat, b.rotHours, b.obliquityProfile)
		rawRotCloud = math.Max(0, (globalHadleyWave*eqAndPolarHood*evapBoost-0.32)/0.68)
	} else {
		shearedCloud := sphericalFbm(lat*2.1+(atmoSwirl-0.5)*28.0, lon*1.65+math.Cos(latRad*3.0)*26.0, b.seed+991, b.fbmOct(5))
		threeCellEnv := ComputeObliquityCloudEnvelope(effAbsLat, b.rotHours, b.obliquityProfile)
		cycloneBoost := 0.0
		for _, cyc := range midCyclones {
			dLatC := lat - cyc.lat + warpLat*0.15
			if math.Abs(dLatC) > cyc.radius*1.45 {
				continue
			}
			dLonC := (math.Mod(lon-cyc.lon+540.0, 360.0)-180.0)*math.Cos(latRad*0.75) + warpLon*0.15
			rC := math.Hypot(dLatC, dLonC)
			if rC < cyc.radius*1.35 {
				azC := math.Atan2(dLatC, dLonC)
				commaSpiral := math.Pow(0.5+0.5*math.Cos(azC*cyc.spin-rC*0.22+atmoSwirl*2.2), 1.45)
				eyeWall := 1.0
				if rC < 2.2 {
					eyeWall = 0.55 + 0.45*(rC/2.2)
				}
				cycVal := math.Exp(-math.Pow(rC/(cyc.radius*0.82), 1.75)) * (0.35 + 0.65*commaSpiral) * eyeWall
				if cycVal > cycloneBoost {
					cycloneBoost = cycVal
				}
			}
		}
		combined3Cell := math.Max(shearedCloud*threeCellEnv, cycloneBoost*0.92+shearedCloud*0.18)
		rawRotCloud = math.Max(0, (combined3Cell*evapBoost-0.35)/0.65)
	}
	b.cloudGrid[idx] = float32(clampF(baseDeck+rawRotCloud*(1.0-baseDeck*0.5), 0, 1))
}

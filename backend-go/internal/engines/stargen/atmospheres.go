package stargen

import (
	"fmt"
	"math"
	"strings"
)

func synthesizePlanetAtmosphereAndHydrosphere(
	ctx *zoneContext,
	b *midBody,
	st *planetAtmoState,
	magField MagneticField,
	h rngHelpers,
) {
	if b.gasFrac >= 0.015 || b.massEarth >= 15 {
		volBase := 0.009
		if b.massEarth < 45 {
			volBase = 0.038
		}
		vol := clamp(volBase*ctx.mScale, 0.002, 0.14)
		he := jsToFixed(0.24*(1-vol), 3)
		h2 := jsToFixed(1-he-vol, 3)
		if b.massEarth >= 42 {
			st.atmoType = "Primary Jovian H2/He Envelope"
		} else {
			st.atmoType = "Primary Neptunian Envelope"
		}
		st.gases["H2"] = h2
		st.gases["He"] = he
		st.gases["CH4_NH3_H2O"] = jsToFixed(vol, 3)
		return
	}

	if st.teq >= 1100 || (st.teq >= 775 && st.muMin > 64) {
		isRefractoryVapor := st.teq >= 1200
		if isRefractoryVapor {
			st.atmoType = "Silicate & Alkali Rock-Vapor Exosphere"
			pv := jsToFixed(h.rand(0.015, 0.24), 3)
			st.pBar = &pv
		} else {
			st.atmoType = "Outgassed Volcanic SO2-Na-K Lava Vapor Sky"
			pv := jsToFixed(h.rand(0.004, 0.065), 3)
			st.pBar = &pv
		}
		st.ghK = jsToFixed(h.rand(22, 48), 1)
		st.tsurf = jsToFixed(st.tatm+st.ghK, 1)
		covPct := clampInt(jsRoundInt(1+((st.tsurf-800)/700.0)*99), 1, 100)
		isGlobalMagma := covPct >= 100
		if st.isChth {
			st.pClass = "Molten Chthonian Planet"
		} else if isGlobalMagma {
			st.pClass = "Molten Magma Ocean Planet"
		} else {
			st.pClass = "Molten Planet"
		}
		if isRefractoryVapor {
			st.gases["SiO"] = 0.48
			st.gases["Na_K"] = 0.22
			st.gases["O2"] = 0.25
			st.gases["Fe_Mg"] = 0.05
		} else {
			st.gases["SO2"] = 0.56
			st.gases["Na_K"] = 0.24
			st.gases["SiO"] = 0.12
			st.gases["O2"] = 0.08
		}
		stateStr := fmt.Sprintf("Surface Liquid Silicate Lava Seas & Volcanic Continents (%d%% Liquid Coverage)", covPct)
		if isGlobalMagma {
			stateStr = "Global Surface Liquid Silicate Magma Ocean (100% Coverage)"
		}
		covCopy := covPct
		st.hydro = &Hydrosphere{
			State:       stateStr,
			Solvent:     "Silicate Magma",
			CoveragePct: &covCopy,
			Biosphere:   nil,
			LiqKm:       clampInt(jsRoundInt(1+st.rE*58*math.Pow(float64(covPct)/100.0, 1.5)), 1, 260),
		}
		return
	}

	if st.muMin > 64 && !(b.massEarth >= 0.25 && b.iceFrac >= 0.04 && st.teq >= 195) {
		st.atmoType = "Airless Barren Vacuum"
		pv := 0.0
		st.pBar = &pv
		st.tsurf = st.teq
		if st.teq >= 245 && b.iceFrac > 0 {
			b.iceFrac = 0
			b.rockFrac = jsToFixed(1-b.gasFrac, 4)
			st.rE = math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98)
			st.dens = (5.514 * b.massEarth) / math.Pow(st.rE, 3)
			st.grav = b.massEarth / (st.rE * st.rE)
		}
		if b.iceFrac >= 0.2 {
			st.pClass = "Frozen World"
		} else if st.isChth {
			st.pClass = "Airless Chthonian Core"
		} else {
			st.pClass = "Barren Rocky World"
		}
		return
	}

	synthesizeVolatilePlanetAtmo(ctx, b, st, magField, h)
}

func applyVenusianRunaway(b *midBody, st *planetAtmoState, avCO2, mSc2 float64, h rngHelpers) (pC, pW, pS float64) {
	if b.iceFrac > 0 {
		b.iceFrac = 0
		b.rockFrac = jsToFixed(1-b.gasFrac, 4)
		st.rE = math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98)
		st.dens = (5.514 * b.massEarth) / math.Pow(st.rE, 3)
		st.grav = b.massEarth / (st.rE * st.rE)
	}
	st.albedo = h.rand(0.62, 0.78)
	st.teq = jsToFixed(st.t0*math.Pow(1-st.albedo, 0.25), 1)
	st.tatm = jsToFixed(math.Pow(math.Pow(st.teq, 4)+math.Pow(st.tInt, 4), 0.25), 1)
	rawPC := math.Max(avCO2, math.Pow(b.massEarth, 0.85)*st.grav*mSc2*h.rand(35, 95))
	pC = clamp(rawPC, 28, 125)
	pW = 0.001
	pS = jsToFixed(h.rand(0.08, 0.55)*math.Pow(b.massEarth, 0.85)*mSc2, 3)
	st.atmoType = "Venusian Desiccated CO2-SO2 Runaway Greenhouse"
	st.pClass = "Venusian World"
	return pC, pW, pS
}

func synthesizeVolatilePlanetAtmo(
	ctx *zoneContext,
	b *midBody,
	st *planetAtmoState,
	magField MagneticField,
	h rngHelpers,
) {
	mSc2 := math.Pow(10, 0.5*ctx.z.FeH)
	effMuMin := st.muMin
	if st.muMin > 28 && b.iceFrac >= 0.015 && st.teq >= 200 {
		if b.massEarth >= 0.25 && b.iceFrac >= 0.04 {
			effMuMin = math.Min(st.muMin, 24.0)
		} else {
			b.iceFrac = 0
			b.rockFrac = jsToFixed(1-b.gasFrac, 4)
			st.rE = math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98)
			st.dens = (5.514 * b.massEarth) / math.Pow(st.rE, 3)
			st.grav = b.massEarth / (st.rE * st.rE)
		}
	}

	hasCont := b.iceFrac < 0.015
	rH2 := 0.0
	if effMuMin <= 4.5 {
		rH2 = math.Pow(b.massEarth, 1.1) * h.rand(1.2, 12.0) * (4.8 - effMuMin)
	}
	rN2 := 0.0
	if effMuMin <= 28 {
		rN2 = math.Pow(b.massEarth, 0.75) * st.grav * mSc2 * h.rand(0.85, 2.6)
	}
	rCO2 := 0.0
	if effMuMin <= 28 {
		rCO2 = math.Pow(b.massEarth, 0.85) * st.grav * mSc2 * h.rand(28, 95)
	} else if effMuMin <= 44 {
		rCO2 = math.Pow(b.massEarth, 1.1) * st.grav * mSc2 * h.rand(0.08, 6.5)
	}

	cCap := 0.0001
	if st.teq >= 195 || rH2 > 0.5 {
		cCap = 500
	} else if st.teq >= 135 {
		cCap = 45 * math.Exp((st.teq-195)/11.5)
	}
	avCO2 := math.Min(rCO2, cCap)
	pH2OInit := 0.01
	if st.teq > 240 {
		pH2OInit = 0.05
	}
	tPot := st.teq + ghDelta(avCO2, rN2, rH2, 0, pH2OInit, 0, 0, st.teq, st.grav)

	var (
		pC                   float64
		pN                   = rN2
		pH                   = rH2
		pO                   float64
		pM                   float64
		pW                   float64
		pS                   float64
		pNH3                 float64
		pH2SO4               float64
		isSupercriticalWater bool
		biosphereDesc        *string
	)

	isSlowOrLocked := strings.Contains(st.spinSt, "1:1") || strings.Contains(st.spinSt, "Slow")
	gravRunaway := math.Pow(clamp(st.grav, 0.25, 3.5), 0.04)
	runawayTeq := 284.0 * gravRunaway
	if isSlowOrLocked {
		runawayTeq += 12.0
	}
	tStarRaw := 5778.0
	if ctx.z.StarTeff != nil {
		tStarRaw = float64(*ctx.z.StarTeff)
	}
	tStar := clamp(tStarRaw, 2600, 7200)
	sRunaway := clamp(1.12+0.000055*(tStar-5778.0), 0.90, 1.28) * math.Pow(clamp(st.grav, 0.25, 3.5), 0.08)
	if isSlowOrLocked {
		sRunaway *= 1.22
	}
	isPastOceanRunaway := st.teq > runawayTeq || st.sEff > sRunaway*1.25
	isBoneDrySurvivor := hasCont && b.iceFrac < 0.004 && st.teq <= 325 && st.sEff <= 1.85
	unbufProb := 0.48
	if ctx.isFGKStar {
		unbufProb = 0.40
	}
	isUnbufferedOceanGreenhouse := !hasCont && (st.teq > 272 || rH2 >= 1.5 || (st.teq >= 242 && h.random() < unbufProb))

	if (isPastOceanRunaway && !isBoneDrySurvivor) || (!hasCont && st.teq >= 278) || (tPot >= 335 && (rH2 >= 1.5 || isUnbufferedOceanGreenhouse)) {
		pC = avCO2
		if hasCont {
			drySurvive := (b.iceFrac < 0.004 && st.teq <= 325 && st.sEff <= 1.85 && h.random() < 0.55) ||
				(b.iceFrac < 0.006 && st.teq <= 480 && h.random() < 0.26)
			youngSteamRunaway := !drySurvive && b.iceFrac >= 0.002 && ctx.z.Age < 0.35 && st.teq < 315 && h.random() < 0.65
			if drySurvive {
				if b.iceFrac > 0 {
					b.iceFrac = 0
					b.rockFrac = jsToFixed(1-b.gasFrac, 4)
					st.rE = math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98)
					st.dens = (5.514 * b.massEarth) / math.Pow(st.rE, 3)
					st.grav = b.massEarth / (st.rE * st.rE)
				}
				pN = clamp(math.Pow(b.massEarth, 0.65)*h.rand(0.28, 1.25), 0.20, 1.55)
				pC = clamp(h.rand(0.08, 1.10)*math.Pow(b.massEarth, 0.5), 0.05, 1.35)
				pS = jsToFixed(h.rand(0.0, 0.012), 4)
				pW = 0
				st.atmoType = "Dry Warm N2-CO2 Desert Sky"
				if b.massEarth > 2.0 {
					st.pClass = "Arid Super-Earth"
				} else {
					st.pClass = "Arid Terrestrial"
				}
			} else if youngSteamRunaway {
				pC = clamp(avCO2*h.rand(0.04, 0.18), 0.12, 6.0)
				pN = clamp(pN, 0.25, 2.8)
				tIt := math.Max(345, st.teq+ghDelta(pC, pN, pH, 0, 0.25, 0, 0, st.teq, st.grav))
				for s := 0; s < 10; s++ {
					var pSatW float64
					if tIt >= 647.1 {
						pSatW = 220.6
					} else {
						pSatW = 1.013 * math.Exp(13.7*(1-373.15/tIt))
					}
					pW = clamp(math.Max(pSatW, (pC+pN+pH)*0.12), 0.5, 220.6)
					tIt = 0.35*tIt + 0.65*(st.teq+ghDelta(pC, pN, pH, 0, pW, 0, 0, st.teq, st.grav))
				}
				st.atmoType = "Greenhouse Water World (Water-Saturated Ocean Sky)"
				st.pClass = "Greenhouse Water World"
			} else {
				// Mature runaway greenhouse: oceans boiled & photolyzed away
				sulfateBuffered := st.teq <= 380 && h.random() < 0.14
				if sulfateBuffered {
					if b.iceFrac > 0 {
						b.iceFrac = 0
						b.rockFrac = jsToFixed(1-b.gasFrac, 4)
						st.rE = math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98)
						st.dens = (5.514 * b.massEarth) / math.Pow(st.rE, 3)
						st.grav = b.massEarth / (st.rE * st.rE)
					}
					pW = 0
					pC = clamp(avCO2*h.rand(0.04, 0.32), 0.8, 24)
					pS = jsToFixed(h.rand(0.08, 0.65)*math.Pow(b.massEarth, 0.85)*mSc2, 3)
					tTest := st.teq + ghDelta(pC, pN, pH, 0, 0.005, 0, pS, st.teq, st.grav)
					tDecompH2SO4 := 545 + 10*math.Log(1+pC+pN+pS)
					if tTest >= 275 && tTest <= tDecompH2SO4 {
						pH2SO4 = jsToFixed(clamp(h.rand(0.008, 0.065)*(pS+0.2), 0.002, 0.18), 4)
						st.atmoType = "Dense CO2-SO2 Sky w/ Surface H2SO4 Acid Rain"
						if h.random() < 0.78 {
							st.pClass = "Sulfuric Acid Marine World"
						} else {
							st.pClass = "Sulfuric Acid Ocean World"
						}
					} else {
						pC, pW, pS = applyVenusianRunaway(b, st, avCO2, mSc2, h)
					}
				} else {
					pC, pW, pS = applyVenusianRunaway(b, st, avCO2, mSc2, h)
				}
			}
		} else {
			pC = clamp(avCO2*h.rand(0.04, 0.16), 0.12, 5.5)
			pN = clamp(pN, 0.25, 2.8)
			tIt := math.Max(295, st.teq+ghDelta(pC, pN, pH, 0, 0.08, 0, 0, st.teq, st.grav))
			for s := 0; s < 10; s++ {
				var pSatW float64
				if tIt < 273.15 {
					pSatW = 0.0061
				} else if tIt >= 647.1 {
					pSatW = 220.6
				} else {
					pSatW = 1.013 * math.Exp(13.7*(1-373.15/tIt))
				}
				pW = math.Max(pSatW, (pC+pN+pH)*0.08)
				tIt = 0.35*tIt + 0.65*(st.teq+ghDelta(pC, pN, pH, 0, pW, 0, 0, st.teq, st.grav))
			}
			if tIt >= 647.1 || pW >= 220.6 || (st.teq >= 286 && b.iceFrac >= 0.03 && b.massEarth >= 0.25) {
				pW = 220.6
				isSupercriticalWater = true
				st.atmoType = "Continuous Supercritical Steam-Fluid Envelope (No Surface)"
				st.pClass = "Supercritical Water World"
			} else {
				if rH2 >= 1.5 {
					st.atmoType = "Hycean Greenhouse Water World (Pressure-Cooker Ocean)"
				} else {
					st.atmoType = "Greenhouse Water World (Water-Saturated Ocean Sky)"
				}
				st.pClass = "Greenhouse Water World"
			}
		}
	} else if effMuMin > 28 && effMuMin <= 64 {
		if effMuMin <= 44 && b.iceFrac < 0.05 && st.teq >= 180 && st.teq <= 460 && h.random() < 0.28 {
			pC = clamp(h.rand(0.22, 1.45)*math.Pow(b.massEarth, 0.45), 0.18, 1.75)
			pN = clamp(h.rand(0.06, 0.38), 0.05, 0.42)
			pS = jsToFixed(h.rand(0.0, 0.008), 4)
			st.atmoType = "Moderate Dry CO2-N2 Desert Sky"
			st.pClass = "Arid Terrestrial"
		} else {
			if effMuMin <= 44 {
				pC = avCO2
			}
			if st.teq >= 150 && b.iceFrac < 0.08 {
				pS = jsToFixed(math.Pow(b.massEarth, 0.9)*st.grav*mSc2*h.rand(0.18, 3.8), 3)
			} else {
				pS = jsToFixed(h.rand(0.002, 0.04)*b.massEarth, 4)
			}
			tTest := st.teq + ghDelta(pC, 0, 0, 0, 0, 0, pS, st.teq, st.grav)
			if tTest >= 245 && b.iceFrac > 0 {
				b.iceFrac = 0
				b.rockFrac = jsToFixed(1-b.gasFrac, 4)
			}
			pTotHeavy := pC + pS
			tBoilSO2 := math.Min(428, 263.15/math.Max(0.5, 1-math.Log(math.Max(0.05, pTotHeavy))/10.5))
			pSatSO2 := 1e9
			if tTest >= 197.7 && tTest <= 430.8 {
				pSatSO2 = 1.013 * math.Exp(10.5*(1-263.15/tTest))
			}
			if tTest >= 197.7 && tTest <= tBoilSO2 && pTotHeavy >= math.Max(0.04, pSatSO2*0.5) {
				st.atmoType = "Heavy Volcanic SO2-CO2 Equilibrium Sky"
				if h.random() < 0.78 {
					st.pClass = "Volcanic SO2 Marine World"
				} else {
					st.pClass = "Volcanic SO2 Ocean World"
				}
			} else {
				if pC+pS >= 0.05 {
					st.atmoType = "Thin Volcanic CO2-SO2 Sky"
				} else {
					st.atmoType = "Tenuous Heavy-Gas Exosphere"
				}
				if b.iceFrac >= 0.15 {
					st.pClass = "Frozen World"
				} else {
					st.pClass = "Martian World"
				}
			}
		}
	} else if tPot >= 274 && effMuMin <= 28 {
		synthesizeTemperateAtmo(ctx, b, st, magField, h, hasCont, avCO2, mSc2, &pC, &pN, pH, &pO, &pM, &pW, &pS, &pH2SO4, &biosphereDesc)
	} else if st.teq >= 135 || b.iceFrac < 0.15 {
		synthesizeCoolAtmo(ctx, b, st, magField, h, effMuMin, avCO2, mSc2, &pC, &pN, pH, &pM, &pNH3, &pS, &biosphereDesc)
	} else {
		synthesizeCryogenicAtmo(ctx, b, st, magField, h, effMuMin, rH2, &pN, pH, &pM, &pNH3, &biosphereDesc)
	}

	finalizePlanetHydrosphere(ctx, b, st, effMuMin, isSupercriticalWater, biosphereDesc, pC, pN, pH, pO, pM, pW, pNH3, pS, pH2SO4, h)
}

func synthesizeTemperateAtmo(
	ctx *zoneContext, b *midBody, st *planetAtmoState, magField MagneticField, h rngHelpers,
	hasCont bool, avCO2, mSc2 float64,
	pC, pN *float64, pH float64, pO, pM, pW, pS, pH2SO4 *float64, biosphereDesc **string,
) {
	if hasCont {
		tAtMinCO2 := st.teq + ghDelta(5.2, *pN, pH, 0, 0.001, 0, 0, st.teq, st.grav)
		tAtMaxCO2 := st.teq + ghDelta(math.Min(55, math.Max(5.2, avCO2)), *pN, pH, 0, 0.001, 0, 0, st.teq, st.grav)
		canBeLiquidCO2 := b.iceFrac < 0.005 && avCO2 >= 5.5 && tAtMinCO2 <= 301.0 && tAtMaxCO2 >= 220.0

		sulfurChance := 0.08
		co2SeaChance := 0.10
		if ctx.isFGKStar {
			sulfurChance = 0.03
			co2SeaChance = 0.07
		}
		isDesiccatedSulfur := b.iceFrac < 0.003 && st.teq >= 220 && h.random() < sulfurChance
		isHighPressureCO2 := !isDesiccatedSulfur && canBeLiquidCO2 && h.random() < co2SeaChance
		aridChance := 0.18
		if ctx.isFGKStar && st.teq < 280 {
			aridChance = 0.12
		} else if ctx.isFGKStar && st.teq < 295 {
			aridChance = 0.15
		} else if st.teq >= 295 || !ctx.isFGKStar {
			aridChance = 0.22
		}
		isAridDesert := !isDesiccatedSulfur && !isHighPressureCO2 && b.iceFrac < 0.008 && h.random() < aridChance

		if isDesiccatedSulfur {
			*pC = clamp(avCO2*h.rand(0.05, 0.25), 0.4, 14)
			*pS = jsToFixed(h.rand(0.35, 3.2)*st.grav*mSc2, 3)
			tTest := st.teq + ghDelta(*pC, *pN, pH, 0, 0, 0, *pS, st.teq, st.grav)
			pTotS := *pC + *pN + pH + *pS
			tBoilSO2 := math.Min(428, 263.15/math.Max(0.5, 1-math.Log(math.Max(0.05, pTotS))/10.5))
			tBoilH2SO4 := 610 + 18*math.Log(1+pTotS)
			hasContinents := h.random() < 0.78
			if tTest > tBoilSO2 && tTest <= tBoilH2SO4 {
				*pH2SO4 = jsToFixed(h.rand(0.01, 0.06), 3)
				st.atmoType = "Sulfurous CO2-SO2-H2SO4 Acidic Sky"
				if hasContinents {
					st.pClass = "Sulfuric Acid Marine World"
				} else {
					st.pClass = "Sulfuric Acid Ocean World"
				}
			} else if tTest >= 198 && tTest <= tBoilSO2 {
				st.atmoType = "Volcanic N2-CO2-SO2 Sulfurous Sky"
				if hasContinents {
					st.pClass = "Volcanic SO2 Marine World"
				} else {
					st.pClass = "Volcanic SO2 Ocean World"
				}
			} else {
				st.atmoType = "Venusian Desiccated CO2-SO2 Runaway Greenhouse"
				st.pClass = "Venusian World"
			}
		} else if isHighPressureCO2 {
			targetT := h.rand(math.Max(222, tAtMinCO2), math.Min(301.5, tAtMaxCO2))
			*pW = 0.001
			*pC = solveCO2ForTargetTemp(targetT, st.teq, *pN, pH, 0, *pW, 0, 0, st.grav, 5.2, math.Min(55, avCO2))
			st.atmoType = "High-Pressure Super-Dense CO2-N2 Sky (Liquid CO2 Regime)"
			if h.random() < 0.72 {
				st.pClass = "Liquid CO2 Marine World"
			} else {
				st.pClass = "High-Pressure Liquid CO2 Ocean World"
			}
		} else if isAridDesert {
			*pN = clamp(math.Pow(b.massEarth, 0.65)*h.rand(0.32, 1.35), 0.22, 1.65)
			*pW = h.rand(0.0004, 0.0032)
			targetT := h.rand(276, 342)
			*pC = solveCO2ForTargetTemp(targetT, st.teq, *pN, pH, 0.0005, *pW, 0, 0, st.grav, 0.001, math.Min(1.65, avCO2))
			bioAridChance := 0.30
			if ctx.isNeutronOrBH {
				bioAridChance = 0
			} else if ctx.isWhiteDwarf {
				bioAridChance = 0.01
			} else if ctx.isFGKStar {
				bioAridChance = 0.48
			}
			minAridAge := 1.5
			if ctx.isFGKStar {
				minAridAge = 1.1
			}
			bioArid := ctx.z.Age >= minAridAge && *pC < 1.5 && h.random() < bioAridChance
			if bioArid {
				*pO = *pN * h.rand(0.08, 0.22)
				*pM = 0.0001
				desc := "Active Xerophytic & Endolithic Arid-Continent Biosphere"
				*biosphereDesc = &desc
				st.atmoType = "Arid N2-O2 Steppe-Desert Biosphere Sky"
			} else {
				*pO = 0
				*pM = h.rand(0.0005, 0.004)
				st.atmoType = "Dry N2-CO2 Arid Continental Sky"
			}
			if b.massEarth > 2.0 {
				st.pClass = "Arid Super-Earth"
			} else {
				st.pClass = "Arid Terrestrial"
			}
		} else {
			*pN = math.Max(*pN, clamp(math.Pow(b.massEarth, 0.65)*h.rand(0.75, 1.8), 0.65, 6.0))
			rh := h.rand(0.48, 0.72)
			targetT := h.rand(280, 306)
			tIter := targetT
			for iter := 0; iter < 4; iter++ {
				pSatW := 1.013 * math.Exp(13.7*(1-373.15/math.Max(220.0, tIter)))
				*pW = clamp(pSatW*rh, 0.005, 12.0)
				*pC = solveCO2ForTargetTemp(targetT, st.teq, *pN, pH, 0.001, *pW, 0, 0, st.grav, 0.0002, avCO2)
				tIter = st.teq + ghDelta(*pC, *pN, pH, 0.001, *pW, 0, 0, st.teq, st.grav)
			}
			pSatFinal := 1.013 * math.Exp(13.7*(1-373.15/math.Max(220.0, tIter)))
			*pW = clamp(pSatFinal*rh, 0.005, 12.0)
			tFinal := st.teq + ghDelta(*pC, *pN, pH, 0.001, *pW, 0, 0, st.teq, st.grav)
			if tFinal >= 342.0 {
				*pO = 0
				*pM = 0
				*biosphereDesc = nil
				if ctx.z.Age >= 0.5 {
					*pC, *pW, *pS = applyVenusianRunaway(b, st, avCO2, mSc2, h)
				} else {
					*pW = clamp(pSatFinal, 0.5, 45.0)
					st.atmoType = "Greenhouse Water World (Water-Saturated Ocean Sky)"
					st.pClass = "Greenhouse Water World"
				}
				return
			}
			bioChance := 0.86
			if ctx.isNeutronOrBH {
				bioChance = 0
			} else if ctx.isWhiteDwarf {
				bioChance = 0.025
			} else if ctx.isFGKStar {
				bioChance = 0.96
			}
			minBioAge := 1.1
			if ctx.isFGKStar {
				minBioAge = 0.75
			}
			bio := ctx.z.Age >= minBioAge && *pC < 4.5 && h.random() < bioChance
			if bio {
				atmoColumnBar := *pC + *pN + pH + *pW
				surfaceShielded := magField.ShieldingEfficiencyPct >= 10 || atmoColumnBar >= 0.35
				var desc string
				if ctx.isWhiteDwarf {
					desc = "Active Unicellular Radiotolerant Microbial Biosphere (White Dwarf Relic)"
				} else if surfaceShielded {
					ageCut := 1.9
					if ctx.isFGKStar {
						ageCut = 1.3
					}
					if ctx.z.Age >= ageCut {
						desc = "Active Multicellular Aerobic (O2-N2) Continental & Marine Biosphere"
					} else {
						desc = "Active Unicellular Microbial (Archaean/Prokaryotic) Continental & Marine Biosphere"
					}
				} else {
					ageCut := 2.3
					if ctx.isFGKStar {
						ageCut = 1.7
					}
					if ctx.z.Age >= ageCut {
						desc = "Active Multicellular Pelagic & Benthic Marine Biosphere (Radiotolerant Terrestrial Algal Mats)"
					} else {
						desc = "Active Unicellular Radiotolerant Terrestrial & Marine Microbial Biosphere (High Radiation Crusts)"
					}
				}
				*biosphereDesc = &desc
			}
			if bio {
				*pO = *pN * h.rand(0.18, 0.32)
				*pM = 0.0001
			} else {
				*pO = 0
				*pM = h.rand(0.002, 0.02)
			}
			if *pC >= 0.5 {
				st.atmoType = "Outer-HZ Dense CO2-N2 Temperate Greenhouse"
			} else if bio {
				st.atmoType = "N2-O2 Biosphere Sky (Earth-Class)"
			} else {
				st.atmoType = "Prebiotic N2-CO2 Marine Sky"
			}
			if b.massEarth > 2.0 {
				st.pClass = "Temperate Super-Earth"
			} else {
				st.pClass = "Temperate Terrestrial"
			}
		}
	} else {
		*pN = clamp(math.Pow(b.massEarth, 0.65)*h.rand(0.45, 1.8), 0.35, 3.2)
		targetT := h.rand(284, 326)
		pSatTarget := 1.013 * math.Exp(13.7*(1-373.15/targetT))
		*pW = jsToFixed(math.Max(pSatTarget, *pN*0.045), 4)
		*pC = solveCO2ForTargetTemp(targetT, st.teq, *pN, pH, 0.001, *pW, 0, 0, st.grav, 0.0005, math.Min(5.5, avCO2))
		bioPelagicChance := 0.44
		if ctx.isNeutronOrBH {
			bioPelagicChance = 0
		} else if ctx.isWhiteDwarf {
			bioPelagicChance = 0.015
		} else if ctx.isFGKStar {
			bioPelagicChance = 0.64
		}
		minBioAge := 1.5
		if ctx.isFGKStar {
			minBioAge = 1.0
		}
		bioPelagic := ctx.z.Age >= minBioAge && *pC < 6.0 && h.random() < bioPelagicChance
		if bioPelagic {
			*pO = *pN * h.rand(0.1, 0.24)
			var desc string
			if ctx.isWhiteDwarf {
				desc = "Active Unicellular Deep-Water Microbial Biosphere (White Dwarf Relic)"
			} else {
				isShielded := magField.ShieldingEfficiencyPct >= 15 || (*pC+*pN+pH+*pW) >= 0.45
				ageCut := 2.3
				if ctx.isFGKStar {
					ageCut = 1.6
				}
				if ctx.z.Age >= ageCut {
					if isShielded {
						desc = "Active Multicellular Pelagic Marine Biosphere"
					} else {
						desc = "Active Multicellular Deep-Pelagic Ocean Biosphere (Surface Unshielded / Radiation Filtered Below 30m)"
					}
				} else if isShielded {
					desc = "Active Unicellular Pelagic Microbial Biosphere"
				} else {
					desc = "Active Unicellular Deep-Water Microbial Biosphere (Cosmic Ray Attenuation)"
				}
			}
			*biosphereDesc = &desc
		}
		if bioPelagic {
			st.atmoType = "Biogenic N2-O2-H2O Pelagic Sky (Marine Biosphere)"
		} else {
			st.atmoType = "Thick N2-CO2-H2O Pelagic Ocean Sky"
		}
		st.pClass = "Temperate Pelagic Water World"
	}
}

package stargen

import (
	"fmt"
	"math"
)

func buildAmmoniaBiosphereDesc(
	ctx *zoneContext,
	isContinentalNH3, hasIcebergContinents, isShielded bool,
	gkComplexProb, defaultComplexProb float64,
	h rngHelpers,
) string {
	bioNH3Complex := "Unicellular"
	if !ctx.isWhiteDwarf {
		ageCut := 2.6
		prob := defaultComplexProb
		if ctx.isFGKStar {
			ageCut = 1.9
			prob = gkComplexProb
		}
		if ctx.z.Age >= ageCut && h.random() < prob {
			bioNH3Complex = "Multicellular"
		}
	}
	if isContinentalNH3 {
		if isShielded {
			return fmt.Sprintf("Active %s Ammoniated (NH3-H2O) Marine & Cryo-Continental Biosphere", bioNH3Complex)
		}
		if bioNH3Complex == "Multicellular" {
			return "Active Multicellular Pelagic Marine Biosphere (Radiotolerant Cryo-Continental Algal Mats)"
		}
		return "Active Unicellular Radiotolerant Cryo-Continental & Marine Ammoniated Biosphere"
	}
	if hasIcebergContinents {
		if isShielded {
			return fmt.Sprintf("Active %s Ammoniated (NH3-H2O) Marine & Floating H2O-Iceberg Shelf Biosphere", bioNH3Complex)
		}
		return fmt.Sprintf("Active %s Sub-Iceberg & Radiotolerant Shelf-Algal Ammoniated Biosphere", bioNH3Complex)
	}
	if isShielded {
		return fmt.Sprintf("Active %s Pelagic Ammoniated (NH3-H2O) Marine Biosphere", bioNH3Complex)
	}
	return fmt.Sprintf("Active %s Deep Pelagic Ammoniated (NH3-H2O) Biosphere (Cosmic Ray Attenuation)", bioNH3Complex)
}

func synthesizeCoolAtmo(
	ctx *zoneContext, b *midBody, st *planetAtmoState, magField MagneticField, h rngHelpers,
	effMuMin, avCO2, mSc2 float64,
	pC, pN *float64, pH float64, pM, pNH3, pS *float64, biosphereDesc **string,
) {
	*pC = avCO2
	canFormAmmoniaWorld := effMuMin <= 28 && st.teq >= 115 && (b.iceFrac >= 0.015 || (b.iceFrac >= 0.001 && h.random() < 0.42))

	if canFormAmmoniaWorld {
		pCNH3 := jsToFixed(clamp(h.rand(0.0003, 0.008), 0.0002, avCO2), 4)
		*pNH3 = jsToFixed(clamp(*pN*h.rand(0.02, 0.11)*math.Max(0.5, mSc2), 0.006, 0.85), 4)
		*pM = jsToFixed(clamp(*pN*h.rand(0.01, 0.06), 0.002, 0.35), 4)
		tSub := st.teq + ghDelta(pCNH3, *pN, pH, *pM, 0, *pNH3, 0, st.teq, st.grav)
		if tSub >= 176 && tSub <= 265 && pCNH3+*pN+pH+*pNH3 >= 0.12 {
			*pC = pCNH3
			isContinentalNH3 := b.iceFrac < 0.04
			hasIcebergContinents := !isContinentalNH3 && (tSub < 242 || h.random() < 0.78)
			bioNH3Chance := 0.36
			if ctx.isNeutronOrBH {
				bioNH3Chance = 0
			} else if ctx.isWhiteDwarf {
				bioNH3Chance = 0.008
			} else if ctx.isFGKStar {
				bioNH3Chance = 0.52
			}
			minAge := 1.6
			if ctx.isFGKStar {
				minAge = 1.2
			}
			bioNH3 := ctx.z.Age >= minAge && h.random() < bioNH3Chance
			if bioNH3 {
				pMBio := jsToFixed(clamp(*pM*h.rand(1.3, 2.2), 0.006, 0.45), 4)
				if st.teq+ghDelta(*pC, *pN, pH, pMBio, 0, *pNH3, 0, st.teq, st.grav) <= 265 {
					*pM = pMBio
				}
				nh3Shielded := magField.ShieldingEfficiencyPct >= 15 || (*pC+*pN+pH+*pM+*pNH3) >= 0.40
				desc := buildAmmoniaBiosphereDesc(ctx, isContinentalNH3, hasIcebergContinents, nh3Shielded, 0.68, 0.55, h)
				*biosphereDesc = &desc
				st.atmoType = "N2-NH3-CH4 Cryo-Biosphere Sky (Ammonia Life)"
				if isContinentalNH3 || hasIcebergContinents {
					st.pClass = "Cryo-Ammonia Terrestrial"
				} else {
					st.pClass = "Cryo-Ammonia Pelagic World"
				}
			} else {
				st.atmoType = "Sub-Zero N2-NH3-CH4 Ammonia Greenhouse Sky"
				if isContinentalNH3 || hasIcebergContinents {
					st.pClass = "Cryo-Ammonia Marine World"
				} else {
					st.pClass = "Cryo-Ammonia Ocean World"
				}
			}
		} else {
			*pNH3 = 0
			*pM = 0
			st.atmoType = "Cold Glaciated CO2-N2 Sky"
			if b.iceFrac >= 0.15 {
				st.pClass = "Frozen World"
			} else {
				st.pClass = "Martian World"
			}
		}
		return
	}

	if b.iceFrac < 0.025 && effMuMin <= 44 {
		if h.random() < 0.26 {
			*pN = clamp(math.Max(*pN*0.5, math.Pow(b.massEarth, 0.65)*h.rand(0.24, 1.10)), 0.20, 1.45)
			*pC = clamp(h.rand(0.12, 1.35)*math.Pow(b.massEarth, 0.55), 0.10, 1.60)
			*pS = 0
			st.atmoType = "Moderate Cold Dry N2-CO2 Sky"
			st.pClass = "Arid Terrestrial"
			return
		}
		tAtMinCO2 := st.teq + ghDelta(5.2, *pN, pH, 0, 0, 0, 0, st.teq, st.grav)
		tAtMaxCO2 := st.teq + ghDelta(math.Max(5.2, avCO2), *pN, pH, 0, 0, 0, 0, st.teq, st.grav)
		if avCO2 >= 5.2 && tAtMinCO2 <= 302.0 && tAtMaxCO2 >= 218.0 {
			targetT := h.rand(math.Max(220, tAtMinCO2), math.Min(301, tAtMaxCO2))
			*pC = solveCO2ForTargetTemp(targetT, st.teq, *pN, pH, 0, 0, 0, 0, st.grav, 5.2, avCO2)
			st.atmoType = "High-Pressure Condensed CO2-N2 Sky"
			if h.random() < 0.72 {
				st.pClass = "Liquid CO2 Marine World"
			} else {
				st.pClass = "High-Pressure Liquid CO2 Ocean World"
			}
			return
		}
		if st.teq >= 155 && *pN >= 0.08 && h.random() < 0.38 {
			*pS = jsToFixed(h.rand(0.15, 1.8)*st.grav*mSc2, 3)
			tSO2 := st.teq + ghDelta(*pC, *pN, pH, 0, 0, 0, *pS, st.teq, st.grav)
			if tSO2 >= 198 && tSO2 <= 285 {
				st.atmoType = "Cryo-Volcanic N2-SO2-CO2 Sky"
				if h.random() < 0.78 {
					st.pClass = "Volcanic SO2 Marine World"
				} else {
					st.pClass = "Volcanic SO2 Ocean World"
				}
				return
			}
			*pS = 0
			if *pC+*pN+pH < 0.05 {
				st.atmoType = "Mars-Class Thin CO2 Sky"
			} else {
				st.atmoType = "Cold Glaciated CO2-N2 Sky"
			}
			st.pClass = "Martian World"
			return
		}
	}

	if *pC+*pN+pH < 0.05 {
		st.atmoType = "Mars-Class Thin CO2 Sky"
	} else {
		st.atmoType = "Cold Glaciated CO2-N2 Sky"
	}
	if b.iceFrac >= 0.15 {
		st.pClass = "Frozen World"
	} else {
		st.pClass = "Martian World"
	}
}

func synthesizeCryogenicAtmo(
	ctx *zoneContext, b *midBody, st *planetAtmoState, magField MagneticField, h rngHelpers,
	effMuMin, rH2 float64, pN *float64, pH float64, pM, pNH3 *float64, biosphereDesc **string,
) {
	if effMuMin > 28 || st.teq < 62 {
		st.atmoType = "Frozen Cryogenic Vacuum"
		st.pClass = "Frozen World"
		return
	}
	*pN = clamp(math.Pow(b.massEarth/0.022, 0.65)*h.rand(0.8, 2.5), 0.08, 12)
	if effMuMin <= 16.5 {
		*pM = *pN * h.rand(0.03, 0.12)
	}
	if st.teq >= 115 && (rH2 >= 0.8 || *pN >= 3.5) {
		*pNH3 = jsToFixed(*pN*h.rand(0.015, 0.06), 4)
	}
	tOuter := st.teq + ghDelta(0, *pN, pH, *pM, 0, *pNH3, 0, st.teq, st.grav)
	if tOuter >= 176 && tOuter <= 265 {
		*pNH3 = math.Max(*pNH3, jsToFixed(*pN*0.025, 4))
		isContinentalNH3 := b.iceFrac < 0.04
		hasIcebergContinents := !isContinentalNH3 && (tOuter < 242 || h.random() < 0.78)
		bioNH3OuterChance := 0.32
		if ctx.isNeutronOrBH {
			bioNH3OuterChance = 0
		} else if ctx.isWhiteDwarf {
			bioNH3OuterChance = 0.008
		} else if ctx.isFGKStar {
			bioNH3OuterChance = 0.46
		}
		minAge := 1.6
		if ctx.isFGKStar {
			minAge = 1.2
		}
		bioNH3 := ctx.z.Age >= minAge && h.random() < bioNH3OuterChance
		if bioNH3 {
			nh3OuterShielded := magField.ShieldingEfficiencyPct >= 15 || (*pN+pH+*pM+*pNH3) >= 0.40
			desc := buildAmmoniaBiosphereDesc(ctx, isContinentalNH3, hasIcebergContinents, nh3OuterShielded, 0.65, 0.52, h)
			*biosphereDesc = &desc
			st.atmoType = "H2-N2-NH3 Cryo-Biosphere Sky (Ammonia Life)"
			if isContinentalNH3 || hasIcebergContinents {
				st.pClass = "Cryo-Ammonia Terrestrial"
			} else {
				st.pClass = "Cryo-Ammonia Pelagic World"
			}
		} else {
			st.atmoType = "H2-N2-NH3 Collision-Induced Ammonia Greenhouse"
			if isContinentalNH3 || hasIcebergContinents {
				st.pClass = "Cryo-Ammonia Marine World"
			} else {
				st.pClass = "Cryo-Ammonia Ocean World"
			}
		}
	} else if tOuter >= 88 && tOuter <= 145 && *pM > 0 {
		*pNH3 = 0
		st.atmoType = "Dense Cryogenic N2-CH4 Smog"
		st.pClass = "Methane World"
	} else {
		*pNH3 = 0
		st.atmoType = "Cold Cryogenic N2-CH4 Sky"
		st.pClass = "Frozen World"
	}
}

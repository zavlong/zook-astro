package stargen

import (
	"fmt"
	"math"
	"strings"
)

var romanNumerals = []string{"I", "II", "III", "IV", "V", "VI", "VII", "VIII"}

func buildSingleMoon(
	ctx *zoneContext,
	b *midBody,
	fI, moonIdxCounter int,
	mE, aRp, em, inc float64,
	orig string,
	rE, teq, t0, xuv float64,
	isCold bool,
	hostMag MagneticField,
	h rngHelpers,
) Moon {
	numeral := fmt.Sprintf("M%d", moonIdxCounter)
	if moonIdxCounter >= 1 && moonIdxCounter <= len(romanNumerals) {
		numeral = romanNumerals[moonIdxCounter-1]
	}

	originLabel := "Circumplanetary Accretion Sub-Disk"
	switch orig {
	case "Captured":
		originLabel = "Gravitationally Captured Planetesimal"
	case "Impact":
		originLabel = "Giant Impact Debris Disk"
	case "Titan":
		originLabel = "Late-Stage Sub-Disk Merger (Titan-Mode)"
	}

	var iceF float64
	if isCold {
		if orig == "Impact" {
			iceF = clamp(b.iceFrac*h.rand(0.6, 1.1), 0.05, 0.55)
		} else {
			iceF = clamp(h.rand(0.32, 0.58), 0.15, 0.65)
		}
	} else {
		iceF = clamp(b.iceFrac*h.rand(0.2, 0.6), 0, 0.18)
	}

	rmEPrelim := math.Max(0.0005, (1.0+0.19*iceF)*math.Pow(mE, 0.275))
	pD := 365.25 * math.Sqrt(math.Pow((aRp*rE)/AUREarth, 3)/((b.massEarth+mE)/MSunEarth))
	tW := 0.0
	if em > 0.0005 && mE >= 1e-5 {
		tW = 2.5 *
			math.Pow(b.massEarth/317.83, 2.5) *
			math.Pow(rmEPrelim/0.286, 3) *
			math.Pow(em/0.0041, 2) *
			math.Pow(math.Max(0.15, (aRp*rE)/66), -7.5)
	}

	if tW >= 1.0 || (teq >= 245 && mE < 0.15) {
		iceF = 0
	} else if tW >= 0.2 {
		iceF *= 0.45
	}
	rockF := jsToFixed(1.0-iceF, 4)
	iceF = jsToFixed(iceF, 4)

	rmE := math.Max(0.0005, (0.98*rockF+1.19*iceF)*math.Pow(mE, 0.275))
	rKm := jsRoundInt(rmE * 6371)
	if rKm < 8 {
		rKm = 8
	}
	mDens := jsToFixed((5.514*mE)/math.Pow(rmE, 3), 2)
	mGrav := jsToFixed(mE/(rmE*rmE), 3)
	aKm := jsRoundInt(aRp * rE * 6371)

	mc := "Regular Moonlet"
	switch {
	case orig == "Captured":
		if mE >= 0.0008 {
			mc = "Captured Retrograde Dwarf (Triton-Class)"
		} else {
			mc = "Captured Irregular Asteroid"
		}
	case tW >= 1.2 && mE >= 0.002:
		mc = "Volcanic Tidal-Magma Moon (Io-Class)"
	case mE >= 0.06 && teq >= 195 && teq <= 330:
		mc = "Temperate Habitable Exomoon"
	case mE >= 0.012 && teq >= 135 && teq < 215:
		mc = "Cryo-Ammonia Marine Moon"
	case mE >= 0.012 && teq >= 65 && teq <= 170:
		mc = "Methane Moon"
	case isCold && tW >= 0.03 && mE >= 0.001:
		mc = "Subsurface-Ocean Moon (Europa-Class)"
	case mE >= 0.001:
		if isCold {
			mc = "Major Icy Moon (Ganymede-Class)"
		} else {
			mc = "Major Rocky Moon (Luna-Class)"
		}
	}

	var mAlb float64
	switch {
	case strings.Contains(mc, "Europa") || strings.Contains(mc, "Icy") || strings.Contains(mc, "Triton"):
		mAlb = jsToFixed(h.rand(0.45, 0.68), 2)
	case strings.Contains(mc, "Io"):
		mAlb = jsToFixed(h.rand(0.52, 0.63), 2)
	case strings.Contains(mc, "Titan") || strings.Contains(mc, "Methane") || strings.Contains(mc, "Ammonia") || strings.Contains(mc, "Habitable"):
		mAlb = jsToFixed(h.rand(0.22, 0.34), 2)
	default:
		mAlb = jsToFixed(h.rand(0.11, 0.24), 2)
	}

	isRetro := inc > 90
	var rotHrs float64
	if orig == "Captured" && aRp > 30 {
		rotHrs = jsToFixed(h.rand(9, 48), 1)
	} else {
		rotHrs = jsToFixed(pD*24, 1)
	}
	mSpinState := "1:1 Tidally Locked to Host Planet"
	if orig == "Captured" && aRp > 30 {
		if isRetro {
			mSpinState = "Captured Retrograde Free Spin"
		} else {
			mSpinState = "Captured Prograde Free Spin"
		}
	} else if isRetro {
		mSpinState = "1:1 Tidally Locked (Retrograde Orbit)"
	}

	moonMag := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: mE, radiusEarth: rmE, densityGcm3: mDens,
		rockFrac: rockF, iceFrac: iceF, gasFrac: 0,
		aAU: b.a, starLum: ctx.z.Lum, starMass: ctx.z.Mass, sysAgeGyr: ctx.z.Age,
		rotHours: rotHrs, isMoon: true, tidalW: tW, hostPlanetMassEarth: b.massEarth,
		hostMagnetopauseRp: hostMag.MagnetopauseRadiusRp, hostSurfaceFieldGauss: hostMag.SurfaceFieldGauss,
		moonOrbitRp: aRp,
	}, h)

	hostProtected := hostMag.MagnetopauseRadiusRp > 2.0 && aRp < hostMag.MagnetopauseRadiusRp
	moonStripPenalty := computeWindStripPenalty(moonMag, xuv, ctx.z.Age, hostProtected)

	mTeq := jsToFixed(t0*math.Pow(1-mAlb, 0.25), 1)
	areaM2 := 4 * math.Pi * math.Pow(float64(rKm)*1000, 2)
	tidalFluxWm2 := jsToFixed((tW*1e12)/math.Max(1e6, areaM2), 3)
	mTatm := jsToFixed(math.Pow(math.Pow(mTeq, 4)+tidalFluxWm2/5.670374e-8, 0.25), 1)
	mMuMin := jsToFixed(((0.028*mTeq*(1+1.6*math.Pow(math.Max(0.01, xuv), 0.25)))/math.Max(1e-5, mE/rmE))*moonStripPenalty, 1)

	mAtmoType := "Airless Barren Vacuum"
	pZero := 0.0
	mPBar := &pZero
	mGhK := 0.0
	mTsurf := mTatm
	mGases := make(map[string]float64)
	var mHydro *Hydrosphere
	var mBioDesc *string

	if strings.Contains(mc, "Io") {
		if mMuMin <= 64 && mE >= 0.006 && mTatm >= 175 && mTatm <= 355 {
			pSM := jsToFixed(clamp(math.Pow(mE/0.015, 0.75)*h.rand(0.25, 2.2), 0.15, 4.5), 3)
			pCM := jsToFixed(pSM*h.rand(0.08, 0.3), 3)
			ghTest := jsToFixed(ghDelta(pCM, 0, 0, 0, 0, 0, pSM, mTatm, mGrav), 1)
			tTest := jsToFixed(mTatm+ghTest, 1)
			tBoilSO2 := math.Min(428, 263.15/math.Max(0.5, 1-math.Log(math.Max(0.05, pSM+pCM))/10.5))
			if tTest >= 198 && tTest <= tBoilSO2 {
				pv := jsToFixed(pSM+pCM, 3)
				mPBar = &pv
				mGhK = ghTest
				mTsurf = tTest
				mAtmoType = "Dense Tidal-Volcanic SO2-CO2 Sky"
				mc = "Volcanic SO2-Sea Moon"
				mGases["SO2"] = jsToFixed(pSM/pv, 3)
				mGases["CO2"] = jsToFixed(pCM/pv, 3)
			} else {
				mAtmoType = "Volcanic SO2 Plume Exosphere"
				pv := jsToFixed(h.rand(0.0001, 0.003), 4)
				mPBar = &pv
				mGhK = 1.5
				mTsurf = jsToFixed(mTatm+mGhK, 1)
				mGases["SO2"], mGases["SO"], mGases["Na_K"] = 0.88, 0.07, 0.05
			}
		} else {
			mAtmoType = "Volcanic SO2 Plume Exosphere"
			pv := jsToFixed(h.rand(0.0001, 0.003), 4)
			mPBar = &pv
			mGhK = 1.5
			mTsurf = jsToFixed(mTatm+mGhK, 1)
			mGases["SO2"], mGases["SO"], mGases["Na_K"] = 0.88, 0.07, 0.05
		}
	} else if strings.Contains(mc, "Ammonia") || (mE >= 0.01 && iceF >= 0.04 && mTatm >= 135 && mTatm <= 235 && mMuMin <= 28) {
		pN := jsToFixed(clamp(math.Pow(mE/0.02, 0.65)*h.rand(0.6, 2.2), 0.18, 4.5), 3)
		pNH3M := jsToFixed(clamp(pN*h.rand(0.02, 0.08), 0.006, 0.35), 3)
		pM := jsToFixed(clamp(pN*h.rand(0.012, 0.045), 0.003, 0.2), 3)
		ghTest := jsToFixed(ghDelta(0, pN, 0, pM, 0, pNH3M, 0, mTatm, mGrav), 1)
		tTest := jsToFixed(mTatm+ghTest, 1)
		if tTest >= 176 && tTest <= 265 {
			pv := jsToFixed(pN+pNH3M+pM, 3)
			mPBar = &pv
			mGhK = ghTest
			mTsurf = tTest
			mBioChance := 0.24
			if ctx.isNeutronOrBH {
				mBioChance = 0
			} else if ctx.isWhiteDwarf {
				mBioChance = 0.008
			} else if ctx.isFGKStar {
				mBioChance = 0.36
			}
			minAge := 2.0
			if ctx.isFGKStar {
				minAge = 1.5
			}
			if ctx.z.Age >= minAge && h.random() < mBioChance {
				var desc string
				if ctx.isWhiteDwarf {
					desc = "Active Unicellular Exomoon Ammoniated Cryo-Microbial Biosphere (White Dwarf Relic)"
				} else {
					ageCut, pMul := 2.6, 0.50
					if ctx.isFGKStar {
						ageCut, pMul = 1.9, 0.64
					}
					if ctx.z.Age >= ageCut && h.random() < pMul {
						desc = "Active Multicellular Exomoon Ammoniated (NH3-H2O) Cryo-Biosphere"
					} else {
						desc = "Active Unicellular Exomoon Ammoniated Cryo-Microbial Biosphere"
					}
				}
				mBioDesc = &desc
				mAtmoType = "N2-NH3-CH4 Exomoon Cryo-Biosphere Sky (Ammonia Life)"
				mc = "Cryo-Ammonia Habitable Exomoon"
			} else {
				mAtmoType = "Sub-Zero N2-NH3-CH4 Ammonia Sky"
				mc = "Cryo-Ammonia Marine Moon"
			}
			mGases["N2"] = jsToFixed(pN/pv, 3)
			mGases["NH3"] = jsToFixed(pNH3M/pv, 3)
			mGases["CH4"] = jsToFixed(pM/pv, 3)
		} else {
			pv := jsToFixed(pN+pM, 3)
			mPBar = &pv
			mGhK = jsToFixed(ghDelta(0, pN, 0, pM, 0, 0, 0, mTatm, mGrav), 1)
			mTsurf = jsToFixed(mTatm+mGhK, 1)
			mAtmoType = "Dense Cryogenic N2-CH4 Smog"
			mc = "Methane Moon"
			mGases["N2"] = jsToFixed(pN/pv, 3)
			mGases["CH4"] = jsToFixed(pM/pv, 3)
		}
	} else if strings.Contains(mc, "Titan") || strings.Contains(mc, "Methane") || (mE >= 0.01 && mTeq >= 65 && mTeq <= 175 && mMuMin <= 28) {
		pN := jsToFixed(clamp(math.Pow(mE/0.022, 0.65)*h.rand(0.9, 2.4), 0.12, 6.5), 3)
		pM := jsToFixed(pN*h.rand(0.03, 0.08), 3)
		pv := jsToFixed(pN+pM, 3)
		mPBar = &pv
		mGhK = jsToFixed(ghDelta(0, pN, 0, pM, 0, 0, 0, mTatm, mGrav), 1)
		mTsurf = jsToFixed(mTatm+mGhK, 1)
		mAtmoType = "Dense Cryogenic N2-CH4 Smog"
		mc = "Methane Moon"
		mGases["N2"] = jsToFixed(pN/pv, 3)
		mGases["CH4"] = jsToFixed(pM/pv, 3)
	} else if strings.Contains(mc, "Habitable") || (mE >= 0.06 && mTeq >= 195 && mTeq <= 286 && mMuMin <= 28) {
		pNM := jsToFixed(clamp(h.rand(0.4, 2.0), 0.2, 3.0), 2)
		tAtMinCO2 := mTatm + ghDelta(5.2, pNM, 0, 0, 0, 0, 0, mTatm, mGrav)
		tAtMaxCO2 := mTatm + ghDelta(22.0, pNM, 0, 0, 0, 0, 0, mTatm, mGrav)
		if iceF < 0.01 && mE >= 0.08 && tAtMinCO2 <= 300.0 && tAtMaxCO2 >= 220.0 && h.random() < 0.35 {
			targetT := h.rand(math.Max(222, tAtMinCO2), math.Min(300, tAtMaxCO2))
			pCM := solveCO2ForTargetTemp(targetT, mTatm, pNM, 0, 0, 0, 0, 0, mGrav, 5.2, 22.0)
			pv := jsToFixed(pCM+pNM, 2)
			mPBar = &pv
			mGhK = jsToFixed(ghDelta(pCM, pNM, 0, 0, 0, 0, 0, mTatm, mGrav), 1)
			mTsurf = jsToFixed(mTatm+mGhK, 1)
			mAtmoType = "High-Pressure Condensed CO2-N2 Exomoon Sky"
			mc = "High-Pressure CO2-Sea Moon"
			mGases["CO2"] = jsToFixed(pCM/pv, 3)
			mGases["N2"] = jsToFixed(pNM/pv, 3)
		} else {
			pN := jsToFixed(clamp(math.Pow(mE, 0.7)*h.rand(0.5, 1.5), 0.2, 2.5), 3)
			targetT := h.rand(282, 315)
			pSatW := 1.013 * math.Exp(13.7*(1-373.15/targetT))
			wFrac := 0.025
			if iceF >= 0.08 {
				wFrac = 0.05
			}
			pW := jsToFixed(math.Max(pSatW, pN*wFrac), 3)
			pC := solveCO2ForTargetTemp(targetT, mTatm, pN, 0, 0, pW, 0, 0, mGrav, 0.0005, 2.5)
			mBioWaterChance := 0.76
			if ctx.isNeutronOrBH {
				mBioWaterChance = 0
			} else if ctx.isWhiteDwarf {
				mBioWaterChance = 0.02
			} else if ctx.isFGKStar {
				mBioWaterChance = 0.92
			}
			minAge := 1.1
			if ctx.isFGKStar {
				minAge = 0.75
			}
			pO := 0.0
			if ctx.z.Age >= minAge && pC < 1.2 && h.random() < mBioWaterChance {
				pO = jsToFixed(pN*h.rand(0.15, 0.28), 3)
			}
			if pO > 0 {
				var desc string
				if ctx.isWhiteDwarf {
					desc = "Active Unicellular Exomoon Microbial Relic Biosphere (Radiotolerant)"
				} else {
					ageCut := 2.2
					if ctx.isFGKStar {
						ageCut = 1.5
					}
					if ctx.z.Age >= ageCut {
						desc = "Active Multicellular Exomoon Aerobic O2-N2 Biosphere"
					} else {
						desc = "Active Unicellular Exomoon Microbial Biosphere"
					}
				}
				mBioDesc = &desc
			}
			pv := jsToFixed(pN+pC+pO+pW, 3)
			mPBar = &pv
			mGhK = jsToFixed(ghDelta(pC, pN, 0, 0, pW, 0, 0, mTatm, mGrav), 1)
			mTsurf = jsToFixed(mTatm+mGhK, 1)
			if pO > 0 {
				mAtmoType = "Breathable N2-O2 Exomoon Sky"
			} else {
				mAtmoType = "Prebiotic N2-CO2 Exomoon Sky"
			}
			mGases["N2"] = jsToFixed(pN/pv, 3)
			if pO > 0 {
				mGases["O2"] = jsToFixed(pO/pv, 3)
			}
			mGases["CO2"] = jsToFixed(pC/pv, 3)
			mGases["H2O"] = jsToFixed(pW/pv, 3)
		}
	} else if mE >= 0.03 && mTeq > 286 && mTeq <= 470 && mMuMin <= 44 {
		pCM := jsToFixed(clamp(h.rand(1.2, 6.5), 1.0, 9.0), 2)
		pSM := jsToFixed(clamp(h.rand(0.12, 0.85), 0.08, 1.4), 2)
		pAcidM := jsToFixed(clamp(h.rand(0.01, 0.05), 0.005, 0.08), 3)
		pv := jsToFixed(pCM+pSM+pAcidM, 3)
		mPBar = &pv
		mGhK = jsToFixed(ghDelta(pCM, 0, 0, 0, 0, 0, pSM, mTatm, mGrav), 1)
		mTsurf = jsToFixed(mTatm+mGhK, 1)
		tDecompH2SO4 := 545 + 10*math.Log(1+pv)
		if mTsurf >= 275 && mTsurf <= tDecompH2SO4 {
			mAtmoType = "Dense CO2-SO2-H2SO4 Acidic Exomoon Sky"
			mc = "Sulfuric Acid Sea Moon"
		} else {
			mAtmoType = "Venusian Desiccated CO2-SO2 Exomoon Sky"
			mc = "Major Rocky Moon (Luna-Class)"
		}
		mGases["CO2"] = jsToFixed(pCM/pv, 3)
		mGases["SO2"] = jsToFixed(pSM/pv, 3)
		mGases["H2SO4"] = jsToFixed(pAcidM/pv, 3)
	} else if mE >= 0.0008 && iceF >= 0.25 {
		if strings.Contains(mc, "Triton") {
			mAtmoType = "Tenuous N2-CH4 Sublimation Sky"
			pv := 0.0001
			mPBar = &pv
			mGases["N2"], mGases["CH4"] = 0.99, 0.01
		} else {
			mAtmoType = "Radiolytic O2-H2O Sputtered Exosphere"
			pv := 0.0
			mPBar = &pv
			mGases["O2"], mGases["H2O"] = 0.85, 0.15
		}
	}

	mHydro, mc = buildMoonHydrosphere(mc, mAtmoType, mPBar, mTsurf, mGrav, iceF, mE, tW, rKm, mGases, mBioDesc, h)

	if iceF > 0 && mTsurf >= 273.15 && (mHydro == nil || mHydro.CoveragePct == nil || *mHydro.CoveragePct == 0) {
		iceF = 0
		rockF = 1
		rmE = math.Max(0.0005, 0.98*math.Pow(mE, 0.275))
		rKm = jsRoundInt(rmE * 6371)
		if rKm < 8 {
			rKm = 8
		}
		mDens = jsToFixed((5.514*mE)/math.Pow(rmE, 3), 2)
		mGrav = jsToFixed(mE/(rmE*rmE), 3)
	}

	mc = ResolveMoonClass(mc, mTsurf, mHydro, iceF, mE, mPBar, mGases)
	mAtmoType = DeriveAtmosphereClassification(mPBar, mGases, false, false)
	if mPBar == nil || *mPBar < 0.00005 {
		moonMag.AuroraPowerIndex = 0
	}

	var axTilt float64
	if orig == "Captured" {
		axTilt = jsToFixed(h.rand(12, 65), 1)
	} else {
		axTilt = jsToFixed(h.rand(0.1, 2.5), 1)
	}
	mLunarRaw := mE / 0.0123000371
	var massLunar float64
	if mLunarRaw >= 1 {
		massLunar = jsToFixed(mLunarRaw, 3)
	} else {
		massLunar = jsToPrecision(mLunarRaw, 3)
	}

	return Moon{
		ID:             fmt.Sprintf("m_%d_%d", fI+1, moonIdxCounter),
		Name:           "Moon " + numeral,
		MoonClass:      mc,
		Origin:         originLabel,
		ARp:            jsToFixed(aRp, 1),
		AKm:            aKm,
		E:              jsToFixed(em, 4),
		IncDeg:         jsToFixed(inc, 1),
		PeriodDays:     jsToFixed(pD, 2),
		MassEarth:      jsToPrecision(mE, 4),
		MassLunar:      massLunar,
		RadiusEarth:    jsToFixed(rmE, 4),
		RadiusKm:       rKm,
		DensityGcm3:    mDens,
		GravityG:       mGrav,
		RockFrac:       rockF,
		IceFrac:        iceF,
		GasFrac:        0,
		Albedo:         mAlb,
		TEq:            mTeq,
		TAtm:           mTatm,
		SurfaceTempK:   mTsurf,
		GreenhouseK:    mGhK,
		TidalW:         jsToFixed(tW, 2),
		TidalFluxWm2:   tidalFluxWm2,
		MuMin:          mMuMin,
		PressureBar:    mPBar,
		AtmosphereType: mAtmoType,
		Gases:          mGases,
		Hydrosphere:    mHydro,
		Retrograde:     isRetro,
		RotationHours:  rotHrs,
		SpinState:      mSpinState,
		AxialTiltDeg:   axTilt,
		MagneticField:  &moonMag,
		HostStarTeff:   ctx.z.StarTeff,
	}
}

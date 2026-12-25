package stargen

import (
	"fmt"
	"math"
	"strings"
)

func reconcileSurfaceAndSafeguards(b *midBody, st *planetAtmoState, hasEnv bool, h rngHelpers) {
	if !hasEnv && st.pBar != nil {
		isLockedPlanet := strings.Contains(st.spinSt, "1:1") || strings.Contains(strings.ToLower(st.spinSt), "locked")
		getSurfThermalFactors := func(pAtmo float64) (float64, float64) {
			return 0.72 / (1.0 + 1.32*math.Pow(math.Max(0, pAtmo), 0.78)),
				1.0 / (1.0 + 0.36*math.Pow(math.Max(0, pAtmo), 0.66))
		}
		getSurfTempBounds := func(tBase, pAtmo float64) (float64, float64) {
			tdf, ltf := getSurfThermalFactors(pAtmo)
			if isLockedPlanet {
				return tBase * (1.0 - 0.82*ltf), tBase * (1.0 + 0.50*ltf)
			}
			return tBase * (1.0 - 0.69*tdf), tBase * (1.0 + 0.31*tdf)
		}
		getSurfMeltFraction := func(tBase, pAtmo, tFreeze float64) float64 {
			tdf, ltf := getSurfThermalFactors(pAtmo)
			meltArea, totArea := 0.0, 0.0
			for step := 0; step < 60; step++ {
				u := (float64(step) + 0.5) / 60.0
				var weight, tLoc float64
				if isLockedPlanet {
					weight = math.Sin(u * math.Pi)
					if u <= 0.5 {
						tLoc = tBase * (1.0 + (0.50*math.Pow(1.0-u*2.0, 0.82)-0.16*(u*2.0))*ltf)
					} else {
						tLoc = tBase * (1.0 + (-0.16-0.66*math.Pow((u-0.5)*2.0, 0.85))*ltf)
					}
				} else {
					weight = math.Cos((u * math.Pi) / 2.0)
					tLoc = tBase * (1.0 + (math.Pow(math.Cos((u*math.Pi)/2.0), 1.15)-0.69)*tdf)
				}
				totArea += weight
				if tLoc > tFreeze {
					meltArea += weight
				}
			}
			if totArea > 0 {
				return meltArea / totArea
			}
			return 0
		}

		surfTmin, surfTmax := getSurfTempBounds(st.tsurf, *st.pBar)

		if b.iceFrac >= 0.015 && surfTmax >= 230 && *st.pBar < 0.05 {
			if b.massEarth >= 0.25 && b.iceFrac >= 0.04 && (st.teq >= 310 || st.tsurf >= 350) {
				st.pBar = nil
				st.ghK = 0
				st.tsurf = st.tatm
				st.atmoType = "Continuous Supercritical Steam-Fluid Envelope (No Surface)"
				st.pClass = "Supercritical Water World"
				for k := range st.gases {
					delete(st.gases, k)
				}
				st.gases["H2O"] = 0.88
				st.gases["CO2"] = 0.09
				st.gases["N2"] = 0.03
				st.hydro = makeSupercriticalHydrosphere(st.rE, b.iceFrac, st.grav, 0.32)
			} else if b.massEarth >= 0.12 && b.iceFrac >= 0.05 && st.muMin <= 85 {
				pNSub := jsToFixed(clamp(math.Pow(b.massEarth, 0.65)*h.rand(0.35, 1.35), 0.18, 2.2), 3)
				pCSub := jsToFixed(clamp(math.Pow(b.massEarth, 0.75)*h.rand(0.12, 1.4), 0.08, 2.8), 3)
				pWSub := 0.02
				for it := 0; it < 4; it++ {
					effT := math.Max(222.0, math.Max(st.tsurf, surfTmax*0.86))
					pSatW := 1.013 * math.Exp(13.7*(1-373.15/effT))
					pWSub = jsToFixed(clamp(math.Max(pSatW, (pNSub+pCSub)*0.045), 0.015, 25.0), 4)
					st.ghK = jsToFixed(ghDelta(pCSub, pNSub, 0, 0, pWSub, 0, 0, st.teq, st.grav), 1)
					st.tsurf = jsToFixed(st.tatm+st.ghK, 1)
					surfTmin, surfTmax = getSurfTempBounds(st.tsurf, pNSub+pCSub+pWSub)
				}
				pv := jsToFixed(pNSub+pCSub+pWSub, 3)
				st.pBar = &pv
				for k := range st.gases {
					delete(st.gases, k)
				}
				st.gases["N2"] = jsToFixed(pNSub/pv, 4)
				st.gases["CO2"] = jsToFixed(pCSub/pv, 4)
				st.gases["H2O"] = jsToFixed(pWSub/pv, 4)
				surfTmin, surfTmax = getSurfTempBounds(st.tsurf, pv)
			} else {
				b.iceFrac = 0
				b.rockFrac = jsToFixed(1-b.gasFrac, 4)
				st.rE = jsToFixed(math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98), 3)
				st.dens = jsToFixed(5.51*(b.massEarth/math.Pow(st.rE, 3)), 2)
				st.grav = jsToFixed(b.massEarth/math.Pow(st.rE, 2), 2)
				if strings.Contains(st.pClass, "Frozen") || strings.Contains(st.pClass, "Icy") {
					if *st.pBar >= 0.005 {
						st.pClass = "Martian World"
					} else {
						st.pClass = "Barren Rocky World"
					}
				}
			}
		}

		if b.iceFrac >= 0.015 && st.pBar != nil && *st.pBar >= 0.01 && surfTmax >= 222 && (st.hydro == nil || st.hydro.CoveragePct == nil || *st.hydro.CoveragePct == 0) {
			effOceanT := math.Max(222.0, math.Max(st.tsurf, surfTmax*0.86))
			pSatW := 1.013 * math.Exp(13.7*(1-373.15/effOceanT))
			satFrac := clamp(pSatW/math.Max(0.05, *st.pBar+pSatW), 0.045, 0.85)
			if st.gases["H2O"] < satFrac {
				scaleOther := (1 - satFrac) / math.Max(0.01, 1-st.gases["H2O"])
				for gk := range st.gases {
					if gk != "H2O" {
						st.gases[gk] = jsToFixed(st.gases[gk]*scaleOther, 4)
					}
				}
				st.gases["H2O"] = jsToFixed(satFrac, 4)
				pv := jsToFixed(*st.pBar+pSatW, 3)
				st.pBar = &pv
			}
			isPerch := st.tsurf < 252
			isSaline := st.tsurf >= 252 && st.tsurf < 280
			solvent := "H2O"
			depTf := 273.15
			if isPerch {
				solvent = "H2O + Perchlorate-Cl Brine"
				depTf = math.Min(222, math.Max(204, jsRound(st.tsurf-18)))
			} else if isSaline {
				solvent = "H2O + NaCl-MgSO4 Brine"
				depTf = math.Min(250, math.Max(244, jsRound(st.tsurf-15)))
			}
			totW := jsRoundInt(st.rE * 6371 * (1 - math.Pow(1-b.iceFrac, 0.42)))
			if totW < 15 {
				totW = 15
			}
			lKm := jsRoundInt(95.0 / math.Max(0.05, st.grav))
			if lKm < 6 {
				lKm = 6
			}
			if lKm > totW {
				lKm = totW
			}
			rem := totW - lKm
			if rem < 0 {
				rem = 0
			}
			siK2 := 0
			if b.massEarth >= 2 {
				siK2 = jsRoundInt(float64(rem) * 0.42)
			}
			surfLiqPct := clampInt(jsRoundInt(getSurfMeltFraction(st.tsurf, *st.pBar, depTf)*100), 8, 100)
			regionLabel, iceLabel := "Equatorial", "Polar Glacial Ice Sheets"
			if isLockedPlanet {
				regionLabel, iceLabel = "Substellar Eyeball", "Nightside Glacial Ice Sheet"
			}
			covFinal := 100
			globalLabel := "Surface Liquid H2O"
			if isPerch {
				globalLabel = "Hypersaline Perchlorate-Brine H2O"
			} else if isSaline {
				globalLabel = "Saline NaCl-MgSO4 Brine H2O"
			}
			stateStr := fmt.Sprintf("Global %s Ocean over Ice VI (100%% Coverage)", globalLabel)
			if surfLiqPct < 96 {
				covFinal = surfLiqPct
				solvShort := "Liquid H2O"
				if isPerch {
					solvShort = "Perchlorate-Brine H2O"
				} else if isSaline {
					solvShort = "Saline Brine H2O"
				}
				stateStr = fmt.Sprintf("%s %s Ocean & %s over Ice VI (%d%% Liquid Coverage)", regionLabel, solvShort, iceLabel, surfLiqPct)
			}
			iceK := rem - siK2
			if iceK < 0 {
				iceK = 0
			}
			st.hydro = &Hydrosphere{
				State: stateStr, Solvent: solvent, CoveragePct: &covFinal, LiqKm: lKm, IceKm: iceK, SiKm: siK2,
			}
		}

		if st.hydro != nil && st.pBar != nil && st.hydro.CoveragePct != nil && *st.hydro.CoveragePct > 0 && b.iceFrac >= 0.015 {
			solv := st.hydro.Solvent
			isAqOrNH3 := solv == "H2O" || solv == "H2O + CO2" || strings.Contains(solv, "Brine") || solv == "NH3-H2O"
			if isAqOrNH3 {
				baseTf := 273.15
				switch {
				case solv == "NH3-H2O":
					baseTf = 176.0
				case solv == "H2O + CO2":
					baseTf = 270.0
				case strings.Contains(solv, "Perchlorate"):
					baseTf = 222.0
				case strings.Contains(solv, "Brine"):
					baseTf = 250.0
				}
				effTf := baseTf
				if solv != "NH3-H2O" && solv != "H2O + CO2" && st.tsurf < 280 && st.tsurf >= 175 {
					sub := 15.0
					if st.tsurf < 252 {
						sub = 18.0
					}
					effTf = math.Min(baseTf, math.Max(204, jsRound(st.tsurf-sub)))
				}
				if surfTmin <= effTf && surfTmax > effTf {
					thermalLiqPct := clampInt(jsRoundInt(getSurfMeltFraction(st.tsurf, *st.pBar, effTf)*100), 8, 98)
					hasIcebergs := solv == "NH3-H2O" && (strings.Contains(st.hydro.State, "Icebergs") || *st.hydro.CoveragePct < 96)
					regionLabel, iceLabel := "Equatorial", "Polar Glacial Ice Sheets"
					if isLockedPlanet {
						regionLabel, iceLabel = "Substellar Eyeball", "Nightside Glacial Ice Sheet"
					}
					if hasIcebergs {
						combinedPct := clampInt(jsRoundInt(float64(*st.hydro.CoveragePct*thermalLiqPct)/100.0), 12, 92)
						*st.hydro.CoveragePct = combinedPct
						st.hydro.State = fmt.Sprintf("%s Saturated NH3-H2O Seas, Continent-Sized H2O Icebergs & Polar/Nightside Ice over Ice VI (%d%% Liquid Coverage)", regionLabel, combinedPct)
					} else if thermalLiqPct < 96 {
						*st.hydro.CoveragePct = thermalLiqPct
						solvLabel := "Liquid H2O"
						switch {
						case solv == "NH3-H2O":
							solvLabel = "Liquid NH3-H2O (Ammonia-Water)"
						case solv == "H2O + CO2":
							solvLabel = "Liquid H2O + CO2"
						case strings.Contains(solv, "Perchlorate"):
							solvLabel = "Perchlorate-Brine H2O"
						case strings.Contains(solv, "Brine"):
							solvLabel = "Saline Brine H2O"
						}
						st.hydro.State = fmt.Sprintf("%s %s Ocean & %s over Ice VI (%d%% Liquid Coverage)", regionLabel, solvLabel, iceLabel, thermalLiqPct)
					}
				}
			}
		}
	}

	hasSubcriticalOcean := st.hydro != nil && st.hydro.CoveragePct != nil && *st.hydro.CoveragePct > 0 && st.hydro.Solvent != "Supercritical H2O"
	if !hasEnv && b.massEarth >= 0.25 && b.iceFrac >= 0.04 &&
		(st.teq >= 310 || st.tsurf >= 647.1 || (st.tsurf >= 273.15 && !hasSubcriticalOcean)) {
		st.pBar = nil
		st.ghK = 0
		st.tsurf = st.tatm
		st.atmoType = "Continuous Supercritical Steam-Fluid Envelope (No Surface)"
		st.pClass = "Supercritical Water World"
		for k := range st.gases {
			delete(st.gases, k)
		}
		st.gases["H2O"] = 0.88
		st.gases["CO2"] = 0.09
		st.gases["N2"] = 0.03
		st.hydro = makeSupercriticalHydrosphere(st.rE, b.iceFrac, st.grav, 0.32)
	} else if !hasEnv && b.iceFrac > 0 && st.tsurf >= 273.15 &&
		(st.hydro == nil || st.hydro.CoveragePct == nil || *st.hydro.CoveragePct == 0) &&
		(st.hydro == nil || st.hydro.Solvent != "Supercritical H2O") {
		b.iceFrac = 0
		b.rockFrac = jsToFixed(1-b.gasFrac, 4)
		st.rE = jsToFixed(math.Max(0.08, math.Pow(b.coreMassEarth, 0.279)*0.98), 3)
		st.dens = jsToFixed(5.514*(b.massEarth/math.Pow(st.rE, 3)), 2)
		st.grav = jsToFixed(b.massEarth/math.Pow(st.rE, 2), 2)
	}
}

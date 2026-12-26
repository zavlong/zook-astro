package stargen

import (
	"fmt"
	"math"
	"strings"
)

func makeSupercriticalHydrosphere(rE, iceFrac, grav float64, scRatio float64) *Hydrosphere {
	totW := jsRoundInt(rE * 6371 * (1 - math.Pow(1-math.Max(0.02, iceFrac), 0.42)))
	if totW < 80 {
		totW = 80
	}
	scK := jsRoundInt(float64(totW) * scRatio)
	altSc := jsRoundInt(420.0 / grav)
	if altSc < scK {
		scK = altSc
	}
	siK := jsRoundInt(float64(totW-scK) * 0.7)
	iceK := totW - scK - siK
	if iceK < 0 {
		iceK = 0
	}
	return &Hydrosphere{
		State:     "Continuous Supercritical Fluid -> Superionic Ice XVIII (No Surface)",
		Solvent:   "Supercritical H2O",
		Biosphere: nil,
		LiqKm:     0,
		ScKm:      scK,
		IceKm:     iceK,
		SiKm:      siK,
	}
}

func finalizePlanetHydrosphere(
	ctx *zoneContext, b *midBody, st *planetAtmoState,
	effMuMin float64, isSupercriticalWater bool, biosphereDesc *string,
	pC, pN, pH, pO, pM, pW, pNH3, pS, pH2SO4 float64, h rngHelpers,
) {
	_ = ctx
	gSum := rebuildGasesMap(st.gases, pC, pN, pH, pO, pW, pM, pNH3, pS, pH2SO4)

	if isSupercriticalWater {
		st.pBar = nil
		st.ghK = 0
		st.tsurf = st.tatm
		st.hydro = makeSupercriticalHydrosphere(st.rE, b.iceFrac, st.grav, 0.32)
		return
	}

	pv := gSum
	st.pBar = &pv
	st.ghK = jsToFixed(ghDelta(pC, pN, pH, pM, pW, pNH3, pS, st.teq, st.grav), 1)
	st.tsurf = jsToFixed(st.tatm+st.ghK, 1)

	if st.tsurf >= 800 && b.iceFrac < 0.05 {
		b.iceFrac = 0
		b.rockFrac = jsToFixed(1-b.gasFrac, 4)
		covPct := clampInt(jsRoundInt(1+((st.tsurf-800)/700.0)*99), 1, 100)
		isGlobalMagma := covPct >= 100
		if *st.pBar >= 1.0 {
			st.atmoType = "Super-Heated CO2-SO2 Greenhouse over Molten Lava"
		} else {
			st.atmoType = "Volcanic SO2-Alkali Vapor Sky over Molten Lava"
		}
		if st.isChth {
			st.pClass = "Molten Chthonian Planet"
		} else if isGlobalMagma {
			st.pClass = "Molten Magma Ocean Planet"
		} else {
			st.pClass = "Molten Planet"
		}
		stateStr := fmt.Sprintf("Surface Liquid Lava/Magma Seas & Volcanic Continents (%d%% Liquid Coverage)", covPct)
		if isGlobalMagma {
			stateStr = "Global Surface Liquid Silicate Magma Ocean (100% Coverage)"
		}
		covCopy := covPct
		st.hydro = &Hydrosphere{
			State: stateStr, Solvent: "Silicate Magma", CoveragePct: &covCopy, Biosphere: nil,
			LiqKm: clampInt(jsRoundInt(1+st.rE*58*math.Pow(float64(covPct)/100.0, 1.5)), 1, 250),
		}
	} else if strings.Contains(st.pClass, "Sulfuric Acid") {
		isMarine := strings.Contains(st.pClass, "Marine")
		var covPct, acidDepthKm int
		var stateStr string
		if isMarine {
			covPct = h.randInt(12, 74)
			acidDepthKm = clampInt(jsRoundInt(st.rE*1.8*h.rand(0.4, 1.4)), 1, 4)
			stateStr = fmt.Sprintf("Surface Liquid H2SO4 Acid Seas & Sulfate-Basalt Continents (%d%% Liquid Coverage)", covPct)
		} else {
			covPct = 100
			acidDepthKm = clampInt(jsRoundInt(st.rE*4.2*h.rand(0.6, 1.6)), 3, 11)
			stateStr = "Global Surface Liquid H2SO4 (Concentrated Sulfuric Acid) Ocean (100% Coverage)"
		}
		covCopy := covPct
		st.hydro = &Hydrosphere{State: stateStr, Solvent: "H2SO4", CoveragePct: &covCopy, LiqKm: acidDepthKm}
	} else if strings.Contains(st.pClass, "SO2") {
		isMarine := strings.Contains(st.pClass, "Marine")
		var covPct, so2DepthKm int
		var stateStr string
		if isMarine {
			covPct = h.randInt(14, 78)
			so2DepthKm = clampInt(jsRoundInt(st.rE*2.2*h.rand(0.4, 1.5)), 1, 5)
			stateStr = fmt.Sprintf("Surface Liquid SO2 Volcanic Seas & Basaltic Continents (%d%% Liquid Coverage)", covPct)
		} else {
			covPct = 100
			so2DepthKm = clampInt(jsRoundInt(st.rE*5.0*h.rand(0.7, 1.8)), 4, 15)
			stateStr = "Global Surface Liquid SO2 (Sulfur Dioxide) Ocean (100% Coverage)"
		}
		covCopy := covPct
		st.hydro = &Hydrosphere{State: stateStr, Solvent: "SO2", CoveragePct: &covCopy, LiqKm: so2DepthKm}
	} else if strings.Contains(st.pClass, "CO2") {
		isMarine := strings.Contains(st.pClass, "Marine")
		var covPct, co2DepthKm int
		if isMarine {
			covPct = h.randInt(18, 82)
			co2DepthKm = clampInt(jsRoundInt(st.rE*3.0*h.rand(0.4, 1.5)), 1, 7)
		} else {
			covPct = 100
			co2DepthKm = clampInt(jsRoundInt(st.rE*7.5*h.rand(0.7, 1.9)), 6, 26)
		}
		dryIceFloorKm := 0
		if !isMarine && *st.pBar >= 40 {
			dryIceFloorKm = clampInt(jsRoundInt(float64(co2DepthKm)*0.45), 2, 18)
		}
		stateStr := "Global High-Pressure Surface Liquid CO2 Ocean (100% Coverage)"
		if isMarine {
			stateStr = fmt.Sprintf("High-Pressure Surface Liquid CO2 Seas & Silicate Continents (%d%% Liquid Coverage)", covPct)
		} else if dryIceFloorKm > 0 {
			stateStr = "Global High-Pressure Liquid CO2 Ocean over Dry-Ice / Clathrate Floor (100% Coverage)"
		}
		covCopy := covPct
		st.hydro = &Hydrosphere{State: stateStr, Solvent: "CO2", CoveragePct: &covCopy, LiqKm: co2DepthKm, IceKm: dryIceFloorKm}
	} else if strings.Contains(st.pClass, "Cryo-Ammonia") {
		if b.iceFrac < 0.04 {
			covPct := h.randInt(18, 84)
			nh3DepthKm := clampInt(jsRoundInt(st.rE*3.5*h.rand(0.4, 1.6)), 1, 9)
			iceMantleKm := 0
			if b.iceFrac >= 0.02 {
				iceMantleKm = clampInt(jsRoundInt(st.rE*6371*b.iceFrac*0.25), 5, 95)
			}
			covCopy := covPct
			st.hydro = &Hydrosphere{
				State: fmt.Sprintf("Surface Liquid NH3-H2O Seas & Cryo-Continental Landmasses (%d%% Liquid Coverage)", covPct),
				Solvent: "NH3-H2O", CoveragePct: &covCopy, Biosphere: biosphereDesc, LiqKm: nh3DepthKm, IceKm: iceMantleKm,
			}
		} else {
			totW := jsRoundInt(st.rE * 6371 * (1 - math.Pow(1-math.Max(0.03, b.iceFrac), 0.42)))
			if totW < 25 {
				totW = 25
			}
			fGPa := clamp(0.85+0.004*(st.tsurf-176), 0.8, 1.6)
			lKm := jsRoundInt((fGPa * 100) / st.grav)
			if lKm < 8 {
				lKm = 8
			}
			if lKm > totW {
				lKm = totW
			}
			rem := totW - lKm
			if rem < 0 {
				rem = 0
			}
			siK2 := 0
			if b.massEarth >= 2.5 {
				siK2 = jsRoundInt(float64(rem) * 0.35)
			}
			hasIcebergs := strings.Contains(st.pClass, "Terrestrial") || strings.Contains(st.pClass, "Marine") || st.tsurf < 242
			satMelt := clamp((st.tsurf-176)/78.0, 0.08, 0.92)
			covPct := 100
			stateStr := "Global Surface Liquid NH3-H2O (Ammonia-Water Mixture) Ocean over Ice VI/VII (100% Coverage)"
			if hasIcebergs {
				covPct = clampInt(jsRoundInt(28+satMelt*52+h.rand(-10, 10)), 26, 88)
				stateStr = fmt.Sprintf("Saturated Liquid NH3-H2O Seas & Continent-Sized Precipitated H2O Icebergs over Ice VI (%d%% Liquid Coverage)", covPct)
			}
			covCopy := covPct
			iceK := rem - siK2
			if iceK < 0 {
				iceK = 0
			}
			st.hydro = &Hydrosphere{
				State: stateStr, Solvent: "NH3-H2O", CoveragePct: &covCopy, Biosphere: biosphereDesc,
				LiqKm: lKm, IceKm: iceK, SiKm: siK2,
			}
		}
	} else if b.iceFrac >= 0.015 && st.tsurf >= 218 && effMuMin <= 28 {
		if pN > 0 {
			pN = clamp(pN, 0.35, 3.2)
		} else {
			pN = clamp(math.Pow(b.massEarth, 0.65)*h.rand(0.5, 1.8), 0.35, 3.2)
		}
		if pC > 5.5 {
			pC = jsToFixed(clamp(pC*0.16, 0.35, 5.5), 3)
		}
		for iter := 0; iter < 6; iter++ {
			effT := math.Max(222.0, st.tsurf)
			pSatW := 220.6
			if effT < 647.1 {
				pSatW = 1.013 * math.Exp(13.7*(1-373.15/effT))
			}
			drySum := math.Max(0.35, pC+pN+pH+pO+pM)
			pW = jsToFixed(clamp(math.Max(pSatW, drySum*0.045), 0.015, 220.6), 4)
			st.ghK = jsToFixed(ghDelta(pC, pN, pH, pM, pW, pNH3, pS, st.teq, st.grav), 1)
			st.tsurf = jsToFixed(math.Max(222.0, 0.5*effT+0.5*(st.tatm+st.ghK)), 1)
		}
		finalPSatW := 220.6
		if st.tsurf < 647.1 {
			finalPSatW = 1.013 * math.Exp(13.7*(1-373.15/math.Max(222.0, st.tsurf)))
		}
		pW = jsToFixed(clamp(math.Max(finalPSatW, (pC+pN+pH+pO+pM)*0.045), 0.015, 220.6), 4)
		st.ghK = jsToFixed(ghDelta(pC, pN, pH, pM, pW, pNH3, pS, st.teq, st.grav), 1)
		st.tsurf = jsToFixed(math.Max(222.0, st.tatm+st.ghK), 1)
		gSum = rebuildGasesMap(st.gases, pC, pN, pH, pO, pW, pM, pNH3, pS, pH2SO4)
		pv2 := gSum
		st.pBar = &pv2

		totW := jsRoundInt(st.rE * 6371 * (1 - math.Pow(1-b.iceFrac, 0.42)))
		if st.tsurf >= 647.1 || pW >= 220.6 {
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
			scK := jsRoundInt(float64(totW) * 0.3)
			if alt := jsRoundInt(420.0 / st.grav); alt < scK {
				scK = alt
			}
			siK := jsRoundInt(float64(totW-scK) * 0.7)
			iceK := totW - scK - siK
			if iceK < 0 {
				iceK = 0
			}
			st.hydro = &Hydrosphere{
				State: "Continuous Supercritical Fluid -> Superionic Ice XVIII (No Surface)",
				Solvent: "Supercritical H2O", LiqKm: 0, ScKm: scK, IceKm: iceK, SiKm: siK,
			}
		} else {
			fGPa := clamp(1.1+0.006*(st.tsurf-273), 0.85, 2.2)
			lKm := jsRoundInt((fGPa * 100) / st.grav)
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
			hasLiqCO2 := pC >= 18 && st.tsurf <= 304.1
			isPerchlorate := st.tsurf < 252
			isSaline := st.tsurf >= 252 && st.tsurf < 280
			solvent := "H2O"
			stateStr := fmt.Sprintf("Global Surface Liquid H2O Ocean (%d bar floor) over Ice VI/VII (100%% Coverage)", jsRoundInt(fGPa*10000))
			if hasLiqCO2 {
				solvent = "H2O + CO2"
				stateStr = "Stratified Liquid H2O + High-Pressure Liquid CO2 Ocean over Clathrate/Ice VI (100% Coverage)"
			} else if isPerchlorate {
				solvent = "H2O + Perchlorate-Cl Brine"
				depTf := jsRoundInt(st.tsurf - 18)
				if depTf < 204 {
					depTf = 204
				}
				stateStr = fmt.Sprintf("Global Hypersaline Perchlorate-Brine H2O Ocean (Freezing Point Depressed to %d K) over Ice VI (100%% Coverage)", depTf)
			} else if isSaline {
				solvent = "H2O + NaCl-MgSO4 Brine"
				depTf := clampInt(jsRoundInt(st.tsurf-15), 244, 268)
				stateStr = fmt.Sprintf("Global Saline NaCl-MgSO4 Brine H2O Ocean (Freezing Point Depressed to %d K) over Ice VI (100%% Coverage)", depTf)
			}
			cov100 := 100
			st.hydro = &Hydrosphere{
				State: stateStr, Solvent: solvent, CoveragePct: &cov100, Biosphere: biosphereDesc,
				LiqKm: lKm, IceKm: rem - siK2, SiKm: siK2,
			}
		}
	} else if !strings.Contains(st.pClass, "Arid") &&
		(strings.Contains(st.pClass, "Temperate Terrestrial") ||
			strings.Contains(st.pClass, "Temperate Super-Earth") ||
			(b.iceFrac < 0.015 && *st.pBar > 0.35 && st.tsurf >= 245 && st.tsurf < 647.1 && pW >= 0.008)) {
		covPct := h.randInt(22, 74)
		marineDepthKm := clampInt(jsRoundInt(st.rE*6371*math.Max(0.00055, b.iceFrac*0.45)), 2, 14)
		isColdBrine := st.tsurf < 278
		solvent := "H2O"
		stateStr := fmt.Sprintf("Surface Liquid H2O Marine Oceans & Continental Landmasses (%d%% Liquid Coverage)", covPct)
		if isColdBrine {
			solvent = "H2O + NaCl-MgSO4 Brine"
			stateStr = fmt.Sprintf("Saline NaCl-MgSO4 Brine H2O Seas & Continental Landmasses (%d%% Liquid Coverage)", covPct)
		}
		covCopy := covPct
		st.hydro = &Hydrosphere{
			State: stateStr, Solvent: solvent, CoveragePct: &covCopy, Biosphere: biosphereDesc, LiqKm: marineDepthKm,
		}
	} else if strings.Contains(st.pClass, "Titan-Class") || strings.Contains(st.pClass, "Methane World") {
		covPct := h.randInt(8, 62)
		totIceKm := jsRoundInt(st.rE * 6371 * 0.3 * math.Max(0.15, b.iceFrac))
		if totIceKm < 25 {
			totIceKm = 25
		}
		crustKm := clampInt(jsRoundInt(float64(totIceKm)*0.22), 8, 55)
		oceanKm := clampInt(jsRoundInt(float64(totIceKm)*0.42), 12, 180)
		iceK := totIceKm - oceanKm
		if iceK < 0 {
			iceK = 0
		}
		covCopy := covPct
		crustCopy := crustKm
		st.hydro = &Hydrosphere{
			State:       fmt.Sprintf("Surface CH4/C2H6 Hydrocarbon Seas & Cryo-Bedrock Continents (%d%% Coverage) + Subsurface H2O-NH3 Ocean", covPct),
			Solvent:     "CH4-C2H6",
			CoveragePct: &covCopy,
			CrustKm:     &crustCopy,
			LiqKm:       oceanKm,
			IceKm:       iceK,
		}
	}
}

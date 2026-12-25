package stargen

import (
	"fmt"
	"math"
	"strings"
)

func buildMoonHydrosphere(
	mc, mAtmoType string,
	mPBar *float64,
	mTsurf, mGrav, iceF, mE, tW float64,
	rKm int,
	mGases map[string]float64,
	mBioDesc *string,
	h rngHelpers,
) (*Hydrosphere, string) {
	if strings.Contains(mc, "SO2") {
		cov := h.randInt(14, 72)
		return &Hydrosphere{
			State: fmt.Sprintf("Surface Liquid SO2 Volcanic Seas & Basalt Continents (%d%% Coverage)", cov),
			Solvent: "SO2", CoveragePct: &cov, LiqKm: clampInt(jsRoundInt(float64(rKm)*0.0012), 1, 5),
		}, mc
	}
	if strings.Contains(mc, "Sulfuric Acid") {
		cov := h.randInt(10, 68)
		return &Hydrosphere{
			State: fmt.Sprintf("Surface Liquid H2SO4 Acid Seas & Sulfate Continents (%d%% Coverage)", cov),
			Solvent: "H2SO4", CoveragePct: &cov, LiqKm: clampInt(jsRoundInt(float64(rKm)*0.001), 1, 4),
		}, mc
	}
	if strings.Contains(mc, "CO2") {
		cov := h.randInt(16, 76)
		return &Hydrosphere{
			State: fmt.Sprintf("High-Pressure Surface Liquid CO2 Seas & Continents (%d%% Coverage)", cov),
			Solvent: "CO2", CoveragePct: &cov, LiqKm: clampInt(jsRoundInt(float64(rKm)*0.0018), 1, 7),
		}, mc
	}
	if strings.Contains(mc, "Cryo-Ammonia") {
		isRocky := iceF < 0.04
		hasIcebergs := !isRocky && (mTsurf < 242 || h.random() < 0.78)
		satMelt := clamp((mTsurf-176)/78.0, 0.08, 0.92)
		cov := 100
		if isRocky {
			cov = h.randInt(18, 82)
		} else if hasIcebergs {
			cov = clampInt(jsRoundInt(28+satMelt*52+h.rand(-10, 10)), 26, 88)
		}
		totW := jsRoundInt(float64(rKm) * 0.28 * math.Max(0.08, iceF))
		if totW < 12 {
			totW = 12
		}
		lKm := clampInt(jsRoundInt(float64(totW)*0.45), 6, 65)
		if isRocky {
			lKm = clampInt(jsRoundInt(float64(rKm)*0.0018), 1, 8)
		}
		stateStr := "Global Surface Liquid NH3-H2O Ocean over Ice VI (100% Coverage)"
		if isRocky {
			stateStr = fmt.Sprintf("Surface Liquid NH3-H2O Seas & Cryo-Continents (%d%% Coverage)", cov)
		} else if hasIcebergs {
			stateStr = fmt.Sprintf("Saturated Liquid NH3-H2O Seas & Continent-Sized Precipitated H2O Icebergs over Ice VI (%d%% Liquid Coverage)", cov)
		}
		iceK := totW - lKm
		if iceK < 0 {
			iceK = 0
		}
		return &Hydrosphere{
			State: stateStr, Solvent: "NH3-H2O", CoveragePct: &cov, Biosphere: mBioDesc, LiqKm: lKm, IceKm: iceK,
		}, mc
	}
	if strings.Contains(mc, "Habitable") || (mPBar != nil && *mPBar >= 0.05 && mTsurf >= 220 && mTsurf < 647) {
		isMarine := iceF < 0.12 || h.random() < 0.78
		pSatW := 1.013 * math.Exp(13.7*(1-373.15/math.Max(222.0, mTsurf)))
		minH2O := 0.05
		if isMarine {
			minH2O = 0.025
		}
		pRef := 1.0
		if mPBar != nil && *mPBar > 0 {
			pRef = *mPBar
		}
		satFrac := clamp(pSatW/math.Max(0.05, pRef+pSatW), minH2O, 0.85)
		if mGases["H2O"] < satFrac {
			scaleOther := (1 - satFrac) / math.Max(0.01, 1-mGases["H2O"])
			for gk := range mGases {
				if gk != "H2O" {
					mGases[gk] = jsToFixed(mGases[gk]*scaleOther, 3)
				}
			}
			mGases["H2O"] = jsToFixed(satFrac, 3)
		}
		solv := "H2O"
		if mTsurf < 252 {
			solv = "H2O + Perchlorate-Cl Brine"
		} else if mTsurf < 280 {
			solv = "H2O + NaCl-MgSO4 Brine"
		}
		if !isMarine {
			totW := jsRoundInt(float64(rKm) * (1 - math.Pow(1-iceF, 0.42)))
			if totW < 6 {
				totW = 6
			}
			lKm := jsRoundInt(110.0 / math.Max(0.05, mGrav))
			if lKm > totW {
				lKm = totW
			}
			stateStr := "Global Surface Liquid H2O Exomoon Ocean (100% Coverage)"
			if mTsurf < 280 {
				stateStr = "Global Saline/Perchlorate Brine H2O Exomoon Ocean (100% Coverage)"
			}
			cov := 100
			iceK := totW - lKm
			if iceK < 0 {
				iceK = 0
			}
			return &Hydrosphere{
				State: stateStr, Solvent: solv, CoveragePct: &cov, Biosphere: mBioDesc, LiqKm: lKm, IceKm: iceK,
			}, mc
		}
		cov := h.randInt(22, 84)
		marineKm := clampInt(jsRoundInt(float64(rKm)*math.Max(0.0006, iceF*0.45)), 1, 9)
		stateStr := fmt.Sprintf("Surface Liquid H2O Marine Seas & Continental Crust (%d%% Coverage)", cov)
		if mTsurf < 280 {
			stateStr = fmt.Sprintf("Saline Brine H2O Marine Seas & Continental Crust (%d%% Coverage)", cov)
		}
		return &Hydrosphere{
			State: stateStr, Solvent: solv, CoveragePct: &cov, Biosphere: mBioDesc, LiqKm: marineKm,
		}, mc
	}
	if strings.Contains(mc, "Titan") || strings.Contains(mc, "Methane") || strings.Contains(mAtmoType, "Titan-Class") {
		cov := h.randInt(6, 54)
		totW := jsRoundInt(float64(rKm) * 0.32 * math.Max(0.15, iceF))
		if totW < 20 {
			totW = 20
		}
		shellKm := clampInt(jsRoundInt(float64(totW)*0.25), 6, 45)
		oceanKm := jsRoundInt(float64(totW-shellKm) * 0.6)
		if oceanKm < 10 {
			oceanKm = 10
		}
		highPIceKm := totW - shellKm - oceanKm
		if highPIceKm < 0 {
			highPIceKm = 0
		}
		return &Hydrosphere{
			State:       fmt.Sprintf("Surface CH4/C2H6 Hydrocarbon Seas & Cryo-Bedrock (%d%% Coverage) + Subsurface H2O-NH3 Ocean", cov),
			Solvent:     "CH4-C2H6",
			CoveragePct: &cov,
			CrustKm:     &shellKm,
			LiqKm:       oceanKm,
			IceKm:       shellKm + highPIceKm,
		}, mc
	}
	if mTsurf >= 800 || strings.Contains(mc, "Io") {
		var cov int
		if mTsurf >= 800 {
			cov = clampInt(jsRoundInt(1+((mTsurf-800)/700.0)*99), 1, 100)
		} else {
			cov = clampInt(jsRoundInt((mTsurf/800.0)*6+tW*8), 1, 8)
		}
		isGlobalMagma := cov >= 100
		if !strings.Contains(mc, "Io") && !strings.Contains(mc, "Molten") {
			if isGlobalMagma {
				mc = "Molten Moon (Global Magma Ocean)"
			} else {
				mc = "Molten Moon (Lava Seas & Crust)"
			}
		}
		stateStr := fmt.Sprintf("Surface Silicate Lava Seas & Volcanic Crust (%d%% Coverage)", cov)
		if isGlobalMagma {
			stateStr = "Global Surface Liquid Silicate Magma Ocean (100% Coverage)"
		}
		return &Hydrosphere{
			State: stateStr, Solvent: "Silicate Magma", CoveragePct: &cov,
			LiqKm: clampInt(jsRoundInt(1+float64(rKm)*0.014*math.Pow(float64(cov)/100.0, 1.3)), 1, 45),
		}, mc
	}
	if mTsurf < 273.15 && iceF >= 0.2 && (tW >= 0.015 || mE >= 0.008) {
		totW := jsRoundInt(float64(rKm) * 0.32 * iceF)
		if totW < 15 {
			totW = 15
		}
		shellKm := clampInt(jsRoundInt(28.0/math.Pow(math.Max(0.02, tW*10+mE*25), 0.35)), 4, jsRoundInt(float64(totW)*0.45))
		oceanKm := jsRoundInt(float64(totW-shellKm) * 0.65)
		if oceanKm < 8 {
			oceanKm = 8
		}
		highPIceKm := totW - shellKm - oceanKm
		if highPIceKm < 0 {
			highPIceKm = 0
		}
		cov0 := 0
		return &Hydrosphere{
			State:       fmt.Sprintf("Subsurface Liquid H2O-NH3 Ocean beneath %d km Ice I Shell", shellKm),
			Solvent:     "Subsurface H2O-NH3",
			CoveragePct: &cov0,
			CrustKm:     &shellKm,
			LiqKm:       oceanKm,
			IceKm:       shellKm + highPIceKm,
		}, mc
	}
	return nil, mc
}

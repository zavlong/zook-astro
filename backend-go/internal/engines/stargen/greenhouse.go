package stargen

import "math"

func ghDelta(pCO2, pN2, pH2, pCH4, pH2O, pNH3, pSO2, teq, grav float64) float64 {
	pT := math.Max(1e-5, pCO2+pN2+pH2+pCH4+pH2O+pNH3+pSO2)
	if pT < 1e-4 {
		return 0
	}

	gFactor := math.Pow(1.0/clamp(grav, 0.08, 4.0), 0.16)
	pBroad := math.Min(1.0, math.Pow(pT/0.035, 0.42))
	ciaBroad := math.Pow(math.Max(0.05, pT)/math.Max(0.05, pCO2), 0.12)

	var bandCO2, bandH2O, bandCH4, bandNH3, bandSO2 float64
	if pCO2 > 0 {
		bandCO2 = 3.8 * math.Log(1+(pCO2*gFactor)/0.00012) * pBroad
	}
	if pH2O > 0 {
		bandH2O = 9.2 * math.Log(1+(pH2O*gFactor)/0.001) * pBroad
	}
	if pCH4 > 0 {
		bandCH4 = 5.2 * math.Log(1+(pCH4*gFactor)/0.002) * pBroad
	}
	if pNH3 > 0 {
		bandNH3 = 8.5 * math.Log(1+(pNH3*gFactor)/0.0008) * pBroad
	}
	if pSO2 > 0 {
		bandSO2 = 6.8 * math.Log(1+(pSO2*gFactor)/0.001) * pBroad
	}

	bandOverlap := math.Pow(
		math.Pow(bandCO2, 1.4)+
			math.Pow(bandH2O, 1.4)+
			math.Pow(bandCH4, 1.4)+
			math.Pow(bandNH3, 1.4)+
			math.Pow(bandSO2, 1.4),
		1.0/1.4,
	)

	var contCO2, contH2O, ciaH2, ciaN2 float64
	if pCO2 > 0 {
		contCO2 = 13.5 * math.Pow(pCO2*gFactor, 0.75) * ciaBroad
	}
	if pH2O > 0 {
		contH2O = 22.0 * math.Pow(pH2O*gFactor, 0.58)
	}
	if pH2 > 0 {
		ciaH2 = 38.0 * math.Pow(pH2*gFactor, 0.65) * math.Pow(1+0.35*pN2+0.5*pCO2, 0.2)
	}
	if pN2 >= 0.5 {
		ciaN2 = 2.4 * math.Pow(pN2*gFactor, 0.8)
	}

	tempScale := clamp(math.Pow(math.Max(50, teq)/255.0, 0.32), 0.58, 1.28)
	rawGH := (bandOverlap + contCO2 + contH2O + ciaH2 + ciaN2) * tempScale
	return clamp(rawGH, 0, 720)
}

func solveCO2ForTargetTemp(
	targetT, teq, pN2, pH2, pCH4, pH2O, pNH3, pSO2, grav, minP, maxP float64,
) float64 {
	lo := minP
	hi := math.Max(minP, maxP)
	for i := 0; i < 12; i++ {
		mid := 0.5 * (lo + hi)
		tMid := teq + ghDelta(mid, pN2, pH2, pCH4, pH2O, pNH3, pSO2, teq, grav)
		if tMid < targetT {
			lo = mid
		} else {
			hi = mid
		}
	}
	return jsToFixed(0.5*(lo+hi), 4)
}

type planetAtmoState struct {
	rE       float64
	dens     float64
	grav     float64
	sEff     float64
	t0       float64
	tInt     float64
	albedo   float64
	teq      float64
	tatm     float64
	tsurf    float64
	ghK      float64
	muMin    float64
	pBar     *float64
	pClass   string
	atmoType string
	gases    map[string]float64
	hydro    *Hydrosphere
	isChth   bool
	spinSt   string
}

func rebuildGasesMap(gases map[string]float64, pC, pN, pH, pO, pW, pM, pNH3, pS, pH2SO4 float64) float64 {
	for k := range gases {
		delete(gases, k)
	}
	type pair struct {
		k string
		v float64
	}
	rawG := []pair{
		{"CO2", pC}, {"N2", pN}, {"H2", pH}, {"O2", pO},
		{"H2O", pW}, {"CH4", pM}, {"NH3", pNH3}, {"SO2", pS}, {"H2SO4", pH2SO4},
	}
	gSum := jsToFixed(pC+pN+pH+pO+pM+pW+pNH3+pS+pH2SO4, 3)
	if gSum > 0 {
		for _, kv := range rawG {
			if kv.v/gSum >= 0.0005 || (kv.k == "H2O" && kv.v > 0) {
				gases[kv.k] = jsToFixed(math.Max(0.001, kv.v/gSum), 4)
			}
		}
	}
	return gSum
}

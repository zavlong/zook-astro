package architect

import (
	"fmt"
	"math"
	"strings"
)

type trackedImportBlock struct {
	block ParsedStellarisBodyBlock
	dist  float64
}

func getStarStats(mass, age, feh float64, label string) RealisticStarNode {
	mHBMM := 0.075 * math.Pow(10, -0.04*feh)
	if mass < mHBMM {
		tD := 0.015 * math.Pow(mass/0.02, -2.0)
		tC := math.Max(age, math.Max(tD, 0.005))
		lum := 2.2e-5 * math.Pow(mass/0.05, 2.64) * math.Pow(tC, -1.3) * math.Pow(10, -0.14*feh)
		rad := 0.092 * math.Pow(mass/0.05, -0.06) * (1.0 + 0.18*math.Pow(tC/0.1, -0.32))
		T := (5778.0 * math.Pow(lum, 0.25)) / math.Sqrt(rad)
		lg := 4.438 + math.Log10(mass) - 2.0*math.Log10(rad)
		sL := "Y"
		if T >= 2250 {
			sL = "M"
		} else if T >= 1350 {
			sL = "L"
		} else if T >= 550 {
			sL = "T"
		}
		var sub int
		switch sL {
		case "M":
			sub = int(clampFloat(math.Floor(6.5+(3.5*(2850-T))/600.0), 6, 9))
		case "L":
			sub = int(clampFloat(math.Floor((10*(2250-T))/900.0), 0, 9))
		case "T":
			sub = int(clampFloat(math.Floor((10*(1350-T))/800.0), 0, 9))
		default:
			sub = int(clampFloat(math.Floor((5*(550-T))/350.0), 0, 4))
		}
		return RealisticStarNode{
			Label: label, Category: fmt.Sprintf("Brown Dwarf (%.1f MJ)", mass*1047.56),
			Mass: roundTo(mass, 4), Lum: fmt.Sprintf("%.2e", lum), LumNum: lum,
			Radius: roundTo(rad, 3), Teff: math.Round(T), LogG: roundTo(lg, 2),
			Tau: 0, SpectralType: fmt.Sprintf("%s%d (BD)", sL, sub), ColorHex: TeffToHex(T, true),
		}
	}

	var lz, rz float64
	if mass < 0.43 {
		lz = 0.23 * math.Pow(mass, 2.3)
		rz = math.Pow(mass, 0.85)
	} else if mass < 2.0 {
		lz = 0.7 * math.Pow(mass, 4.0)
		rz = 0.89 * math.Pow(mass, 0.82)
	} else {
		lz = 1.15 * math.Pow(mass, 3.5)
		rz = 0.92 * math.Pow(mass, 0.62)
	}
	rW := math.Exp(-math.Pow(math.Log10(mass)/0.45, 2))
	lz *= math.Pow(10, -0.18*feh*rW)
	rz *= math.Pow(10, 0.06*feh)

	tMS := clampFloat(10.0*(mass/lz)*math.Pow(mass, 1.35), 0.004, 5000.0)
	tau := age / tMS

	if tau > 1.15 {
		tc := math.Max(0.005, age-1.15*tMS)
		if mass < 8.0 {
			mWD := clampFloat(0.48+0.09*mass, 0.5, 1.35)
			rWD := 0.012 * math.Pow(mWD/0.6, -0.333)
			lWD := 0.08 * (mWD / 0.6) * math.Pow(tc, -1.4)
			tWD := clampFloat((5778.0*math.Pow(lWD, 0.25))/math.Sqrt(rWD), 3800, 65000)
			lgW := 4.438 + math.Log10(mWD) - 2.0*math.Log10(rWD)
			pfx := "DC"
			if tWD > 5500 {
				pfx = "DA"
			}
			return RealisticStarNode{
				Label: label, Category: fmt.Sprintf("White Dwarf (Init %.2f M☉)", mass),
				Mass: roundTo(mWD, 3), Lum: fmt.Sprintf("%.2e", lWD), LumNum: lWD,
				Radius: roundTo(rWD, 4), Teff: math.Round(tWD), LogG: roundTo(lgW, 2),
				Tau: roundTo(tau, 2), SpectralType: fmt.Sprintf("%s%d", pfx, int(clampFloat(math.Round(50400/tWD), 1, 9))),
				ColorHex: TeffToHex(tWD, false),
			}
		}
		if mass >= 20 {
			return RealisticStarNode{
				Label: label, Category: "Stellar Black Hole", Mass: roundTo(0.32*mass, 2),
				Lum: "1.0e-5", LumNum: 1e-5, Radius: 0.0002, Teff: 80000, LogG: 14.2,
				Tau: roundTo(tau, 2), SpectralType: "BH", ColorHex: "#c084fc",
			}
		}
		return RealisticStarNode{
			Label: label, Category: "Neutron Star", Mass: 1.45,
			Lum: "1.0e-5", LumNum: 1e-5, Radius: 0.0002, Teff: 95000, LogG: 14.2,
			Tau: roundTo(tau, 2), SpectralType: "PSR / NS", ColorHex: "#a5f3fc",
		}
	}

	lum, rad, phase := lz, rz, "Main Sequence"
	if tau <= 1.0 {
		lum = lz * (1.0 + 0.42*tau + 0.32*tau*tau)
		rad = rz * (1.0 + 0.25*tau + 0.14*math.Pow(tau, 3))
	} else if tau <= 1.05 {
		phase = "Subgiant Branch"
		f1 := (tau - 1.0) / 0.05
		lum = lz * 1.74 * (1.0 + 0.35*f1)
		rad = rz * 1.39 * (1.0 + 1.8*f1)
	} else {
		phase = "Red Giant Branch"
		f2 := clampFloat((tau-1.05)/0.1, 0, 1)
		lum = lz * 2.35 * math.Pow(35.0, f2)
		tT := clampFloat(4700-1300*f2-250*feh, 3050, 4900)
		rad = math.Sqrt(lum) * math.Pow(5778.0/tT, 2)
	}
	Ts := (5778.0 * math.Pow(lum, 0.25)) / math.Sqrt(rad)
	lgs := 4.438 + math.Log10(mass) - 2.0*math.Log10(rad)
	type band struct {
		l      string
		lo, hi float64
	}
	bks := []band{{"O", 30000, 55000}, {"B", 10000, 30000}, {"A", 7400, 10000}, {"F", 6000, 7400}, {"G", 5200, 6000}, {"K", 3850, 5200}, {"M", 2250, 3850}}
	ch := bks[6]
	for _, b := range bks {
		if Ts >= b.lo {
			ch = b
			break
		}
	}
	sb := int(math.Floor(clampFloat((ch.hi-Ts)/(ch.hi-ch.lo), 0, 0.99) * 10))
	lc := "V"
	switch {
	case lgs < 1.3:
		lc = "Ib"
	case lgs < 2.1:
		lc = "II"
	case lgs < 3.35:
		lc = "III"
	case lgs < 3.98:
		lc = "IV"
	case feh < -1.15 && Ts < 7000:
		lc = "VI"
	}
	var lumOut any = fmt.Sprintf("%.2e", lum)
	if lum >= 0.01 {
		lumOut = roundTo(lum, 3)
	}
	return RealisticStarNode{
		Label: label, Category: phase, Mass: roundTo(mass, 3), Lum: lumOut, LumNum: lum,
		Radius: roundTo(rad, 3), Teff: math.Round(Ts), LogG: roundTo(lgs, 2), Tau: roundTo(tau, 2),
		SpectralType: fmt.Sprintf("%s%d%s", ch.l, sb, lc), ColorHex: TeffToHex(Ts, false),
	}
}

func computeGreenhouseWarming(pressureBar *float64, gases OrderedGasMap, teq, grav float64) float64 {
	if pressureBar == nil || *pressureBar <= 0.0001 {
		return 0
	}
	pTot := *pressureBar
	pCO2 := pTot * gases.Val("CO2")
	pN2 := pTot * gases.Val("N2")
	pH2 := pTot * gases.Val("H2")
	pCH4 := pTot * gases.Val("CH4")
	h2oFrac := 0.004
	if v, ok := gases.Get("H2O"); ok {
		h2oFrac = v
	}
	pH2O := pTot * h2oFrac
	pNH3 := pTot * gases.Val("NH3")
	pSO2 := pTot * gases.Val("SO2")

	pActive := math.Max(1e-5, pTot)
	gFactor := math.Pow(1.0/clampFloat(grav, 0.08, 4.0), 0.16)
	pBroad := math.Min(1.0, math.Pow(pActive/0.035, 0.42))
	ciaBroad := math.Pow(math.Max(0.05, pActive)/math.Max(0.05, pCO2), 0.12)

	var bCO2, bH2O, bCH4, bNH3, bSO2 float64
	if pCO2 > 0 {
		bCO2 = 3.8 * math.Log(1+(pCO2*gFactor)/0.00012) * pBroad
	}
	if pH2O > 0 {
		bH2O = 9.2 * math.Log(1+(pH2O*gFactor)/0.001) * pBroad
	}
	if pCH4 > 0 {
		bCH4 = 5.2 * math.Log(1+(pCH4*gFactor)/0.002) * pBroad
	}
	if pNH3 > 0 {
		bNH3 = 8.5 * math.Log(1+(pNH3*gFactor)/0.0008) * pBroad
	}
	if pSO2 > 0 {
		bSO2 = 6.8 * math.Log(1+(pSO2*gFactor)/0.001) * pBroad
	}
	bandOverlap := math.Pow(math.Pow(bCO2, 1.4)+math.Pow(bH2O, 1.4)+math.Pow(bCH4, 1.4)+math.Pow(bNH3, 1.4)+math.Pow(bSO2, 1.4), 1.0/1.4)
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
	tScale := clampFloat(math.Pow(math.Max(50, teq)/255.0, 0.32), 0.58, 1.28)
	return roundTo(clampFloat((bandOverlap+contCO2+contH2O+ciaH2+ciaN2)*tScale, 0, 720), 1)
}

func autoCalculatePlanetPhysics(p RealisticBody, hostMass, hostLum float64) RealisticBody {
	a := math.Max(0.005, p.A)
	mE := math.Max(0.0005, p.MassEarth)
	rE := math.Max(0.02, p.RadiusEarth)
	alb := clampFloat(p.Albedo, 0, 0.95)

	p.A, p.MassEarth, p.RadiusEarth = a, mE, rE
	p.MassJup = roundTo(mE/317.83, 5)
	p.GravityG = roundTo(mE/(rE*rE), 3)
	p.DensityGcm3 = roundTo((5.514*mE)/math.Pow(rE, 3), 2)
	p.OrbitalPeriodDays = roundTo(365.25*math.Sqrt(math.Pow(a, 3)/math.Max(0.05, hostMass)), 1)

	teq := math.Round(278.5 * (math.Pow(math.Max(1e-5, hostLum), 0.25) / math.Sqrt(a)) * math.Pow(1-alb, 0.25))
	p.TEq, p.TAtm = teq, teq

	gh := 0.0
	if p.Gases.Len() > 0 {
		gh = computeGreenhouseWarming(p.PressureBar, p.Gases, teq, p.GravityG)
	} else if p.PressureBar != nil && *p.PressureBar > 0 {
		gh = roundTo(*p.PressureBar*12, 1)
	}
	p.GreenhouseK = gh
	p.SurfaceTempK = math.Max(3, roundTo(teq+gh, 1))

	isGiant := p.GasFrac >= 0.05 || p.MassEarth >= 15 ||
		strings.Contains(p.PlanetClass, "Giant") || strings.Contains(p.PlanetClass, "Jupiter") || strings.Contains(p.PlanetClass, "Neptune")
	p.PlanetClass = resolvePlanetClass(p.PlanetClass, p.SurfaceTempK, p.Hydrosphere, p.MassEarth, p.IceFrac, isGiant, p.PressureBar, p.Gases)
	if p.Gases.Len() > 0 || p.PressureBar == nil || *p.PressureBar == 0 {
		p.AtmosphereType = deriveAtmosphereClassification(p.PressureBar, p.Gases, isGiant, strings.Contains(p.PlanetClass, "Supercritical"))
	}
	return p
}

func autoCalculateMoonPhysics(m RealisticMoon, host RealisticBody, hostLum float64) RealisticMoon {
	aRp := math.Max(1.5, m.ARp)
	pRadKm := host.RadiusEarth * 6371
	if pRadKm <= 0 {
		pRadKm = 6371
	}
	m.AKm = math.Round(aRp * pRadKm)
	gm := 3.986004418e5 * math.Max(0.001, host.MassEarth)
	m.PeriodDays = roundTo((2*math.Pi*math.Sqrt(math.Pow(m.AKm, 3)/gm))/86400.0, 2)

	mE := math.Max(0.00001, m.MassEarth)
	rE := math.Max(0.01, m.RadiusEarth)
	m.MassEarth = roundTo(mE, 5)
	m.MassLunar = roundTo(mE/0.0123, 3)
	m.RadiusEarth = roundTo(rE, 3)
	m.RadiusKm = math.Round(rE * 6371)
	m.GravityG = roundTo(mE/(rE*rE), 3)
	m.DensityGcm3 = roundTo((5.514*mE)/math.Pow(rE, 3), 2)

	aAU := math.Max(0.01, host.A)
	alb := clampFloat(m.Albedo, 0, 0.95)
	teq := math.Round(278.5 * (math.Pow(math.Max(1e-5, hostLum), 0.25) / math.Sqrt(aAU)) * math.Pow(1-alb, 0.25))
	m.TEq, m.TAtm = teq, teq
	m.GreenhouseK = computeGreenhouseWarming(m.PressureBar, m.Gases, teq, m.GravityG)
	m.SurfaceTempK = math.Max(3, roundTo(teq+m.GreenhouseK, 1))
	m.MoonClass = resolveMoonClass(m.MoonClass, m.SurfaceTempK, m.Hydrosphere, m.IceFrac, m.MassEarth, m.PressureBar, m.Gases)
	return m
}

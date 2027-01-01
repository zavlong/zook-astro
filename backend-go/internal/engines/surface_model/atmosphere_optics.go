package surface_model

import (
	"fmt"
	"math"
)

// PhysicalAtmosphereInput holds the physical drivers for atmospheric color derivation.
type PhysicalAtmosphereInput struct {
	PressureBar     *float64
	Gases           map[string]float64
	StarTeff        float64
	GravityG        float64
	SurfaceTempK    float64
	HasLiquid       bool
	IsGasGiant      bool
	IsIceGiant      bool
	IsSupercritical bool
	IsMoltenWorld   bool
	SudarskyClass   *string
	SolventKey      string
}

// PhysicalAtmosphereColors mirrors frontend `planetAtmosphereColor.ts` 1:1.
type PhysicalAtmosphereColors struct {
	AtmoHex           string
	AtmoRgb           [3]int
	SkyZenithHex      string
	SkyHorizonHex     string
	DuskTintHex       string
	HazeFactor        float64
	AtmosphereOpacity float64
}

var lambdaNm = [3]float64{650, 540, 450}
var tauRayBase = [3]float64{0.052, 0.109, 0.226}

const (
	hcOverKNmK = 1.438777e7
	solarTeffK = 5778.0
)

func clampAtmo(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampByteAtmo(v float64) int {
	r := jsRound(v)
	if r < 0 {
		return 0
	}
	if r > 255 {
		return 255
	}
	return r
}

func rgbToHexAtmo(r, g, b int) string {
	return fmt.Sprintf("#%02x%02x%02x", clampByteAtmo(float64(r)), clampByteAtmo(float64(g)), clampByteAtmo(float64(b)))
}

func planckBand(lam, teff float64) float64 {
	x := hcOverKNmK / (lam * teff)
	if x > 80 {
		return 0
	}
	return 1.0 / (math.Pow(lam, 5) * (math.Exp(x) - 1.0))
}

// EvalStarSpectralTint returns relative Planck blackbody radiance at [650, 540, 450] nm
// normalized against the Sun (5778 K) with gentle chromatic adaptation.
func EvalStarSpectralTint(starTeff float64) [3]float64 {
	teff := starTeff
	if math.IsNaN(teff) || math.IsInf(teff, 0) || teff <= 0 {
		teff = solarTeffK
	}
	t := clampAtmo(teff, 2300, 30000)
	raw := [3]float64{
		planckBand(lambdaNm[0], t) / planckBand(lambdaNm[0], solarTeffK),
		planckBand(lambdaNm[1], t) / planckBand(lambdaNm[1], solarTeffK),
		planckBand(lambdaNm[2], t) / planckBand(lambdaNm[2], solarTeffK),
	}
	luma := 0.2126*raw[0] + 0.7152*raw[1] + 0.0722*raw[2]
	invL := 1.0
	if luma > 1e-6 {
		invL = 1.0 / luma
	}
	const adapt = 0.28
	return [3]float64{
		clampAtmo(raw[0]*invL*(1-adapt)+adapt, 0.22, 1.85),
		clampAtmo(raw[1]*invL*(1-adapt)+adapt, 0.22, 1.85),
		clampAtmo(raw[2]*invL*(1-adapt)+adapt, 0.22, 1.85),
	}
}

func encodeLinearToRgb(lin [3]float64) [3]int {
	var out [3]int
	for i := 0; i < 3; i++ {
		v := math.Max(0, lin[i])
		tone := v / (v + 0.55)
		out[i] = clampByteAtmo(math.Pow(clampAtmo(tone, 0, 1), 1.0/2.2) * 255.0)
	}
	return out
}

func tintBaseRgbByStar(baseRgb [3]int, starTint [3]float64) [3]int {
	var out [3]int
	for i := 0; i < 3; i++ {
		lin := math.Pow(clampAtmo(float64(baseRgb[i])/255.0, 0, 1), 2.2) * starTint[i]
		y := lin / (1.0 + 0.30*lin)
		out[i] = clampByteAtmo(math.Pow(clampAtmo(y*1.18, 0, 1), 1.0/2.2) * 255.0)
	}
	return out
}

type normGases struct {
	fN2, fO2, fAr, fCO2, fH2, fHe, fH2O, fCH4, fNH3, fSO2, fSiO, fNaK float64
}

func normalizeGasesForOptics(gases map[string]float64) normGases {
	g := func(k string) float64 {
		if gases == nil {
			return 0
		}
		v := gases[k]
		if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 {
			return 0
		}
		return v
	}
	combo := g("CH4_NH3_H2O")
	ng := normGases{
		fN2:  g("N2"),
		fO2:  g("O2"),
		fAr:  g("Ar"),
		fCO2: g("CO2"),
		fH2:  g("H2"),
		fHe:  g("He"),
		fH2O: g("H2O") + combo*0.30,
		fCH4: g("CH4") + combo*0.45,
		fNH3: g("NH3") + combo*0.25,
		fSO2: g("SO2") + g("H2SO4") + g("H2S") + g("SO"),
		fSiO: g("SiO") + g("Fe_Mg"),
		fNaK: g("Na_K"),
	}
	total := ng.fN2 + ng.fO2 + ng.fAr + ng.fCO2 + ng.fH2 + ng.fHe + ng.fH2O + ng.fCH4 + ng.fNH3 + ng.fSO2 + ng.fSiO + ng.fNaK
	if total <= 1e-6 {
		return normGases{fN2: 0.78, fO2: 0.21, fCO2: 0.01}
	}
	inv := 1.0 / total
	ng.fN2 *= inv
	ng.fO2 *= inv
	ng.fAr *= inv
	ng.fCO2 *= inv
	ng.fH2 *= inv
	ng.fHe *= inv
	ng.fH2O *= inv
	ng.fCH4 *= inv
	ng.fNH3 *= inv
	ng.fSO2 *= inv
	ng.fSiO *= inv
	ng.fNaK *= inv
	return ng
}

func evalScatteringBand(starTint, tauR, tauMie, tauAbs [3]float64, airmass float64, isLimb bool) [3]int {
	var out [3]float64
	for i := 0; i < 3; i++ {
		tScat := tauR[i] + tauMie[i]
		tExt := tScat + tauAbs[i]
		omega := tScat / (tExt + 1e-5)
		tIn := math.Exp(-0.42 * tExt)
		if isLimb {
			tIn = math.Exp(-0.18 * tauAbs[i])
		}
		multi := tIn + 0.24*(1.0-tIn)*omega
		out[i] = starTint[i] * omega * (1.0 - math.Exp(-airmass*tExt)) * multi
	}
	return encodeLinearToRgb(out)
}

// DerivePhysicalAtmosphereColors derives zenith/horizon/limb colors from composition, pressure, and host star Teff.
func DerivePhysicalAtmosphereColors(in PhysicalAtmosphereInput) PhysicalAtmosphereColors {
	isNoSurface := in.IsGasGiant || in.IsIceGiant || in.IsSupercritical
	pBar := 0.0
	if in.PressureBar != nil {
		pBar = math.Max(0, *in.PressureBar)
	} else if isNoSurface {
		pBar = 10
	}
	starTeff := in.StarTeff
	if starTeff <= 0 {
		starTeff = solarTeffK
	}
	starTint := EvalStarSpectralTint(starTeff)
	tempK := in.SurfaceTempK
	if tempK <= 0 {
		tempK = 288
	}
	grav := in.GravityG
	if grav <= 0 {
		grav = 1.0
	}
	gravityG := clampAtmo(grav, 0.25, 3.0)
	ng := normalizeGasesForOptics(in.Gases)

	if !isNoSurface && pBar <= 0.0015 {
		return PhysicalAtmosphereColors{
			AtmoHex:           "#64748b",
			AtmoRgb:           [3]int{0, 0, 0},
			SkyZenithHex:      "#020308",
			SkyHorizonHex:     "#080d1a",
			DuskTintHex:       "#080d1a",
			HazeFactor:        0.02,
			AtmosphereOpacity: 0.0,
		}
	}

	if isNoSurface {
		baseAtmo := [3]int{34, 98, 182}
		baseZenith := [3]int{32, 68, 118}
		baseHorizon := [3]int{132, 168, 206}
		if in.IsSupercritical {
			baseAtmo = [3]int{42, 118, 210}
			baseZenith = [3]int{28, 76, 172}
			baseHorizon = [3]int{194, 212, 232}
		} else {
			sClass := ""
			if in.SudarskyClass != nil {
				sClass = *in.SudarskyClass
			}
			if sClass == "" {
				switch {
				case tempK >= 1400:
					sClass = "V"
				case tempK >= 900:
					sClass = "IV"
				case tempK >= 350:
					sClass = "III"
				case tempK >= 150:
					sClass = "II"
				default:
					sClass = "I"
				}
			}
			if in.IsIceGiant && sClass != "III" && sClass != "IV" && sClass != "V" && tempK < 220 {
				ch4Boost := clampAtmo(ng.fCH4*12.0, 0, 1)
				baseAtmo = [3]int{
					jsRound(48 - ch4Boost*18),
					jsRound(148 + ch4Boost*36),
					jsRound(212 + ch4Boost*24),
				}
				baseZenith = [3]int{24, 92, 162}
				baseHorizon = [3]int{148, 224, 246}
			} else {
				switch sClass {
				case "V":
					baseAtmo = [3]int{168, 62, 34}
					baseZenith = [3]int{92, 28, 20}
					baseHorizon = [3]int{238, 134, 68}
				case "IV":
					baseAtmo = [3]int{92, 64, 148}
					baseZenith = [3]int{44, 34, 92}
					baseHorizon = [3]int{142, 102, 184}
				case "III":
					baseAtmo = [3]int{36, 98, 212}
					baseZenith = [3]int{22, 68, 168}
					baseHorizon = [3]int{118, 172, 242}
				case "II":
					baseAtmo = [3]int{46, 114, 198}
					baseZenith = [3]int{34, 92, 176}
					baseHorizon = [3]int{196, 214, 236}
				default:
					nh3Warm := clampAtmo(ng.fNH3*8.0, 0, 1)
					baseAtmo = [3]int{
						jsRound(196 + nh3Warm*18),
						jsRound(142 + nh3Warm*4),
						jsRound(88 - nh3Warm*12),
					}
					baseZenith = [3]int{98, 72, 54}
					baseHorizon = [3]int{226, 190, 144}
				}
			}
		}
		atmoRgb := tintBaseRgbByStar(baseAtmo, starTint)
		zenRgb := tintBaseRgbByStar(baseZenith, starTint)
		horRgb := tintBaseRgbByStar(baseHorizon, starTint)
		duskRgb := tintBaseRgbByStar([3]int{228, 138, 86}, starTint)
		haze := 0.90
		if in.IsSupercritical {
			haze = 0.95
		}
		return PhysicalAtmosphereColors{
			AtmoHex:           rgbToHexAtmo(atmoRgb[0], atmoRgb[1], atmoRgb[2]),
			AtmoRgb:           atmoRgb,
			SkyZenithHex:      rgbToHexAtmo(zenRgb[0], zenRgb[1], zenRgb[2]),
			SkyHorizonHex:     rgbToHexAtmo(horRgb[0], horRgb[1], horRgb[2]),
			DuskTintHex:       rgbToHexAtmo(duskRgb[0], duskRgb[1], duskRgb[2]),
			HazeFactor:        haze,
			AtmosphereOpacity: 0.78,
		}
	}

	rayPol := math.Max(0.14,
		1.00*ng.fN2+0.85*ng.fO2+0.82*ng.fAr+2.45*ng.fCO2+
			0.22*ng.fH2+0.03*ng.fHe+0.72*ng.fH2O+2.15*ng.fCH4+
			1.60*ng.fNH3+2.80*ng.fSO2+1.80*(ng.fSiO+ng.fNaK))

	gFac := math.Pow(gravityG, 0.60)
	pCol := pBar / gFac
	pRay := pCol / (1.0 + pCol/18.0)

	dustW := 0.0
	if !in.HasLiquid && ng.fCO2 > 0.25 && pBar < 4.0 {
		dustW = clampAtmo((ng.fCO2-0.25)/0.55, 0, 1) * clampAtmo(1.0-math.Max(0, pBar-1.5)/2.5, 0, 1)
	}
	tholinW := 0.0
	if !in.IsMoltenWorld && tempK < 215 && pBar > 0.25 && (ng.fCH4+0.5*ng.fNH3) > 0.004 {
		tholinW = clampAtmo(((ng.fCH4+0.5*ng.fNH3)-0.004)/0.045, 0, 1) *
			clampAtmo((215-tempK)/65, 0, 1) *
			clampAtmo((pBar-0.25)/0.8, 0, 1)
	}
	sulfW := 0.0
	if ng.fSO2 > 0.003 {
		v := clampAtmo((ng.fSO2-0.003)/0.025, 0, 1)
		if pBar >= 4.0 && v < 0.85 {
			v = 0.85
		}
		sulfW = v
	} else if pBar >= 4.0 && tempK >= 390 && !in.HasLiquid && ng.fCO2 > 0.4 {
		sulfW = clampAtmo((pBar-4.0)/10.0, 0, 1)
	}
	nh3Extra := 0.0
	if ng.fNH3 > 0.01 {
		nh3Extra = (ng.fNH3 - 0.01) / 0.09
	}
	if in.SolventKey == "NH3-H2O" {
		nh3Extra += 0.65
	}
	nh3HazeW := clampAtmo(nh3Extra, 0, 1)
	volcW := 0.0
	if in.IsMoltenWorld {
		volcW = clampAtmo(0.45+ng.fSiO*0.8+ng.fSO2*0.6, 0, 1)
	}

	tauR := [3]float64{
		tauRayBase[0] * rayPol * pRay,
		tauRayBase[1] * rayPol * pRay,
		tauRayBase[2] * rayPol * pRay,
	}
	o3W := 0.0
	if ng.fO2 > 0.01 {
		o3W = clampAtmo(ng.fO2/0.21, 0, 1.4)
	}
	ch4Fac := ng.fCH4 * (0.65 + 1.8*math.Min(4.0, pRay))
	nh3Fac := ng.fNH3 * (0.60 + math.Min(3.0, pRay))
	dustFac := dustW * (0.40 + math.Min(1.5, pRay))
	h2oFac := ng.fH2O * math.Min(3.0, pRay)
	tauAbs := [3]float64{
		0.10*o3W + 2.20*ch4Fac + 0.30*nh3Fac + 0.04*sulfW + 0.06*tholinW + 0.05*dustFac + 0.35*ng.fNaK*2.5 + 0.08*ng.fSiO*1.8 + 0.14*h2oFac + 0.06*nh3HazeW,
		0.08*o3W + 0.34*ch4Fac + 0.12*nh3Fac + 0.28*sulfW + 0.48*tholinW + 0.38*dustFac + 1.35*ng.fNaK*2.5 + 0.42*ng.fSiO*1.8 + 0.03*h2oFac + 0.22*nh3HazeW,
		0.01*o3W + 0.02*ch4Fac + 0.58*nh3Fac + 1.55*sulfW + 1.65*tholinW + 0.92*dustFac + 0.60*ng.fNaK*2.5 + 0.95*ng.fSiO*1.8 + 0.005*h2oFac + 0.68*nh3HazeW,
	}
	mieScale := 0.020
	if in.HasLiquid {
		mieScale = 0.045
	}
	baseMie := mieScale * math.Min(2.2, 0.35+pRay*0.65)
	tauMie := [3]float64{
		baseMie*1.00 + dustW*0.55*1.00 + tholinW*1.15*1.00 + sulfW*1.45*1.00 + nh3HazeW*0.55*0.98 + volcW*0.72*1.00,
		baseMie*1.03 + dustW*0.55*0.60 + tholinW*1.15*0.64 + sulfW*1.45*0.88 + nh3HazeW*0.55*0.82 + volcW*0.72*0.54,
		baseMie*1.08 + dustW*0.55*0.34 + tholinW*1.15*0.24 + sulfW*1.45*0.56 + nh3HazeW*0.55*0.62 + volcW*0.72*0.26,
	}

	zenRgb := evalScatteringBand(starTint, tauR, tauMie, tauAbs, 1.0, false)
	atmoRgb := evalScatteringBand(starTint, tauR, tauMie, tauAbs, 2.2, true)
	horRgb := evalScatteringBand(starTint, tauR, tauMie, tauAbs, 4.6, false)

	var duskLin [3]float64
	for i := 0; i < 3; i++ {
		tExt := tauR[i] + tauMie[i] + tauAbs[i]
		trans := math.Exp(-math.Min(6.0, 2.6*tExt+0.12*float64(i)))
		mieGlow := (tauMie[i] / (tauMie[0] + 0.08)) * 0.35
		duskLin[i] = starTint[i] * (trans*0.95 + mieGlow)
	}
	duskRgb := encodeLinearToRgb(duskLin)

	maxAerosol := math.Max(dustW*0.35, math.Max(tholinW*0.52, math.Max(sulfW*0.55, math.Max(nh3HazeW*0.28, volcW*0.40))))
	hazeFactor := clampAtmo(0.16+math.Min(0.45, math.Log10(1+pCol*2.5)*0.32)+maxAerosol, 0.12, 0.98)
	atmoOpacity := clampAtmo(0.24+math.Log10(1+pBar*3.0)*0.38, 0.20, 0.82)

	return PhysicalAtmosphereColors{
		AtmoHex:           rgbToHexAtmo(atmoRgb[0], atmoRgb[1], atmoRgb[2]),
		AtmoRgb:           atmoRgb,
		SkyZenithHex:      rgbToHexAtmo(zenRgb[0], zenRgb[1], zenRgb[2]),
		SkyHorizonHex:     rgbToHexAtmo(horRgb[0], horRgb[1], horRgb[2]),
		DuskTintHex:       rgbToHexAtmo(duskRgb[0], duskRgb[1], duskRgb[2]),
		HazeFactor:        hazeFactor,
		AtmosphereOpacity: atmoOpacity,
	}
}

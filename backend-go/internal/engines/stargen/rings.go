package stargen

import (
	"fmt"
	"math"
	"strings"
)

func fracSinHash(val float64) float64 {
	return math.Mod(math.Mod(math.Sin(val)*43758.5453, 1.0)+1.0, 1.0)
}

func buildRingSystem(rings string, b *midBody, rE, dens, teq, roche float64, isCold bool) *RingSystem {
	h1 := fracSinHash(b.a*129.7 + b.massEarth*37.3 + roche*19.1)
	h2 := fracSinHash(b.a*269.3 + rE*83.9 + teq*11.7)
	h3 := fracSinHash(b.massEarth*193.1 + dens*53.7 + b.e*97.3)

	rPlanetKm := jsRoundInt(rE * 6371)
	if rPlanetKm < 500 {
		rPlanetKm = 500
	}
	innerRp := jsToFixed(1.16+h1*0.22, 2)
	isMajorIcy := strings.Contains(rings, "Major")
	isDenseRock := strings.Contains(rings, "Silicate") || strings.Contains(rings, "Roche-Shredded")

	var outerRp float64
	if isMajorIcy {
		outerRp = jsToFixed(math.Max(innerRp+0.65, roche*(0.96+h2*0.22)), 2)
	} else if isDenseRock {
		outerRp = jsToFixed(math.Max(innerRp+0.45, roche*(0.86+h2*0.18)), 2)
	} else {
		outerRp = jsToFixed(math.Max(innerRp+0.35, roche*(0.78+h2*0.18)), 2)
	}
	innerRadiusKm := jsRoundInt(innerRp * float64(rPlanetKm))
	outerRadiusKm := jsRoundInt(outerRp * float64(rPlanetKm))

	var iceFrac, metalFrac float64
	if isMajorIcy {
		iceFrac = jsToFixed(0.82+h3*0.14, 2)
		metalFrac = jsToFixed(0.01+(1-h3)*0.03, 2)
	} else if isDenseRock {
		if isCold {
			iceFrac = jsToFixed(0.12+h3*0.18, 2)
		} else {
			iceFrac = jsToFixed(h3*0.05, 2)
		}
		metalFrac = jsToFixed(0.08+h1*0.14, 2)
	} else {
		if isCold {
			iceFrac = jsToFixed(0.35+h3*0.3, 2)
		} else {
			iceFrac = jsToFixed(0.02+h3*0.1, 2)
		}
		metalFrac = jsToFixed(0.04+h2*0.08, 2)
	}
	rockFrac := jsToFixed(math.Max(0.01, 1-iceFrac-metalFrac), 2)

	var parts []string
	if iceFrac >= 0.01 {
		parts = append(parts, fmt.Sprintf("%d%% Ice", jsRoundInt(iceFrac*100)))
	}
	if rockFrac >= 0.01 {
		parts = append(parts, fmt.Sprintf("%d%% Silicate", jsRoundInt(rockFrac*100)))
	}
	if metalFrac >= 0.01 {
		parts = append(parts, fmt.Sprintf("%d%% Metal", jsRoundInt(metalFrac*100)))
	}

	var massLunar, opticalDepth float64
	if isMajorIcy {
		massLunar = jsToFixed(0.0004+h2*0.0065, 4)
		opticalDepth = jsToFixed(1.1+h1*0.9, 2)
	} else if isDenseRock {
		massLunar = jsToFixed(0.00008+h2*0.0014, 5)
		opticalDepth = jsToFixed(0.35+h1*0.45, 2)
	} else {
		massLunar = jsToFixed(0.00001+h2*0.00008, 5)
		opticalDepth = jsToFixed(0.04+h1*0.12, 2)
	}
	massTt := jsRoundInt(massLunar * 73420000)
	if massTt < 1 {
		massTt = 1
	}

	return &RingSystem{
		RingClass:        rings,
		InnerRadiusRp:    innerRp,
		OuterRadiusRp:    outerRp,
		InnerRadiusKm:    innerRadiusKm,
		OuterRadiusKm:    outerRadiusKm,
		MassLunar:        massLunar,
		MassTt:           massTt,
		RockFrac:         rockFrac,
		IceFrac:          iceFrac,
		MetalFrac:        metalFrac,
		CompositionLabel: strings.Join(parts, " · "),
		OpticalDepth:     opticalDepth,
	}
}

func generateRingsAndMoons(
	ctx *zoneContext,
	b *midBody,
	fI int,
	rE, dens, teq, t0, xuv float64,
	hasEnv bool,
	hostMag MagneticField,
	h rngHelpers,
) (rings *string, ringSystem *RingSystem, roche float64, moons []Moon) {
	rHRp := (b.a * (1 - b.e) * math.Pow(b.massEarth/(3*MSunEarth*ctx.z.Mass), 0.333) * AUREarth) / math.Max(0.05, rE)
	maxPro := 0.42 * rHRp
	maxRet := 0.65 * rHRp
	isCold := teq < 175
	rocheDenom := 3.1
	if isCold {
		rocheDenom = 1.85
	}
	roche = 2.44 * math.Pow(dens/rocheDenom, 0.333)
	moons = make([]Moon, 0)

	if maxPro > roche*1.15 {
		if hasEnv && b.massEarth >= 10 {
			ur := h.random()
			if isCold && ur < 0.25 {
				s := "Major Icy Rings (Saturn-Class)"
				rings = &s
			} else if ur < 0.32 {
				s := "Dense Silicate Rings"
				rings = &s
			} else if ur < 0.85 {
				s := "Faint Dusty Rings"
				rings = &s
			}
		} else if !hasEnv && b.massEarth >= 0.4 && h.random() < 0.06 {
			s := "Roche-Shredded Debris Ring"
			rings = &s
		}
	}

	if rings != nil {
		ringSystem = buildRingSystem(*rings, b, rE, dens, teq, roche, isCold)
	}

	moonIdxCounter := 0
	mk := func(mE, aRp, em, inc float64, orig string) {
		moonIdxCounter++
		moons = append(moons, buildSingleMoon(ctx, b, fI, moonIdxCounter, mE, aRp, em, inc, orig, rE, teq, t0, xuv, isCold, hostMag, h))
	}

	if maxPro >= roche*2.2 && !(ctx.isDirectWhiteDwarf && b.a < 1.0) {
		if hasEnv && b.massEarth >= 6 && maxPro >= math.Max(10, roche*2.5) {
			totM := b.massEarth * h.rand(0.01, 0.02) * clamp(0.015*math.Pow(10, 0.5*ctx.z.FeH), 0.005, 0.035)
			if isCold && maxRet >= 28 && h.random() < 0.12 {
				mk(
					clamp(totM*h.rand(1.2, 3.5), 0.0015, 0.03),
					clamp(h.rand(12, 22), roche*3, maxPro*0.65),
					h.rand(0.001, 0.015),
					155,
					"Captured",
				)
			} else if h.random() < 0.72 {
				nM := h.randInt(3, 5)
				mw := make([]float64, nM)
				ms := 0.0
				for mi := 0; mi < nM; mi++ {
					wi := h.rand(0.45, 1.55)
					mw[mi] = wi
					ms += wi
				}
				am := math.Max(roche*h.rand(1.7, 2.4), h.rand(5.2, 7.8))
				for mj := 0; mj < nM && am <= math.Min(68, maxPro*0.82); mj++ {
					em := 0.002
					if mj < nM-1 {
						em = h.rand(0.003, 0.016)
					}
					mk(totM*(mw[mj]/ms), am, em, 0.5, "Disk")
					am *= h.rand(1.52, 1.85)
				}
			} else {
				at := clamp(h.rand(15, 25), roche*3.2, maxPro*0.75)
				mk(totM*0.12, at*0.55, 0.006, 0.4, "Disk")
				mk(totM*0.82, at, 0.018, 0.6, "Titan")
			}
		} else if !hasEnv && b.massEarth >= 0.03 && maxPro >= 14 && h.random() < 0.28 {
			var qi float64
			if isCold && b.massEarth < 0.25 {
				qi = h.rand(0.04, 0.12)
			} else {
				qi = h.rand(0.005, 0.038)
			}
			mk(
				b.massEarth*qi,
				clamp(h.rand(18, 48), roche*3.5, maxPro*0.75),
				h.rand(0.01, 0.05),
				3.0,
				"Impact",
			)
		}
		retProb := 0.25
		if hasEnv {
			retProb = 0.8
		}
		if maxRet >= 40 && h.random() < retProb {
			var mE float64
			if hasEnv {
				mE = math.Pow(10, h.rand(-6.5, -4.6))
			} else {
				mE = math.Pow(10, h.rand(-8, -6.5))
			}
			mk(mE, clamp(0.28*rHRp, 35, maxRet*0.88), h.rand(0.2, 0.45), 145, "Captured")
		}
	}

	return rings, ringSystem, roche, moons
}

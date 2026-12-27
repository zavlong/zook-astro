package stargen

import (
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

var (
	wdSpecTitleRe = regexp.MustCompile(`(?i)\((?:DA|DB|DC|DO|DQ|DZ)\d`)
	wdInitMassRe  = regexp.MustCompile(`(?i)Init\s+([\d.]+)`)
)

type zoneContext struct {
	z                  ZoneInput
	isNeutronOrBH      bool
	isWhiteDwarf       bool
	isDirectWhiteDwarf bool
	isFGKStar          bool
	wdProgenitorMass   float64
	wdProgenitorLum    float64
	formMass           float64
	formLum            float64
	formAIn            float64
	formAOut           float64
	aSnow              float64
	aSnowForm          float64
	mScale             float64
	arch               string
	probs              ArchetypeProbs
	diskEarth          float64
}

type rawOrbitBody struct {
	kind      string
	role      string
	a         float64
	e         *float64
	beltWidth float64
}

type midBody struct {
	kind             string
	role             string
	a                float64
	aBirth           float64
	e                float64
	beltWidth        float64
	migrationHistory string
	rawSlotMassEarth float64
	coreMassEarth    float64
	rockMassEarth    float64
	iceMassEarth     float64
	massEarth        float64
	massJup          float64
	rockFrac         float64
	iceFrac          float64
	gasFrac          float64
}

func buildZoneContext(z ZoneInput, h rngHelpers) zoneContext {
	remStr := ""
	if z.RemnantType != nil {
		remStr = *z.RemnantType
	}
	isNeutronOrBH := (z.SystemHasNeutronStar != nil && *z.SystemHasNeutronStar) ||
		remStr == "Neutron Star" || remStr == "Black Hole" ||
		strings.Contains(z.StarCategory, "Neutron Star") || strings.Contains(z.StarCategory, "Black Hole") ||
		strings.Contains(z.Title, "Neutron Star") || strings.Contains(z.Title, "PSR") || strings.Contains(z.Title, "Black Hole")

	isWhiteDwarf := !isNeutronOrBH && ((z.SystemHasWhiteDwarf != nil && *z.SystemHasWhiteDwarf) ||
		remStr == "White Dwarf" ||
		strings.Contains(z.StarCategory, "White Dwarf") ||
		strings.Contains(z.Title, "White Dwarf") || strings.Contains(z.Title, "DA") || strings.Contains(z.Title, "DC"))

	isDirectWD := !isNeutronOrBH && (remStr == "White Dwarf" ||
		strings.Contains(z.StarCategory, "White Dwarf") ||
		strings.Contains(z.Title, "White Dwarf") || wdSpecTitleRe.MatchString(z.Title))

	wdProgMass := z.Mass
	wdProgLum := z.Lum
	if isDirectWD {
		if m := wdInitMassRe.FindStringSubmatch(z.StarCategory); len(m) == 2 {
			if parsed, err := strconv.ParseFloat(m[1], 64); err == nil {
				wdProgMass = clamp(parsed, 0.85, 8.0)
			}
		} else {
			wdProgMass = clamp((z.Mass-0.48)/0.09, 0.85, 8.0)
		}
		if wdProgMass < 2.0 {
			wdProgLum = 0.7 * math.Pow(wdProgMass, 4.0)
		} else {
			wdProgLum = 1.15 * math.Pow(wdProgMass, 3.5)
		}
	}

	formMass, formLum, formAIn, formAOut := z.Mass, z.Lum, z.AIn, z.AOut
	if isDirectWD {
		formMass = wdProgMass
		formLum = wdProgLum
		formAIn = math.Max(0.03, 0.055*math.Sqrt(formLum))
		formAOut = math.Max(z.AOut, 50.0*math.Pow(formMass, 0.55))
	}

	specUpper := strings.ToUpper(strings.TrimSpace(z.StarSpectralType))
	isFGKStar := !isNeutronOrBH && !isWhiteDwarf && (strings.HasPrefix(specUpper, "F") ||
		strings.HasPrefix(specUpper, "G") ||
		strings.HasPrefix(specUpper, "K") ||
		strings.Contains(z.Title, "(F") || strings.Contains(z.Title, "(G") || strings.Contains(z.Title, "(K") ||
		(strings.Contains(specUpper, "CIRCUMBINARY") && z.StarTeff != nil && *z.StarTeff >= 3700 && *z.StarTeff <= 7400))

	aSnow := math.Max(0.04, 2.7*math.Sqrt(z.Lum))
	aSnowForm := math.Max(0.04, 2.7*math.Sqrt(formLum))
	mSol := math.Pow(formMass, 0.8) * math.Pow(10, z.FeH)
	lnM := math.Log(math.Max(1e-4, mSol))
	inOk := formAIn <= 0.45*aSnowForm
	outOk := formAOut >= 2.5*aSnowForm && formMass >= 0.1

	wA := 0.0
	if inOk {
		wA = 0.85 / (1.0 + math.Pow(mSol/1.05, 2))
	}
	wB := 0.0
	if outOk {
		wB = 0.85*math.Exp(-math.Pow(lnM-0.55, 2)/0.405) + 0.4*math.Max(0, math.Tanh(mSol-1.4))
	}
	wC := 0.0
	if inOk && outOk {
		wC = 1.55 * math.Exp(-math.Pow(lnM+0.15, 2)/0.72)
		if isFGKStar {
			wC *= 1.12
		}
	}
	wD := 0.08 + 1.4*math.Exp(-z.Age/0.35) + 0.25*math.Max(0, formMass-1.4) + 0.55*math.Exp(-mSol/0.12)
	wT := wA + wB + wC + wD
	probs := ArchetypeProbs{A: wA / wT, B: wB / wT, C: wC / wT, D: wD / wT}

	u := h.random()
	cum := 0.0
	arch := "D"
	for _, kv := range []struct {
		k string
		p float64
	}{{"A", probs.A}, {"B", probs.B}, {"C", probs.C}, {"D", probs.D}} {
		cum += kv.p
		if u <= cum {
			arch = kv.k
			break
		}
	}

	return zoneContext{
		z: z, isNeutronOrBH: isNeutronOrBH, isWhiteDwarf: isWhiteDwarf, isDirectWhiteDwarf: isDirectWD,
		isFGKStar: isFGKStar, wdProgenitorMass: wdProgMass, wdProgenitorLum: wdProgLum,
		formMass: formMass, formLum: formLum, formAIn: formAIn, formAOut: formAOut,
		aSnow: aSnow, aSnowForm: aSnowForm, mScale: math.Pow(10, z.FeH), arch: arch, probs: probs,
	}
}

func generateBirthOrbits(ctx *zoneContext, h rngHelpers) []rawOrbitBody {
	var bodies []rawOrbitBody

	safeE := func(ac, er float64, prev *rawOrbitBody, sf float64) float64 {
		if prev == nil || prev.e == nil {
			return jsToFixed(er, 3)
		}
		rapo := prev.a * (1 + *prev.e)
		return jsToFixed(math.Min(er, math.Max(0.004, 1-(sf*rapo)/ac)), 3)
	}
	beltRole := func(a float64) string {
		if a < ctx.aSnowForm {
			return "Rocky Asteroid Belt"
		}
		return "Icy Asteroid Belt"
	}

	switch ctx.arch {
	case "A":
		nA := h.randInt(5, 8)
		acA := math.Max(ctx.formAIn*h.rand(1.1, 2.2), math.Min(0.085*ctx.aSnowForm, 0.14*ctx.formAOut))
		cliff := math.Min(0.75*ctx.formAOut, 4.5*ctx.aSnowForm)
		var prA *rawOrbitBody
		for iA := 0; iA < nA && acA <= cliff; iA++ {
			eA := safeE(acA, h.rand(0.002, 0.035), prA, 1.15)
			role := "pea"
			if iA >= nA-2 && acA >= 0.95*ctx.aSnowForm {
				role = "caboose"
			}
			ev := eA
			bodies = append(bodies, rawOrbitBody{kind: "planet", role: role, a: jsToFixed(acA, 4), e: &ev})
			prA = &bodies[len(bodies)-1]
			acA *= h.rand(1.42, 1.85)
		}
		var abA float64
		if prA != nil {
			abA = math.Min(0.88*ctx.formAOut, prA.a*h.rand(1.55, 2.1))
		} else {
			abA = math.Min(0.8*ctx.formAOut, ctx.formAIn*4.5)
		}
		if abA < ctx.formAOut && (prA == nil || abA > prA.a*1.32) {
			bodies = append(bodies, rawOrbitBody{
				kind: "belt", role: beltRole(abA), a: jsToFixed(abA, 4), beltWidth: jsToFixed(0.3*abA, 4),
			})
		}

	case "B":
		var prB *rawOrbitBody
		if h.random() < 0.52 {
			aUsp := clamp(ctx.formAIn*h.rand(1.12, 2.6), ctx.formAIn*1.05, 0.14*ctx.aSnowForm)
			if aUsp < ctx.formAOut*0.25 {
				ev := jsToFixed(h.rand(0.003, 0.04), 3)
				bodies = append(bodies, rawOrbitBody{kind: "planet", role: "terrestrial", a: jsToFixed(aUsp, 4), e: &ev})
				prB = &bodies[len(bodies)-1]
			}
		}
		minBelt := ctx.formAIn * 1.8
		if prB != nil && prB.a*1.6 > minBelt {
			minBelt = prB.a * 1.6
		}
		abB := clamp(ctx.aSnowForm*h.rand(0.35, 0.75), minBelt, ctx.formAOut*0.35)
		bodies = append(bodies, rawOrbitBody{
			kind: "belt", role: beltRole(abB), a: jsToFixed(abB, 4), beltWidth: jsToFixed(0.24*abB, 4),
		})
		nB := h.randInt(2, 5)
		acB := math.Max(abB*h.rand(1.65, 2.2), ctx.aSnowForm*h.rand(0.85, 1.45))
		prB = nil
		for iB := 0; iB < nB && acB <= 0.9*ctx.formAOut; iB++ {
			ev := safeE(acB, h.rand(0.12, 0.42), prB, 1.3)
			bodies = append(bodies, rawOrbitBody{kind: "planet", role: "gas_giant", a: jsToFixed(acB, 4), e: &ev})
			prB = &bodies[len(bodies)-1]
			acB *= h.rand(2.05, 3.7)
		}
		if prB != nil && prB.a*1.7 < 0.9*ctx.formAOut && h.random() < 0.55 {
			akB := prB.a * h.rand(1.65, 2.15)
			bodies = append(bodies, rawOrbitBody{
				kind: "belt", role: beltRole(akB), a: jsToFixed(akB, 4), beltWidth: jsToFixed(0.3*akB, 4),
			})
		}

	case "C":
		nIn := h.randInt(3, 5)
		maxInnerA := 0.64 * ctx.aSnowForm
		if ctx.isFGKStar {
			maxInnerA = 0.68 * ctx.aSnowForm
		}
		acC := math.Max(ctx.formAIn*h.rand(1.12, 2.1), ctx.aSnowForm*h.rand(0.032, 0.11))
		var prC *rawOrbitBody
		for iC := 0; iC < nIn && acC <= maxInnerA && acC <= 0.5*ctx.formAOut; iC++ {
			ev := safeE(acC, h.rand(0.005, 0.075), prC, 1.18)
			bodies = append(bodies, rawOrbitBody{kind: "planet", role: "terrestrial", a: jsToFixed(acC, 4), e: &ev})
			prC = &bodies[len(bodies)-1]
			acC *= h.rand(1.4, 1.88)
		}
		minM := ctx.formAIn * 2.2
		if prC != nil {
			minM = prC.a * 1.36
		}
		abM := math.Max(minM, ctx.aSnowForm*h.rand(0.75, 1.0))
		if abM < 0.85*ctx.formAOut {
			bodies = append(bodies, rawOrbitBody{
				kind: "belt", role: beltRole(abM), a: jsToFixed(abM, 4), beltWidth: jsToFixed(0.22*abM, 4),
			})
		}
		nOut := h.randInt(2, 5)
		acC = math.Max(abM*h.rand(1.5, 1.9), ctx.aSnowForm*h.rand(1.35, 2.05))
		prC = nil
		for jC := 0; jC < nOut && acC <= 0.88*ctx.formAOut; jC++ {
			role := "ice_giant"
			if jC < 2 {
				role = "gas_giant"
			}
			ev := safeE(acC, h.rand(0.01, 0.085), prC, 1.25)
			bodies = append(bodies, rawOrbitBody{kind: "planet", role: role, a: jsToFixed(acC, 4), e: &ev})
			prC = &bodies[len(bodies)-1]
			acC *= h.rand(1.75, 2.5)
		}
		if prC != nil && prC.a*1.55 < 0.92*ctx.formAOut {
			akC := prC.a * h.rand(1.5, 1.85)
			bodies = append(bodies, rawOrbitBody{
				kind: "belt", role: beltRole(akC), a: jsToFixed(akC, 4), beltWidth: jsToFixed(0.28*akC, 4),
			})
		}

	default:
		nD := h.randInt(2, 4)
		var bRad []float64
		acD := math.Max(ctx.formAIn*h.rand(1.8, 3.2), math.Min(0.25*ctx.aSnowForm, ctx.formAIn*2.5))
		for iD := 0; iD < nD && acD <= 0.85*ctx.formAOut; iD++ {
			bRad = append(bRad, acD)
			bodies = append(bodies, rawOrbitBody{
				kind: "belt", role: beltRole(acD), a: jsToFixed(acD, 4), beltWidth: jsToFixed(0.28*acD, 4),
			})
			acD *= h.rand(2.4, 4.2)
		}
		maxP := len(bRad) - 1
		if maxP < 0 {
			maxP = 0
		}
		nP := h.randInt(0, 2)
		if nP > maxP {
			nP = maxP
		}
		for jD := 0; jD < nP; jD++ {
			apD := math.Sqrt(bRad[jD] * bRad[jD+1])
			role := "terrestrial"
			if apD > ctx.aSnowForm {
				role = "ice_giant"
			}
			ev := jsToFixed(h.rand(0.02, 0.14), 3)
			bodies = append(bodies, rawOrbitBody{kind: "planet", role: role, a: jsToFixed(apD, 4), e: &ev})
		}
		sort.SliceStable(bodies, func(i, j int) bool { return bodies[i].a < bodies[j].a })
	}

	return bodies
}

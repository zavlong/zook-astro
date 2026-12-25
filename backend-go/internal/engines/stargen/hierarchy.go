package stargen

import (
	"fmt"
	"math"
	"sort"
)

type hierarchyBody struct {
	mass         float64
	lumNum       float64
	teff         *int
	colorHex     string
	category     string
	spectralType string
}

func starToHierarchyBody(s StarNode) hierarchyBody {
	t := s.Teff
	return hierarchyBody{
		mass:         s.Mass,
		lumNum:       s.LumNum,
		teff:         &t,
		colorHex:     s.ColorHex,
		category:     s.Category,
		spectralType: s.SpectralType,
	}
}

func makeLeafZone(st StarNode, age, feh, capAU float64, sysHasNS, sysHasWD bool) *ZoneInput {
	aIn := math.Max(0.015, 0.055*math.Sqrt(st.LumNum))
	remType := GetStarRemnantType(st.Category, st.SpectralType)
	mult := 50.0
	if remType != nil && *remType == "White Dwarf" {
		mult = 85.0
	}
	nat := mult * math.Pow(st.Mass, 0.55)
	aOut := math.Min(nat, capAU)
	if aOut/aIn < 2.2 {
		return nil
	}
	teff := st.Teff
	hasNS := sysHasNS
	hasWD := sysHasWD
	return &ZoneInput{
		Title:                fmt.Sprintf("Star %s (%s)", st.Label, st.SpectralType),
		Mass:                 st.Mass,
		Lum:                  st.LumNum,
		Age:                  age,
		FeH:                  feh,
		AIn:                  jsToFixed(aIn, 4),
		AOut:                 jsToFixed(aOut, 2),
		StarTeff:             &teff,
		StarCategory:         st.Category,
		StarSpectralType:     st.SpectralType,
		StarLabel:            st.Label,
		StarColorHex:         st.ColorHex,
		RemnantType:          remType,
		SystemHasNeutronStar: &hasNS,
		SystemHasWhiteDwarf:  &hasWD,
	}
}

func makeSingleStarZone(sA StarNode, age, feh float64) ZoneInput {
	rem := GetStarRemnantType(sA.Category, sA.SpectralType)
	mult := 50.0
	if rem != nil && *rem == "White Dwarf" {
		mult = 85.0
	}
	teff := sA.Teff
	hasNS := rem != nil && (*rem == "Neutron Star" || *rem == "Black Hole")
	hasWD := rem != nil && *rem == "White Dwarf"
	return ZoneInput{
		Title:                fmt.Sprintf("Star A (%s)", sA.SpectralType),
		Mass:                 sA.Mass,
		Lum:                  sA.LumNum,
		Age:                  age,
		FeH:                  feh,
		AIn:                  jsToFixed(math.Max(0.015, 0.055*math.Sqrt(sA.LumNum)), 4),
		AOut:                 jsToFixed(mult*math.Pow(sA.Mass, 0.55), 2),
		StarTeff:             &teff,
		StarCategory:         sA.Category,
		StarSpectralType:     sA.SpectralType,
		StarLabel:            sA.Label,
		StarColorHex:         sA.ColorHex,
		RemnantType:          rem,
		SystemHasNeutronStar: &hasNS,
		SystemHasWhiteDwarf:  &hasWD,
	}
}

func evalBinaryNode(
	name string,
	bA, bB hierarchyBody,
	aBin, eBin float64,
	age, feh float64,
	capAU float64,
	sysHasNS, sysHasWD bool,
) (split BinarySplit, sA, sB float64, pZone *ZoneInput) {
	mTot := bA.mass + bB.mass
	lTot := bA.lumNum + bB.lumNum
	muA := bB.mass / mTot
	muB := bA.mass / mTot
	muM := math.Min(muA, muB)

	rawSA := aBin * (0.464 - 0.38*muA - 0.631*eBin + 0.586*muA*eBin + 0.15*eBin*eBin - 0.198*muA*eBin*eBin)
	rawSB := aBin * (0.464 - 0.38*muB - 0.631*eBin + 0.586*muB*eBin + 0.15*eBin*eBin - 0.198*muB*eBin*eBin)
	pM := aBin * (1.6 + 5.1*eBin - 2.22*eBin*eBin + 4.12*muM - 4.27*eBin*muM - 5.09*muM*muM + 4.61*eBin*eBin*muM*muM)

	sc := math.Pow(math.Max(0.1, mTot), 0.75)
	reg := "S-Type (Wide)"
	if aBin < 0.5*sc {
		reg = "P-Type (Circumbinary)"
	} else if aBin <= 50*sc {
		reg = "Mixed (Truncated S + P)"
	}

	split = BinarySplit{
		Pair:   name,
		AAU:    jsToFixed(aBin, 3),
		E:      jsToFixed(eBin, 3),
		Regime: reg,
		SMaxA:  jsToFixed(math.Max(0, rawSA), 2),
		SMaxB:  jsToFixed(math.Max(0, rawSB), 2),
		PMin:   jsToFixed(pM, 2),
	}

	teffA := 5778.0
	if bA.teff != nil {
		teffA = float64(*bA.teff)
	}
	teffB := 5778.0
	if bB.teff != nil {
		teffB = float64(*bB.teff)
	}
	combTeff := jsRoundInt((bA.lumNum*teffA + bB.lumNum*teffB) / math.Max(1e-6, bA.lumNum+bB.lumNum))
	remA := GetStarRemnantType(bA.category, bA.spectralType)
	remB := GetStarRemnantType(bB.category, bB.spectralType)
	var pRemType *string
	if (remA != nil && *remA == "Neutron Star") || (remB != nil && *remB == "Neutron Star") {
		v := "Neutron Star"
		pRemType = &v
	} else if (remA != nil && *remA == "Black Hole") || (remB != nil && *remB == "Black Hole") {
		v := "Black Hole"
		pRemType = &v
	} else if (remA != nil && *remA == "White Dwarf") || (remB != nil && *remB == "White Dwarf") {
		v := "White Dwarf"
		pRemType = &v
	}

	pIn := math.Max(0.02, math.Max(0.055*math.Sqrt(lTot), pM))
	capLim := capAU
	if capLim <= 0 {
		capLim = 1e9
	}
	pOut := math.Min(capLim, 50.0*math.Pow(mTot, 0.55))
	if pOut/pIn >= 2.2 {
		hex := bA.colorHex
		if hex == "" {
			hex = "#fff4e6"
		}
		hasNS := sysHasNS
		hasWD := sysHasWD
		pZone = &ZoneInput{
			Title:                "Circumbinary " + name,
			Mass:                 jsToFixed(mTot, 3),
			Lum:                  lTot,
			Age:                  age,
			FeH:                  feh,
			AIn:                  jsToFixed(pIn, 4),
			AOut:                 jsToFixed(pOut, 2),
			StarTeff:             &combTeff,
			StarCategory:         "Circumbinary " + name,
			StarSpectralType:     "Circumbinary Pair",
			StarLabel:            name,
			StarColorHex:         hex,
			RemnantType:          pRemType,
			SystemHasNeutronStar: &hasNS,
			SystemHasWhiteDwarf:  &hasWD,
		}
	}

	return split, math.Max(0, rawSA), math.Max(0, rawSB), pZone
}

// BuildHierarchy generates a 1-to-4 star hierarchical system and Holman-Wiegert zones.
func BuildHierarchy(sysMass, age, feh float64, nStars int, rng *PRNG) HierarchyResult {
	h := makeRngHelpers(rng)
	lbls := []string{"A", "B", "C", "D"}

	if nStars == 1 {
		sA := GetStarStats(sysMass, age, feh, "A")
		return HierarchyResult{
			ArchName: "Single Star",
			Stars:    []StarNode{sA},
			Splits:   make([]BinarySplit, 0),
			Zones:    []ZoneInput{makeSingleStarZone(sA, age, feh)},
		}
	}

	muLog := 1.55 + 0.75*log10Safe(math.Max(0.1, sysMass))
	var seps []float64
	for a := 0; a < 150; a++ {
		raw := make([]float64, nStars-1)
		for k := 0; k < nStars-1; k++ {
			raw[k] = clamp(math.Pow(10, h.randNorm(muLog, 1.32)), 0.025, 4500.0)
		}
		sort.Slice(raw, func(i, j int) bool { return raw[i] > raw[j] })
		ok := true
		for j := 0; j < len(raw)-1; j++ {
			if raw[j]/raw[j+1] < 5.2 {
				ok = false
			}
		}
		if ok {
			seps = raw
			break
		}
	}
	if len(seps) == 0 {
		defaults := []float64{180.0, 12.0, 0.15}
		seps = defaults[:nStars-1]
	}

	split2 := func(mTot, sep float64) (float64, float64) {
		var q float64
		if sep < 0.5*math.Pow(mTot, 0.75) {
			q = h.rand(0.62, 0.98)
		} else {
			q = h.rand(0.12, 0.95)
		}
		m1 := mTot / (1.0 + q)
		return m1, mTot - m1
	}

	topo := "AB_CD"
	if nStars == 3 {
		if h.random() < 0.5 {
			topo = "AB_C"
		} else {
			topo = "A_BC"
		}
	}

	var masses []float64
	for ma := 0; ma < 250; ma++ {
		var c []float64
		if nStars == 2 {
			m1, m2 := split2(sysMass, seps[0])
			c = []float64{m1, m2}
		} else if nStars == 3 {
			b0, b1 := split2(sysMass, seps[0])
			if topo == "AB_C" {
				p0, p1 := split2(b0, seps[1])
				c = []float64{p0, p1, b1}
			} else {
				p0, p1 := split2(b1, seps[1])
				c = []float64{b0, p0, p1}
			}
		} else {
			b0, b1 := split2(sysMass, seps[0])
			pA0, pA1 := split2(b0, seps[1])
			pB0, pB1 := split2(b1, seps[2])
			c = []float64{pA0, pA1, pB0, pB1}
		}
		minM := c[0]
		for _, v := range c[1:] {
			if v < minM {
				minM = v
			}
		}
		if minM >= DeutMin {
			masses = c
			break
		}
	}
	if len(masses) == 0 {
		masses = make([]float64, nStars)
		for z := 0; z < nStars; z++ {
			masses[z] = sysMass / float64(nStars)
		}
	}

	stars := make([]StarNode, 0, nStars)
	for s := 0; s < nStars; s++ {
		stars = append(stars, GetStarStats(masses[s], age, feh, lbls[s]))
	}

	sysHasNS := false
	sysHasWD := false
	for _, s := range stars {
		rem := GetStarRemnantType(s.Category, s.SpectralType)
		if rem != nil && (*rem == "Neutron Star" || *rem == "Black Hole") {
			sysHasNS = true
		}
		if rem != nil && *rem == "White Dwarf" {
			sysHasWD = true
		}
	}

	splits := make([]BinarySplit, 0, nStars-1)
	zones := make([]ZoneInput, 0, nStars+2)

	sampleE := func(aBin float64) float64 {
		if aBin < 0.08 {
			return jsToFixed(0.02*h.random(), 3)
		}
		if aBin < 10 {
			return jsToFixed(0.55*h.random(), 3)
		}
		return jsToFixed(0.72*math.Sqrt(h.random()), 3)
	}

	evalNode := func(name string, bA, bB hierarchyBody, aBin, capAU float64) (float64, float64, *ZoneInput) {
		eBin := sampleE(aBin)
		sp, sA, sB, pz := evalBinaryNode(name, bA, bB, aBin, eBin, age, feh, capAU, sysHasNS, sysHasWD)
		splits = append(splits, sp)
		return sA, sB, pz
	}
	addLeaf := func(st StarNode, capAU float64) {
		if z := makeLeafZone(st, age, feh, capAU, sysHasNS, sysHasWD); z != nil {
			zones = append(zones, *z)
		}
	}

	archName := "Multi-Star Hierarchy"
	switch nStars {
	case 2:
		sA, sB, pz := evalNode("AB", starToHierarchyBody(stars[0]), starToHierarchyBody(stars[1]), seps[0], 0)
		addLeaf(stars[0], sA)
		if pz != nil {
			zones = append(zones, *pz)
		}
		addLeaf(stars[1], sB)
		archName = "Binary — " + splits[0].Regime
	case 3:
		if topo == "AB_C" {
			nAB := hierarchyBody{mass: stars[0].Mass + stars[1].Mass, lumNum: stars[0].LumNum + stars[1].LumNum}
			rSA, rSB, rPZ := evalNode("AB + C", nAB, starToHierarchyBody(stars[2]), seps[0], 0)
			iSA, iSB, iPZ := evalNode("AB", starToHierarchyBody(stars[0]), starToHierarchyBody(stars[1]), seps[1], rSA)
			addLeaf(stars[0], iSA)
			if iPZ != nil {
				zones = append(zones, *iPZ)
			}
			addLeaf(stars[1], iSB)
			if rPZ != nil {
				zones = append(zones, *rPZ)
			}
			addLeaf(stars[2], rSB)
			archName = "Trinary ((A+B) + C)"
		} else {
			nBC := hierarchyBody{mass: stars[1].Mass + stars[2].Mass, lumNum: stars[1].LumNum + stars[2].LumNum}
			rSA, rSB, rPZ := evalNode("A + BC", starToHierarchyBody(stars[0]), nBC, seps[0], 0)
			iSA, iSB, iPZ := evalNode("BC", starToHierarchyBody(stars[1]), starToHierarchyBody(stars[2]), seps[1], rSB)
			addLeaf(stars[0], rSA)
			if rPZ != nil {
				zones = append(zones, *rPZ)
			}
			addLeaf(stars[1], iSA)
			if iPZ != nil {
				zones = append(zones, *iPZ)
			}
			addLeaf(stars[2], iSB)
			archName = "Trinary (A + (B+C))"
		}
	default:
		qAB := hierarchyBody{mass: stars[0].Mass + stars[1].Mass, lumNum: stars[0].LumNum + stars[1].LumNum}
		qCD := hierarchyBody{mass: stars[2].Mass + stars[3].Mass, lumNum: stars[2].LumNum + stars[3].LumNum}
		rSA, rSB, rPZ := evalNode("AB + CD", qAB, qCD, seps[0], 0)
		iABSA, iABSB, iABPZ := evalNode("AB", starToHierarchyBody(stars[0]), starToHierarchyBody(stars[1]), seps[1], rSA)
		iCDSA, iCDSB, iCDPZ := evalNode("CD", starToHierarchyBody(stars[2]), starToHierarchyBody(stars[3]), seps[2], rSB)
		addLeaf(stars[0], iABSA)
		if iABPZ != nil {
			zones = append(zones, *iABPZ)
		}
		addLeaf(stars[1], iABSB)
		if rPZ != nil {
			zones = append(zones, *rPZ)
		}
		addLeaf(stars[2], iCDSA)
		if iCDPZ != nil {
			zones = append(zones, *iCDPZ)
		}
		addLeaf(stars[3], iCDSB)
		archName = "Quadruple (2+2 Hierarchy)"
	}

	return HierarchyResult{
		ArchName: archName,
		Stars:    stars,
		Splits:   splits,
		Zones:    zones,
	}
}

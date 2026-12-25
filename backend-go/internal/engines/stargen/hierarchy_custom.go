package stargen

import (
	"fmt"
	"math"
	"strings"
)

// BuildCustomHierarchy constructs a hierarchy from pre-programmed stars and splits.
func BuildCustomHierarchy(config CustomStellarConfig, age, feh float64) HierarchyResult {
	lbls := []string{"A", "B", "C", "D"}
	nStars := clampInt(config.NStars, 1, 4)
	if config.NStars == 0 {
		nStars = 1
	}
	stars := make([]StarNode, 0, nStars)

	for s := 0; s < nStars; s++ {
		lbl := lbls[s]
		inp := CustomStarInput{Mass: 1.0, OverrideMode: "auto"}
		if s < len(config.Stars) {
			inp = config.Stars[s]
		}
		safeMass := inp.Mass
		if safeMass == 0 {
			safeMass = 1.0
		}
		safeMass = math.Max(0.005, safeMass)
		base := GetStarStats(safeMass, age, feh, lbl)

		if inp.OverrideMode == "custom" {
			lumNum := base.LumNum
			if inp.LumNum != nil && *inp.LumNum > 0 {
				lumNum = *inp.LumNum
			}
			teff := base.Teff
			if inp.Teff != nil && *inp.Teff > 0 {
				teff = jsRoundInt(*inp.Teff)
			}
			var radius float64
			if inp.Radius != nil && *inp.Radius > 0 {
				radius = jsToFixed(*inp.Radius, 4)
			} else {
				radius = jsToFixed(math.Max(0.0001, math.Sqrt(lumNum)*math.Pow(5778.0/math.Max(300, float64(teff)), 2)), 4)
			}
			lg := jsToFixed(4.438+log10Safe(safeMass)-2.0*log10Safe(math.Max(1e-5, radius)), 2)
			spec := strings.TrimSpace(inp.SpectralType)
			if spec == "" {
				spec = base.SpectralType
			}
			cat := strings.TrimSpace(inp.Category)
			if cat == "" {
				cat = base.Category
			}
			bdClass := ""
			if strings.Contains(cat, "Brown Dwarf") && len(spec) > 0 {
				bdClass = spec[:1]
			}
			colorHex := inp.ColorHex
			if colorHex == "" {
				switch {
				case strings.Contains(cat, "Black Hole"):
					colorHex = "#c084fc"
				case strings.Contains(cat, "Neutron"):
					colorHex = "#a5f3fc"
				default:
					colorHex = StarColorHex(float64(teff), bdClass)
				}
			}
			lumField := NewStr(jsToExponential(lumNum, 2))
			if lumNum >= 0.01 {
				lumField = NewNum(jsToFixed(lumNum, 3))
			}
			stars = append(stars, StarNode{
				Label:        lbl,
				Category:     cat,
				Mass:         jsToFixed(safeMass, 4),
				Lum:          lumField,
				LumNum:       lumNum,
				Radius:       radius,
				Teff:         teff,
				LogG:         lg,
				Tau:          base.Tau,
				SpectralType: spec,
				ColorHex:     colorHex,
			})
		} else {
			stars = append(stars, base)
		}
	}

	if nStars == 1 {
		return HierarchyResult{
			ArchName: "Single Star (Pre-Programmed)",
			Stars:    []StarNode{stars[0]},
			Splits:   make([]BinarySplit, 0),
			Zones:    []ZoneInput{makeSingleStarZone(stars[0], age, feh)},
		}
	}

	sysHasNS, sysHasWD := false, false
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

	getSplitCfg := func(idx int) *CustomBinarySplitInput {
		if idx < len(config.Splits) {
			return &config.Splits[idx]
		}
		return nil
	}
	evalCustom := func(name string, bA, bB hierarchyBody, cfg *CustomBinarySplitInput, defaultSep, capAU float64) (float64, float64, *ZoneInput) {
		aBin := defaultSep
		if cfg != nil && cfg.AAU != 0 {
			aBin = cfg.AAU
		}
		aBin = math.Max(0.01, aBin)
		eBin := 0.15
		if cfg != nil && cfg.E != nil {
			eBin = *cfg.E
		}
		eBin = clamp(eBin, 0.0, 0.95)
		sp, sA, sB, pz := evalBinaryNode(name, bA, bB, aBin, eBin, age, feh, capAU, sysHasNS, sysHasWD)
		splits = append(splits, sp)
		return sA, sB, pz
	}
	addLeaf := func(st StarNode, capAU float64) {
		if z := makeLeafZone(st, age, feh, capAU, sysHasNS, sysHasWD); z != nil {
			zones = append(zones, *z)
		}
	}

	archName := "Multi-Star Hierarchy (Pre-Programmed)"
	switch nStars {
	case 2:
		sA, sB, pz := evalCustom("AB", starToHierarchyBody(stars[0]), starToHierarchyBody(stars[1]), getSplitCfg(0), 28.0, 0)
		addLeaf(stars[0], sA)
		if pz != nil {
			zones = append(zones, *pz)
		}
		addLeaf(stars[1], sB)
		archName = fmt.Sprintf("Binary — %s (Pre-Programmed)", splits[0].Regime)
	case 3:
		topo := config.TrinaryTopology
		if topo == "" {
			topo = "AB_C"
		}
		if topo == "AB_C" {
			nAB := hierarchyBody{mass: stars[0].Mass + stars[1].Mass, lumNum: stars[0].LumNum + stars[1].LumNum}
			rSA, rSB, rPZ := evalCustom("AB + C", nAB, starToHierarchyBody(stars[2]), getSplitCfg(0), 120.0, 0)
			iSA, iSB, iPZ := evalCustom("AB", starToHierarchyBody(stars[0]), starToHierarchyBody(stars[1]), getSplitCfg(1), 8.0, rSA)
			addLeaf(stars[0], iSA)
			if iPZ != nil {
				zones = append(zones, *iPZ)
			}
			addLeaf(stars[1], iSB)
			if rPZ != nil {
				zones = append(zones, *rPZ)
			}
			addLeaf(stars[2], rSB)
			archName = "Trinary ((A+B) + C) (Pre-Programmed)"
		} else {
			nBC := hierarchyBody{mass: stars[1].Mass + stars[2].Mass, lumNum: stars[1].LumNum + stars[2].LumNum}
			rSA, rSB, rPZ := evalCustom("A + BC", starToHierarchyBody(stars[0]), nBC, getSplitCfg(0), 120.0, 0)
			iSA, iSB, iPZ := evalCustom("BC", starToHierarchyBody(stars[1]), starToHierarchyBody(stars[2]), getSplitCfg(1), 8.0, rSB)
			addLeaf(stars[0], rSA)
			if rPZ != nil {
				zones = append(zones, *rPZ)
			}
			addLeaf(stars[1], iSA)
			if iPZ != nil {
				zones = append(zones, *iPZ)
			}
			addLeaf(stars[2], iSB)
			archName = "Trinary (A + (B+C)) (Pre-Programmed)"
		}
	default:
		qAB := hierarchyBody{mass: stars[0].Mass + stars[1].Mass, lumNum: stars[0].LumNum + stars[1].LumNum}
		qCD := hierarchyBody{mass: stars[2].Mass + stars[3].Mass, lumNum: stars[2].LumNum + stars[3].LumNum}
		rSA, rSB, rPZ := evalCustom("AB + CD", qAB, qCD, getSplitCfg(0), 240.0, 0)
		iABSA, iABSB, iABPZ := evalCustom("AB", starToHierarchyBody(stars[0]), starToHierarchyBody(stars[1]), getSplitCfg(1), 12.0, rSA)
		iCDSA, iCDSB, iCDPZ := evalCustom("CD", starToHierarchyBody(stars[2]), starToHierarchyBody(stars[3]), getSplitCfg(2), 12.0, rSB)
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
		archName = "Quadruple (2+2 Hierarchy) (Pre-Programmed)"
	}

	if len(zones) == 0 {
		z := makeSingleStarZone(stars[0], age, feh)
		hasNS, hasWD := sysHasNS, sysHasWD
		z.SystemHasNeutronStar = &hasNS
		z.SystemHasWhiteDwarf = &hasWD
		zones = append(zones, z)
	}

	return HierarchyResult{
		ArchName: archName,
		Stars:    stars,
		Splits:   splits,
		Zones:    zones,
	}
}

package stargen

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// RollStep1 generates initial system mass, age, and metallicity [Fe/H].
func RollStep1(rng *PRNG) (sysMass, age, feh float64) {
	h := makeRngHelpers(rng)
	var m float64
	if h.random() < 0.62 {
		m = h.powerLaw(0.08, 0.5, 1.3)
	} else {
		m = h.powerLaw(0.5, 14.0, 2.05)
	}
	var a float64
	if h.random() < 0.85 {
		a = h.rand(0.02, 9.5)
	} else {
		a = h.rand(9.5, 13.2)
	}
	meanFeh := 0.12 - 0.04*a - 0.006*math.Pow(math.Max(0, a-8.5), 2)
	f := clamp(h.randNorm(meanFeh, 0.18), -2.0, 0.5)
	return jsToFixed(m, 3), jsToFixed(a, 2), jsToFixed(f, 2)
}

// RollStep2 determines the stellar multiplicity (1–4) from system mass or forced override.
func RollStep2(sysMass float64, forced string, rng *PRNG) int {
	h := makeRngHelpers(rng)
	maxN := clampInt(int(math.Floor(sysMass/(DeutMin*1.15))), 1, 4)
	if forced != "" && forced != "auto" {
		if parsed, err := strconv.Atoi(forced); err == nil {
			if parsed < maxN {
				return parsed
			}
			return maxN
		}
	}
	pm := math.Pow(sysMass, 0.7) / (math.Pow(sysMass, 0.7) + 1.0)
	u := h.random()
	p1 := 1.0 - pm
	p2 := (4.0 / 7.0) * pm
	p3 := (2.0 / 7.0) * pm
	n := 4
	switch {
	case u < p1:
		n = 1
	case u < p1+p2:
		n = 2
	case u < p1+p2+p3:
		n = 3
	}
	if n < maxN {
		return n
	}
	return maxN
}

// GetStarStats computes evolutionary phase, physical parameters, MK spectral type,
// and blackbody color for a single star or brown dwarf.
func GetStarStats(mass, age, feh float64, label string) StarNode {
	mHBMM := 0.075 * math.Pow(10, -0.04*feh)
	if mass < mHBMM {
		tD := 0.015 * math.Pow(mass/0.02, -2.0)
		tC := math.Max(age, math.Max(tD, 0.005))
		lum := 2.2e-5 * math.Pow(mass/0.05, 2.64) * math.Pow(tC, -1.3) * math.Pow(10, -0.14*feh)
		rad := 0.092 * math.Pow(mass/0.05, -0.06) * (1.0 + 0.18*math.Pow(tC/0.1, -0.32))
		t := (5778.0 * math.Pow(lum, 0.25)) / math.Sqrt(rad)
		lg := 4.438 + log10Safe(mass) - 2.0*log10Safe(rad)
		sL := "Y"
		switch {
		case t >= 2250:
			sL = "M"
		case t >= 1350:
			sL = "L"
		case t >= 550:
			sL = "T"
		}
		var sub int
		switch sL {
		case "M":
			sub = clampInt(int(math.Floor(6.5+(3.5*(2850-t))/600.0)), 6, 9)
		case "L":
			sub = clampInt(int(math.Floor((10.0*(2250-t))/900.0)), 0, 9)
		case "T":
			sub = clampInt(int(math.Floor((10.0*(1350-t))/800.0)), 0, 9)
		default:
			sub = clampInt(int(math.Floor((5.0*(550-t))/350.0)), 0, 4)
		}
		return StarNode{
			Label:        label,
			Category:     fmt.Sprintf("Brown Dwarf (%s MJ)", jsToFixedStr(mass*1047.56, 1)),
			Mass:         jsToFixed(mass, 4),
			Lum:          NewStr(jsToExponential(lum, 2)),
			LumNum:       lum,
			Radius:       jsToFixed(rad, 3),
			Teff:         jsRoundInt(t),
			LogG:         jsToFixed(lg, 2),
			Tau:          0,
			SpectralType: fmt.Sprintf("%s%d (BD)", sL, sub),
			ColorHex:     StarColorHex(t, sL),
		}
	}

	var lz, rz float64
	switch {
	case mass < 0.43:
		lz = 0.23 * math.Pow(mass, 2.3)
		rz = math.Pow(mass, 0.85)
	case mass < 2.0:
		lz = 0.7 * math.Pow(mass, 4.0)
		rz = 0.89 * math.Pow(mass, 0.82)
	default:
		lz = 1.15 * math.Pow(mass, 3.5)
		rz = 0.92 * math.Pow(mass, 0.62)
	}
	rW := math.Exp(-math.Pow(log10Safe(mass)/0.45, 2))
	lz *= math.Pow(10, -0.18*feh*rW)
	rz *= math.Pow(10, 0.06*feh)

	tMS := clamp(10.0*(mass/lz)*math.Pow(mass, 1.35), 0.004, 5000.0)
	tau := age / tMS

	if tau > 1.15 {
		tc := math.Max(0.005, age-1.15*tMS)
		if mass < 8.0 {
			mWD := clamp(0.48+0.09*mass, 0.5, 1.35)
			rWD := 0.012 * math.Pow(mWD/0.6, -0.333)
			lWD := 0.08 * (mWD / 0.6) * math.Pow(tc, -1.4)
			twd := clamp((5778.0*math.Pow(lWD, 0.25))/math.Sqrt(rWD), 3800, 65000)
			lgW := 4.438 + log10Safe(mWD) - 2.0*log10Safe(rWD)
			prefix := "DC"
			if twd > 5500 {
				prefix = "DA"
			}
			return StarNode{
				Label:        label,
				Category:     fmt.Sprintf("White Dwarf (Init %s M☉)", jsToFixedStr(mass, 2)),
				Mass:         jsToFixed(mWD, 3),
				Lum:          NewStr(jsToExponential(lWD, 2)),
				LumNum:       lWD,
				Radius:       jsToFixed(rWD, 4),
				Teff:         jsRoundInt(twd),
				LogG:         jsToFixed(lgW, 2),
				Tau:          jsToFixed(tau, 2),
				SpectralType: fmt.Sprintf("%s%d", prefix, clampInt(jsRoundInt(50400/twd), 1, 9)),
				ColorHex:     StarColorHex(twd, ""),
			}
		}
		isBH := mass >= 20
		if isBH {
			return StarNode{
				Label:        label,
				Category:     "Stellar Black Hole",
				Mass:         jsToFixed(0.32*mass, 2),
				Lum:          NewStr("1.0e-5"),
				LumNum:       1e-5,
				Radius:       0.0002,
				Teff:         80000,
				LogG:         14.2,
				Tau:          jsToFixed(tau, 2),
				SpectralType: "BH",
				ColorHex:     "#c084fc",
			}
		}
		return StarNode{
			Label:        label,
			Category:     "Neutron Star",
			Mass:         1.45,
			Lum:          NewStr("1.0e-5"),
			LumNum:       1e-5,
			Radius:       0.0002,
			Teff:         95000,
			LogG:         14.2,
			Tau:          jsToFixed(tau, 2),
			SpectralType: "PSR / NS",
			ColorHex:     "#a5f3fc",
		}
	}

	lum := lz
	rad := rz
	phase := "Main Sequence"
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
		f2 := clamp((tau-1.05)/0.1, 0.0, 1.0)
		lum = lz * 2.35 * math.Pow(35.0, f2)
		tT := clamp(4700-1300*f2-250*feh, 3050, 4900)
		rad = math.Sqrt(lum) * math.Pow(5778.0/tT, 2)
	}

	ts := (5778.0 * math.Pow(lum, 0.25)) / math.Sqrt(rad)
	lgs := 4.438 + log10Safe(mass) - 2.0*log10Safe(rad)

	type bracket struct {
		letter string
		lo, hi float64
	}
	bks := []bracket{
		{"O", 30000, 55000},
		{"B", 10000, 30000},
		{"A", 7400, 10000},
		{"F", 6000, 7400},
		{"G", 5200, 6000},
		{"K", 3850, 5200},
		{"M", 2250, 3850},
	}
	ch := bks[6]
	for i := range bks {
		if ts >= bks[i].lo {
			ch = bks[i]
			break
		}
	}
	sb := int(math.Floor(clamp((ch.hi-ts)/(ch.hi-ch.lo), 0, 0.99) * 10))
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
	case feh < -1.15 && ts < 7000:
		lc = "VI"
	}

	lumField := NewStr(jsToExponential(lum, 2))
	if lum >= 0.01 {
		lumField = NewNum(jsToFixed(lum, 3))
	}

	return StarNode{
		Label:        label,
		Category:     phase,
		Mass:         jsToFixed(mass, 3),
		Lum:          lumField,
		LumNum:       lum,
		Radius:       jsToFixed(rad, 3),
		Teff:         jsRoundInt(ts),
		LogG:         jsToFixed(lgs, 2),
		Tau:          jsToFixed(tau, 2),
		SpectralType: fmt.Sprintf("%s%d%s", ch.letter, sb, lc),
		ColorHex:     StarColorHex(ts, ""),
	}
}

// GetStarRemnantType classifies a star's remnant type ("Neutron Star", "Black Hole", "White Dwarf", or nil).
func GetStarRemnantType(cat, spec string) *string {
	c := strings.ToLower(cat)
	s := strings.ToLower(spec)
	if strings.Contains(c, "neutron") || strings.Contains(s, "psr") || strings.Contains(s, "ns") {
		v := "Neutron Star"
		return &v
	}
	if strings.Contains(c, "black hole") || strings.Contains(s, "bh") {
		v := "Black Hole"
		return &v
	}
	if strings.Contains(c, "white dwarf") || strings.HasPrefix(s, "da") || strings.HasPrefix(s, "dc") || strings.HasPrefix(s, "wd") || strings.Contains(c, "wd") {
		v := "White Dwarf"
		return &v
	}
	return nil
}

var (
	starTitleRe = regexp.MustCompile(`^Star\s+([A-D])`)
	circTitleRe = regexp.MustCompile(`^Circumbinary\s+([A-D]+)`)
)

// ResolvedHostStar contains resolved primary light-source parameters for a planet or zone.
type ResolvedHostStar struct {
	StarTeff     int
	StarColorHex string
	StarRadius   float64
	StarLum      float64
	Star         *StarNode
}

// ResolveHostStarForBody resolves the effective host star for a planet/zone.
func ResolveHostStarForBody(planet *PlanetBody, zoneTitle string, zoneStarTeff *int, zoneStarLabel, zoneStarColorHex string, stars []StarNode) ResolvedHostStar {
	if planet != nil && planet.HostStarTeff != nil {
		var matched *StarNode
		for i := range stars {
			if (planet.HostStarLabel != "" && stars[i].Label == planet.HostStarLabel) || stars[i].Teff == *planet.HostStarTeff {
				matched = &stars[i]
				break
			}
		}
		hex := planet.HostStarColorHex
		rad, lum := 1.0, 1.0
		if matched != nil {
			hex, rad, lum = matched.ColorHex, matched.Radius, matched.LumNum
		}
		if hex == "" {
			hex = "#fff4e6"
		}
		return ResolvedHostStar{StarTeff: *planet.HostStarTeff, StarColorHex: hex, StarRadius: rad, StarLum: lum, Star: matched}
	}

	if zoneStarTeff != nil {
		var matched *StarNode
		for i := range stars {
			if (zoneStarLabel != "" && stars[i].Label == zoneStarLabel) || stars[i].Teff == *zoneStarTeff {
				matched = &stars[i]
				break
			}
		}
		hex := zoneStarColorHex
		rad, lum := 1.0, 1.0
		if matched != nil {
			hex, rad, lum = matched.ColorHex, matched.Radius, matched.LumNum
		}
		if hex == "" {
			hex = "#fff4e6"
		}
		return ResolvedHostStar{StarTeff: *zoneStarTeff, StarColorHex: hex, StarRadius: rad, StarLum: lum, Star: matched}
	}

	if zoneTitle != "" && len(stars) > 0 {
		if m := starTitleRe.FindStringSubmatch(zoneTitle); len(m) == 2 {
			for i := range stars {
				if stars[i].Label == m[1] {
					s := &stars[i]
					return ResolvedHostStar{StarTeff: s.Teff, StarColorHex: s.ColorHex, StarRadius: s.Radius, StarLum: s.LumNum, Star: s}
				}
			}
		}
		if m := circTitleRe.FindStringSubmatch(zoneTitle); len(m) == 2 {
			var matched []StarNode
			for _, s := range stars {
				if strings.Contains(m[1], s.Label) {
					matched = append(matched, s)
				}
			}
			if len(matched) > 0 {
				totLum := 0.0
				wSum := 0.0
				lead := matched[0]
				for _, s := range matched {
					totLum += s.LumNum
					wSum += s.LumNum * float64(s.Teff)
					if s.LumNum > lead.LumNum {
						lead = s
					}
				}
				leadCopy := lead
				return ResolvedHostStar{
					StarTeff:     jsRoundInt(wSum / math.Max(1e-6, totLum)),
					StarColorHex: lead.ColorHex,
					StarRadius:   lead.Radius,
					StarLum:      totLum,
					Star:         &leadCopy,
				}
			}
		}
	}

	if planet != nil && planet.ZoneIdx != nil && *planet.ZoneIdx >= 0 && *planet.ZoneIdx < len(stars) {
		s := &stars[*planet.ZoneIdx]
		return ResolvedHostStar{StarTeff: s.Teff, StarColorHex: s.ColorHex, StarRadius: s.Radius, StarLum: s.LumNum, Star: s}
	}

	if len(stars) > 0 {
		s := &stars[0]
		return ResolvedHostStar{StarTeff: s.Teff, StarColorHex: s.ColorHex, StarRadius: s.Radius, StarLum: s.LumNum, Star: s}
	}
	return ResolvedHostStar{StarTeff: 5778, StarColorHex: "#fff4e6", StarRadius: 1.0, StarLum: 1.0}
}

package sector

import (
	"fmt"
	"math"
	"sync"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

var (
	defaultStarGenMu sync.RWMutex
	defaultStarGenFn StarGenFunc = DefaultStarGen
	fastStarGenFn    StarGenFunc = DefaultStarGen
)

// RegisterDefaultStarGen installs an authoritative StarGen implementation
// (e.g. engines/stargen.Generate during Phase 3 integration).
func RegisterDefaultStarGen(fn StarGenFunc) {
	defaultStarGenMu.Lock()
	defer defaultStarGenMu.Unlock()
	if fn == nil {
		defaultStarGenFn = DefaultStarGen
		return
	}
	defaultStarGenFn = fn
}

// GetDefaultStarGen returns the currently registered StarGenFunc.
func GetDefaultStarGen() StarGenFunc {
	defaultStarGenMu.RLock()
	defer defaultStarGenMu.RUnlock()
	return defaultStarGenFn
}

// RegisterFastStarGen installs a stars-only StarGen implementation used by
// Stage 1 fast sector generation (skips planet/moon synthesis).
func RegisterFastStarGen(fn StarGenFunc) {
	defaultStarGenMu.Lock()
	defer defaultStarGenMu.Unlock()
	if fn == nil {
		fastStarGenFn = DefaultStarGen
		return
	}
	fastStarGenFn = fn
}

// GetFastStarGen returns the currently registered fast stars-only StarGenFunc.
func GetFastStarGen() StarGenFunc {
	defaultStarGenMu.RLock()
	defer defaultStarGenMu.RUnlock()
	return fastStarGenFn
}

func starColorHex(T float64, bd string) string {
	return TeffToHex(T, bd == "L" || bd == "T" || bd == "Y")
}

// GetStarStats mirrors getStarStats(mass, age, feh, label) in realisticStarGen.ts.
func GetStarStats(mass, age, feh float64, label string) StarNode {
	if label == "" {
		label = "A"
	}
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
			sub = int(Clamp(math.Floor(6.5+(3.5*(2850-T))/600.0), 6, 9))
		case "L":
			sub = int(Clamp(math.Floor((10*(2250-T))/900.0), 0, 9))
		case "T":
			sub = int(Clamp(math.Floor((10*(1350-T))/800.0), 0, 9))
		default:
			sub = int(Clamp(math.Floor((5*(550-T))/350.0), 0, 4))
		}
		return StarNode{
			Label:        label,
			Category:     fmt.Sprintf("Brown Dwarf (%.1f MJ)", mass*1047.56),
			Mass:         RoundFixed(mass, 4),
			Lum:          fmt.Sprintf("%.2e", lum),
			LumNum:       lum,
			Radius:       RoundFixed(rad, 3),
			Teff:         JSRound(T),
			LogG:         RoundFixed(lg, 2),
			Tau:          0,
			SpectralType: fmt.Sprintf("%s%d (BD)", sL, sub),
			ColorHex:     starColorHex(T, sL),
		}
	}

	var Lz, Rz float64
	if mass < 0.43 {
		Lz = 0.23 * math.Pow(mass, 2.3)
		Rz = math.Pow(mass, 0.85)
	} else if mass < 2.0 {
		Lz = 0.7 * math.Pow(mass, 4.0)
		Rz = 0.89 * math.Pow(mass, 0.82)
	} else {
		Lz = 1.15 * math.Pow(mass, 3.5)
		Rz = 0.92 * math.Pow(mass, 0.62)
	}
	rW := math.Exp(-math.Pow(math.Log10(mass)/0.45, 2))
	Lz *= math.Pow(10, -0.18*feh*rW)
	Rz *= math.Pow(10, 0.06*feh)

	tMS := Clamp(10.0*(mass/Lz)*math.Pow(mass, 1.35), 0.004, 5000.0)
	tau := age / tMS

	if tau > 1.15 {
		tc := math.Max(0.005, age-1.15*tMS)
		if mass < 8.0 {
			mWD := Clamp(0.48+0.09*mass, 0.5, 1.35)
			rWD := 0.012 * math.Pow(mWD/0.6, -0.333)
			lWD := 0.08 * (mWD / 0.6) * math.Pow(tc, -1.4)
			Twd := Clamp((5778.0*math.Pow(lWD, 0.25))/math.Sqrt(rWD), 3800, 65000)
			lgW := 4.438 + math.Log10(mWD) - 2.0*math.Log10(rWD)
			prefix := "DC"
			if Twd > 5500 {
				prefix = "DA"
			}
			return StarNode{
				Label:        label,
				Category:     fmt.Sprintf("White Dwarf (Init %.2f M☉)", mass),
				Mass:         RoundFixed(mWD, 3),
				Lum:          fmt.Sprintf("%.2e", lWD),
				LumNum:       lWD,
				Radius:       RoundFixed(rWD, 4),
				Teff:         JSRound(Twd),
				LogG:         RoundFixed(lgW, 2),
				Tau:          RoundFixed(tau, 2),
				SpectralType: fmt.Sprintf("%s%d", prefix, int(Clamp(JSRound(50400/Twd), 1, 9))),
				ColorHex:     starColorHex(Twd, ""),
			}
		}
		isBH := mass >= 20
		if isBH {
			return StarNode{
				Label:        label,
				Category:     "Stellar Black Hole",
				Mass:         RoundFixed(0.32*mass, 2),
				Lum:          "1.0e-5",
				LumNum:       1e-5,
				Radius:       0.0002,
				Teff:         80000,
				LogG:         14.2,
				Tau:          RoundFixed(tau, 2),
				SpectralType: "BH",
				ColorHex:     "#c084fc",
			}
		}
		return StarNode{
			Label:        label,
			Category:     "Neutron Star",
			Mass:         1.45,
			Lum:          "1.0e-5",
			LumNum:       1e-5,
			Radius:       0.0002,
			Teff:         95000,
			LogG:         14.2,
			Tau:          RoundFixed(tau, 2),
			SpectralType: "PSR / NS",
			ColorHex:     "#a5f3fc",
		}
	}

	lum := Lz
	rad := Rz
	phase := "Main Sequence"
	if tau <= 1.0 {
		lum = Lz * (1.0 + 0.42*tau + 0.32*tau*tau)
		rad = Rz * (1.0 + 0.25*tau + 0.14*math.Pow(tau, 3))
	} else if tau <= 1.05 {
		phase = "Subgiant Branch"
		f1 := (tau - 1.0) / 0.05
		lum = Lz * 1.74 * (1.0 + 0.35*f1)
		rad = Rz * 1.39 * (1.0 + 1.8*f1)
	} else {
		phase = "Red Giant Branch"
		f2 := Clamp((tau-1.05)/0.1, 0.0, 1.0)
		lum = Lz * 2.35 * math.Pow(35.0, f2)
		tT := Clamp(4700-1300*f2-250*feh, 3050, 4900)
		rad = math.Sqrt(lum) * math.Pow(5778.0/tT, 2)
	}

	Ts := (5778.0 * math.Pow(lum, 0.25)) / math.Sqrt(rad)
	lgs := 4.438 + math.Log10(mass) - 2.0*math.Log10(rad)
	type spBucket struct {
		letter string
		lo, hi float64
	}
	bks := []spBucket{
		{"O", 30000, 55000},
		{"B", 10000, 30000},
		{"A", 7400, 10000},
		{"F", 6000, 7400},
		{"G", 5200, 6000},
		{"K", 3850, 5200},
		{"M", 2250, 3850},
	}
	ch := bks[6]
	for _, b := range bks {
		if Ts >= b.lo {
			ch = b
			break
		}
	}
	sb := int(math.Floor(Clamp((ch.hi-Ts)/(ch.hi-ch.lo), 0, 0.99) * 10))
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
	var lumVal any
	if lum >= 0.01 {
		lumVal = RoundFixed(lum, 3)
	} else {
		lumVal = fmt.Sprintf("%.2e", lum)
	}
	return StarNode{
		Label:        label,
		Category:     phase,
		Mass:         RoundFixed(mass, 3),
		Lum:          lumVal,
		LumNum:       lum,
		Radius:       RoundFixed(rad, 3),
		Teff:         JSRound(Ts),
		LogG:         RoundFixed(lgs, 2),
		Tau:          RoundFixed(tau, 2),
		SpectralType: fmt.Sprintf("%s%d%s", ch.letter, sb, lc),
		ColorHex:     starColorHex(Ts, ""),
	}
}

// DefaultStarGen is a deterministic lightweight fallback used when engines/stargen
// is not yet wired into the process. It produces valid stars, SMBH primaries,
// and planetary nebulae without external dependencies.
func DefaultStarGen(params StarGenParams) *StarSystemResult {
	var seed int64
	if params.Seed != nil {
		seed = *params.Seed
	} else if params.ID != "" {
		seed = prng.SeedFromString(params.ID)
	} else {
		seed = prng.DefaultSeed
	}

	if params.SysMass > 999999 {
		primary := StarNode{
			Label:        "Sgr A*",
			Category:     "Supermassive Black Hole",
			Mass:         params.SysMass,
			Lum:          1250000,
			LumNum:       1250000,
			Radius:       0.0002,
			Teff:         120000,
			LogG:         16.0,
			Tau:          1.0,
			SpectralType: "SMBH (4.3M M☉)",
			ColorHex:     "#a855f7",
		}
		return &StarSystemResult{
			Roll:  1,
			Step1: params,
			Hierarchy: HierarchyResult{
				ArchName: "Galactic Nucleus (SMBH + S-Star Cluster)",
				Stars:    []StarNode{primary},
				Splits:   []BinarySplit{},
				Zones:    []ZoneInput{},
			},
			Zones:           []PlanetaryZone{},
			SeedUsed:        &seed,
			PlanetaryNebula: nil,
		}
	}

	primary := GetStarStats(math.Max(0.015, params.SysMass), params.Age, params.Feh, "A")
	stars := []StarNode{primary}
	var pnSeed any = seed
	if params.ID != "" {
		pnSeed = params.ID
	}
	pn := GeneratePlanetaryNebulaForSystem(stars, pnSeed, PlanetaryNebulaSpawnChance)

	return &StarSystemResult{
		Roll:  1,
		Step1: params,
		Hierarchy: HierarchyResult{
			ArchName: "Single Star",
			Stars:    stars,
			Splits:   []BinarySplit{},
			Zones: []ZoneInput{
				{
					Title:            "Primary Circumstellar Zone",
					Mass:             primary.Mass,
					Lum:              primary.LumNum,
					Age:              params.Age,
					Feh:              params.Feh,
					AIn:              RoundFixed(math.Max(0.015, 0.055*math.Sqrt(math.Max(1e-5, primary.LumNum))), 4),
					AOut:             RoundFixed(50.0*math.Pow(math.Max(0.08, primary.Mass), 0.55), 2),
					StarTeff:         primary.Teff,
					StarCategory:     primary.Category,
					StarSpectralType: primary.SpectralType,
					StarLabel:        primary.Label,
					StarColorHex:     primary.ColorHex,
				},
			},
		},
		Zones:           []PlanetaryZone{},
		SeedUsed:        &seed,
		PlanetaryNebula: pn,
	}
}

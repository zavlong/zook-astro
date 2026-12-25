package architect

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode/utf16"
)

type rgb255 [3]int

type solventSeaPalette struct {
	SolventKey string
	DeepRGB    rgb255
	ShallowRGB rgb255
}

type crustCompositionPalette struct {
	LowlandRGB  rgb255
	PlateauRGB  rgb255
	MountainRGB rgb255
	PeakRGB     rgb255
}

type floraPigmentPalette struct {
	LowRGB  rgb255
	HighRGB rgb255
}

func fmtJSFloat(v float64) string {
	if math.IsNaN(v) {
		return "NaN"
	}
	if math.IsInf(v, 1) {
		return "Infinity"
	}
	if math.IsInf(v, -1) {
		return "-Infinity"
	}
	if v == 0 {
		return "0"
	}
	abs := math.Abs(v)
	if abs >= 1e-6 && abs < 1e21 {
		return strconv.FormatFloat(v, 'f', -1, 64)
	}
	s := strconv.FormatFloat(v, 'e', -1, 64)
	s = strings.Replace(s, "e+0", "e+", 1)
	s = strings.Replace(s, "e-0", "e-", 1)
	return s
}

func fmtFixedTrim(v float64, decimals int) string {
	return fmtJSFloat(roundTo(v, decimals))
}

func fmtRgb3(r, g, b float64) string {
	return fmt.Sprintf("(%.3f %.3f %.3f)", r, g, b)
}

func fmtRgba4(c rgb255, alpha float64) string {
	return fmt.Sprintf("(%.3f, %.3f, %.3f, %.3f)", float64(c[0])/255.0, float64(c[1])/255.0, float64(c[2])/255.0, alpha)
}

func hexToRgb01(hex string) [3]float64 {
	clean := strings.TrimSpace(strings.TrimPrefix(hex, "#"))
	if clean == "" {
		clean = "888888"
	}
	num, err := strconv.ParseInt(clean, 16, 64)
	if err != nil {
		num = 0x888888
	}
	return [3]float64{
		float64((num>>16)&255) / 255.0,
		float64((num>>8)&255) / 255.0,
		float64(num&255) / 255.0,
	}
}

func lerpRGB255(a, b rgb255, t float64) rgb255 {
	u := math.Max(0, math.Min(1, t))
	return rgb255{
		int(math.Round(float64(a[0]) + float64(b[0]-a[0])*u)),
		int(math.Round(float64(a[1]) + float64(b[1]-a[1])*u)),
		int(math.Round(float64(a[2]) + float64(b[2]-a[2])*u)),
	}
}

// hashFloat mirrors JS FNV-1a 32-bit UTF-16 hashFloat in systemFormatExporters.ts.
func hashFloat(str string, salt uint32) float64 {
	h := uint32(2166136261) ^ salt
	units := utf16.Encode([]rune(str))
	for _, u := range units {
		h ^= uint32(u)
		h *= 16777619
	}
	return float64(h%1000000) / 1000000.0
}

// SeedFromID mirrors frontend `seedFromId` (FNV-1a 32-bit mod 2147483647).
func SeedFromID(id string) int64 {
	var h uint32 = 2166136261
	units := utf16.Encode([]rune(id))
	for _, u := range units {
		h ^= uint32(u)
		h *= 16777619
	}
	pos := int64(h % 2147483647)
	if pos == 0 {
		return 4289
	}
	return pos
}

// lehmerPRNG mirrors frontend `PRNG` (Park-Miller LCG).
type lehmerPRNG struct {
	s int64
}

func newLehmerPRNG(seed int64) *lehmerPRNG {
	s := seed % 2147483647
	if s <= 0 {
		s += 2147483646
	}
	return &lehmerPRNG{s: s}
}

func (p *lehmerPRNG) Next() float64 {
	p.s = (p.s * 16807) % 2147483647
	return float64(p.s-1) / 2147483646.0
}

func getSolventSeaPalette(solventRaw string) solventSeaPalette {
	s := strings.TrimSpace(solventRaw)
	if s == "" {
		s = "H2O"
	}
	sl := strings.ToLower(s)
	switch {
	case s == "CH4-C2H6" || strings.Contains(sl, "methane") || strings.Contains(sl, "ethane") || strings.Contains(sl, "hydrocarbon"):
		return solventSeaPalette{SolventKey: "CH4-C2H6", DeepRGB: rgb255{74, 38, 11}, ShallowRGB: rgb255{182, 108, 24}}
	case s == "NH3-H2O" || strings.Contains(sl, "ammonia") || strings.Contains(sl, "nh3"):
		return solventSeaPalette{SolventKey: "NH3-H2O", DeepRGB: rgb255{48, 38, 138}, ShallowRGB: rgb255{118, 108, 228}}
	case s == "H2SO4" || strings.Contains(sl, "sulfuric") || strings.Contains(sl, "h2so4"):
		return solventSeaPalette{SolventKey: "H2SO4", DeepRGB: rgb255{112, 98, 18}, ShallowRGB: rgb255{198, 178, 36}}
	case s == "SO2" || strings.Contains(sl, "sulfur dioxide") || strings.Contains(sl, "so2"):
		return solventSeaPalette{SolventKey: "SO2", DeepRGB: rgb255{148, 102, 8}, ShallowRGB: rgb255{238, 194, 28}}
	case s == "CO2" || (strings.Contains(sl, "co2") && !strings.Contains(sl, "h2o")):
		return solventSeaPalette{SolventKey: "CO2", DeepRGB: rgb255{14, 78, 92}, ShallowRGB: rgb255{42, 152, 178}}
	case s == "H2O + CO2" || (strings.Contains(sl, "h2o") && strings.Contains(sl, "co2")):
		return solventSeaPalette{SolventKey: "H2O + CO2", DeepRGB: rgb255{12, 65, 95}, ShallowRGB: rgb255{24, 142, 172}}
	case strings.Contains(sl, "magma") || strings.Contains(sl, "silicate") || strings.Contains(sl, "lava") || strings.Contains(sl, "molten"):
		return solventSeaPalette{SolventKey: "Silicate Magma", DeepRGB: rgb255{248, 138, 14}, ShallowRGB: rgb255{255, 214, 46}}
	case strings.Contains(sl, "supercritical"):
		return solventSeaPalette{SolventKey: "Supercritical H2O", DeepRGB: rgb255{38, 102, 188}, ShallowRGB: rgb255{215, 226, 238}}
	case strings.Contains(sl, "perchlorate"):
		return solventSeaPalette{SolventKey: "H2O", DeepRGB: rgb255{10, 56, 114}, ShallowRGB: rgb255{28, 138, 198}}
	case strings.Contains(sl, "brine") || strings.Contains(sl, "nacl") || strings.Contains(sl, "mgso4"):
		return solventSeaPalette{SolventKey: "H2O", DeepRGB: rgb255{10, 52, 112}, ShallowRGB: rgb255{26, 134, 198}}
	default:
		return solventSeaPalette{SolventKey: "H2O", DeepRGB: rgb255{10, 48, 108}, ShallowRGB: rgb255{24, 128, 198}}
	}
}

type crustPaletteParams struct {
	RockFrac       float64
	IceFrac        float64
	DensityGcm3    float64
	TidalW         float64
	PressureBar    *float64
	Gases          OrderedGasMap
	SolventKey     string
	CoverageFrac   float64
	Tbase          float64
	BodyClassLower string
	IsIcyWorld     bool
	IsMoltenWorld  bool
	HasBiosphere   bool
}

func deriveCrustCompositionPalette(p crustPaletteParams) crustCompositionPalette {
	pBar := 0.0
	if p.PressureBar != nil {
		pBar = *p.PressureBar
	}

	// 1. Sulfur Volcanic (Io-like)
	isSulfurVolcanic := !p.IsMoltenWorld &&
		(strings.Contains(p.BodyClassLower, "io") ||
			strings.Contains(p.BodyClassLower, "sulfur") ||
			(p.TidalW >= 0.22 && p.IceFrac < 0.14 && p.Tbase < 680) ||
			(p.Gases.Val("SO2") > 0.025 && pBar < 2.5 && !p.IsIcyWorld))
	if isSulfurVolcanic {
		return crustCompositionPalette{
			LowlandRGB:  rgb255{214, 165, 38},
			PlateauRGB:  rgb255{166, 78, 24},
			MountainRGB: rgb255{78, 60, 42},
			PeakRGB:     rgb255{242, 222, 96},
		}
	}

	// 2. Iron-Rich / Mercury-like
	isAmmoniaWorld := p.SolventKey == "NH3-H2O" ||
		strings.Contains(p.BodyClassLower, "ammonia") ||
		(p.Gases.Val("NH3") >= 0.005 && p.Tbase < 265)
	isIronRich := !isAmmoniaWorld &&
		(strings.Contains(p.BodyClassLower, "iron") ||
			strings.Contains(p.BodyClassLower, "core") ||
			strings.Contains(p.BodyClassLower, "mercury") ||
			(p.IceFrac < 0.05 && (p.DensityGcm3 >= 6.0 || (p.DensityGcm3 >= 5.25 && pBar < 0.05))))
	if isIronRich {
		mf := math.Max(0, math.Min(1, (p.DensityGcm3-5.1)/2.4))
		return crustCompositionPalette{
			LowlandRGB:  lerpRGB255(rgb255{88, 92, 102}, rgb255{72, 78, 90}, mf),
			PlateauRGB:  lerpRGB255(rgb255{66, 70, 79}, rgb255{54, 59, 69}, mf),
			MountainRGB: lerpRGB255(rgb255{50, 54, 62}, rgb255{40, 44, 52}, mf),
			PeakRGB:     lerpRGB255(rgb255{124, 132, 145}, rgb255{142, 152, 168}, mf),
		}
	}

	// 3. Tholin-Stained Cryo-Organic / Ammonia / Hydrocarbon
	hasNonTholinSea := p.CoverageFrac > 0 && p.SolventKey != "CH4-C2H6" && p.SolventKey != "NH3-H2O"
	isTholinCryo := isAmmoniaWorld ||
		(!hasNonTholinSea &&
			(p.SolventKey == "CH4-C2H6" ||
				strings.Contains(p.BodyClassLower, "titan") ||
				strings.Contains(p.BodyClassLower, "methane") ||
				((p.IsIcyWorld || p.Tbase < 150) &&
					(p.Gases.Val("CH4") >= 0.01 || (p.Tbase < 115 && p.IceFrac >= 0.15)))))
	if isTholinCryo {
		return crustCompositionPalette{
			LowlandRGB:  rgb255{166, 98, 54},
			PlateauRGB:  rgb255{184, 118, 66},
			MountainRGB: rgb255{102, 56, 34},
			PeakRGB:     rgb255{214, 139, 82},
		}
	}

	// 4. Icy Worlds
	if p.IsIcyWorld || p.IceFrac >= 0.15 {
		icePurity := math.Max(0, math.Min(1, (p.IceFrac-0.12)/0.52))
		rockDark := math.Max(0, math.Min(1, (3.4-p.DensityGcm3)/1.5))
		return crustCompositionPalette{
			LowlandRGB:  lerpRGB255(rgb255{132, 114, 96}, rgb255{98, 88, 78}, rockDark),
			PlateauRGB:  lerpRGB255(rgb255{112, 95, 78}, rgb255{82, 73, 65}, rockDark),
			MountainRGB: lerpRGB255(rgb255{88, 76, 66}, rgb255{66, 59, 53}, rockDark),
			PeakRGB:     lerpRGB255(rgb255{216, 232, 246}, rgb255{245, 250, 255}, icePurity),
		}
	}

	// 5. Ferric Mars-like
	isFerric := strings.Contains(p.BodyClassLower, "mars") ||
		strings.Contains(p.BodyClassLower, "ferric") ||
		(!p.HasBiosphere && !p.IsMoltenWorld && p.IceFrac < 0.12 &&
			p.Gases.Val("CO2") >= 0.25 && pBar >= 0.001 && pBar < 1.8 && p.CoverageFrac < 0.3)
	if isFerric {
		return crustCompositionPalette{
			LowlandRGB:  rgb255{178, 92, 55},
			PlateauRGB:  rgb255{126, 58, 36},
			MountainRGB: rgb255{92, 46, 34},
			PeakRGB:     rgb255{226, 198, 184},
		}
	}

	// 6. Venusian Basalt
	isVenusian := !p.IsMoltenWorld &&
		(strings.Contains(p.BodyClassLower, "venus") || (p.Gases.Val("CO2") >= 0.5 && pBar >= 3.0 && p.Tbase >= 400))
	if isVenusian {
		return crustCompositionPalette{
			LowlandRGB:  rgb255{132, 96, 52},
			PlateauRGB:  rgb255{104, 74, 40},
			MountainRGB: rgb255{74, 52, 30},
			PeakRGB:     rgb255{188, 158, 92},
		}
	}

	// 7. Carbonaceous
	isCarb := strings.Contains(p.BodyClassLower, "carbon") ||
		strings.Contains(p.BodyClassLower, "carbide") ||
		strings.Contains(p.BodyClassLower, "chondrit") ||
		(p.IceFrac < 0.08 && p.DensityGcm3 < 3.62)
	if isCarb {
		return crustCompositionPalette{
			LowlandRGB:  rgb255{84, 76, 70},
			PlateauRGB:  rgb255{66, 60, 55},
			MountainRGB: rgb255{50, 45, 42},
			PeakRGB:     rgb255{138, 128, 120},
		}
	}

	// 8. Airless Lunar Anorthosite-Basalt
	if pBar < 0.005 && !p.IsMoltenWorld {
		feTint := math.Max(0, math.Min(1, (p.DensityGcm3-3.3)/1.8))
		return crustCompositionPalette{
			LowlandRGB:  lerpRGB255(rgb255{134, 132, 128}, rgb255{102, 100, 98}, feTint),
			PlateauRGB:  lerpRGB255(rgb255{112, 110, 106}, rgb255{84, 82, 80}, feTint),
			MountainRGB: lerpRGB255(rgb255{92, 90, 88}, rgb255{68, 67, 66}, feTint),
			PeakRGB:     lerpRGB255(rgb255{182, 180, 176}, rgb255{154, 152, 148}, feTint),
		}
	}

	// 9. Standard Terrestrial Silicate
	mafic := math.Max(0, math.Min(1, (p.DensityGcm3-4.0)/1.4))
	return crustCompositionPalette{
		LowlandRGB:  lerpRGB255(rgb255{152, 124, 90}, rgb255{126, 104, 82}, mafic),
		PlateauRGB:  lerpRGB255(rgb255{142, 92, 54}, rgb255{114, 78, 52}, mafic),
		MountainRGB: lerpRGB255(rgb255{104, 92, 88}, rgb255{82, 76, 74}, mafic),
		PeakRGB:     rgb255{237, 242, 247},
	}
}

func getFloraPigmentPalette(hasBiosphere bool, solventKey string, starTeff float64, crust crustCompositionPalette) floraPigmentPalette {
	if !hasBiosphere {
		return floraPigmentPalette{LowRGB: crust.LowlandRGB, HighRGB: crust.PlateauRGB}
	}
	isWater := solventKey == "H2O" || solventKey == "H2O + CO2"
	if !isWater {
		return floraPigmentPalette{LowRGB: rgb255{109, 50, 143}, HighRGB: rgb255{56, 104, 122}}
	}
	switch {
	case starTeff < 3900:
		return floraPigmentPalette{LowRGB: rgb255{90, 38, 102}, HighRGB: rgb255{42, 18, 54}}
	case starTeff < 5100:
		return floraPigmentPalette{LowRGB: rgb255{184, 123, 40}, HighRGB: rgb255{148, 88, 30}}
	case starTeff <= 6800:
		return floraPigmentPalette{LowRGB: rgb255{61, 122, 66}, HighRGB: rgb255{37, 92, 45}}
	default:
		return floraPigmentPalette{LowRGB: rgb255{42, 140, 145}, HighRGB: rgb255{30, 107, 115}}
	}
}

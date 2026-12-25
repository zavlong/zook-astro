package sector

import (
	"fmt"
	"math"
	"math/big"
	"strconv"
	"strings"
)

// Clamp constrains v to [minVal, maxVal].
func Clamp(v, minVal, maxVal float64) float64 {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

// JSRound mirrors JavaScript Math.round(x) = Math.floor(x + 0.5) (half toward +Inf).
func JSRound(x float64) float64 {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return x
	}
	r := math.Floor(x + 0.5)
	if r == 0 {
		return 0
	}
	return r
}

// RoundFixed mirrors JavaScript `+x.toFixed(digits)` (exact IEEE-754 decimal, round half away from zero).
func RoundFixed(x float64, digits int) float64 {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return x
	}
	if digits <= 0 {
		v := math.Round(x)
		if v == 0 {
			return 0
		}
		return v
	}
	// Check exact binary half-tie (only possible when x*10^digits is an exact integer + 0.5, e.g. 0.25 at d=1).
	// For exact ties, V8 toFixed rounds half away from zero whereas strconv.FormatFloat rounds half to even.
	pow := math.Pow10(digits)
	if digits <= 6 && math.Abs(x) < 1e9 {
		scaled := x * pow
		if math.Abs(scaled-math.Trunc(scaled)) == 0.5 {
			if r := new(big.Rat).SetFloat64(x); r != nil {
				r.Mul(r, big.NewRat(int64(pow), 1))
				if r.Denom().IsInt64() && r.Denom().Int64() == 2 {
					v := math.Round(scaled) / pow
					if v == 0 {
						return 0
					}
					return v
				}
			}
		}
	}
	s := strconv.FormatFloat(x, 'f', digits, 64)
	parsed, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return x
	}
	if parsed == 0 {
		return 0
	}
	return parsed
}

// HexToRGB parses a 3- or 6-digit hex color string into [r, g, b] bytes (0..255).
func HexToRGB(hex string) (int, int, int) {
	clean := strings.TrimSpace(strings.TrimPrefix(hex, "#"))
	if len(clean) == 3 {
		r, err1 := strconv.ParseInt(string([]byte{clean[0], clean[0]}), 16, 64)
		g, err2 := strconv.ParseInt(string([]byte{clean[1], clean[1]}), 16, 64)
		b, err3 := strconv.ParseInt(string([]byte{clean[2], clean[2]}), 16, 64)
		if err1 != nil || err2 != nil || err3 != nil {
			return 128, 128, 128
		}
		return int(r), int(g), int(b)
	}
	num, err := strconv.ParseInt(clean, 16, 64)
	if err != nil {
		return 128, 128, 128
	}
	return int((num >> 16) & 255), int((num >> 8) & 255), int(num & 255)
}

// RGBToHex converts RGB floats (0..255) into lowercase "#rrggbb" matching colorUtils.ts.
func RGBToHex(r, g, b float64) string {
	cr := int(Clamp(JSRound(r), 0, 255))
	cg := int(Clamp(JSRound(g), 0, 255))
	cb := int(Clamp(JSRound(b), 0, 255))
	return fmt.Sprintf("#%02x%02x%02x", cr, cg, cb)
}

// DesaturateToWhite blends a hex color towards pure white by factor [0..1].
func DesaturateToWhite(hex string, factor float64) string {
	clamped := Clamp(factor, 0, 1)
	if clamped <= 0 {
		return hex
	}
	r, g, b := HexToRGB(hex)
	return RGBToHex(
		float64(r)+float64(255-r)*clamped,
		float64(g)+float64(255-g)*clamped,
		float64(b)+float64(255-b)*clamped,
	)
}

// TeffToRGB mirrors teffToRgb in core/astrophysics/colors.ts (6500 K = white).
func TeffToRGB(teff float64, isBrownDwarf bool) (int, int, int) {
	T := teff
	if math.IsNaN(T) || math.IsInf(T, 0) {
		T = 5778
	}
	if T < 150 {
		T = 150
	}
	clampByte := func(v float64) int {
		return int(Clamp(JSRound(v), 0, 255))
	}

	if T < 2250 || (isBrownDwarf && T < 2450) {
		if T >= 1350 {
			w := Clamp((T-1350)/(2250-1350), 0, 1)
			return clampByte(188 + 34*w), clampByte(36 - 4*w), clampByte(112 - 96*w)
		}
		if T >= 550 {
			w := Clamp((T-550)/(1350-550), 0, 1)
			return clampByte(132 + 56*w), clampByte(58 - 22*w), clampByte(232 - 120*w)
		}
		w := Clamp((T-180)/(550-180), 0, 1)
		return clampByte(82 + 50*w), clampByte(72 - 14*w), clampByte(238 - 6*w)
	}

	if math.Abs(T-6500) < 1e-3 {
		return 255, 255, 255
	}

	if T > 6500 {
		ratio := T / 6500.0
		r := clampByte(255 * math.Pow(ratio, -0.44))
		g := clampByte(255 * math.Pow(ratio, -0.25))
		if r < 115 {
			r = 115
		}
		if g < 158 {
			g = 158
		}
		return r, g, 255
	}

	u := Clamp((T-2250)/(6500-2250), 0, 1)
	r := 255
	if T < 3000 {
		r = clampByte(222 + 33*((T-2250)/750.0))
	}
	g := clampByte(32 + 223*math.Pow(u, 0.72))
	b := clampByte(16 + 239*math.Pow(u, 1.92))
	return r, g, b
}

// TeffToHex returns "#rrggbb" from surface effective temperature Teff.
func TeffToHex(teff float64, isBrownDwarf bool) string {
	r, g, b := TeffToRGB(teff, isBrownDwarf)
	return fmt.Sprintf("#%02x%02x%02x", r, g, b)
}

// StarColorData mirrors StarColorData in types/astrophysics.ts.
type StarColorData struct {
	R    int              `json:"r"`
	G    int              `json:"g"`
	B    int              `json:"b"`
	Glow string           `json:"glow"`
	Hex  string           `json:"hex"`
	Cat  SpectralCategory `json:"cat"`
}

// GetStarColorRGB mirrors getStarColorRGB in core/astrophysics/colors.ts.
func GetStarColorRGB(teff float64, phase string) StarColorData {
	if strings.Contains(phase, "Black Hole") {
		return StarColorData{R: 10, G: 10, B: 20, Glow: "rgba(168, 85, 247, 0.4)", Hex: "#000000", Cat: SpectralRemnant}
	}
	isRemnant := strings.Contains(phase, "Neutron Star") || strings.Contains(phase, "White Dwarf") || strings.Contains(phase, "Remnant")
	isBD := strings.Contains(phase, "Brown Dwarf")
	r, g, b := TeffToRGB(teff, isBD)
	hex := fmt.Sprintf("#%02x%02x%02x", r, g, b)

	cat := SpectralG
	switch {
	case isRemnant:
		cat = SpectralRemnant
	case teff >= 10000:
		cat = SpectralOB
	case teff >= 6000:
		cat = SpectralAF
	case teff >= 5200:
		cat = SpectralG
	default:
		cat = SpectralKM
	}

	glowAlpha := 0.45
	if isRemnant {
		glowAlpha = 0.78
	} else if teff >= 10000 {
		glowAlpha = 0.72
	} else if teff < 3900 {
		glowAlpha = 0.68
	}
	return StarColorData{
		R:    r,
		G:    g,
		B:    b,
		Glow: fmt.Sprintf("rgba(%d, %d, %d, %g)", r, g, b, glowAlpha),
		Hex:  hex,
		Cat:  cat,
	}
}

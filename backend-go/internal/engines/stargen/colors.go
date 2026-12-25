package stargen

import (
	"fmt"
	"math"
	"strings"
)

func clampByte(n float64) int {
	v := jsRoundInt(n)
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return v
}

func rgbTupleToHex(r, g, b int) string {
	return fmt.Sprintf("#%02x%02x%02x", clampInt(r, 0, 255), clampInt(g, 0, 255), clampInt(b, 0, 255))
}

// TeffToRGB computes continuous blackbody & sub-stellar chromaticity from effective
// surface temperature (K), calibrated so 6500 K = pure white (#ffffff).
func TeffToRGB(teff float64, isBrownDwarf bool) (int, int, int) {
	t := 5778.0
	if !math.IsNaN(teff) && !math.IsInf(teff, 0) {
		t = teff
	}
	if t < 150 {
		t = 150
	}

	// Sub-stellar Brown Dwarf regime (L / T / Y sequence below 2250 K, or explicit BD flag < 2450 K)
	if t < 2250 || (isBrownDwarf && t < 2450) {
		if t >= 1350 {
			w := clamp((t-1350)/(2250-1350), 0, 1)
			return clampByte(188 + 34*w), clampByte(36 - 4*w), clampByte(112 - 96*w)
		}
		if t >= 550 {
			w := clamp((t-550)/(1350-550), 0, 1)
			return clampByte(132 + 56*w), clampByte(58 - 22*w), clampByte(232 - 120*w)
		}
		w := clamp((t-180)/(550-180), 0, 1)
		return clampByte(82 + 50*w), clampByte(72 - 14*w), clampByte(238 - 6*w)
	}

	// Exact 6500 K White Point
	if math.Abs(t-6500) < 1e-3 {
		return 255, 255, 255
	}

	// Hotter than 6500 K
	if t > 6500 {
		ratio := t / 6500.0
		r := clampByte(255.0 * math.Pow(ratio, -0.44))
		g := clampByte(255.0 * math.Pow(ratio, -0.25))
		if r < 115 {
			r = 115
		}
		if g < 158 {
			g = 158
		}
		return r, g, 255
	}

	// Cooler than 6500 K (2250 K -> 6500 K)
	u := clamp((t-2250)/(6500-2250), 0, 1)
	r := 255
	if t < 3000 {
		r = clampByte(222 + 33*((t-2250)/750.0))
	}
	g := clampByte(32 + 223*math.Pow(u, 0.72))
	b := clampByte(16 + 239*math.Pow(u, 1.92))
	return r, g, b
}

// TeffToHex returns hex color string (#rrggbb) directly from surface temperature Teff.
func TeffToHex(teff float64, isBrownDwarf bool) string {
	r, g, b := TeffToRGB(teff, isBrownDwarf)
	return rgbTupleToHex(r, g, b)
}

// StarColorHex mirrors realisticStarGen.starColorHex(T, bd).
func StarColorHex(teff float64, bd string) string {
	return TeffToHex(teff, bd == "L" || bd == "T" || bd == "Y")
}

// GetStarColorRGB maps effective surface temperature (K) and evolutionary phase
// to continuous astronomical blackbody color coordinates and visual halos.
func GetStarColorRGB(teff float64, phase string) StarColorData {
	if strings.Contains(phase, "Black Hole") {
		return StarColorData{
			R:    10,
			G:    10,
			B:    20,
			Glow: "rgba(168, 85, 247, 0.4)",
			Hex:  "#000000",
			Cat:  "remnant",
		}
	}

	isRemnant := strings.Contains(phase, "Neutron Star") ||
		strings.Contains(phase, "White Dwarf") ||
		strings.Contains(phase, "Remnant")
	isBD := strings.Contains(phase, "Brown Dwarf")
	r, g, b := TeffToRGB(teff, isBD)
	hex := rgbTupleToHex(r, g, b)

	cat := "g"
	switch {
	case isRemnant:
		cat = "remnant"
	case teff >= 10000:
		cat = "ob"
	case teff >= 6000:
		cat = "af"
	case teff >= 5200:
		cat = "g"
	default:
		cat = "km"
	}

	glowAlpha := 0.45
	switch {
	case isRemnant:
		glowAlpha = 0.78
	case teff >= 10000:
		glowAlpha = 0.72
	case teff < 3900:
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

package surface_model

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// PRNG matches the 32-bit LCG in surfaceGenMath.ts.
type PRNG func() float64

func createPrng(seed uint32) PRNG {
	s := seed
	return func() float64 {
		s = s*1664525 + 1013904223
		return float64(s) / 4294967296.0
	}
}

// jsToUint32 matches ECMAScript ToUint32 for finite float64 integer values
// (including values > 2^53 produced by float64 multiplication before bitwise ops).
func jsToUint32(v float64) uint32 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v == 0 {
		return 0
	}
	v = math.Trunc(v)
	m := math.Mod(v, 4294967296.0)
	if m < 0 {
		m += 4294967296.0
	}
	return uint32(m)
}

func jsToInt32(v float64) int32 {
	return int32(jsToUint32(v))
}

// hash2D matches surfaceGenMath.ts hash2D bit-for-bit, including JS float64
// multiplication semantics prior to the final bitwise XOR/shift.
func hash2D(x, y, seed int32) float64 {
	// Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)
	sum := float64(x*int32(374761393)) + float64(y*int32(668265263)) + float64(seed*int32(1274126177))
	hInt := jsToInt32(sum)
	hShift := jsToUint32(sum) >> 13
	hXor := hInt ^ int32(hShift)
	prod := float64(hXor) * 1274126177.0
	pInt := jsToInt32(prod)
	pShift := jsToUint32(prod) >> 16
	res := uint32(pInt ^ int32(pShift))
	return float64(res) / 4294967295.0
}

func noise2D(x, y float64, seed int32) float64 {
	ix := int32(math.Floor(x))
	iy := int32(math.Floor(y))
	ux := x - float64(ix)
	uy := y - float64(iy)
	fx := ux * ux * ux * (ux*(ux*6-15) + 10)
	fy := uy * uy * uy * (uy*(uy*6-15) + 10)

	n00 := hash2D(ix, iy, seed)
	n10 := hash2D(ix+1, iy, seed)
	n01 := hash2D(ix, iy+1, seed)
	n11 := hash2D(ix+1, iy+1, seed)

	nx0 := n00 + (n10-n00)*fx
	nx1 := n01 + (n11-n01)*fx
	return nx0 + (nx1-nx0)*fy
}

func fbm2D(x, y float64, seed uint32, octaves int) float64 {
	val := 0.0
	amp := 0.5
	freq := 1.0
	norm := 0.0
	for i := 0; i < octaves; i++ {
		s := jsToInt32(float64(seed) + float64(i*83))
		val += amp * noise2D(x*freq, y*freq, s)
		norm += amp
		amp *= 0.5
		freq *= 2.05
	}
	return val / norm
}

func sphericalFbm(latDeg, lonDeg float64, seed uint32, octaves int) float64 {
	phi := ((90.0 - latDeg) * math.Pi) / 180.0
	theta := (lonDeg * math.Pi) / 180.0
	nx := math.Sin(phi) * math.Cos(theta)
	ny := math.Cos(phi)
	nz := math.Sin(phi) * math.Sin(theta)

	s1 := fbm2D(nx*2.5+10.0, ny*2.5+10.0, seed, octaves)
	s2 := fbm2D(ny*2.5+20.0, nz*2.5+20.0, seed+107, octaves)
	s3 := fbm2D(nz*2.5+30.0, nx*2.5+30.0, seed+223, octaves)
	return (s1 + s2 + s3) / 3.0
}

func clampF(v, minVal, maxVal float64) float64 {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

func jsRound(v float64) int {
	return int(math.Floor(v + 0.5))
}

func toFixed(v float64, decimals int) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	pow := math.Pow(10, float64(decimals))
	var rounded float64
	if v >= 0 {
		rounded = math.Floor(v*pow+0.5) / pow
	} else {
		rounded = -math.Floor(-v*pow+0.5) / pow
	}
	s := strconv.FormatFloat(rounded, 'f', decimals, 64)
	out, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return rounded
	}
	if out == 0 {
		return 0
	}
	return out
}

func jsFloatStr(v float64) string {
	return strconv.FormatFloat(v, 'f', -1, 64)
}

func rgbToHex(rgb [3]int) string {
	r := clampInt(rgb[0], 0, 255)
	g := clampInt(rgb[1], 0, 255)
	b := clampInt(rgb[2], 0, 255)
	return fmt.Sprintf("#%02x%02x%02x", r, g, b)
}

func clampInt(v, minVal, maxVal int) int {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

func hexToRgbTuple(hex string) [3]int {
	clean := strings.TrimPrefix(hex, "#")
	num, err := strconv.ParseUint(clean, 16, 32)
	if err != nil {
		return [3]int{0, 0, 0}
	}
	return [3]int{int((num >> 16) & 255), int((num >> 8) & 255), int(num & 255)}
}

func lerpRgbTuple(a, b [3]int, t float64) [3]int {
	u := clampF(t, 0, 1)
	return [3]int{
		jsRound(float64(a[0]) + float64(b[0]-a[0])*u),
		jsRound(float64(a[1]) + float64(b[1]-a[1])*u),
		jsRound(float64(a[2]) + float64(b[2]-a[2])*u),
	}
}

func lerpHex(hexA, hexB string, t float64) string {
	return rgbToHex(lerpRgbTuple(hexToRgbTuple(hexA), hexToRgbTuple(hexB), t))
}

func perturbRgbSlightly(rgb [3]int, hueShiftDeg, satScale, litScale, warmthOffset float64) [3]int {
	r0 := float64(rgb[0]) / 255.0
	g0 := float64(rgb[1]) / 255.0
	b0 := float64(rgb[2]) / 255.0
	maxC := math.Max(r0, math.Max(g0, b0))
	minC := math.Min(r0, math.Min(g0, b0))
	l0 := (maxC + minC) * 0.5
	h := 0.0
	s := 0.0
	d := maxC - minC
	if d > 1e-5 {
		if l0 > 0.5 {
			s = d / (2.0 - maxC - minC)
		} else {
			s = d / (maxC + minC)
		}
		if maxC == r0 {
			add := 0.0
			if g0 < b0 {
				add = 6.0
			}
			h = ((g0-b0)/d + add) / 6.0
		} else if maxC == g0 {
			h = ((b0-r0)/d + 2.0) / 6.0
		} else {
			h = ((r0-g0)/d + 4.0) / 6.0
		}
	}

	h1 := math.Mod(math.Mod(h+hueShiftDeg/360.0, 1.0)+1.0, 1.0)
	s1 := clampF(s*satScale, 0, 1)
	l1 := clampF(l0*litScale, 0.02, 0.98)

	r1, g1, b1 := l1, l1, l1
	if s1 > 1e-5 {
		hue2rgb := func(p, q, tVal float64) float64 {
			t := tVal
			if t < 0 {
				t += 1
			}
			if t > 1 {
				t -= 1
			}
			if t < 1.0/6.0 {
				return p + (q-p)*6.0*t
			}
			if t < 0.5 {
				return q
			}
			if t < 2.0/3.0 {
				return p + (q-p)*(2.0/3.0-t)*6.0
			}
			return p
		}
		var q float64
		if l1 < 0.5 {
			q = l1 * (1.0 + s1)
		} else {
			q = l1 + s1 - l1*s1
		}
		p := 2.0*l1 - q
		r1 = hue2rgb(p, q, h1+1.0/3.0)
		g1 = hue2rgb(p, q, h1)
		b1 = hue2rgb(p, q, h1-1.0/3.0)
	}

	return [3]int{
		clampInt(jsRound(r1*255.0+warmthOffset), 0, 255),
		clampInt(jsRound(g1*255.0+warmthOffset*0.22), 0, 255),
		clampInt(jsRound(b1*255.0-warmthOffset*0.82), 0, 255),
	}
}

func perturbHexSlightly(hex string, hueShiftDeg, satScale, litScale, warmthOffset float64) string {
	return rgbToHex(perturbRgbSlightly(hexToRgbTuple(hex), hueShiftDeg, satScale, litScale, warmthOffset))
}

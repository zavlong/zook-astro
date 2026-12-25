package xenobiology

import (
	"math"
	"strconv"
)

// SeedRNG matches the 32-bit unsigned LCG used in floraGen.ts and fungiGen.ts:
//
//	s = (s * 1664525 + 1013904223) >>> 0;
//	return s / 4294967296;
type SeedRNG func() float64

// CreateSeedRNG creates a deterministic LCG PRNG from a 32-bit unsigned seed.
func CreateSeedRNG(seed uint32) SeedRNG {
	s := seed
	return func() float64 {
		s = s*1664525 + 1013904223
		return float64(s) / 4294967296.0
	}
}

func pickRandom[T any](arr []T, rng SeedRNG) T {
	return arr[int(math.Floor(rng()*float64(len(arr))))]
}

func clampFloat(v, minVal, maxVal float64) float64 {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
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

// jsRound matches JavaScript Math.round (rounds half toward +infinity).
func jsRound(v float64) int {
	return int(math.Floor(v + 0.5))
}

// toFixed matches JavaScript +(v).toFixed(decimals) for non-negative values.
func toFixed(v float64, decimals int) float64 {
	pow := math.Pow(10, float64(decimals))
	rounded := math.Floor(v*pow+0.5+1e-12) / pow
	// Parse through formatted string to avoid binary representation artifacts on edge cases
	s := strconv.FormatFloat(rounded, 'f', decimals, 64)
	out, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return rounded
	}
	return out
}

func jsFloatStr(v float64) string {
	return strconv.FormatFloat(v, 'f', -1, 64)
}

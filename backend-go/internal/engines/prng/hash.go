package prng

import (
	"math"
	"unicode/utf16"
)

const (
	fnvOffsetBasis uint32 = 2166136261
	fnvPrime       uint32 = 16777619
)

// FNV1a32 computes the exact 32-bit FNV-1a hash matching JS charCodeAt + Math.imul.
func FNV1a32(s string) uint32 {
	h := fnvOffsetBasis
	// Fast path for ASCII strings (avoids rune/UTF-16 slice allocation).
	ascii := true
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			ascii = false
			break
		}
	}
	if ascii {
		for i := 0; i < len(s); i++ {
			h ^= uint32(s[i])
			h *= fnvPrime
		}
		return h
	}
	units := utf16.Encode([]rune(s))
	for _, u := range units {
		h ^= uint32(u)
		h *= fnvPrime
	}
	return h
}

// SeedFromString computes a deterministic positive 31-bit integer seed from a string,
// matching seedFromId(id: string) in prng.ts.
func SeedFromString(id string) int64 {
	positiveHash := int64(FNV1a32(id)) % LehmerModulus
	if positiveHash == 0 {
		return DefaultSeed
	}
	return positiveHash
}

// SeedFromNumber computes a deterministic positive 31-bit integer seed from a number,
// matching seedFromId(id: number) in prng.ts.
func SeedFromNumber(id float64) int64 {
	num := int64(math.Floor(math.Abs(id))) % LehmerModulus
	if num == 0 {
		return DefaultSeed
	}
	return num
}

// SeedFromInt computes a deterministic positive 31-bit integer seed from an integer.
func SeedFromInt(id int64) int64 {
	if id < 0 {
		id = -id
	}
	num := id % LehmerModulus
	if num == 0 {
		return DefaultSeed
	}
	return num
}

// SeedFromID mirrors JS seedFromId(id: string | number).
func SeedFromID(id any) int64 {
	switch v := id.(type) {
	case string:
		return SeedFromString(v)
	case int:
		return SeedFromInt(int64(v))
	case int32:
		return SeedFromInt(int64(v))
	case int64:
		return SeedFromInt(v)
	case uint32:
		return SeedFromInt(int64(v))
	case float64:
		return SeedFromNumber(v)
	case float32:
		return SeedFromNumber(float64(v))
	default:
		return DefaultSeed
	}
}

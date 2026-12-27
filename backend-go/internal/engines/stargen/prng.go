package stargen

import (
	"fmt"
	"math"
	"math/big"
	"strconv"
	"strings"
	"unicode/utf16"
)

const (
	lcgMod  int64 = 2147483647
	lcgMult int64 = 16807
)

// PRNG implements the Park-Miller Lehmer multiplicative LCG matching prng.ts:
// S_{n+1} = (S_n * 16807) mod (2^31 - 1), returning (S - 1) / 2147483646.0.
type PRNG struct {
	s int64
}

// NewPRNG creates a seeded Lehmer LCG. Defaults to 4289 when seed is 0.
func NewPRNG(seed int64) *PRNG {
	s := seed % lcgMod
	if s <= 0 {
		s += 2147483646
	}
	return &PRNG{s: s}
}

// Next returns a pseudo-random floating point number in [0, 1).
func (p *PRNG) Next() float64 {
	p.s = (p.s * lcgMult) % lcgMod
	return float64(p.s-1) / 2147483646.0
}

// NextGaussian generates normally-distributed Gaussian variates via Box-Muller.
func (p *PRNG) NextGaussian(mean, stdev float64) float64 {
	u := 1.0 - p.Next()
	v := p.Next()
	z := math.Sqrt(-2.0*math.Log(u)) * math.Cos(2.0*math.Pi*v)
	return mean + z*stdev
}

// SeedFromString computes a deterministic positive 31-bit integer seed from a string ID
// using 32-bit FNV-1a over UTF-16 code units (matching JS charCodeAt + Math.imul).
func SeedFromString(id string) int64 {
	var hash uint32 = 2166136261
	for _, u := range utf16.Encode([]rune(id)) {
		hash ^= uint32(u)
		hash *= 16777619
	}
	pos := int64(hash) % lcgMod
	if pos == 0 {
		return 4289
	}
	return pos
}

// SeedFromNumber computes a deterministic positive 31-bit integer seed from a numeric ID.
func SeedFromNumber(id float64) int64 {
	num := int64(math.Floor(math.Abs(id))) % lcgMod
	if num == 0 {
		return 4289
	}
	return num
}

// FNV1aHash computes unsigned 32-bit FNV-1a hash matching planetaryNebulaGen.ts.
func FNV1aHash(str string) uint32 {
	var h uint32 = 2166136261
	for _, u := range utf16.Encode([]rune(str)) {
		h ^= uint32(u)
		h *= 16777619
	}
	return h
}

// Mulberry32 returns a deterministic generator matching planetaryNebulaGen.ts.
func Mulberry32(seed uint32) func() float64 {
	a := seed
	return func() float64 {
		a += 0x6d2b79f5
		t := (a ^ (a >> 15)) * (1 | a)
		t = (t + ((t ^ (t >> 7)) * (61 | t))) ^ t
		return float64(t^(t>>14)) / 4294967296.0
	}
}

type rngHelpers struct {
	rng *PRNG
}

func makeRngHelpers(rng *PRNG) rngHelpers {
	if rng == nil {
		rng = NewPRNG(4289)
	}
	return rngHelpers{rng: rng}
}

func (h rngHelpers) random() float64 {
	return h.rng.Next()
}

func (h rngHelpers) rand(a, b float64) float64 {
	return a + h.random()*(b-a)
}

func (h rngHelpers) randInt(a, b int) int {
	return int(math.Floor(h.rand(float64(a), float64(b+1))))
}

func (h rngHelpers) randNorm(m, s float64) float64 {
	u1 := math.Max(1e-10, h.random())
	u2 := h.random()
	return m + s*math.Sqrt(-2.0*math.Log(u1))*math.Cos(6.2831853*u2)
}

func (h rngHelpers) powerLaw(a, b, alpha float64) float64 {
	p := 1.0 - alpha
	pa := math.Pow(a, p)
	pb := math.Pow(b, p)
	return math.Pow(pa+h.random()*(pb-pa), 1.0/p)
}

func clamp(x, a, b float64) float64 {
	if x < a {
		return a
	}
	if x > b {
		return b
	}
	return x
}

func clampInt(x, a, b int) int {
	if x < a {
		return a
	}
	if x > b {
		return b
	}
	return x
}

func log10Safe(x float64) float64 {
	return math.Log(math.Max(1e-12, x)) / math.Ln10
}

// jsRound matches JavaScript Math.round(x) (half toward +Infinity).
func jsRound(x float64) float64 {
	r := math.Floor(x + 0.5)
	if r == 0 {
		return 0 // avoid -0
	}
	return r
}

func jsRoundInt(x float64) int {
	return int(jsRound(x))
}

var (
	pow10Float = [...]float64{1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9}
	pow10Int   = [...]int64{1, 10, 100, 1000, 10000, 100000, 1000000}
)

// formatHalfAwayDecimalRef is the exact big.Rat reference matching ECMA-262 Number.prototype.toFixed(digits).
func formatHalfAwayDecimalRef(x float64, digits int) string {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return strconv.FormatFloat(x, 'f', digits, 64)
	}
	if x == 0 {
		if digits <= 0 {
			return "0"
		}
		return "0." + strings.Repeat("0", digits)
	}
	neg := x < 0
	ax := math.Abs(x)

	// Convert exact float64 to exact rational, multiply by 10^digits, round half-up.
	r := new(big.Rat).SetFloat64(ax)
	if r == nil {
		return strconv.FormatFloat(x, 'f', digits, 64)
	}
	pow10 := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(digits)), nil)
	scaled := new(big.Rat).Mul(r, new(big.Rat).SetInt(pow10))

	// Round half away from zero: floor(scaled + 1/2).
	half := big.NewRat(1, 2)
	scaled.Add(scaled, half)
	q := new(big.Int).Quo(scaled.Num(), scaled.Denom())

	s := q.String()
	if digits == 0 {
		if neg && q.Sign() > 0 {
			return "-" + s
		}
		return s
	}
	if len(s) <= digits {
		s = strings.Repeat("0", digits-len(s)+1) + s
	}
	intPart := s[:len(s)-digits]
	fracPart := s[len(s)-digits:]
	if neg && q.Sign() > 0 {
		return "-" + intPart + "." + fracPart
	}
	return intPart + "." + fracPart
}

// formatHalfAwayDecimal rounds the exact IEEE-754 float64 value half-away-from-zero
// to match ECMA-262 Number.prototype.toFixed(digits).
func jsToFixedStr(x float64, digits int) string {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return strconv.FormatFloat(x, 'f', digits, 64)
	}
	if x == 0 {
		if digits <= 0 {
			return "0"
		}
		if digits <= 6 {
			return "0.000000"[:digits+2]
		}
		return "0." + strings.Repeat("0", digits)
	}
	if digits >= 0 && digits <= 6 {
		ax := math.Abs(x)
		if ax < 1e9 {
			p := pow10Float[digits]
			scaled := ax * p
			if scaled < 4.5e15 {
				fl := math.Floor(scaled)
				frac := scaled - fl
				if math.Abs(frac-0.5) > 1e-7 {
					q := int64(math.Floor(scaled + 0.5))
					if q == 0 {
						if digits == 0 {
							return "0"
						}
						return "0.000000"[:digits+2]
					}
					var buf [32]byte
					b := buf[:0]
					if x < 0 {
						b = append(b, '-')
					}
					if digits == 0 {
						b = strconv.AppendInt(b, q, 10)
						return string(b)
					}
					pi := pow10Int[digits]
					intPart := q / pi
					fracPart := q % pi
					b = strconv.AppendInt(b, intPart, 10)
					b = append(b, '.')
					var fbuf [8]byte
					fb := strconv.AppendInt(fbuf[:0], fracPart, 10)
					for k := len(fb); k < digits; k++ {
						b = append(b, '0')
					}
					b = append(b, fb...)
					return string(b)
				}
			}
		}
	}
	return formatHalfAwayDecimalRef(x, digits)
}

// jsToFixed mirrors JS `+x.toFixed(digits)`.
func jsToFixed(x float64, digits int) float64 {
	if math.IsNaN(x) || math.IsInf(x, 0) || x == 0 {
		if x == 0 {
			return 0
		}
		return x
	}
	if digits >= 0 && digits <= 6 {
		ax := math.Abs(x)
		if ax < 1e9 {
			p := pow10Float[digits]
			scaled := ax * p
			if scaled < 4.5e15 {
				fl := math.Floor(scaled)
				frac := scaled - fl
				if math.Abs(frac-0.5) > 1e-7 {
					q := math.Floor(scaled + 0.5)
					if q == 0 {
						return 0
					}
					res := q / p
					if x < 0 {
						return -res
					}
					return res
				}
			}
		}
	}
	s := formatHalfAwayDecimalRef(x, digits)
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return x
	}
	if v == 0 {
		return 0
	}
	return v
}

// jsToExponentialRef is the exact big.Rat reference matching JS `x.toExponential(digits)`.
func jsToExponentialRef(x float64, digits int) string {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return strconv.FormatFloat(x, 'e', digits, 64)
	}
	if x == 0 {
		if digits <= 0 {
			return "0e+0"
		}
		return "0." + strings.Repeat("0", digits) + "e+0"
	}
	neg := x < 0
	ax := math.Abs(x)
	exp := int(math.Floor(math.Log10(ax)))

	r := new(big.Rat).SetFloat64(ax)
	if r == nil {
		return normalizeJSExp(fmt.Sprintf("%.*e", digits, x))
	}

	// Scale so the leading digit is at position 10^digits.
	shift := digits - exp
	var scaled *big.Rat
	if shift >= 0 {
		p := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(shift)), nil)
		scaled = new(big.Rat).Mul(r, new(big.Rat).SetInt(p))
	} else {
		p := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(-shift)), nil)
		scaled = new(big.Rat).Quo(r, new(big.Rat).SetInt(p))
	}
	scaled.Add(scaled, big.NewRat(1, 2))
	q := new(big.Int).Quo(scaled.Num(), scaled.Denom())

	// Check carry (e.g. 9.995 -> 10.00 -> 1.00e+1).
	limit := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(digits+1)), nil)
	if q.Cmp(limit) >= 0 {
		q.Quo(q, big.NewInt(10))
		exp++
	}
	low := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(digits)), nil)
	if q.Cmp(low) < 0 && q.Sign() > 0 {
		exp--
		shift = digits - exp
		if shift >= 0 {
			p := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(shift)), nil)
			scaled = new(big.Rat).Mul(r, new(big.Rat).SetInt(p))
		} else {
			p := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(-shift)), nil)
			scaled = new(big.Rat).Quo(r, new(big.Rat).SetInt(p))
		}
		scaled.Add(scaled, big.NewRat(1, 2))
		q = new(big.Int).Quo(scaled.Num(), scaled.Denom())
	}

	ds := q.String()
	var mantissa string
	if digits == 0 {
		mantissa = ds
	} else {
		for len(ds) < digits+1 {
			ds = "0" + ds
		}
		mantissa = ds[:1] + "." + ds[1:]
	}
	sign := ""
	if neg {
		sign = "-"
	}
	expSign := "+"
	if exp < 0 {
		expSign = "-"
		exp = -exp
	}
	return fmt.Sprintf("%s%se%s%d", sign, mantissa, expSign, exp)
}

// jsToExponential mirrors JS `x.toExponential(digits)` (no leading zero in 1-digit exponent,
// half-away-from-zero rounding).
func jsToExponential(x float64, digits int) string {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return strconv.FormatFloat(x, 'e', digits, 64)
	}
	if x == 0 {
		if digits <= 0 {
			return "0e+0"
		}
		if digits <= 6 {
			return "0.000000"[:digits+2] + "e+0"
		}
		return "0." + strings.Repeat("0", digits) + "e+0"
	}
	if digits >= 0 && digits <= 6 {
		ax := math.Abs(x)
		if ax >= 1e-100 && ax < 1e100 {
			exp := int(math.Floor(math.Log10(ax)))
			shift := digits - exp
			scaled := ax * math.Pow10(shift)
			fl := math.Floor(scaled)
			frac := scaled - fl
			low := pow10Int[digits]
			limit := low * 10
			if math.Abs(frac-0.5) > 1e-6 && scaled >= float64(low)+1e-4 && scaled < float64(limit)-1.0 {
				q := int64(math.Floor(scaled + 0.5))
				if q >= low && q < limit {
					var buf [32]byte
					b := buf[:0]
					if x < 0 {
						b = append(b, '-')
					}
					var dbuf [16]byte
					ds := strconv.AppendInt(dbuf[:0], q, 10)
					if digits == 0 {
						b = append(b, ds...)
					} else {
						b = append(b, ds[0], '.')
						b = append(b, ds[1:]...)
					}
					b = append(b, 'e')
					if exp < 0 {
						b = append(b, '-')
						exp = -exp
					} else {
						b = append(b, '+')
					}
					b = strconv.AppendInt(b, int64(exp), 10)
					return string(b)
				}
			}
		}
	}
	return jsToExponentialRef(x, digits)
}

func normalizeJSExp(s string) string {
	idx := strings.IndexByte(s, 'e')
	if idx < 0 {
		return s
	}
	mant := s[:idx]
	expPart := s[idx+1:]
	if len(expPart) >= 3 && (expPart[0] == '+' || expPart[0] == '-') && expPart[1] == '0' {
		expPart = expPart[:1] + expPart[2:]
	}
	return mant + "e" + expPart
}

// jsToPrecision mirrors JS `+x.toPrecision(prec)`.
func jsToPrecision(x float64, prec int) float64 {
	if x == 0 || math.IsNaN(x) || math.IsInf(x, 0) {
		return x
	}
	s := jsToExponential(x, prec-1)
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return x
	}
	return v
}

// jsToExponentialFloat mirrors JS `+x.toExponential(digits)`.
func jsToExponentialFloat(x float64, digits int) float64 {
	s := jsToExponential(x, digits)
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return x
	}
	return v
}

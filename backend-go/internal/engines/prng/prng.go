package prng

import "math"

const (
	// DefaultSeed matches PRNG default constructor seed in prng.ts.
	DefaultSeed int64 = 4289
	// LehmerModulus is 2^31 - 1 (Mersenne prime M31).
	LehmerModulus int64 = 2147483647
	// LehmerMultiplier is the Park-Miller MINSTD multiplier (7^5).
	LehmerMultiplier int64 = 16807
)

// PRNG implements the Park-Miller Lehmer multiplicative LCG matching prng.ts:
// S_{n+1} = (S_n * 16807) mod (2^31 - 1)
type PRNG struct {
	s int64
}

// New constructs a PRNG seeded identically to `new PRNG(seed)` in prng.ts.
func New(seed int64) *PRNG {
	s := seed % LehmerModulus
	if s <= 0 {
		s += LehmerModulus - 1
	}
	return &PRNG{s: s}
}

// NewDefault constructs a PRNG with the default seed (4289).
func NewDefault() *PRNG {
	return New(DefaultSeed)
}

// Next returns a pseudo-random floating point number in [0, 1).
func (p *PRNG) Next() float64 {
	p.s = (p.s * LehmerMultiplier) % LehmerModulus
	return float64(p.s-1) / 2147483646.0
}

// NextGaussian generates normally-distributed variates via Box-Muller transform.
func (p *PRNG) NextGaussian(mean, stdev float64) float64 {
	u := 1.0 - p.Next()
	v := p.Next()
	z := math.Sqrt(-2.0*math.Log(u)) * math.Cos(2.0*math.Pi*v)
	return mean + z*stdev
}

// State returns the internal Lehmer state for debugging/snapshotting.
func (p *PRNG) State() int64 {
	return p.s
}

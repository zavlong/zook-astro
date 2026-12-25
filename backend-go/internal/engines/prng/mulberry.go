package prng

import "math"

// Mulberry32 implements the exact 32-bit Mulberry32 PRNG used across
// autoCivilizationGen.ts, planetaryNebulaGen.ts, compactGalaxyGen.ts,
// galaxy3DPointCloudGen.ts, and colonyStatsGen.ts.
type Mulberry32 struct {
	a uint32
}

// NewMulberry32 constructs a Mulberry32 generator from a 32-bit unsigned seed.
func NewMulberry32(seed uint32) *Mulberry32 {
	return &Mulberry32{a: seed}
}

// Next returns a float64 in [0, 1) matching JS mulberry32 bit-for-bit.
func (m *Mulberry32) Next() float64 {
	m.a += 0x6d2b79f5
	t := (m.a ^ (m.a >> 15)) * (1 | m.a)
	t = (t + ((t ^ (t >> 7)) * (61 | t))) ^ t
	return float64(t^(t>>14)) / 4294967296.0
}

// NextGaussian matches `gaussian(rand)` in compactGalaxyGen.ts and sector3DPointCloudGen.ts.
func (m *Mulberry32) NextGaussian() float64 {
	u1 := math.Max(1e-6, m.Next())
	u2 := m.Next()
	return math.Sqrt(-2.0*math.Log(u1)) * math.Cos(u2*math.Pi*2.0)
}

// NextGaussianPair matches `gaussianPair(rand)` in galaxy3DPointCloudGen.ts.
func (m *Mulberry32) NextGaussianPair() (float64, float64) {
	u1 := math.Max(1e-6, m.Next())
	u2 := m.Next()
	mag := math.Sqrt(-2.0 * math.Log(u1))
	return mag * math.Cos(u2*math.Pi*2.0), mag * math.Sin(u2*math.Pi*2.0)
}

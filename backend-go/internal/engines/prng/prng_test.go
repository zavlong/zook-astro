package prng

import (
	"math"
	"testing"
)

func TestPRNGNextParity(t *testing.T) {
	rng := New(4289)
	want := []float64{
		0.033567297303646146,
		0.16557334565145276,
		0.7912268944002938,
		0.15041581927837414,
		0.03868126034613816,
	}
	for i, w := range want {
		got := rng.Next()
		if got != w {
			t.Fatalf("Next()[%d] = %.17g, want %.17g", i, got, w)
		}
	}
}

func TestPRNGZeroAndNegativeSeeds(t *testing.T) {
	if got := New(0).Next(); got != 0.9999921736307369 {
		t.Fatalf("New(0).Next() = %.17g, want 0.9999921736307369", got)
	}
	if got := New(-5).Next(); got != 0.9999530417844216 {
		t.Fatalf("New(-5).Next() = %.17g, want 0.9999530417844216", got)
	}
}

func TestPRNGNextGaussianParity(t *testing.T) {
	rng := New(4289)
	want := []float64{
		5.090863453463819,
		7.080638909678507,
		5.261087135522529,
		2.5835049531575853,
	}
	for i, w := range want {
		got := rng.NextGaussian(4.8, 2.2)
		if math.Abs(got-w) > 1e-14 {
			t.Fatalf("NextGaussian()[%d] = %.17g, want %.17g", i, got, w)
		}
	}
}

func TestFNV1a32AndSeedFromIDParity(t *testing.T) {
	strCases := []struct {
		in   string
		hash uint32
		seed int64
	}{
		{"GAL-4289-SEC-0101", 1826125018, 1826125018},
		{"PN-TEST-WD-RING::pn", 1950756705, 1950756705},
		{"9042::civ::SYS-0409-11A0", 3963719637, 1816235990},
		{"", 2166136261, 18652614},
	}
	for _, tc := range strCases {
		if h := FNV1a32(tc.in); h != tc.hash {
			t.Errorf("FNV1a32(%q) = %d, want %d", tc.in, h, tc.hash)
		}
		if s := SeedFromString(tc.in); s != tc.seed {
			t.Errorf("SeedFromString(%q) = %d, want %d", tc.in, s, tc.seed)
		}
		if s := SeedFromID(tc.in); s != tc.seed {
			t.Errorf("SeedFromID(%q) = %d, want %d", tc.in, s, tc.seed)
		}
	}

	numCases := []struct {
		in   float64
		seed int64
	}{
		{0, 4289},
		{4289, 4289},
		{-4289, 4289},
		{2147483647, 4289},
		{42.9, 42},
	}
	for _, tc := range numCases {
		if s := SeedFromNumber(tc.in); s != tc.seed {
			t.Errorf("SeedFromNumber(%v) = %d, want %d", tc.in, s, tc.seed)
		}
		if s := SeedFromID(tc.in); s != tc.seed {
			t.Errorf("SeedFromID(%v) = %d, want %d", tc.in, s, tc.seed)
		}
	}
}

func TestMulberry32Parity(t *testing.T) {
	m := NewMulberry32(FNV1a32("PN-TEST-WD-RING::pn"))
	want := []float64{
		0.1530041682999581,
		0.8689634024631232,
		0.973111025756225,
		0.8725881627760828,
		0.44169780309312046,
	}
	for i, w := range want {
		got := m.Next()
		if got != w {
			t.Fatalf("Mulberry32.Next()[%d] = %.17g, want %.17g", i, got, w)
		}
	}
}

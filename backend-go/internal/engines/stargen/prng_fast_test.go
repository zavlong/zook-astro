package stargen

import (
	"math"
	"strconv"
	"testing"
)

func TestJSFormattingFastPathMatchesRef(t *testing.T) {
	rng := NewPRNG(1234567)
	samples := []float64{
		0, math.Copysign(0, -1), 1, -1, 0.5, -0.5, 1.5, 2.5, 12.345, -12.345,
		0.005, 0.0005, 9.995, 9.999999, 0.0000001, 1e-12, 1e12, 123456.789,
		-987654.321, 999999999.5, math.NaN(), math.Inf(1), math.Inf(-1),
	}
	for i := 0; i < 2000; i++ {
		exp := (rng.Next()*14 - 6)
		v := (rng.Next()*2 - 1) * math.Pow(10, exp)
		samples = append(samples, v)
	}

	for _, x := range samples {
		for d := 0; d <= 6; d++ {
			gotStr := jsToFixedStr(x, d)
			wantStr := formatHalfAwayDecimalRef(x, d)
			if gotStr != wantStr {
				t.Fatalf("jsToFixedStr(%g, %d) = %q, want %q", x, d, gotStr, wantStr)
			}

			gotF := jsToFixed(x, d)
			wantF, err := strconv.ParseFloat(wantStr, 64)
			if err != nil {
				wantF = x
			}
			if wantF == 0 {
				wantF = 0
			}
			if math.IsNaN(wantF) {
				if !math.IsNaN(gotF) {
					t.Fatalf("jsToFixed(%g, %d) = %g, want NaN", x, d, gotF)
				}
			} else if math.Float64bits(gotF) != math.Float64bits(wantF) {
				t.Fatalf("jsToFixed(%g, %d) = %.17g (%x), want %.17g (%x)",
					x, d, gotF, math.Float64bits(gotF), wantF, math.Float64bits(wantF))
			}

			gotExp := jsToExponential(x, d)
			wantExp := jsToExponentialRef(x, d)
			if gotExp != wantExp {
				t.Fatalf("jsToExponential(%g, %d) = %q, want %q", x, d, gotExp, wantExp)
			}
		}
	}
}

package stargen

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"
)

type fixtureFile struct {
	Generator    string        `json:"generator"`
	Multiplicity int           `json:"multiplicity"`
	Cases        []fixtureCase `json:"cases"`
}

type fixtureCase struct {
	ID          string          `json:"id"`
	Description string          `json:"description"`
	Params      StarGenParams   `json:"params"`
	Output      json.RawMessage `json:"output"`
}

type diffStats struct {
	totalFields    int
	exactMatches   int
	ulpMatches     int
	mismatches     []string
	maxFloatRelErr float64
}

func compareJSONValues(path string, got, want any, stats *diffStats) {
	if got == nil && want == nil {
		stats.totalFields++
		stats.exactMatches++
		return
	}
	if got == nil || want == nil {
		stats.totalFields++
		stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: got=%v want=%v", path, got, want))
		return
	}

	switch w := want.(type) {
	case map[string]any:
		g, ok := got.(map[string]any)
		if !ok {
			stats.totalFields++
			stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: type mismatch got=%T want=map", path, got))
			return
		}
		keySet := make(map[string]struct{}, len(w)+len(g))
		for k := range w {
			keySet[k] = struct{}{}
		}
		for k := range g {
			keySet[k] = struct{}{}
		}
		keys := make([]string, 0, len(keySet))
		for k := range keySet {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			if path == "" && k == "roll" {
				// Global roll counter depends on call order across fixtures.
				continue
			}
			gv, gOk := g[k]
			wv, wOk := w[k]
			subPath := k
			if path != "" {
				subPath = path + "." + k
			}
			if !gOk {
				stats.totalFields++
				stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: missing in got (want=%v)", subPath, wv))
				continue
			}
			if !wOk {
				stats.totalFields++
				stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: unexpected in got (got=%v)", subPath, gv))
				continue
			}
			compareJSONValues(subPath, gv, wv, stats)
		}

	case []any:
		g, ok := got.([]any)
		if !ok {
			stats.totalFields++
			stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: type mismatch got=%T want=slice", path, got))
			return
		}
		if len(g) != len(w) {
			stats.totalFields++
			stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: len mismatch got=%d want=%d", path, len(g), len(w)))
			return
		}
		if len(w) == 0 {
			stats.totalFields++
			stats.exactMatches++
			return
		}
		for i := range w {
			compareJSONValues(fmt.Sprintf("%s[%d]", path, i), g[i], w[i], stats)
		}

	case float64:
		stats.totalFields++
		g, ok := got.(float64)
		if !ok {
			stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: type mismatch got=%T(%v) want=float64(%v)", path, got, got, w))
			return
		}
		if g == w {
			stats.exactMatches++
			return
		}
		diff := math.Abs(g - w)
		denom := math.Max(1e-12, math.Abs(w))
		rel := diff / denom
		if rel > stats.maxFloatRelErr {
			stats.maxFloatRelErr = rel
		}
		// Allow up to 1e-12 relative tolerance for transcendental 1-ULP differences (Math.pow/sin/log).
		if rel <= 1e-12 {
			stats.ulpMatches++
			return
		}
		stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: got=%.17g want=%.17g (rel=%.3e)", path, g, w, rel))

	default:
		stats.totalFields++
		if reflect.DeepEqual(got, want) {
			stats.exactMatches++
		} else {
			stats.mismatches = append(stats.mismatches, fmt.Sprintf("%s: got=%#v want=%#v", path, got, want))
		}
	}
}

func TestGoldenFixturesParity(t *testing.T) {
	fixtures := []string{
		"stargen_unary.json",
		"stargen_binary.json",
		"stargen_triple.json",
		"stargen_quad.json",
	}

	var grandTotal, grandExact, grandULP int
	var grandMaxRel float64

	for _, name := range fixtures {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join("..", "..", "parity", "fixtures", name)
			raw, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("read fixture %s: %v", path, err)
			}
			var ff fixtureFile
			if err := json.Unmarshal(raw, &ff); err != nil {
				t.Fatalf("unmarshal fixture %s: %v", name, err)
			}
			if len(ff.Cases) == 0 {
				t.Fatalf("fixture %s has zero cases", name)
			}

			if os.Getenv("UPDATE_STARGEN_GOLDEN") == "1" {
				for i := range ff.Cases {
					res := Generate(ff.Cases[i].Params)
					gotBytes, err := json.Marshal(res)
					if err != nil {
						t.Fatalf("marshal updated %s: %v", ff.Cases[i].ID, err)
					}
					ff.Cases[i].Output = json.RawMessage(gotBytes)
				}
				out, err := json.MarshalIndent(ff, "", "  ")
				if err != nil {
					t.Fatalf("marshal updated fixture %s: %v", name, err)
				}
				out = append(out, '\n')
				if err := os.WriteFile(path, out, 0o644); err != nil {
					t.Fatalf("write updated fixture %s: %v", name, err)
				}
				t.Logf("updated %s (%d cases)", path, len(ff.Cases))
				return
			}

			for _, tc := range ff.Cases {
				t.Run(tc.ID, func(t *testing.T) {
					res := Generate(tc.Params)
					gotBytes, err := json.Marshal(res)
					if err != nil {
						t.Fatalf("marshal generated result: %v", err)
					}

					var gotAny, wantAny any
					if err := json.Unmarshal(gotBytes, &gotAny); err != nil {
						t.Fatalf("unmarshal got json: %v", err)
					}
					if err := json.Unmarshal(tc.Output, &wantAny); err != nil {
						t.Fatalf("unmarshal want json: %v", err)
					}

					var stats diffStats
					compareJSONValues("", gotAny, wantAny, &stats)

					grandTotal += stats.totalFields
					grandExact += stats.exactMatches
					grandULP += stats.ulpMatches
					if stats.maxFloatRelErr > grandMaxRel {
						grandMaxRel = stats.maxFloatRelErr
					}

					if len(stats.mismatches) > 0 {
						limit := len(stats.mismatches)
						if limit > 15 {
							limit = 15
						}
						t.Errorf("%s/%s: %d mismatches (exact=%d ulp=%d total=%d, maxRel=%.3e):\n%v",
							name, tc.ID, len(stats.mismatches), stats.exactMatches, stats.ulpMatches, stats.totalFields, stats.maxFloatRelErr, stats.mismatches[:limit])
					} else {
						t.Logf("%s/%s: PASS exact=%d/%d ulp=%d maxRel=%.3e",
							name, tc.ID, stats.exactMatches, stats.totalFields, stats.ulpMatches, stats.maxFloatRelErr)
					}
				})
			}
		})
	}

	t.Logf("ALL 4 GOLDEN FIXTURES SUMMARY: totalFields=%d exact=%d (%.4f%%) ulp1e-12=%d maxRelErr=%.3e",
		grandTotal, grandExact, 100.0*float64(grandExact)/math.Max(1, float64(grandTotal)), grandULP, grandMaxRel)
}

func TestCustomHierarchyAndHelpers(t *testing.T) {
	t.Run("CustomBinaryHierarchy", func(t *testing.T) {
		e := 0.2
		lum := 1.25
		teff := 6100.0
		seed := int64(4242)
		res := Generate(StarGenParams{
			SysMass:    2.0,
			Age:        4.5,
			FeH:        0.0,
			ForcedMult: "2",
			Seed:       &seed,
			CustomStellarConfig: &CustomStellarConfig{
				Enabled: true,
				NStars:  2,
				Stars: []CustomStarInput{
					{Mass: 1.1, OverrideMode: "custom", LumNum: &lum, Teff: &teff, SpectralType: "F9V", Category: "Main Sequence"},
					{Mass: 0.75, OverrideMode: "auto"},
				},
				Splits: []CustomBinarySplitInput{
					{AAU: 40.0, E: &e},
				},
			},
		})
		if len(res.Hierarchy.Stars) != 2 {
			t.Fatalf("expected 2 custom stars, got %d", len(res.Hierarchy.Stars))
		}
		if res.Hierarchy.Stars[0].Teff != 6100 {
			t.Fatalf("expected custom star Teff=6100, got %d", res.Hierarchy.Stars[0].Teff)
		}
		if len(res.Zones) == 0 {
			t.Fatalf("expected at least 1 planetary zone")
		}
		layout := ComputeSystem2DLayout(res, 1.5)
		if len(layout.StarPos) != 2 || len(layout.BinaryLinks) != 1 {
			t.Fatalf("unexpected 2D layout: %+v", layout)
		}
	})

	t.Run("BlackHoleTimeDilation", func(t *testing.T) {
		far := ComputeBlackHoleTimeDilation(100, 5, true, "Sagittarius A*")
		if far.Active || far.Factor != 1 {
			t.Fatalf("expected inactive dilation far from horizon, got %+v", far)
		}
		near := ComputeBlackHoleTimeDilation(10, 5, true, "Sagittarius A*")
		if !near.Active || near.Factor <= 1.5 || near.ProperRate >= 1.0 {
			t.Fatalf("expected active dilation near horizon, got %+v", near)
		}
		if FormatDilationFactor(near.Factor) == "" || FormatEffectiveSpeedDaysPerSec(30) != "30 d/s" {
			t.Fatalf("unexpected formatting output")
		}
	})

	t.Run("StellarEvolutionAndColors", func(t *testing.T) {
		ev := CalculateStellarEvolution(1.0, 28.0)
		if ev.Phase != "Main Sequence" || ev.SpectralMK == "" || ev.RInHZ <= 0 || ev.ROutHZ <= ev.RInHZ {
			t.Fatalf("unexpected solar evolution state: %+v", ev)
		}
		col := GetStarColorRGB(6500, "Main Sequence")
		if col.Hex != "#ffffff" {
			t.Fatalf("expected 6500K white point #ffffff, got %s", col.Hex)
		}
	})

	t.Run("PlanetaryNebulaDeterministic", func(t *testing.T) {
		wd := StarNode{Label: "A", Category: "White Dwarf (Init 2.40 M☉)", Mass: 0.696, SpectralType: "DA2"}
		pn := GeneratePlanetaryNebulaForSystem([]StarNode{wd}, "test-seed", 1.0)
		if pn == nil || pn.Kind != "planetary-nebula" || pn.HostRemnantClass != "WD" {
			t.Fatalf("expected deterministic planetary nebula with chance=1.0, got %+v", pn)
		}
		pn2 := GeneratePlanetaryNebulaForSystem([]StarNode{wd}, "test-seed", 1.0)
		if !reflect.DeepEqual(pn, pn2) {
			t.Fatalf("planetary nebula not deterministic")
		}
	})

	t.Run("RollStep1", func(t *testing.T) {
		m, age, feh := RollStep1(NewPRNG(4289))
		if m < 0.08 || m > 14.0 || age < 0.02 || age > 13.2 || feh < -2.0 || feh > 0.5 {
			t.Fatalf("RollStep1 out of physical bounds: m=%v age=%v feh=%v", m, age, feh)
		}
	})

	t.Run("SanitizeSystem", func(t *testing.T) {
		res := Generate(StarGenParams{SysMass: 1.0, Age: 4.6, FeH: 0.0, ID: "PARITY-UNARY-SOL", ForcedMult: "1"})
		san := SanitizeSystem(&res)
		if san == nil || len(san.Zones) == 0 {
			t.Fatalf("SanitizeSystem returned unexpected nil/empty")
		}
	})
}

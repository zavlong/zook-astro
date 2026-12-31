package surface_model

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

type surfaceFixture struct {
	Generator string              `json:"generator"`
	Worlds    []surfaceWorldCase  `json:"worlds"`
}

type surfaceWorldCase struct {
	Label         string                  `json:"label"`
	SystemID      string                  `json:"systemId"`
	BodyKind      string                  `json:"bodyKind"`
	BodyClass     string                  `json:"bodyClass"`
	InputBody     PlanetInput             `json:"inputBody"`
	HostZoneTitle string                  `json:"hostZoneTitle"`
	HostStars     []StarNodeInput         `json:"hostStars"`
	Telemetry     SurfaceTelemetrySummary `json:"telemetry"`
	GridSummaries GridSummaries           `json:"gridSummaries"`
	PointSamples  []SurfacePointTelemetry `json:"pointSamples"`
}

type stargenUnaryFixture struct {
	Cases []struct {
		Output struct {
			Step1 struct {
				ID  string  `json:"id"`
				Age float64 `json:"age"`
			} `json:"step1"`
			Zones []struct {
				Title string  `json:"title"`
				AIn   float64 `json:"a_in"`
			} `json:"zones"`
		} `json:"output"`
	} `json:"cases"`
}

func loadZoneMeta(t *testing.T) map[string]ZoneInput {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "parity", "fixtures", "stargen_unary.json"))
	if err != nil {
		t.Fatalf("read stargen_unary.json: %v", err)
	}
	var sg stargenUnaryFixture
	if err := json.Unmarshal(raw, &sg); err != nil {
		t.Fatalf("unmarshal stargen_unary.json: %v", err)
	}
	out := make(map[string]ZoneInput)
	for _, c := range sg.Cases {
		if len(c.Output.Zones) > 0 {
			age := c.Output.Step1.Age
			out[c.Output.Step1.ID] = ZoneInput{
				Title: c.Output.Zones[0].Title,
				AIn:   c.Output.Zones[0].AIn,
				Age:   &age,
			}
		}
	}
	return out
}

func assertFloatNear(t *testing.T, label string, got, want, tol float64) {
	t.Helper()
	if math.Abs(got-want) > tol {
		t.Errorf("%s: got %.12g, want %.12g (diff=%.12g > tol=%.12g)", label, got, want, math.Abs(got-want), tol)
	}
}

func assertGridSummaryMatch(t *testing.T, name string, got, want GridSummary) {
	t.Helper()
	if got.Length != want.Length {
		t.Errorf("%s.length: got %d, want %d", name, got.Length, want.Length)
	}
	assertFloatNear(t, name+".min", got.Min, want.Min, 1e-5)
	assertFloatNear(t, name+".max", got.Max, want.Max, 1e-5)
	assertFloatNear(t, name+".mean", got.Mean, want.Mean, 1e-5)
	if len(got.Samples16) != len(want.Samples16) {
		t.Fatalf("%s.samples16 len: got %d, want %d", name, len(got.Samples16), len(want.Samples16))
	}
	for i := range want.Samples16 {
		assertFloatNear(t, name+".samples16", got.Samples16[i], want.Samples16[i], 1e-5)
	}
}

func TestSurfaceModelParityAgainstGoldenFixture(t *testing.T) {
	fixPath := filepath.Join("..", "..", "parity", "fixtures", "surface_telemetry.json")
	raw, err := os.ReadFile(fixPath)
	if err != nil {
		t.Fatalf("read surface_telemetry.json: %v", err)
	}
	var fix surfaceFixture
	if err := json.Unmarshal(raw, &fix); err != nil {
		t.Fatalf("unmarshal surface_telemetry.json: %v", err)
	}
	zoneMeta := loadZoneMeta(t)

	if os.Getenv("UPDATE_SURFACE_GOLDEN") == "1" {
		sampleLats := []float64{-75, -45, -15, 0, 15, 45, 75}
		sampleLons := []float64{-135, -45, 0, 45, 135}
		for i := range fix.Worlds {
			w := &fix.Worlds[i]
			z := zoneMeta[w.SystemID]
			if z.Title == "" {
				z.Title = w.HostZoneTitle
			}
			model := GeneratePlanetarySurfaceModel(w.InputBody, nil, &z, w.HostStars, false)
			w.Telemetry = model.SurfaceTelemetrySummary
			w.GridSummaries = SummarizeGrids(model)
			samples := make([]SurfacePointTelemetry, 0, len(sampleLats)*len(sampleLons))
			for _, lat := range sampleLats {
				for _, lon := range sampleLons {
					samples = append(samples, SampleSurfacePoint(model, w.InputBody, nil, lat, lon))
				}
			}
			w.PointSamples = samples
		}
		out, err := json.MarshalIndent(fix, "", "  ")
		if err != nil {
			t.Fatalf("marshal updated surface_telemetry.json: %v", err)
		}
		out = append(out, '\n')
		if err := os.WriteFile(fixPath, out, 0o644); err != nil {
			t.Fatalf("write updated surface_telemetry.json: %v", err)
		}
		t.Logf("updated %s (%d worlds)", fixPath, len(fix.Worlds))
		return
	}

	for _, w := range fix.Worlds {
		t.Run(w.Label, func(t *testing.T) {
			z := zoneMeta[w.SystemID]
			if z.Title == "" {
				z.Title = w.HostZoneTitle
			}
			model := GeneratePlanetarySurfaceModel(w.InputBody, nil, &z, w.HostStars, false)

			gotTel := model.SurfaceTelemetrySummary
			wantTel := w.Telemetry

			if gotTel.Seed != wantTel.Seed {
				t.Errorf("seed: got %d, want %d", gotTel.Seed, wantTel.Seed)
			}
			if gotTel.IsGasGiant != wantTel.IsGasGiant ||
				gotTel.IsIceGiant != wantTel.IsIceGiant ||
				gotTel.IsSupercritical != wantTel.IsSupercritical ||
				gotTel.IsNoSurface != wantTel.IsNoSurface ||
				gotTel.IsIcyWorld != wantTel.IsIcyWorld ||
				gotTel.IsMoltenWorld != wantTel.IsMoltenWorld ||
				gotTel.HasActiveGeology != wantTel.HasActiveGeology ||
				gotTel.HasBiosphere != wantTel.HasBiosphere ||
				gotTel.IsMulticellularLife != wantTel.IsMulticellularLife ||
				gotTel.IsUnicellularOnly != wantTel.IsUnicellularOnly ||
				gotTel.HasWaterLife != wantTel.HasWaterLife ||
				gotTel.HasLiquid != wantTel.HasLiquid ||
				gotTel.IsInvertedInsolation != wantTel.IsInvertedInsolation ||
				gotTel.HasRings != wantTel.HasRings {
				t.Errorf("boolean flags mismatch:\ngot:  %+v\nwant: %+v", gotTel, wantTel)
			}

			if !reflect.DeepEqual(gotTel.FloraPalette, wantTel.FloraPalette) {
				t.Errorf("floraPalette mismatch:\ngot:  %+v\nwant: %+v", gotTel.FloraPalette, wantTel.FloraPalette)
			}
			if !reflect.DeepEqual(gotTel.CompositionPalette, wantTel.CompositionPalette) {
				t.Errorf("compositionPalette mismatch:\ngot:  %+v\nwant: %+v", gotTel.CompositionPalette, wantTel.CompositionPalette)
			}
			if !reflect.DeepEqual(gotTel.AtmospherePalette, wantTel.AtmospherePalette) {
				t.Errorf("atmospherePalette mismatch:\ngot:  %+v\nwant: %+v", gotTel.AtmospherePalette, wantTel.AtmospherePalette)
			}
			if !reflect.DeepEqual(gotTel.SeaPalette, wantTel.SeaPalette) {
				t.Errorf("seaPalette mismatch:\ngot:  %+v\nwant: %+v", gotTel.SeaPalette, wantTel.SeaPalette)
			}

			assertFloatNear(t, "seaLevelNormalized", gotTel.SeaLevelNormalized, wantTel.SeaLevelNormalized, 1e-6)
			assertFloatNear(t, "minElevationKm", gotTel.MinElevationKm, wantTel.MinElevationKm, 1e-6)
			assertFloatNear(t, "maxElevationKm", gotTel.MaxElevationKm, wantTel.MaxElevationKm, 1e-6)
			assertFloatNear(t, "craterProminence", gotTel.CraterProminence, wantTel.CraterProminence, 1e-9)
			assertFloatNear(t, "cloudOpacity", gotTel.CloudOpacity, wantTel.CloudOpacity, 1e-9)
			assertFloatNear(t, "axialTiltDeg", gotTel.AxialTiltDeg, wantTel.AxialTiltDeg, 1e-9)
			assertFloatNear(t, "effectiveObliquityDeg", gotTel.EffectiveObliquityDeg, wantTel.EffectiveObliquityDeg, 1e-9)
			assertFloatNear(t, "starAngularDiameterDeg", gotTel.StarAngularDiameterDeg, wantTel.StarAngularDiameterDeg, 1e-9)
			assertFloatNear(t, "starTeff", gotTel.StarTeff, wantTel.StarTeff, 1e-9)
			assertFloatNear(t, "ambientIllumination", gotTel.AmbientIllumination, wantTel.AmbientIllumination, 1e-9)

			if gotTel.VolcanoCount != wantTel.VolcanoCount ||
				gotTel.PlatesCount != wantTel.PlatesCount ||
				gotTel.WeatherRegime != wantTel.WeatherRegime ||
				gotTel.ClimateRegime != wantTel.ClimateRegime ||
				gotTel.Solvent != wantTel.Solvent ||
				gotTel.SolventColorHex != wantTel.SolventColorHex ||
				gotTel.SkyColorHex != wantTel.SkyColorHex ||
				gotTel.SkyHorizonHex != wantTel.SkyHorizonHex ||
				gotTel.StarColorHex != wantTel.StarColorHex {
				t.Errorf("scalar telemetry mismatch:\ngot:  %+v\nwant: %+v", gotTel, wantTel)
			}

			gotGrids := SummarizeGrids(model)
			assertGridSummaryMatch(t, "hypsometry", gotGrids.Hypsometry, w.GridSummaries.Hypsometry)
			assertGridSummaryMatch(t, "temperatureK", gotGrids.TemperatureK, w.GridSummaries.TemperatureK)
			assertGridSummaryMatch(t, "moisture", gotGrids.Moisture, w.GridSummaries.Moisture)
			assertGridSummaryMatch(t, "cloud", gotGrids.Cloud, w.GridSummaries.Cloud)
			assertGridSummaryMatch(t, "crater", gotGrids.Crater, w.GridSummaries.Crater)
			assertGridSummaryMatch(t, "fracture", gotGrids.Fracture, w.GridSummaries.Fracture)
			assertGridSummaryMatch(t, "volcano", gotGrids.Volcano, w.GridSummaries.Volcano)

			if !reflect.DeepEqual(gotGrids.BiomeHistogram, w.GridSummaries.BiomeHistogram) {
				t.Errorf("biomeHistogram mismatch:\ngot:  %v\nwant: %v", gotGrids.BiomeHistogram, w.GridSummaries.BiomeHistogram)
			}

			sampleLats := []float64{-75, -45, -15, 0, 15, 45, 75}
			sampleLons := []float64{-135, -45, 0, 45, 135}
			idx := 0
			for _, lat := range sampleLats {
				for _, lon := range sampleLons {
					gotSample := SampleSurfacePoint(model, w.InputBody, nil, lat, lon)
					wantSample := w.PointSamples[idx]
					if !reflect.DeepEqual(gotSample, wantSample) {
						t.Errorf("sample[%d] (lat=%v, lon=%v) mismatch:\ngot:  %+v\nwant: %+v", idx, lat, lon, gotSample, wantSample)
					}
					idx++
				}
			}
		})
	}
}

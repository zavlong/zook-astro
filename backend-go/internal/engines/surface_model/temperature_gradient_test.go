package surface_model

import (
	"math"
	"testing"
)

func f64Ptr(v float64) *float64 { return &v }

func sphericalMeanSeaLevelRange(t *testing.T, model *PlanetarySurfaceModel) (minT, maxT, meanT float64, count int) {
	t.Helper()
	minT = math.Inf(1)
	maxT = math.Inf(-1)
	var sumW, sumTW float64
	for y := 0; y < gridHeight; y++ {
		lat := float64(90 - y)
		w := math.Cos(lat * math.Pi / 180.0)
		if w <= 0 {
			continue
		}
		for x := 0; x < gridWidth; x++ {
			idx := y*gridWidth + x
			h := float64(model.Hypsometry[idx])
			// Measure sea-level or ocean points to isolate horizontal gradient from lapse rate.
			if h > model.SeaLevelNormalized && !model.IsNoSurface {
				continue
			}
			if model.VolcanoGrid[idx] > 0.35 {
				continue
			}
			temp := float64(model.TemperatureGrid[idx])
			if temp < minT {
				minT = temp
			}
			if temp > maxT {
				maxT = temp
			}
			sumW += w
			sumTW += temp * w
			count++
		}
	}
	if sumW > 0 {
		meanT = sumTW / sumW
	}
	return minT, maxT, meanT, count
}

func TestHorizontalTemperatureGradientBenchmarks(t *testing.T) {
	t.Run("earth_like_1bar", func(t *testing.T) {
		p := PlanetInput{
			Kind:          "terrestrial",
			PlanetClass:   "Temperate Terrestrial World",
			A:             1.0,
			MassEarth:     1.0,
			RadiusEarth:   1.0,
			DensityGcm3:   5.51,
			GravityG:      1.0,
			RockFrac:      f64Ptr(1.0),
			IceFrac:       f64Ptr(0.0),
			TEq:           255.0,
			SurfaceTempK:  288.0,
			Albedo:        0.3,
			PressureBar:   f64Ptr(1.0),
			Gases:         map[string]float64{"N2": 0.78, "O2": 0.21, "CO2": 0.0004},
			Hydrosphere:   &HydrosphereInput{State: "liquid", Solvent: "H2O", CoveragePct: 71, Biosphere: "complex", LiqKm: 3.7},
			RotationHours: 24.0,
			AxialTiltDeg:  f64Ptr(23.4),
		}
		m := GeneratePlanetarySurfaceModel(p, nil, nil, nil, false)
		minT, maxT, meanT, n := sphericalMeanSeaLevelRange(t, m)
		if n == 0 {
			t.Fatalf("expected ocean/sea-level samples")
		}
		swing := maxT - minT
		t.Logf("Earth: min=%.2f K max=%.2f K swing=%.2f K mean=%.2f K (n=%d)", minT, maxT, swing, meanT, n)
		if swing < 35 || swing > 75 {
			t.Errorf("Earth sea-level swing %.2f K outside expected ~45-56 K band (tol 35-75 with weather waves)", swing)
		}
		if math.Abs(meanT-288.0) > 8.0 {
			t.Errorf("Earth area-weighted ocean mean %.2f K drifted too far from T_surf=288 K", meanT)
		}

		// Verify vertical lapse rate still cools high terrain relative to nearby sea-level climate.
		maxElev := -1.0
		maxElevT := 0.0
		for i := 0; i < gridSize; i++ {
			if m.VolcanoGrid[i] > 0.35 {
				continue
			}
			h := float64(m.Hypsometry[i])
			if h > maxElev {
				maxElev = h
				maxElevT = float64(m.TemperatureGrid[i])
			}
		}
		if maxElev > m.SeaLevelNormalized+0.25 && maxElevT >= maxT-10.0 {
			t.Errorf("expected high terrain (h=%.2f) to cool significantly via lapse rate (got %.2f K vs max sea %.2f K)", maxElev, maxElevT, maxT)
		}
	})

	t.Run("high_gh_temperate_3_58bar", func(t *testing.T) {
		p := PlanetInput{
			Kind:          "terrestrial",
			PlanetClass:   "Temperate Ocean World",
			A:             1.35,
			MassEarth:     1.4,
			RadiusEarth:   1.12,
			DensityGcm3:   5.5,
			GravityG:      1.12,
			RockFrac:      f64Ptr(0.95),
			IceFrac:       f64Ptr(0.05),
			TEq:           222.9,
			SurfaceTempK:  299.4,
			Albedo:        0.3,
			PressureBar:   f64Ptr(3.58),
			Gases:         map[string]float64{"N2": 0.72, "CO2": 0.27, "H2O": 0.01},
			Hydrosphere:   &HydrosphereInput{State: "liquid", Solvent: "H2O", CoveragePct: 75, Biosphere: "complex", LiqKm: 5.0},
			RotationHours: 28.0,
			AxialTiltDeg:  f64Ptr(18.0),
		}
		m := GeneratePlanetarySurfaceModel(p, nil, nil, nil, false)
		minT, maxT, meanT, n := sphericalMeanSeaLevelRange(t, m)
		if n == 0 {
			t.Fatalf("expected ocean/sea-level samples")
		}
		swing := maxT - minT
		t.Logf("High-GH 3.58 bar: min=%.2f K max=%.2f K swing=%.2f K mean=%.2f K (n=%d)", minT, maxT, swing, meanT, n)
		if maxT >= 312.0 {
			t.Errorf("High-GH temperate peak sea-level temp %.2f K must be < 312 K (no 376 K peak)", maxT)
		}
		if swing >= 35.0 {
			t.Errorf("High-GH temperate sea-level swing %.2f K should be flattened (< 35 K)", swing)
		}
	})

	t.Run("tidally_locked_venusian_co2_53_9bar", func(t *testing.T) {
		p := PlanetInput{
			Kind:          "terrestrial",
			PlanetClass:   "Venusian World",
			A:             0.42,
			MassEarth:     0.95,
			RadiusEarth:   0.98,
			DensityGcm3:   5.3,
			GravityG:      0.99,
			RockFrac:      f64Ptr(1.0),
			IceFrac:       f64Ptr(0.0),
			TEq:           384.8,
			SurfaceTempK:  766.5,
			Albedo:        0.35,
			PressureBar:   f64Ptr(53.9),
			Gases:         map[string]float64{"CO2": 0.96, "N2": 0.035, "SO2": 0.005},
			Hydrosphere:   &HydrosphereInput{State: "none", Solvent: "none", CoveragePct: 0, Biosphere: "none"},
			RotationHours: 800.0,
			SpinState:     "tidally_locked",
			AxialTiltDeg:  f64Ptr(1.0),
		}
		m := GeneratePlanetarySurfaceModel(p, nil, nil, nil, false)
		// Venusian world has no liquid; compare near-mean-elevation points across day/night hemisphere.
		minT := math.Inf(1)
		maxT := math.Inf(-1)
		for y := 0; y < gridHeight; y++ {
			for x := 0; x < gridWidth; x++ {
				idx := y*gridWidth + x
				if m.VolcanoGrid[idx] > 0.35 {
					continue
				}
				h := float64(m.Hypsometry[idx])
				if math.Abs(h-m.SeaLevelNormalized) > 0.02 {
					continue
				}
				temp := float64(m.TemperatureGrid[idx])
				if temp < minT {
					minT = temp
				}
				if temp > maxT {
					maxT = temp
				}
			}
		}
		swing := maxT - minT
		t.Logf("Venusian 53.9 bar CO2: min=%.2f K max=%.2f K swing=%.2f K", minT, maxT, swing)
		if swing >= 10.0 {
			t.Errorf("Thick tidally locked Venusian CO2 day-night swing %.2f K must be < 10 K (not 689 K)", swing)
		}
		if math.Abs((minT+maxT)*0.5-766.5) > 10.0 {
			t.Errorf("Venusian midpoint %.2f K drifted from T_surf=766.5 K", (minT+maxT)*0.5)
		}
	})

	t.Run("hycean_h2_ocean_9_4bar", func(t *testing.T) {
		p := PlanetInput{
			Kind:          "terrestrial",
			PlanetClass:   "Hycean Ocean World",
			A:             4.2,
			MassEarth:     2.4,
			RadiusEarth:   1.45,
			DensityGcm3:   4.3,
			GravityG:      1.14,
			RockFrac:      f64Ptr(0.5),
			IceFrac:       f64Ptr(0.5),
			TEq:           57.0,
			SurfaceTempK:  222.0,
			Albedo:        0.3,
			PressureBar:   f64Ptr(9.4),
			Gases:         map[string]float64{"H2": 0.67, "He": 0.25, "H2O": 0.05, "CH4": 0.03},
			Hydrosphere:   &HydrosphereInput{State: "liquid", Solvent: "H2O", CoveragePct: 99, Biosphere: "microbial", LiqKm: 25.0},
			RotationHours: 20.0,
			AxialTiltDeg:  f64Ptr(10.0),
		}
		m := GeneratePlanetarySurfaceModel(p, nil, nil, nil, false)
		minT, maxT, meanT, n := sphericalMeanSeaLevelRange(t, m)
		if n == 0 {
			t.Fatalf("expected ocean/sea-level samples")
		}
		swing := maxT - minT
		t.Logf("Hycean 9.4 bar 67%% H2: min=%.2f K max=%.2f K swing=%.2f K mean=%.2f K (n=%d)", minT, maxT, swing, meanT, n)
		if swing >= 3.0 {
			t.Errorf("Massive H2-rich Hycean swing %.2f K must be < 3 K (nearly isothermal)", swing)
		}
		if math.Abs(meanT-222.0) > 2.0 {
			t.Errorf("Hycean mean %.2f K drifted from T_surf=222 K", meanT)
		}
	})
}

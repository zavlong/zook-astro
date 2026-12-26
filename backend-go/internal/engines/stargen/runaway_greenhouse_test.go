package stargen

import (
	"strings"
	"testing"
)

func TestRunawayGreenhousePhysics(t *testing.T) {
	masses := []float64{0.45, 0.65, 0.85, 1.0, 1.15, 1.35}
	ages := []float64{2.0, 3.5, 4.6, 6.2, 8.0}
	fehs := []float64{-0.3, -0.1, 0.0, 0.15, 0.3}

	var venusian, sulfur, hotWaterSurvivors int
	var survivorExamples []string

	const numSystems = 240
	for i := 0; i < numSystems; i++ {
		seed := int64(10000 + i*137)
		age := ages[(i/len(masses))%len(ages)]
		res := Generate(StarGenParams{
			SysMass:    masses[i%len(masses)],
			Age:        age,
			FeH:        fehs[(i/(len(masses)*len(ages)))%len(fehs)],
			ForcedMult: "1",
			Seed:       &seed,
		})
		for _, z := range res.Zones {
			for _, bb := range z.Bodies {
				if bb.Kind != "planet" || bb.Planet == nil {
					continue
				}
				p := bb.Planet
				if p.GasFrac >= 0.015 || p.MassEarth >= 15 {
					continue
				}
				clsLow := strings.ToLower(p.PlanetClass)
				if strings.Contains(clsLow, "venusian") {
					venusian++
				} else if strings.Contains(clsLow, "sulfuric") || strings.Contains(clsLow, "so2") {
					sulfur++
				}
				hasH2OOcean := p.Hydrosphere != nil &&
					p.Hydrosphere.CoveragePct != nil &&
					*p.Hydrosphere.CoveragePct > 0 &&
					strings.Contains(p.Hydrosphere.Solvent, "H2O")
				if hasH2OOcean && age >= 1.0 && !strings.Contains(clsLow, "greenhouse water") &&
					(p.TEq >= 305.0 || (p.TEq >= 295.0 && p.SurfaceTempK >= 345.0)) {
					hotWaterSurvivors++
					if len(survivorExamples) < 10 {
						survivorExamples = append(survivorExamples, p.PlanetClass)
					}
				}
			}
		}
	}

	t.Logf("240 systems runaway summary: venusian=%d sulfur=%d hotWaterSurvivors=%d", venusian, sulfur, hotWaterSurvivors)
	if hotWaterSurvivors > 0 {
		t.Fatalf("expected 0 mature aquatic worlds past runaway threshold (TEq>=305K or TEq>=295K & Tsurf>=345K), got %d (%v)", hotWaterSurvivors, survivorExamples)
	}
	if venusian < 45 {
		t.Fatalf("expected >= 45 Venusian runaway greenhouse worlds across 240 systems, got %d", venusian)
	}
}

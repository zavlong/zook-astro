package stargen

import (
	"strings"
	"testing"
)

func TestAridTerrestrialDistribution(t *testing.T) {
	masses := []float64{0.45, 0.65, 0.85, 1.0, 1.15, 1.35}
	ages := []float64{2.0, 3.5, 4.6, 6.2, 8.0}
	fehs := []float64{-0.3, -0.1, 0.0, 0.15, 0.3}

	var totalRocky, atmoRocky, aridModerate, aquaticTerr, oceanWorlds, venusian, sulfur, barren int
	classCounts := make(map[string]int)

	const numSystems = 240
	for i := 0; i < numSystems; i++ {
		seed := int64(10000 + i*137)
		res := Generate(StarGenParams{
			SysMass:    masses[i%len(masses)],
			Age:        ages[(i/len(masses))%len(ages)],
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
				totalRocky++
				classCounts[p.PlanetClass]++

				hasAtmo := p.PressureBar != nil && *p.PressureBar >= 0.20
				if !hasAtmo {
					barren++
					continue
				}
				atmoRocky++

				hasSurfaceLiquid := p.Hydrosphere != nil && p.Hydrosphere.CoveragePct != nil && *p.Hydrosphere.CoveragePct > 0
				covPct := 0
				solvent := ""
				if p.Hydrosphere != nil {
					solvent = p.Hydrosphere.Solvent
					if p.Hydrosphere.CoveragePct != nil {
						covPct = *p.Hydrosphere.CoveragePct
					}
				}
				clsLow := strings.ToLower(p.PlanetClass)
				isMolten := strings.Contains(clsLow, "molten")
				isVenus := strings.Contains(clsLow, "venusian")
				isGreen := strings.Contains(clsLow, "greenhouse")
				isSulf := strings.Contains(clsLow, "sulfuric") || strings.Contains(clsLow, "so2")

				if isVenus {
					venusian++
				} else if isSulf {
					sulfur++
				} else if hasSurfaceLiquid && strings.Contains(solvent, "H2O") && covPct == 100 {
					oceanWorlds++
				} else if hasSurfaceLiquid && strings.Contains(solvent, "H2O") && covPct < 100 {
					aquaticTerr++
				} else if !hasSurfaceLiquid && p.IceFrac < 0.015 && !isMolten && !isVenus && !isGreen && *p.PressureBar >= 0.20 && *p.PressureBar <= 3.0 {
					aridModerate++
				}
			}
		}
	}

	aridShare := 0.0
	aqShare := 0.0
	if atmoRocky > 0 {
		aridShare = 100.0 * float64(aridModerate) / float64(atmoRocky)
		aqShare = 100.0 * float64(aquaticTerr) / float64(atmoRocky)
	}
	t.Logf("240 systems summary: totalRocky=%d barrenOrThin=%d atmoRocky(>=0.2bar)=%d", totalRocky, barren, atmoRocky)
	t.Logf("  aridModerate(0.2-3.0bar,dry)=%d (%.1f%%) aquaticTerr=%d (%.1f%%) oceanWorlds=%d venusian=%d sulfur=%d",
		aridModerate, aridShare, aquaticTerr, aqShare, oceanWorlds, venusian, sulfur)

	if aridModerate < 35 || aridShare < 18.0 || aridShare > 45.0 {
		t.Fatalf("expected >= 35 arid moderate-atmo worlds and 18-45%% share, got %d (%.1f%%)", aridModerate, aridShare)
	}
	if aquaticTerr < 13 || aqShare < 4.5 {
		t.Fatalf("expected >= 13 aquatic terrestrial worlds and >= 4.5%% share, got %d (%.1f%%)", aquaticTerr, aqShare)
	}
}

package stargen

import (
	"strings"
	"testing"
)

type spectralBucket struct {
	name   string
	masses []float64
	ages   []float64
}

func measureSpectralBucket(b spectralBucket, numSystems int) (habSys, bioSys, multiSys, aqTerr int) {
	fehs := []float64{-0.3, -0.1, 0.0, 0.15, 0.3}
	for i := 0; i < numSystems; i++ {
		seed := int64(50000 + i*193 + len(b.name)*97)
		res := Generate(StarGenParams{
			SysMass:    b.masses[i%len(b.masses)],
			Age:        b.ages[(i/len(b.masses))%len(b.ages)],
			FeH:        fehs[(i/(len(b.masses)*len(b.ages)))%len(fehs)],
			ForcedMult: "1",
			Seed:       &seed,
		})
		hasHab := false
		hasBio := false
		hasMulti := false
		for _, z := range res.Zones {
			for _, bb := range z.Bodies {
				if bb.Kind != "planet" || bb.Planet == nil {
					continue
				}
				p := bb.Planet
				if p.Hydrosphere != nil {
					sol := p.Hydrosphere.Solvent
					cov := 0
					if p.Hydrosphere.CoveragePct != nil {
						cov = *p.Hydrosphere.CoveragePct
					}
					if cov > 0 && (strings.Contains(sol, "H2O") || strings.Contains(sol, "NH3")) {
						if p.SurfaceTempK >= 175 && p.SurfaceTempK <= 345 {
							hasHab = true
						}
						if strings.Contains(sol, "H2O") && cov < 100 && p.SurfaceTempK >= 250 && p.SurfaceTempK <= 340 {
							aqTerr++
						}
					}
					if p.Hydrosphere.Biosphere != nil && *p.Hydrosphere.Biosphere != "" {
						hasBio = true
						hasHab = true
						if strings.Contains(*p.Hydrosphere.Biosphere, "Multicellular") {
							hasMulti = true
						}
					}
				}
				for _, m := range p.Moons {
					if m.Hydrosphere != nil {
						sol := m.Hydrosphere.Solvent
						cov := 0
						if m.Hydrosphere.CoveragePct != nil {
							cov = *m.Hydrosphere.CoveragePct
						}
						if cov > 0 && (strings.Contains(sol, "H2O") || strings.Contains(sol, "NH3")) && m.SurfaceTempK >= 175 && m.SurfaceTempK <= 345 {
							hasHab = true
						}
						if m.Hydrosphere.Biosphere != nil && *m.Hydrosphere.Biosphere != "" {
							hasBio = true
							hasHab = true
							if strings.Contains(*m.Hydrosphere.Biosphere, "Multicellular") {
								hasMulti = true
							}
						}
					}
				}
			}
		}
		if hasHab {
			habSys++
		}
		if hasBio {
			bioSys++
		}
		if hasMulti {
			multiSys++
		}
	}
	return habSys, bioSys, multiSys, aqTerr
}

func TestFGKHabitabilityDistribution(t *testing.T) {
	const n = 500
	buckets := []spectralBucket{
		{name: "F", masses: []float64{1.20, 1.25, 1.30, 1.35}, ages: []float64{1.5, 2.2, 3.0, 3.8}},
		{name: "G", masses: []float64{0.92, 0.96, 1.00, 1.04}, ages: []float64{2.5, 4.0, 5.5, 7.5}},
		{name: "K", masses: []float64{0.60, 0.68, 0.75, 0.82}, ages: []float64{3.0, 5.0, 7.2, 9.5}},
		{name: "M", masses: []float64{0.20, 0.28, 0.36, 0.45}, ages: []float64{3.0, 5.0, 7.2, 9.5}},
	}

	rates := make(map[string]float64)
	bioRates := make(map[string]float64)
	var fgkHab, fgkBio, fgkMulti, fgkAq int

	for _, b := range buckets {
		hab, bio, multi, aq := measureSpectralBucket(b, n)
		habPct := 100.0 * float64(hab) / float64(n)
		bioPct := 100.0 * float64(bio) / float64(n)
		multiPct := 100.0 * float64(multi) / float64(n)
		rates[b.name] = habPct
		bioRates[b.name] = bioPct
		if b.name != "M" {
			fgkHab += hab
			fgkBio += bio
			fgkMulti += multi
			fgkAq += aq
		}
		t.Logf("%s-type (%d sys): habitable=%d (%.1f%%) biosphere=%d (%.1f%%) multicellular=%d (%.1f%%) aqTerrWorlds=%d",
			b.name, n, hab, habPct, bio, bioPct, multi, multiPct, aq)
	}

	fgkHabPct := 100.0 * float64(fgkHab) / float64(n*3)
	fgkBioPct := 100.0 * float64(fgkBio) / float64(n*3)
	fgkMultiPct := 100.0 * float64(fgkMulti) / float64(n*3)
	t.Logf("FGK aggregate (%d sys): habitable=%d (%.1f%%) biosphere=%d (%.1f%%) multicellular=%d (%.1f%%) aqTerrWorlds=%d",
		n*3, fgkHab, fgkHabPct, fgkBio, fgkBioPct, fgkMulti, fgkMultiPct, fgkAq)

	if fgkHabPct <= rates["M"] {
		t.Fatalf("expected FGK habitable rate (%.1f%%) > M-dwarf rate (%.1f%%)", fgkHabPct, rates["M"])
	}
	if fgkBioPct <= bioRates["M"] {
		t.Fatalf("expected FGK biosphere rate (%.1f%%) > M-dwarf rate (%.1f%%)", fgkBioPct, bioRates["M"])
	}
	for _, cls := range []string{"F", "G", "K"} {
		if bioRates[cls] <= bioRates["M"] {
			t.Fatalf("expected %s-type biosphere rate (%.1f%%) > M-dwarf rate (%.1f%%)", cls, bioRates[cls], bioRates["M"])
		}
	}
	if rates["F"] <= rates["M"] || rates["G"] <= rates["M"] {
		t.Fatalf("expected F (%.1f%%) and G (%.1f%%) habitable rates > M-dwarf (%.1f%%)", rates["F"], rates["G"], rates["M"])
	}
	if rates["K"] < 14.0 {
		t.Fatalf("expected K-type habitable rate >= 14%%, got %.1f%%", rates["K"])
	}
	if fgkHabPct < 18.0 || fgkHabPct > 35.0 {
		t.Fatalf("expected FGK habitable rate in [18%%, 35%%], got %.1f%%", fgkHabPct)
	}
}

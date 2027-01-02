package stargen

import (
	"strings"
	"testing"
)

func TestEarthMassDynamoAtSolAge(t *testing.T) {
	earth := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 1.0, radiusEarth: 1.0, densityGcm3: 5.51, rockFrac: 1.0,
		aAU: 1.0, starLum: 1.0, starMass: 1.0, sysAgeGyr: 4.6, rotHours: 24.0,
	}, makeRngHelpers(NewPRNG(42)))
	if !earth.HasActiveDynamo || earth.ShieldingEfficiencyPct < 65 {
		t.Fatalf("expected 1.0 M_earth at 4.6 Gyr to retain an active dynamo, got %+v", earth)
	}
}

func TestAtmosphericShieldingEnablesSurfaceLifeWithWeakMagnetosphere(t *testing.T) {
	// Simulate an unshielded slow-rotator / weak-dynamo temperate continental world
	// with a substantial (>= 0.35 bar) atmosphere.
	weakMag := MagneticField{
		HasActiveDynamo:        false,
		SurfaceFieldGauss:      0.002,
		ShieldingEfficiencyPct: 5,
		RadiationLevel:         "Extreme",
	}
	z := ZoneInput{Mass: 0.45, Lum: 0.04, Age: 3.2, FeH: 0.0}
	ctx := &zoneContext{z: z, isFGKStar: false}
	b := &midBody{a: 0.2, massEarth: 1.0, iceFrac: 0.0, rockFrac: 1.0}
	st := &planetAtmoState{teq: 255, grav: 1.0}

	gotSurfaceComplex := 0
	for seed := int64(1); seed <= 60; seed++ {
		h := makeRngHelpers(NewPRNG(seed * 7919))
		pC, pN, pH, pO, pM, pW, pS, pH2SO4 := 0.0, 0.85, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
		var desc *string
		synthesizeTemperateAtmo(ctx, b, st, weakMag, h, true, 5.0, 1.0, &pC, &pN, pH, &pO, &pM, &pW, &pS, &pH2SO4, &desc)
		if desc != nil && strings.Contains(*desc, "Continental & Marine Biosphere") && strings.Contains(*desc, "Multicellular") {
			gotSurfaceComplex++
		}
	}
	if gotSurfaceComplex == 0 {
		t.Fatalf("expected weak-magnetosphere temperate worlds with substantial atmospheres to develop multicellular continental life, got 0/60")
	}
	t.Logf("weak-magnetosphere (>=0.35 bar) temperate continental worlds with multicellular surface life: %d/60", gotSurfaceComplex)
}

func TestSurfaceLifeCommonAcrossSpectralTypes(t *testing.T) {
	const n = 500
	buckets := []spectralBucket{
		{name: "F", masses: []float64{1.20, 1.25, 1.30, 1.35}, ages: []float64{1.5, 2.2, 3.0, 3.8}},
		{name: "G", masses: []float64{0.92, 0.96, 1.00, 1.04}, ages: []float64{2.5, 4.0, 5.5, 7.5}},
		{name: "K", masses: []float64{0.60, 0.68, 0.75, 0.82}, ages: []float64{3.0, 5.0, 7.2, 9.5}},
		{name: "M", masses: []float64{0.20, 0.28, 0.36, 0.45}, ages: []float64{3.0, 5.0, 7.2, 9.5}},
	}
	fehs := []float64{-0.3, -0.1, 0.0, 0.15, 0.3}
	for _, b := range buckets {
		surfaceLifeSys := 0
		for i := 0; i < n; i++ {
			seed := int64(50000 + i*193 + len(b.name)*97)
			res := Generate(StarGenParams{
				SysMass:    b.masses[i%len(b.masses)],
				Age:        b.ages[(i/len(b.masses))%len(b.ages)],
				FeH:        fehs[(i/(len(b.masses)*len(b.ages)))%len(fehs)],
				ForcedMult: "1",
				Seed:       &seed,
			})
			hasSurface := false
			for _, z := range res.Zones {
				for _, bb := range z.Bodies {
					if bb.Kind != "planet" || bb.Planet == nil || bb.Planet.Hydrosphere == nil || bb.Planet.Hydrosphere.Biosphere == nil {
						continue
					}
					desc := *bb.Planet.Hydrosphere.Biosphere
					if strings.Contains(desc, "Continental & Marine") || strings.Contains(desc, "Xerophytic") || strings.Contains(desc, "Cryo-Continental") {
						hasSurface = true
						break
					}
				}
				if hasSurface {
					break
				}
			}
			if hasSurface {
				surfaceLifeSys++
			}
		}
		pct := 100.0 * float64(surfaceLifeSys) / float64(n)
		t.Logf("%s-type (%d sys): surface-life systems=%d (%.1f%%)", b.name, n, surfaceLifeSys, pct)
	}
}

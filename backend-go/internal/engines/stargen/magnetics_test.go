package stargen

import (
	"math"
	"testing"
)

func TestMagnetosphereAuroralOvalAndDipoleTilt(t *testing.T) {
	checkOval := func(name string, mf MagneticField) {
		t.Helper()
		want := clamp(math.Acos(math.Sqrt(1.0/math.Max(1.15, mf.MagnetopauseRadiusRp)))*180.0/math.Pi, 35.0, 84.5)
		if math.Abs(mf.AuroralOvalLatDeg-want) > 0.2 {
			t.Fatalf("%s: AuroralOvalLatDeg=%.2f want=%.2f (Rmp=%.2f)", name, mf.AuroralOvalLatDeg, want, mf.MagnetopauseRadiusRp)
		}
	}

	earth := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 1.0, radiusEarth: 1.0, densityGcm3: 5.51, rockFrac: 1.0,
		aAU: 1.0, starLum: 1.0, starMass: 1.0, sysAgeGyr: 3.5, rotHours: 24.0,
	}, makeRngHelpers(NewPRNG(12345)))
	if !earth.HasActiveDynamo || earth.AuroralOvalLatDeg < 60.0 || earth.AuroralOvalLatDeg > 78.0 {
		t.Fatalf("unexpected Earth-like magnetosphere: %+v", earth)
	}
	checkOval("earth", earth)
	if earth.DipoleTiltDeg < 4.5 || earth.DipoleTiltDeg > 21.5 {
		t.Fatalf("unexpected Earth-like DipoleTiltDeg=%.2f", earth.DipoleTiltDeg)
	}
	if earth.AuroraPowerIndex <= 0.15 {
		t.Fatalf("expected active terrestrial aurora power index, got %.2f", earth.AuroraPowerIndex)
	}

	weakTerr := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 0.35, radiusEarth: 0.72, densityGcm3: 5.2, rockFrac: 1.0,
		aAU: 0.22, starLum: 0.5, starMass: 0.8, sysAgeGyr: 0.8, rotHours: 36.0,
	}, makeRngHelpers(NewPRNG(67890)))
	if !weakTerr.HasActiveDynamo {
		t.Fatalf("expected weak terrestrial active dynamo, got %+v", weakTerr)
	}
	checkOval("weakTerr", weakTerr)
	if weakTerr.AuroralOvalLatDeg >= earth.AuroralOvalLatDeg {
		t.Fatalf("expected compressed weak terrestrial oval (%.1f) equatorward of Earth (%.1f)",
			weakTerr.AuroralOvalLatDeg, earth.AuroralOvalLatDeg)
	}

	jovian := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 317.8, radiusEarth: 11.2, densityGcm3: 1.33, gasFrac: 0.92,
		aAU: 5.2, starLum: 1.0, starMass: 1.0, sysAgeGyr: 4.5, rotHours: 9.9,
	}, makeRngHelpers(NewPRNG(54321)))
	if !jovian.HasActiveDynamo || jovian.AuroralOvalLatDeg < 76.0 {
		t.Fatalf("unexpected Jovian magnetosphere: %+v", jovian)
	}
	checkOval("jovian", jovian)
	if jovian.DipoleTiltDeg < 1.5 || jovian.DipoleTiltDeg > 11.0 {
		t.Fatalf("unexpected Jovian DipoleTiltDeg=%.2f", jovian.DipoleTiltDeg)
	}

	iceGiant := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 15.0, radiusEarth: 3.9, densityGcm3: 1.6, iceFrac: 0.65, gasFrac: 0.1,
		aAU: 19.0, starLum: 1.0, starMass: 1.0, sysAgeGyr: 4.5, rotHours: 16.0,
	}, makeRngHelpers(NewPRNG(777)))
	if iceGiant.DipoleTiltDeg < 32.0 || iceGiant.DipoleTiltDeg > 58.0 {
		t.Fatalf("expected off-axis multipolar ice giant DipoleTiltDeg in [32,58], got %.2f", iceGiant.DipoleTiltDeg)
	}

	extinct := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 0.11, radiusEarth: 0.53, densityGcm3: 3.93, rockFrac: 1.0,
		aAU: 1.52, starLum: 1.0, starMass: 1.0, sysAgeGyr: 4.5, rotHours: 24.6,
	}, makeRngHelpers(NewPRNG(999)))
	if extinct.HasActiveDynamo || extinct.AuroraPowerIndex != 0 || extinct.AuroralOvalLatDeg != 0 || extinct.DipoleTiltDeg != 0 {
		t.Fatalf("expected extinct unshielded core to have zero aurora/tilt, got %+v", extinct)
	}
}

func TestWindStripPenalty(t *testing.T) {
	shielded := MagneticField{MagnetopauseRadiusRp: 9.8, ShieldingEfficiencyPct: 92}
	if p := computeWindStripPenalty(shielded, 1.0, 4.5, false); p != 1.0 {
		t.Fatalf("expected shielded planet penalty=1.0, got %.4f", p)
	}

	compressed := MagneticField{MagnetopauseRadiusRp: 2.8, ShieldingEfficiencyPct: 70}
	unshielded := MagneticField{MagnetopauseRadiusRp: 1.0, ShieldingEfficiencyPct: 4}
	pComp := computeWindStripPenalty(compressed, 2.0, 2.0, false)
	pUnsh := computeWindStripPenalty(unshielded, 2.0, 2.0, false)
	pHost := computeWindStripPenalty(unshielded, 2.0, 2.0, true)

	if pComp <= 1.0 {
		t.Fatalf("expected compressed magnetosphere penalty > 1.0, got %.4f", pComp)
	}
	if pUnsh <= pComp {
		t.Fatalf("expected unshielded penalty (%.4f) > compressed (%.4f)", pUnsh, pComp)
	}
	if pHost != 1.0 {
		t.Fatalf("expected host-protected moon penalty=1.0, got %.4f", pHost)
	}
}

func TestMoonHostMagnetosphereShieldingAndVacuumAurora(t *testing.T) {
	z := ZoneInput{Mass: 1.0, Lum: 1.0, Age: 4.5, FeH: 0.0}
	ctx := &zoneContext{z: z, isFGKStar: true}
	host := &midBody{a: 5.2, massEarth: 317.8, iceFrac: 0.0, gasFrac: 0.92}

	// Non-dynamo moon orbiting inside host gas giant's magnetosphere (12 Rp < 45 Rp)
	inMag := computePlanetaryMagneticField(magneticFieldParams{
		massEarth: 0.015, radiusEarth: 0.28, densityGcm3: 3.5, rockFrac: 1.0,
		aAU: 5.2, starLum: 1.0, starMass: 1.0, sysAgeGyr: 4.5, rotHours: 42.0,
		isMoon: true, tidalW: 0.1, hostPlanetMassEarth: 317.8,
		hostMagnetopauseRp: 45.0, hostSurfaceFieldGauss: 4.5, moonOrbitRp: 12.0,
	}, makeRngHelpers(NewPRNG(42)))
	if inMag.HasActiveDynamo {
		t.Fatalf("expected passive moon without tidal dynamo")
	}
	if inMag.AuroraDescription != "Host-Magnetosphere Plasma Arcs" {
		t.Fatalf("expected host-magnetosphere aurora desc, got %q", inMag.AuroraDescription)
	}
	if inMag.ShieldingEfficiencyPct < 42 || inMag.ShieldingEfficiencyPct > 68 {
		t.Fatalf("expected host-shielded efficiency in [42,68], got %d", inMag.ShieldingEfficiencyPct)
	}
	if inMag.AuroraPowerIndex <= 0.15 {
		t.Fatalf("expected positive host-driven aurora power index, got %.2f", inMag.AuroraPowerIndex)
	}
	if inMag.AuroralOvalLatDeg < 52.0 || inMag.AuroralOvalLatDeg > 76.0 {
		t.Fatalf("expected host-driven oval lat in [52,76], got %.1f", inMag.AuroralOvalLatDeg)
	}

	// Tiny vacuum moon outside host magnetosphere should end with AuroraPowerIndex == 0
	noMagHost := MagneticField{MagnetopauseRadiusRp: 1.0, ShieldingEfficiencyPct: 5}
	vacMoon := buildSingleMoon(ctx, host, 0, 1, 0.0001, 25.0, 0.001, 0.5, "Disk", 11.2, 120.0, 120.0, 1.0, true, noMagHost, makeRngHelpers(NewPRNG(99)))
	if vacMoon.PressureBar == nil || *vacMoon.PressureBar < 0.00005 {
		if vacMoon.MagneticField == nil || vacMoon.MagneticField.AuroraPowerIndex != 0 {
			t.Fatalf("expected vacuum moon AuroraPowerIndex=0, got %+v", vacMoon.MagneticField)
		}
	}
}

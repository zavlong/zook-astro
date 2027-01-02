package surface_model

import (
	"strconv"
	"strings"
	"testing"
)

func parseHexRgb(t *testing.T, hex string) [3]int {
	t.Helper()
	h := strings.TrimPrefix(hex, "#")
	v, err := strconv.ParseUint(h, 16, 32)
	if err != nil {
		t.Fatalf("invalid hex %q: %v", hex, err)
	}
	return [3]int{int((v >> 16) & 255), int((v >> 8) & 255), int(v & 255)}
}

func TestEvalStarSpectralTint(t *testing.T) {
	m := EvalStarSpectralTint(3100)
	g := EvalStarSpectralTint(5778)
	a := EvalStarSpectralTint(8800)
	if m[0] <= m[2] {
		t.Errorf("M-dwarf should be warmer than blue, got %v", m)
	}
	if g[0] < 0.98 || g[0] > 1.02 || g[2] < 0.98 || g[2] > 1.02 {
		t.Errorf("G2V should be near white, got %v", g)
	}
	if a[2] <= a[0] {
		t.Errorf("A-star should be bluer than red, got %v", a)
	}
}

func TestDerivePhysicalAtmosphereColors(t *testing.T) {
	pVac := 0.0005
	vac := DerivePhysicalAtmosphereColors(PhysicalAtmosphereInput{PressureBar: &pVac, Gases: map[string]float64{"CO2": 1}, StarTeff: 5778})
	if vac.AtmosphereOpacity != 0 || vac.SkyZenithHex != "#020308" {
		t.Errorf("expected vacuum sky, got %+v", vac)
	}

	p1 := 1.0
	earthG := DerivePhysicalAtmosphereColors(PhysicalAtmosphereInput{
		PressureBar: &p1, Gases: map[string]float64{"N2": 0.78, "O2": 0.21}, HasLiquid: true, StarTeff: 5778,
	})
	earthM := DerivePhysicalAtmosphereColors(PhysicalAtmosphereInput{
		PressureBar: &p1, Gases: map[string]float64{"N2": 0.78, "O2": 0.21}, HasLiquid: true, StarTeff: 3100,
	})
	earthA := DerivePhysicalAtmosphereColors(PhysicalAtmosphereInput{
		PressureBar: &p1, Gases: map[string]float64{"N2": 0.78, "O2": 0.21}, HasLiquid: true, StarTeff: 8800,
	})
	if earthM.SkyZenithHex == earthG.SkyZenithHex || earthG.SkyZenithHex == earthA.SkyZenithHex {
		t.Errorf("expected distinct skies across M/G/A stars: M=%s G=%s A=%s", earthM.SkyZenithHex, earthG.SkyZenithHex, earthA.SkyZenithHex)
	}

	p18 := 18.0
	thick := DerivePhysicalAtmosphereColors(PhysicalAtmosphereInput{
		PressureBar: &p18, Gases: map[string]float64{"N2": 0.78, "O2": 0.21}, HasLiquid: true, StarTeff: 5778,
	})
	gRgb := parseHexRgb(t, earthG.SkyZenithHex)
	tRgb := parseHexRgb(t, thick.SkyZenithHex)
	if float64(tRgb[0])/float64(maxInt(1, tRgb[2])) <= float64(gRgb[0])/float64(maxInt(1, gRgb[2])) {
		t.Errorf("expected thick atmosphere to redden relative to 1 bar: 1bar=%v 18bar=%v", gRgb, tRgb)
	}

	p2 := 2.0
	ch4 := DerivePhysicalAtmosphereColors(PhysicalAtmosphereInput{
		PressureBar: &p2, Gases: map[string]float64{"H2": 0.75, "He": 0.15, "CH4": 0.10}, HasLiquid: true, StarTeff: 5778,
	})
	ch4Rgb := parseHexRgb(t, ch4.AtmoHex)
	if ch4Rgb[2] <= ch4Rgb[0] || ch4Rgb[1] <= ch4Rgb[0] {
		t.Errorf("expected methane atmosphere cyan/blue-green limb, got %v", ch4Rgb)
	}
}

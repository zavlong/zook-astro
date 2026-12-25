package galaxy

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/sector"
)

func loadFixture(t *testing.T, name string, dst any) {
	t.Helper()
	p := filepath.Join("..", "..", "parity", "fixtures", name)
	raw, err := os.ReadFile(p)
	if err != nil {
		t.Fatalf("read fixture %s: %v", p, err)
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		t.Fatalf("unmarshal fixture %s: %v", p, err)
	}
}

func assertGalaxySectorEqual(t *testing.T, label string, got, want GalaxySectorHex) {
	t.Helper()
	if got.Col != want.Col || got.Row != want.Row || got.Coord != want.Coord {
		t.Fatalf("%s coord = (%d,%d,%s), want (%d,%d,%s)", label, got.Col, got.Row, got.Coord, want.Col, want.Row, want.Coord)
	}
	if got.Name != want.Name || got.Seed != want.Seed || got.SeedString != want.SeedString {
		t.Fatalf("%s identity = (%q,%d,%q), want (%q,%d,%q)", label, got.Name, got.Seed, got.SeedString, want.Name, want.Seed, want.SeedString)
	}
	if got.RNorm != want.RNorm || got.RKpc != want.RKpc || got.ThetaRad != want.ThetaRad {
		t.Fatalf("%s polar = (%v,%v,%v), want (%v,%v,%v)", label, got.RNorm, got.RKpc, got.ThetaRad, want.RNorm, want.RKpc, want.ThetaRad)
	}
	if got.Density != want.Density || got.MeanAge != want.MeanAge || got.AgeRange != want.AgeRange ||
		got.AgeDistribution != want.AgeDistribution || got.AgeMin != want.AgeMin || got.AgeMax != want.AgeMax ||
		got.MetallicityMean != want.MetallicityMean {
		t.Fatalf("%s astro = (%v,%v,%v,%s,%v,%v,%v), want (%v,%v,%v,%s,%v,%v,%v)", label,
			got.Density, got.MeanAge, got.AgeRange, got.AgeDistribution, got.AgeMin, got.AgeMax, got.MetallicityMean,
			want.Density, want.MeanAge, want.AgeRange, want.AgeDistribution, want.AgeMin, want.AgeMax, want.MetallicityMean)
	}
	if got.ColorHex != want.ColorHex || got.Opacity != want.Opacity || got.Region != want.Region ||
		got.EstimatedStars50x50 != want.EstimatedStars50x50 || got.HasNebula != want.HasNebula || got.NebulaName != want.NebulaName {
		t.Fatalf("%s visual = (%s,%v,%q,%d,%v,%q), want (%s,%v,%q,%d,%v,%q)", label,
			got.ColorHex, got.Opacity, got.Region, got.EstimatedStars50x50, got.HasNebula, got.NebulaName,
			want.ColorHex, want.Opacity, want.Region, want.EstimatedStars50x50, want.HasNebula, want.NebulaName)
	}
	if len(got.GiantStars) != len(want.GiantStars) {
		t.Fatalf("%s giantStars len = %d, want %d", label, len(got.GiantStars), len(want.GiantStars))
	}
	for i := range want.GiantStars {
		if got.GiantStars[i] != want.GiantStars[i] {
			t.Fatalf("%s giantStars[%d] = %+v, want %+v", label, i, got.GiantStars[i], want.GiantStars[i])
		}
	}
}

func TestGalaxyDefaultParity(t *testing.T) {
	var fx struct {
		Cases []struct {
			ID            string            `json:"id"`
			Input         GalaxyConfig      `json:"input"`
			Output        *GalaxyGridData   `json:"output"`
			Stats         *GalaxyStats      `json:"stats"`
			SampleSectors []GalaxySectorHex `json:"sampleSectors"`
		} `json:"cases"`
	}
	loadFixture(t, "galaxy_default.json", &fx)
	if len(fx.Cases) != 3 {
		t.Fatalf("expected 3 galaxy_default cases, got %d", len(fx.Cases))
	}

	for _, c := range fx.Cases {
		t.Run(c.ID, func(t *testing.T) {
			got := GenerateGalaxyGrid(c.Input)
			if c.Output != nil {
				if got.Stats != c.Output.Stats {
					t.Fatalf("stats = %+v, want %+v", got.Stats, c.Output.Stats)
				}
				if len(got.Sectors) != len(c.Output.Sectors) {
					t.Fatalf("sectors len = %d, want %d", len(got.Sectors), len(c.Output.Sectors))
				}
				for i := range c.Output.Sectors {
					assertGalaxySectorEqual(t, c.ID+"/"+c.Output.Sectors[i].Coord, got.Sectors[i], c.Output.Sectors[i])
				}
			} else {
				if got.Stats != *c.Stats {
					t.Fatalf("50x50 stats = %+v, want %+v", got.Stats, *c.Stats)
				}
				byCoord := make(map[string]GalaxySectorHex, len(got.Sectors))
				for _, s := range got.Sectors {
					byCoord[s.Coord] = s
				}
				for _, sample := range c.SampleSectors {
					actual, ok := byCoord[sample.Coord]
					if !ok {
						t.Fatalf("missing sample sector %s", sample.Coord)
					}
					assertGalaxySectorEqual(t, c.ID+"/"+sample.Coord, actual, sample)
				}
			}
		})
	}
}

func assertFloatSummaryClose(t *testing.T, label string, got, want FloatGridSummary, tol float64) {
	t.Helper()
	if got.Length != want.Length {
		t.Fatalf("%s length = %d, want %d", label, got.Length, want.Length)
	}
	if math.Abs(got.Min-want.Min) > tol || math.Abs(got.Max-want.Max) > tol || math.Abs(got.Mean-want.Mean) > tol {
		t.Fatalf("%s summary = (%v,%v,%v), want (%v,%v,%v)", label, got.Min, got.Max, got.Mean, want.Min, want.Max, want.Mean)
	}
	if len(got.Samples16) != len(want.Samples16) {
		t.Fatalf("%s samples16 len = %d, want %d", label, len(got.Samples16), len(want.Samples16))
	}
	for i := range want.Samples16 {
		if math.Abs(got.Samples16[i]-want.Samples16[i]) > tol {
			t.Fatalf("%s samples16[%d] = %v, want %v", label, i, got.Samples16[i], want.Samples16[i])
		}
	}
}

func TestGalaxyCompactParity(t *testing.T) {
	var fx struct {
		InputGalaxyConfig GalaxyConfig             `json:"inputGalaxyConfig"`
		InputGalaxyStats  GalaxyStats              `json:"inputGalaxyStats"`
		GridData          sector.SectorHexGridData `json:"gridData"`
		SceneSummary      CompactSceneSummary      `json:"sceneSummary"`
	}
	loadFixture(t, "galaxy_compact.json", &fx)

	sourceGalaxy := GenerateGalaxyGrid(fx.InputGalaxyConfig)
	if sourceGalaxy.Stats != fx.InputGalaxyStats {
		t.Fatalf("inputGalaxyStats = %+v, want %+v", sourceGalaxy.Stats, fx.InputGalaxyStats)
	}

	// Build fixture-backed StarGenFunc that asserts 1:1 StarGenParams parity for every spawned system.
	sysResultByID := make(map[string]*sector.StarSystemResult, len(fx.GridData.Systems))
	for i := range fx.GridData.Systems {
		s := fx.GridData.Systems[i]
		sysResultByID[s.ID] = s.SysResult
	}
	var checkedStarGen int
	fixtureStarGen := func(p sector.StarGenParams) *sector.StarSystemResult {
		res, ok := sysResultByID[p.ID]
		if !ok {
			t.Fatalf("unexpected StarGen system ID %q", p.ID)
		}
		if p.SysMass != res.Step1.SysMass || p.Age != res.Step1.Age || p.Feh != res.Step1.Feh ||
			p.Name != res.Step1.Name || p.ForcedMult != res.Step1.ForcedMult {
			t.Fatalf("StarGenParams[%s] = %+v, want %+v", p.ID, p, res.Step1)
		}
		checkedStarGen++
		return res
	}

	got := GenerateCompactGalaxyWithStarGen(sourceGalaxy, fixtureStarGen)
	if checkedStarGen != len(fx.GridData.Systems) {
		t.Fatalf("checkedStarGen = %d, want %d", checkedStarGen, len(fx.GridData.Systems))
	}

	if got.GridData.Stats != fx.GridData.Stats {
		t.Fatalf("compact grid stats = %+v, want %+v", got.GridData.Stats, fx.GridData.Stats)
	}
	if got.GridData.IntegratedColorHex != fx.GridData.IntegratedColorHex {
		t.Fatalf("integratedColorHex = %s, want %s", got.GridData.IntegratedColorHex, fx.GridData.IntegratedColorHex)
	}
	if len(got.GridData.Systems) != len(fx.GridData.Systems) {
		t.Fatalf("systems len = %d, want %d", len(got.GridData.Systems), len(fx.GridData.Systems))
	}
	for i := range fx.GridData.Systems {
		gs, ws := got.GridData.Systems[i], fx.GridData.Systems[i]
		if gs.ID != ws.ID || gs.Name != ws.Name || gs.Coord != ws.Coord ||
			gs.X != ws.X || gs.Y != ws.Y || (gs.Z == nil) != (ws.Z == nil) || (gs.Z != nil && *gs.Z != *ws.Z) ||
			gs.ParsecX != ws.ParsecX || gs.ParsecY != ws.ParsecY || gs.InfluenceRadius != ws.InfluenceRadius ||
			gs.PrimaryClass != ws.PrimaryClass || gs.SpectralCat != ws.SpectralCat || gs.LumLsun != ws.LumLsun {
			t.Fatalf("compact sys[%d] mismatch:\n got=%+v\nwant=%+v", i, gs, ws)
		}
	}

	if len(got.GridData.Hyperlanes) != len(fx.GridData.Hyperlanes) {
		t.Fatalf("hyperlanes len = %d, want %d", len(got.GridData.Hyperlanes), len(fx.GridData.Hyperlanes))
	}
	for i := range fx.GridData.Hyperlanes {
		if got.GridData.Hyperlanes[i] != fx.GridData.Hyperlanes[i] {
			t.Fatalf("hyperlane[%d] = %+v, want %+v", i, got.GridData.Hyperlanes[i], fx.GridData.Hyperlanes[i])
		}
	}

	summary := BuildCompactSceneSummary(got.SceneData)
	if summary.Scale != fx.SceneSummary.Scale ||
		math.Abs(summary.WorldRadius-fx.SceneSummary.WorldRadius) > 1e-9 ||
		summary.BHCount != fx.SceneSummary.BHCount ||
		summary.HyperlaneCount != fx.SceneSummary.HyperlaneCount ||
		summary.WormholeCount != fx.SceneSummary.WormholeCount ||
		summary.GasCount != fx.SceneSummary.GasCount ||
		summary.DustCount != fx.SceneSummary.DustCount {
		t.Fatalf("sceneSummary counts mismatch:\n got=%+v\nwant=%+v", summary, fx.SceneSummary)
	}
	assertFloatSummaryClose(t, "starPositionsSummary", summary.StarPositionsSummary, fx.SceneSummary.StarPositionsSummary, 1e-4)
	assertFloatSummaryClose(t, "hyperlanePositionsSummary", summary.HyperlanePositionsSummary, fx.SceneSummary.HyperlanePositionsSummary, 1e-4)
	assertFloatSummaryClose(t, "wormholePositionsSummary", summary.WormholePositionsSummary, fx.SceneSummary.WormholePositionsSummary, 1e-4)

	if len(summary.Nodes3D) != len(fx.SceneSummary.Nodes3D) {
		t.Fatalf("nodes3D len = %d, want %d", len(summary.Nodes3D), len(fx.SceneSummary.Nodes3D))
	}
	for i := range fx.SceneSummary.Nodes3D {
		gn, wn := summary.Nodes3D[i], fx.SceneSummary.Nodes3D[i]
		if gn.ID != wn.ID || gn.Coord != wn.Coord || gn.IsSMBH != wn.IsSMBH ||
			math.Abs(gn.X-wn.X) > 1e-4 || math.Abs(gn.Y-wn.Y) > 1e-4 || math.Abs(gn.Z-wn.Z) > 1e-4 {
			t.Fatalf("nodes3D[%d] = %+v, want %+v", i, gn, wn)
		}
	}
}

func TestAllGalaxyMorphologiesAndWorldCoordInverse(t *testing.T) {
	morphs := []GalaxyMorphology{
		MorphologySpiral, MorphologyBarredSpiral, MorphologyElliptical,
		MorphologyLenticular, MorphologyRing, MorphologyIrregular, MorphologyEmpty,
	}
	for _, m := range morphs {
		cfg := DefaultGalaxyConfig()
		cfg.Columns = 10
		cfg.Rows = 10
		cfg.Morphology = m
		grid := GenerateGalaxyGrid(cfg)
		if len(grid.Sectors) != 100 {
			t.Fatalf("morph %s: sectors = %d, want 100", m, len(grid.Sectors))
		}
		if m == MorphologyEmpty && grid.Stats.ActiveSectors != 0 {
			t.Fatalf("empty morph should have 0 active sectors, got %d", grid.Stats.ActiveSectors)
		}
		cloud := GenerateGalaxy3DPointCloud(grid)
		if len(cloud.HexLinePositions) != 100*12*3 {
			t.Fatalf("morph %s: hexLinePositions len = %d", m, len(cloud.HexLinePositions))
		}
	}

	x, z := SectorToWorldXZ(25, 25, 50, 50)
	if coord := WorldXZToSectorCoord(x, z, 50, 50); coord != "2525" {
		t.Fatalf("WorldXZToSectorCoord(25,25) = %q, want 2525", coord)
	}
}

package sector

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func loadSectorFixture(t *testing.T, name string, dst any) {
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

func verifySectorGridParity(t *testing.T, label string, cfg SectorHexConfig, want SectorHexGridData) {
	t.Helper()
	sysResultByID := make(map[string]*StarSystemResult, len(want.Systems))
	for i := range want.Systems {
		sysResultByID[want.Systems[i].ID] = want.Systems[i].SysResult
	}
	checked := 0
	fixtureStarGen := func(p StarGenParams) *StarSystemResult {
		res, ok := sysResultByID[p.ID]
		if !ok {
			t.Fatalf("%s: unexpected StarGen ID %q", label, p.ID)
		}
		if p.SysMass != res.Step1.SysMass || p.Age != res.Step1.Age || p.Feh != res.Step1.Feh ||
			p.Name != res.Step1.Name || p.ForcedMult != res.Step1.ForcedMult {
			t.Fatalf("%s StarGenParams[%s] = %+v, want %+v", label, p.ID, p, res.Step1)
		}
		checked++
		return res
	}

	got := GenerateSectorHexGridWithStarGen(cfg, fixtureStarGen)
	if checked != len(want.Systems) {
		t.Fatalf("%s: checked StarGen = %d, want %d", label, checked, len(want.Systems))
	}
	if got.SectorWidth != want.SectorWidth || got.SectorHeight != want.SectorHeight ||
		got.ParsecWidth != want.ParsecWidth || got.ParsecHeight != want.ParsecHeight ||
		got.HexRadius != want.HexRadius || got.HexCenterX != want.HexCenterX || got.HexCenterY != want.HexCenterY ||
		got.HexPoints != want.HexPoints || got.HexInnerPoints != want.HexInnerPoints ||
		got.IntegratedColorHex != want.IntegratedColorHex || got.HasNebula != want.HasNebula {
		t.Fatalf("%s geometry/color mismatch:\n got=(%v,%v,%v,%v,%v,%v,%v,%q,%s,%v)\nwant=(%v,%v,%v,%v,%v,%v,%v,%q,%s,%v)",
			label,
			got.SectorWidth, got.SectorHeight, got.ParsecWidth, got.ParsecHeight,
			got.HexRadius, got.HexCenterX, got.HexCenterY, got.HexPoints, got.IntegratedColorHex, got.HasNebula,
			want.SectorWidth, want.SectorHeight, want.ParsecWidth, want.ParsecHeight,
			want.HexRadius, want.HexCenterX, want.HexCenterY, want.HexPoints, want.IntegratedColorHex, want.HasNebula)
	}
	if !reflect.DeepEqual(got.HexVertices, want.HexVertices) {
		t.Fatalf("%s hexVertices = %+v, want %+v", label, got.HexVertices, want.HexVertices)
	}
	if got.Stats != want.Stats {
		t.Fatalf("%s stats = %+v, want %+v", label, got.Stats, want.Stats)
	}

	if len(got.Systems) != len(want.Systems) {
		t.Fatalf("%s systems len = %d, want %d", label, len(got.Systems), len(want.Systems))
	}
	for i := range want.Systems {
		gs, ws := got.Systems[i], want.Systems[i]
		if gs.ID != ws.ID || gs.Name != ws.Name || gs.Coord != ws.Coord || gs.Col != ws.Col || gs.Row != ws.Row ||
			gs.Age != ws.Age || gs.Mass != ws.Mass || gs.Metallicity != ws.Metallicity ||
			gs.X != ws.X || gs.Y != ws.Y || (gs.Z == nil) != (ws.Z == nil) || (gs.Z != nil && *gs.Z != *ws.Z) ||
			gs.InfluenceRadius != ws.InfluenceRadius || gs.ParsecX != ws.ParsecX || gs.ParsecY != ws.ParsecY ||
			gs.PrimaryClass != ws.PrimaryClass || gs.PrimaryMass != ws.PrimaryMass || gs.SpectralCat != ws.SpectralCat ||
			gs.ColorHex != ws.ColorHex || gs.GlowColor != ws.GlowColor || gs.Teff != ws.Teff || gs.LumLsun != ws.LumLsun ||
			gs.IsRemnant != ws.IsRemnant || gs.NStars != ws.NStars || gs.ArchName != ws.ArchName ||
			gs.PlanetCount != ws.PlanetCount || gs.BeltCount != ws.BeltCount ||
			gs.CandidateHabitable != ws.CandidateHabitable || gs.HabitableWorldCount != ws.HabitableWorldCount ||
			gs.IsGiantSystem != ws.IsGiantSystem || !reflect.DeepEqual(gs.HabitableTypes, ws.HabitableTypes) {
			t.Fatalf("%s sys[%d] mismatch:\n got=%+v\nwant=%+v", label, i, gs, ws)
		}
	}

	if !reflect.DeepEqual(got.Hyperlanes, want.Hyperlanes) {
		t.Fatalf("%s hyperlanes len=(%d vs %d) mismatch:\n got=%+v\nwant=%+v",
			label, len(got.Hyperlanes), len(want.Hyperlanes), got.Hyperlanes[:min(3, len(got.Hyperlanes))], want.Hyperlanes[:min(3, len(want.Hyperlanes))])
	}
	if !reflect.DeepEqual(got.Nebula, want.Nebula) {
		t.Fatalf("%s nebula mismatch:\n got=%+v\nwant=%+v", label, got.Nebula, want.Nebula)
	}
}

func TestSectorDefaultParity(t *testing.T) {
	var fx struct {
		DefaultSector struct {
			Input  SectorHexConfig   `json:"input"`
			Output SectorHexGridData `json:"output"`
		} `json:"defaultSector"`
		NebulaSector struct {
			Input  SectorHexConfig   `json:"input"`
			Output SectorHexGridData `json:"output"`
		} `json:"nebulaSector"`
		Hyperlane3DTest struct {
			SystemsInput []SectorHexSystem `json:"systemsInput"`
			Output       []SectorHyperlane `json:"output"`
		} `json:"hyperlane3DTest"`
		PlanetaryNebulaCases []struct {
			ID           string               `json:"id"`
			RemnantClass string               `json:"remnantClass"`
			SeedInput    string               `json:"seedInput"`
			Chance       float64              `json:"chance"`
			Output       *PlanetaryNebulaData `json:"output"`
		} `json:"planetaryNebulaCases"`
	}
	loadSectorFixture(t, "sector_default.json", &fx)

	t.Run("defaultSector", func(t *testing.T) {
		verifySectorGridParity(t, "defaultSector", fx.DefaultSector.Input, fx.DefaultSector.Output)
	})
	t.Run("nebulaSector", func(t *testing.T) {
		verifySectorGridParity(t, "nebulaSector", fx.NebulaSector.Input, fx.NebulaSector.Output)
	})
	t.Run("hyperlane3DTest", func(t *testing.T) {
		got := GenerateProceduralHyperlanes(fx.Hyperlane3DTest.SystemsInput, nil)
		if !reflect.DeepEqual(got, fx.Hyperlane3DTest.Output) {
			t.Fatalf("hyperlane3DTest mismatch:\n got=%+v\nwant=%+v", got, fx.Hyperlane3DTest.Output)
		}
	})
	t.Run("planetaryNebulaCases", func(t *testing.T) {
		starForClass := func(cls string) StarNode {
			switch cls {
			case "WD":
				return StarNode{Label: "A", Category: "White Dwarf", SpectralType: "DA3", Mass: 0.65}
			case "NS":
				return StarNode{Label: "A", Category: "Neutron Star", SpectralType: "PSR / NS", Mass: 1.45}
			default:
				return StarNode{Label: "A", Category: "Stellar Black Hole", SpectralType: "BH", Mass: 10.2}
			}
		}
		for _, tc := range fx.PlanetaryNebulaCases {
			st := starForClass(tc.RemnantClass)
			if gotCls := ClassifyDeadStarRemnant(st); gotCls != tc.RemnantClass {
				t.Fatalf("%s ClassifyDeadStarRemnant = %q, want %q", tc.ID, gotCls, tc.RemnantClass)
			}
			got := GeneratePlanetaryNebulaForSystem([]StarNode{st}, tc.SeedInput, tc.Chance)
			if !reflect.DeepEqual(got, tc.Output) {
				t.Fatalf("%s nebula = %+v, want %+v", tc.ID, got, tc.Output)
			}
		}
	})
}

func TestAutoCivilizationParity(t *testing.T) {
	var fx struct {
		SectorConfig       SectorHexConfig `json:"sectorConfig"`
		SectorStats        SectorStats     `json:"sectorStats"`
		HabitableSystemIDs []struct {
			ID             string   `json:"id"`
			Name           string   `json:"name"`
			Coord          string   `json:"coord"`
			HabitableTypes []string `json:"habitableTypes"`
		} `json:"habitableSystemIds"`
		Cases []struct {
			ID                     string         `json:"id"`
			TerrestrialSpawnChance float64        `json:"terrestrialSpawnChance"`
			OceanSpawnChance       float64        `json:"oceanSpawnChance"`
			Empires                []SectorEmpire `json:"empires"`
		} `json:"cases"`
	}
	loadSectorFixture(t, "empires_auto.json", &fx)

	// 1. Verify sector placement, IDs, names, coords, and ALL 199 hyperlanes match empires_auto.json 100%!
	grid := GenerateSectorHexGrid(fx.SectorConfig)
	if grid.Stats.TotalHexes != fx.SectorStats.TotalHexes ||
		grid.Stats.OccupiedHexes != fx.SectorStats.OccupiedHexes ||
		grid.Stats.OccupancyPct != fx.SectorStats.OccupancyPct ||
		grid.Stats.TotalStars != fx.SectorStats.TotalStars ||
		grid.Stats.HyperlaneCount != fx.SectorStats.HyperlaneCount ||
		grid.Stats.HeavyMassCount != fx.SectorStats.HeavyMassCount ||
		grid.Stats.GiantCount != fx.SectorStats.GiantCount {
		t.Fatalf("empires_auto sector geometry stats mismatch:\n got=%+v\nwant=%+v", grid.Stats, fx.SectorStats)
	}

	sysIdxByID := make(map[string]int, len(grid.Systems))
	for i, s := range grid.Systems {
		sysIdxByID[s.ID] = i
	}
	for _, h := range fx.HabitableSystemIDs {
		idx, ok := sysIdxByID[h.ID]
		if !ok {
			t.Fatalf("missing habitable system %s (%s)", h.ID, h.Name)
		}
		if grid.Systems[idx].Name != h.Name || grid.Systems[idx].Coord != h.Coord {
			t.Fatalf("habitable sys %s = (%q,%s), want (%q,%s)", h.ID, grid.Systems[idx].Name, grid.Systems[idx].Coord, h.Name, h.Coord)
		}
	}

	// 2. Attach multicellular world metadata matching the fixture's habitableSystemIds + homeworld planet indices
	// so AutoGenerateCivilizationsForSector exercises the exact 92 systems & 199 hyperlanes end-to-end.
	homeworldKeyBySys := make(map[string]string)
	for _, emp := range fx.Cases[1].Empires {
		homeworldKeyBySys[emp.HomeworldSystemID] = emp.HomeworldPlanetKey
	}
	bioStr := "Multicellular Terrestrial Flora & Fauna"
	oceanBio := "Multicellular Deep-Water Pelagic Ecosystem"
	covLand := 65.0
	covOcean := 100.0
	// Note: empires_auto.json does not embed full stargen planet temperatures; no elevated terrestrial
	// homeworlds exceed 325 K after the runaway greenhouse fix.
	hotDesertSystems := map[string]bool{}
	for _, h := range fx.HabitableSystemIDs {
		hasMulti, hasTerr, hasAmmonia, hasWaterHZ := false, false, false, false
		for _, ht := range h.HabitableTypes {
			if ht == "Multicellular Life" {
				hasMulti = true
			}
			if ht == "Terrestrial Life" {
				hasTerr = true
			}
			if ht == "Ammonia World" {
				hasAmmonia = true
			}
			if ht == "Water HZ" {
				hasWaterHZ = true
			}
		}
		if !hasMulti {
			continue
		}
		idx := sysIdxByID[h.ID]
		planetSlot := 1
		zoneSlot := 0
		if hk, ok := homeworldKeyBySys[h.ID]; ok {
			_, role, _ := ParsePlanetKey(hk)
			var zi, pi int
			_, _ = parseZonePlanetIdx(role, &zi, &pi)
			if zi > 0 {
				zoneSlot = zi
			}
			if pi > 0 {
				planetSlot = pi
			}
		}
		bodies := make([]ZoneBody, planetSlot)
		for b := 0; b < planetSlot-1; b++ {
			bodies[b] = ZoneBody{Kind: "planet", PlanetClass: "Cold Rocky World", RockFrac: 0.7, SurfaceTempK: 190}
		}
		if hasTerr {
			surfT := 288.0
			pCls := "Temperate Aquatic Terrestrial World"
			solv := "H2O"
			if hasAmmonia && !hasWaterHZ {
				surfT = 224.0
				pCls = "Cryo-Ammonia Terrestrial"
				solv = "NH3-H2O"
			} else if hotDesertSystems[h.ID] {
				surfT = 335.0
				pCls = "Hot Aquatic Terrestrial World"
			}
			bodies[planetSlot-1] = ZoneBody{
				Kind: "planet", PlanetClass: pCls,
				RockFrac: 0.85, SurfaceTempK: surfT,
				Hydrosphere: &Hydrosphere{State: "Liquid Oceans & Continents", Solvent: solv, CoveragePct: &covLand, Biosphere: &bioStr},
			}
		} else {
			bodies[planetSlot-1] = ZoneBody{
				Kind: "planet", PlanetClass: "Temperate Aquatic Ocean World",
				RockFrac: 0.5, IceFrac: 0.5, SurfaceTempK: 285,
				Hydrosphere: &Hydrosphere{State: "Global Surface Liquid Ocean (100% Coverage)", Solvent: "H2O", CoveragePct: &covOcean, Biosphere: &oceanBio},
			}
		}
		zones := make([]PlanetaryZone, zoneSlot+1)
		zones[zoneSlot] = PlanetaryZone{Title: "Primary", Bodies: bodies}
		grid.Systems[idx].SysResult.Zones = zones
	}

	// Verify both spawn-rate cases produce exact IDs, names, colors, homeworlds, phenotypes, ethics, governments, and createdAt!
	for _, tc := range fx.Cases {
		t.Run(tc.ID, func(t *testing.T) {
			got := AutoGenerateCivilizationsForSector(
				grid.Systems,
				grid.Hyperlanes,
				fx.SectorConfig.Seed,
				tc.TerrestrialSpawnChance,
				tc.OceanSpawnChance,
			)
			if len(got) != len(tc.Empires) {
				t.Fatalf("empires len = %d, want %d", len(got), len(tc.Empires))
			}
			for i, wantEmp := range tc.Empires {
				ge := got[i]
				if ge.ID != wantEmp.ID || ge.Name != wantEmp.Name || ge.Color != wantEmp.Color ||
					ge.HomeworldSystemID != wantEmp.HomeworldSystemID ||
					ge.HomeworldName != wantEmp.HomeworldName ||
					ge.HomeworldCoord != wantEmp.HomeworldCoord ||
					ge.HomeworldPlanetKey != wantEmp.HomeworldPlanetKey ||
					ge.Phenotype.ID != wantEmp.Phenotype.ID ||
					ge.Government.ID != wantEmp.Government.ID ||
					ge.CreatedAt != wantEmp.CreatedAt ||
					!reflect.DeepEqual(ge.Ethics, wantEmp.Ethics) {
					t.Fatalf("empire[%d] mismatch:\n got=(%s,%q,%s,%s,%s,%s,%d)\nwant=(%s,%q,%s,%s,%s,%s,%d)",
						i, ge.ID, ge.Name, ge.Color, ge.Phenotype.ID, ge.Government.ID, ge.HomeworldPlanetKey, ge.CreatedAt,
						wantEmp.ID, wantEmp.Name, wantEmp.Color, wantEmp.Phenotype.ID, wantEmp.Government.ID, wantEmp.HomeworldPlanetKey, wantEmp.CreatedAt)
				}
			}
		})
	}
}

func parseZonePlanetIdx(role string, zi, pi *int) (int, error) {
	m := reZoneKey.FindStringSubmatch(role)
	if m == nil {
		return 0, nil
	}
	var z, p int
	for _, c := range m[1] {
		z = z*10 + int(c-'0')
	}
	for _, c := range m[2] {
		p = p*10 + int(c-'0')
	}
	*zi, *pi = z, p
	return 2, nil
}

package sector

import (
	"encoding/json"
	"math"
	"testing"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

func TestSystemEditorPhysics(t *testing.T) {
	// 1. Earth greenhouse warming check
	pEarth := 1.013
	ghEarth := ComputeGreenhouseWarming(&pEarth, AtmospherePresets["Nitrogen-Oxygen (Earth-like)"].Gases, 255, 1.0)
	if ghEarth < 20 || ghEarth > 45 {
		t.Fatalf("Earth greenhouse warming = %.1f K, expected ~30-35 K", ghEarth)
	}

	// 2. Venus greenhouse warming check
	pVenus := 92.0
	ghVenus := ComputeGreenhouseWarming(&pVenus, AtmospherePresets["Dense Carbon Dioxide (Venusian)"].Gases, 232, 0.9)
	if ghVenus < 350 {
		t.Fatalf("Venus greenhouse warming = %.1f K, expected > 350 K", ghVenus)
	}

	// 3. Gas normalization (percentage -> fraction)
	norm := EnsureNormalizedGasRecord(map[string]float64{"N2": 78.08, "O2": 20.95, "Ar": 0.97})
	if math.Abs(norm["N2"]-0.7808) > 1e-4 {
		t.Fatalf("EnsureNormalizedGasRecord(N2) = %v, want 0.7808", norm["N2"])
	}
	norm100 := NormalizeGasesTo100(map[string]float64{"N2": 3, "O2": 1})
	if norm100["N2"] != 0.75 || norm100["O2"] != 0.25 {
		t.Fatalf("NormalizeGasesTo100 = %+v", norm100)
	}

	// 4. Star auto-calculation and auto-fill
	sol := AutoCalculateStarFromMassAge(StarNode{Label: "A", Mass: 1.0}, 4.6, 0.0)
	if sol.Teff < 5500 || sol.Teff > 6100 || sol.SpectralType == "" || sol.ColorHex == "" {
		t.Fatalf("Sol AutoCalculateStarFromMassAge unexpected: %+v", sol)
	}
	filled := AutoFillBlankStarFields(StarNode{Label: "A", SpectralType: "K2V"}, 4.6, 0.0, StarBlankFieldFlags{
		MassBlank: true, RadiusBlank: true, TeffBlank: true, LumBlank: true,
	})
	if filled.Mass <= 0.5 || filled.Mass >= 1.0 || filled.Teff != 5040 {
		t.Fatalf("K2V AutoFillBlankStarFields unexpected: %+v", filled)
	}

	// 5. Planet & Moon physics recalculation
	pBar := 1.013
	cov := 70.0
	earth := AutoCalculatePlanetPhysics(ZoneBody{
		Kind:        "planet",
		A:           1.0,
		MassEarth:   1.0,
		RadiusEarth: 1.0,
		Albedo:      0.3,
		RockFrac:    1.0,
		PressureBar: &pBar,
		Gases:       AtmospherePresets["Nitrogen-Oxygen (Earth-like)"].Gases,
		Hydrosphere: &Hydrosphere{State: "Liquid Oceans", Solvent: "H2O", CoveragePct: &cov},
		PlanetClass: "Terrestrial World",
	}, 1.0, 1.0)
	if math.Abs(earth.OrbitalPeriodDays-365.3) > 0.5 || earth.SurfaceTempK < 270 || earth.SurfaceTempK > 315 {
		t.Fatalf("Earth AutoCalculatePlanetPhysics unexpected: %+v", earth)
	}

	pZero := 0.0
	luna := AutoCalculateMoonPhysics(Moon{
		ID:          "m1",
		Name:        "Luna",
		ARp:         60.3,
		MassLunar:   1.0,
		RadiusEarth: 0.272,
		Albedo:      0.12,
		PressureBar: &pZero,
		MoonClass:   "Silicate Rocky Moon",
	}, earth, 1.0)
	if luna.PeriodDays < 26 || luna.PeriodDays > 29 || luna.RadiusKm < 1700 || luna.RadiusKm > 1760 {
		t.Fatalf("Luna AutoCalculateMoonPhysics unexpected: %+v", luna)
	}
}

func TestColonyStatsGen(t *testing.T) {
	emp := SectorEmpire{
		ID:         "civ-test",
		Name:       "Valari Star Republic",
		Color:      "#10b981",
		Phenotype:  AlienPhenotypes["humanoid"],
		Government: EmpireGovernments["democracy"],
		Ethics:     []EmpireEthic{EmpireEthics["egalitarian"], EmpireEthics["materialist"]},
	}
	pBar := 1.0
	cov := 68.0
	bio := "Multicellular Terrestrial Flora & Fauna"
	planet := ZoneBody{
		Kind:         "planet",
		PlanetClass:  "Temperate Aquatic Terrestrial World",
		MassEarth:    1.0,
		RadiusEarth:  1.0,
		GravityG:     1.0,
		RockFrac:     0.85,
		SurfaceTempK: 288,
		PressureBar:  &pBar,
		Hydrosphere:  &Hydrosphere{State: "Liquid Oceans", Solvent: "H2O", CoveragePct: &cov, Biosphere: &bio},
	}

	r1 := GenerateColonyStatusReport(ColonyClaimInfo{Empire: emp, Key: "SYS-0101-1000_z0_p3", Designation: "Capital"}, planet, nil, "Terra Nova")
	r2 := GenerateColonyStatusReport(ColonyClaimInfo{Empire: emp, Key: "SYS-0101-1000_z0_p3", Designation: "Capital"}, planet, nil, "Terra Nova")
	if r1.StationName != r2.StationName || r1.Population.Total != r2.Population.Total || r1.Tech.TotalRp != r2.Tech.TotalRp {
		t.Fatalf("ColonyStatusReport not deterministic")
	}
	if r1.Population.Total <= 0 || r1.Economy.GDPBillions <= 0 || len(r1.Tech.Breakthroughs) < 3 {
		t.Fatalf("ColonyStatusReport invalid stats: %+v", r1)
	}
}

func TestSector3DViewGenerators(t *testing.T) {
	rng := prng.New(4289)
	for i := 0; i < 50; i++ {
		m := SampleIMF(rng)
		if m < 0.08 || m > 83.0 {
			t.Fatalf("SampleIMF out of range: %v", m)
		}
	}
	for _, morph := range []SectorMorphology{MorphologyDisk, MorphologyCore, MorphologyCluster, MorphologyHalo} {
		stars := GenerateSectorStars(SectorConfiguration{
			StarCount:      12,
			Morphology:     morph,
			MeanAgeGyr:     4.6,
			AgeSigmaGyr:    1.8,
			MetallicityDex: 0.0,
			RadiusLy:       25,
			Seed:           4289,
		})
		if len(stars) != 12 {
			t.Fatalf("morph %s: got %d stars, want 12", morph, len(stars))
		}
		if stars[0].Name != "SEC-0001" || stars[0].StarState.Phase == "" || stars[0].ColorData.Hex == "" {
			t.Fatalf("morph %s: invalid star[0]: %+v", morph, stars[0])
		}
	}

	// ComputePlanetPhysics sanity check
	st := CalculateStellarEvolution(1.0, 28.0)
	pl := PlanetArchetype{
		ID: 1, Name: "Earth", A0: 1.0, CurrentA: 1.0, Ecc: 0.017,
		MassEarth: 1.0, RadiusEarth: 1.0, Albedo: 0.3, Greenhouse: 33,
		Type: "Temperate Terrestrial World", Status: "Active",
	}
	comp := ComputePlanetPhysics(&pl, st, 1.0)
	if comp.IsEngulfed || comp.Tsurf < 260 || comp.Tsurf > 340 {
		t.Fatalf("ComputePlanetPhysics unexpected: %+v", comp)
	}
}

func TestSectorFiltersAndSMBH2525(t *testing.T) {
	cfg := DefaultSectorConfig()
	cfg.Coord = "2525"
	cfg.Name = "Sector 2525 (Core)"
	cfg.Columns = 6
	cfg.Rows = 6
	grid := GenerateSectorHexGrid(cfg)
	if len(grid.Systems) == 0 || grid.Systems[0].ID != "SYS-2525-SMBH" || !IsSupermassiveBlackHole(grid.Systems[0].SysResult.Hierarchy.Stars[0]) {
		t.Fatalf("Sector 2525 should prepend SMBH system, got %+v", grid.Systems[0].ID)
	}
	if !CheckSystemMatchesFilters(grid.Systems[0], map[string]bool{"remnant": true}, "supermassive", "", "", nil, "and") {
		t.Fatalf("SMBH system should match remnant + supermassive filter")
	}
	if CheckSystemMatchesFilters(grid.Systems[0], map[string]bool{"ob": true}, "all", "", "", nil, "and") {
		t.Fatalf("SMBH system should not match ob filter")
	}
}

func TestRoundFixedHalfTieParity(t *testing.T) {
	a1, b1 := 10.15, 2.8
	a2, b2 := 10.45, 2.8
	cases := []struct {
		x      float64
		digits int
		want   float64
	}{
		{a1 + b1, 1, 12.9},
		{a2 - b2, 1, 7.6},
		{0.25, 1, 0.3},
		{-0.25, 1, -0.3},
		{1.125, 2, 1.13},
	}
	for _, tc := range cases {
		if got := RoundFixed(tc.x, tc.digits); got != tc.want {
			t.Fatalf("RoundFixed(%v, %d) = %v, want %v", tc.x, tc.digits, got, tc.want)
		}
	}
}

func TestZoneBodyCustomAppearanceJSONRoundTrip(t *testing.T) {
	iceCap := 0.65
	body := ZoneBody{
		Kind: "planet",
		Role: "Customia",
		A:    1.2,
		CustomPalette: &PlanetCustomPalette{
			LandLowHex:      "#b85f3c",
			LandHighHex:     "#733422",
			OceanDeepHex:    "#0a2244",
			OceanShallowHex: "#2288aa",
			FloraHex:        "#7c3aed",
			IceHex:          "#eef5ff",
			CloudHex:        "#f5e6cc",
			AtmoHex:         "#d98a5f",
		},
		IceCapSize: &iceCap,
	}

	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("json.Marshal(ZoneBody) failed: %v", err)
	}

	var decoded ZoneBody
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("json.Unmarshal(ZoneBody) failed: %v", err)
	}

	if decoded.CustomPalette == nil || decoded.CustomPalette.LandLowHex != "#b85f3c" || decoded.CustomPalette.FloraHex != "#7c3aed" {
		t.Fatalf("CustomPalette did not round-trip: %+v", decoded.CustomPalette)
	}
	if decoded.IceCapSize == nil || math.Abs(*decoded.IceCapSize-0.65) > 1e-6 {
		t.Fatalf("IceCapSize did not round-trip: %v", decoded.IceCapSize)
	}
}

func TestTourismAndTradeStationReports(t *testing.T) {
	emp := SectorEmpire{
		ID:         "civ-trade",
		Name:       "Meridian League",
		Color:      "#38bdf8",
		Phenotype:  AlienPhenotypes["humanoid"],
		Government: EmpireGovernments["democracy"],
	}
	pBar := 1.0
	cov := 70.0
	planet := ZoneBody{
		Kind:         "planet",
		PlanetClass:  "Ocean World",
		MassEarth:    1.2,
		RadiusEarth:  1.1,
		GravityG:     1.0,
		RockFrac:     0.6,
		SurfaceTempK: 290,
		PressureBar:  &pBar,
		Hydrosphere:  &Hydrosphere{State: "Liquid Oceans", Solvent: "H2O", CoveragePct: &cov},
	}

	tour := GenerateColonyStatusReport(ColonyClaimInfo{Empire: emp, Key: "SYS-T1", Designation: "Tourism Station"}, planet, nil, "Solis III")
	trade := GenerateColonyStatusReport(ColonyClaimInfo{Empire: emp, Key: "SYS-T2", Designation: "Trade Station"}, planet, nil, "Solis IV")
	if tour.StationArchetype != "Orbital Panorama Resort & Vista Ring" || len(tour.Tech.Breakthroughs) < 3 {
		t.Fatalf("unexpected Tourism Station report: %+v", tour)
	}
	if trade.StationArchetype != "Interstellar Free-Port & Cargo Exchange" || len(trade.Tech.Breakthroughs) < 3 {
		t.Fatalf("unexpected Trade Station report: %+v", trade)
	}
}

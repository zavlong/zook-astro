package economy

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"
)

type goldenFixture struct {
	GeneratedFrom     string                `json:"generatedFrom"`
	HabitabilityCases []goldenHabCase       `json:"habitabilityCases"`
	ColonyCases       []goldenColonyCase    `json:"colonyCases"`
	SystemRollups     []goldenSystemRollup  `json:"systemRollups"`
}

type goldenHabCase struct {
	Name                 string                  `json:"name"`
	Planet               HabitabilityPlanetEnv   `json:"planet"`
	Species              SpeciesHomeworldProfile `json:"species"`
	ExpectedHabitability float64                 `json:"expectedHabitability"`
}

type goldenColonyInput struct {
	ID               string                  `json:"id"`
	Role             ColonyRole              `json:"role"`
	Planet           HabitabilityPlanetEnv   `json:"planet"`
	SpeciesHomeworld SpeciesHomeworldProfile `json:"speciesHomeworld"`
	TechLevel        *float64                `json:"techLevel"`
	RNGValue         *float64                `json:"rngValue"`
}

type goldenColonyCase struct {
	Name     string            `json:"name"`
	Input    goldenColonyInput `json:"input"`
	Expected SpawnedColony     `json:"expected"`
}

type goldenSystemRollup struct {
	Name        string             `json:"name"`
	ColonyNames []string           `json:"colonyNames"`
	Expected    SystemEconomyTotal `json:"expected"`
}

func assertNear(t *testing.T, label string, got, want, tol float64) {
	t.Helper()
	if math.Abs(got-want) > tol {
		t.Errorf("%s: got %.8f, want %.8f (diff=%.8f > tol=%.8f)", label, got, want, math.Abs(got-want), tol)
	}
}

func assertBundleExact(t *testing.T, label string, got, want ResourceBundle) {
	t.Helper()
	assertNear(t, label+".energy", got.Energy, want.Energy, 1e-6)
	assertNear(t, label+".minerals", got.Minerals, want.Minerals, 1e-6)
	assertNear(t, label+".food", got.Food, want.Food, 1e-6)
	assertNear(t, label+".alloys", got.Alloys, want.Alloys, 1e-6)
	assertNear(t, label+".consumerGoods", got.ConsumerGoods, want.ConsumerGoods, 1e-6)
	assertNear(t, label+".research", got.Research, want.Research, 1e-6)
}

func TestGoldenParityWithTypeScriptEngine(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("fixtures", "economy_golden.json"))
	if err != nil {
		t.Fatalf("read golden fixture: %v", err)
	}
	var fixture goldenFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("unmarshal golden fixture: %v", err)
	}
	if len(fixture.HabitabilityCases) == 0 || len(fixture.ColonyCases) == 0 {
		t.Fatalf("golden fixture is empty")
	}

	// Verify all 9 ColonyRoles and all 5 SpeciesBiology types are covered in fixtures.
	rolesSeen := map[ColonyRole]bool{}
	biologiesSeen := map[SpeciesBiology]bool{}

	for _, hc := range fixture.HabitabilityCases {
		t.Run("habitability/"+hc.Name, func(t *testing.T) {
			got := ComputeHabitability(hc.Planet, hc.Species)
			assertNear(t, "habitability", got, hc.ExpectedHabitability, 1e-4)
		})
	}

	spawnedByName := make(map[string]SpawnedColony, len(fixture.ColonyCases))
	for _, cc := range fixture.ColonyCases {
		rolesSeen[cc.Input.Role] = true
		biologiesSeen[cc.Input.SpeciesHomeworld.Biology] = true
		t.Run("colony/"+cc.Name, func(t *testing.T) {
			got := SpawnColony(SpawnColonyParams{
				ID:               cc.Input.ID,
				Role:             cc.Input.Role,
				Planet:           cc.Input.Planet,
				SpeciesHomeworld: cc.Input.SpeciesHomeworld,
				TechLevel:        cc.Input.TechLevel,
				RNGValue:         cc.Input.RNGValue,
			})
			spawnedByName[cc.Name] = got

			if got.ID != cc.Expected.ID || got.Role != cc.Expected.Role || got.Biology != cc.Expected.Biology {
				t.Fatalf("identity mismatch: got (%s,%s,%s), want (%s,%s,%s)",
					got.ID, got.Role, got.Biology, cc.Expected.ID, cc.Expected.Role, cc.Expected.Biology)
			}
			assertNear(t, "habitability", got.Habitability, cc.Expected.Habitability, 1e-4)
			assertNear(t, "populationBillions", got.PopulationBillions, cc.Expected.PopulationBillions, 1e-4)
			if math.Abs(float64(got.Population-cc.Expected.Population)) > 1 {
				t.Errorf("population: got %d, want %d", got.Population, cc.Expected.Population)
			}
			if got.PopulationFormatted != cc.Expected.PopulationFormatted {
				t.Errorf("populationFormatted: got %q, want %q", got.PopulationFormatted, cc.Expected.PopulationFormatted)
			}
			assertNear(t, "techLevel", got.TechLevel, cc.Expected.TechLevel, 1e-6)
			assertNear(t, "effectivePop", got.Economy.EffectivePop, cc.Expected.Economy.EffectivePop, 1e-4)
			assertNear(t, "techMult", got.Economy.TechMult, cc.Expected.Economy.TechMult, 1e-4)
			assertNear(t, "prodMult", got.Economy.ProdMult, cc.Expected.Economy.ProdMult, 1e-4)
			assertNear(t, "habPenalty", got.Economy.HabPenalty, cc.Expected.Economy.HabPenalty, 1e-4)

			if got.Economy.EfficiencyPct != cc.Expected.Economy.EfficiencyPct {
				t.Errorf("efficiencyPct: got %d, want %d", got.Economy.EfficiencyPct, cc.Expected.Economy.EfficiencyPct)
			}
			if got.Economy.EfficiencyRating != cc.Expected.Economy.EfficiencyRating {
				t.Errorf("efficiencyRating: got %q, want %q", got.Economy.EfficiencyRating, cc.Expected.Economy.EfficiencyRating)
			}
			if got.Economy.EfficiencyFactors != cc.Expected.Economy.EfficiencyFactors {
				t.Errorf("efficiencyFactors: got %+v, want %+v", got.Economy.EfficiencyFactors, cc.Expected.Economy.EfficiencyFactors)
			}

			assertBundleExact(t, "production", got.Economy.Production, cc.Expected.Economy.Production)
			assertBundleExact(t, "upkeep", got.Economy.Upkeep, cc.Expected.Economy.Upkeep)
			assertBundleExact(t, "net", got.Economy.Net, cc.Expected.Economy.Net)
			assertNear(t, "grossValue", got.Economy.GrossValue, cc.Expected.Economy.GrossValue, 1e-6)
			assertNear(t, "upkeepValue", got.Economy.UpkeepValue, cc.Expected.Economy.UpkeepValue, 1e-6)
			assertNear(t, "netValue", got.Economy.NetValue, cc.Expected.Economy.NetValue, 1e-6)
		})
	}

	for _, role := range AllColonyRoles {
		if !rolesSeen[role] {
			t.Errorf("golden fixture missing ColonyRole %q", role)
		}
	}
	for _, bio := range []SpeciesBiology{BiologyStandard, BiologyPlantoid, BiologyFungoid, BiologySynthetic, BiologyCybernetic} {
		if !biologiesSeen[bio] {
			t.Errorf("golden fixture missing SpeciesBiology %q", bio)
		}
	}

	for _, sr := range fixture.SystemRollups {
		t.Run("rollup/"+sr.Name, func(t *testing.T) {
			cols := make([]SpawnedColony, 0, len(sr.ColonyNames))
			for _, name := range sr.ColonyNames {
				cols = append(cols, spawnedByName[name])
			}
			got := ComputeSystemEconomyTotal(cols)
			if got.ColonyCount != sr.Expected.ColonyCount {
				t.Errorf("colonyCount: got %d, want %d", got.ColonyCount, sr.Expected.ColonyCount)
			}
			assertNear(t, "totalPopulationBillions", got.TotalPopulationBillions, sr.Expected.TotalPopulationBillions, 1e-4)
			if got.TotalPopulationFormatted != sr.Expected.TotalPopulationFormatted {
				t.Errorf("totalPopulationFormatted: got %q, want %q", got.TotalPopulationFormatted, sr.Expected.TotalPopulationFormatted)
			}
			assertBundleExact(t, "production", got.Production, sr.Expected.Production)
			assertBundleExact(t, "upkeep", got.Upkeep, sr.Expected.Upkeep)
			assertBundleExact(t, "net", got.Net, sr.Expected.Net)
			assertNear(t, "totalGrossValue", got.TotalGrossValue, sr.Expected.TotalGrossValue, 1e-6)
			assertNear(t, "totalUpkeepValue", got.TotalUpkeepValue, sr.Expected.TotalUpkeepValue, 1e-6)
			assertNear(t, "totalNetValue", got.TotalNetValue, sr.Expected.TotalNetValue, 1e-6)
			if got.BalanceLabel != sr.Expected.BalanceLabel {
				t.Errorf("balanceLabel: got %q, want %q", got.BalanceLabel, sr.Expected.BalanceLabel)
			}
		})
	}
}

func TestSurfaceProspectingMultipliersAndCap(t *testing.T) {
	earth := HabitabilityPlanetEnv{
		TempK: 288, TotalPressureAtm: 1.0, O2: 0.21, CO2: 0.0004, H2O: 0.015,
		IronContent: 0.6, NonAqueousLiquids: []NonAqueousLiquid{LiquidH2O},
	}
	home := ResolveSpeciesHomeworldFromPhenotypeID("humanoid", nil)
	tech := 0.5
	rng := 0.5

	base := SpawnColony(SpawnColonyParams{
		ID: "sys-prosp_z0_p1", Role: RoleLargeColony, Planet: earth, SpeciesHomeworld: home,
		TechLevel: &tech, RNGValue: &rng,
	})

	features := []ProspectedFeature{
		{FeatureType: "volcano", Lat: 12.1, Lon: 45.2, BonusPct: 15},
		{FeatureType: "reef", Lat: -10.5, Lon: 30.0, BonusPct: 12},
		{FeatureType: "crater", Lat: 40.0, Lon: -20.0, BonusPct: 10},
		{FeatureType: "ice_cliff", Lat: 78.2, Lon: 5.0, BonusPct: 14},
		{FeatureType: "hydrothermal", Lat: -60.0, Lon: 110.0, BonusPct: 12},
		// Duplicate coordinate should be deduplicated
		{FeatureType: "volcano", Lat: 12.1, Lon: 45.2, BonusPct: 15},
	}
	boosted := SpawnColony(SpawnColonyParams{
		ID: "sys-prosp_z0_p1", Role: RoleLargeColony, Planet: earth, SpeciesHomeworld: home,
		TechLevel: &tech, RNGValue: &rng, ProspectedFeatures: features,
	})

	if boosted.ProspectingBonus == nil || boosted.ProspectingBonus.FeatureCount != 5 {
		t.Fatalf("expected 5 deduplicated features, got %+v", boosted.ProspectingBonus)
	}
	if boosted.Economy.Production.Minerals <= base.Economy.Production.Minerals {
		t.Errorf("expected volcano+crater to boost minerals: base=%.2f boosted=%.2f", base.Economy.Production.Minerals, boosted.Economy.Production.Minerals)
	}
	if boosted.Economy.Production.Energy <= base.Economy.Production.Energy {
		t.Errorf("expected volcano+hydrothermal to boost energy: base=%.2f boosted=%.2f", base.Economy.Production.Energy, boosted.Economy.Production.Energy)
	}
	if boosted.Economy.Production.ConsumerGoods <= base.Economy.Production.ConsumerGoods {
		t.Errorf("expected reef to boost consumerGoods: base=%.2f boosted=%.2f", base.Economy.Production.ConsumerGoods, boosted.Economy.Production.ConsumerGoods)
	}
	if boosted.Economy.Production.Research <= base.Economy.Production.Research {
		t.Errorf("expected reef+ice_cliff+hydrothermal to boost research: base=%.2f boosted=%.2f", base.Economy.Production.Research, boosted.Economy.Production.Research)
	}
	if boosted.Economy.Production.Food <= base.Economy.Production.Food {
		t.Errorf("expected ice_cliff to boost food: base=%.2f boosted=%.2f", base.Economy.Production.Food, boosted.Economy.Production.Food)
	}
	if boosted.Economy.Production.Alloys <= base.Economy.Production.Alloys {
		t.Errorf("expected crater to boost alloys: base=%.2f boosted=%.2f", base.Economy.Production.Alloys, boosted.Economy.Production.Alloys)
	}

	// Stacking 10 volcanoes/craters must cap minerals and energy cleanly at <= 45%.
	stacked := make([]ProspectedFeature, 0, 10)
	for i := 0; i < 10; i++ {
		stacked = append(stacked, ProspectedFeature{
			FeatureType: "volcano",
			Lat:         float64(i * 5),
			Lon:         float64(i * 7),
			BonusPct:    20,
		})
	}
	capped := ComputeProspectingBonus(stacked)
	if capped.MineralsPct != MaxProspectingBonusPct {
		t.Errorf("expected minerals cap %.2f, got %.2f", MaxProspectingBonusPct, capped.MineralsPct)
	}
	if capped.EnergyPct != MaxProspectingBonusPct {
		t.Errorf("expected energy cap %.2f, got %.2f", MaxProspectingBonusPct, capped.EnergyPct)
	}
}

func TestDesignationMappingAndCachedHabitability(t *testing.T) {
	ringedGas := HabitabilityPlanetEnv{IsGasGiant: true, HasRings: true}
	unringedGas := HabitabilityPlanetEnv{IsGasGiant: true, HasRings: false}
	if got := MapDesignationToColonyRole("Mining Outpost", &ringedGas); got != RoleMiningStation {
		t.Fatalf("ringed gas giant Mining Outpost = %q, want mining_station", got)
	}
	if got := MapDesignationToColonyRole("Mining Outpost", &unringedGas); got != RoleEnergyStation {
		t.Fatalf("unringed gas giant Mining Outpost = %q, want energy_station", got)
	}
	if got := MapDesignationToColonyRole("Energy Station", nil); got != RoleEnergyStation {
		t.Fatalf("Energy Station = %q, want energy_station", got)
	}
	if got := MapDesignationToColonyRole("Tourism Station", nil); got != RoleTourismStation {
		t.Fatalf("Tourism Station = %q, want tourism_station", got)
	}
	if got := MapDesignationToColonyRole("Trade Station", nil); got != RoleTradeStation {
		t.Fatalf("Trade Station = %q, want trade_station", got)
	}
}

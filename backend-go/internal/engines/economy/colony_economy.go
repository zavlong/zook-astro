package economy

import (
	"fmt"
	"math"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

// ResourceCreditValues are the unit credit weights used to compute grossValue, upkeepValue, and netValue.
var ResourceCreditValues = ResourceBundle{
	Energy:        1.0,
	Minerals:      1.2,
	Food:          0.9,
	Alloys:        2.8,
	ConsumerGoods: 1.6,
	Research:      3.2,
}

var roleLaborShares = map[ColonyRole]ResourceBundle{
	RoleLargeColony:     {Energy: 1.0, Minerals: 0.65, Food: 0.85, Alloys: 0.55, ConsumerGoods: 0.85, Research: 0.65},
	RoleSmallColony:     {Energy: 0.85, Minerals: 0.60, Food: 0.80, Alloys: 0.35, ConsumerGoods: 0.55, Research: 0.35},
	RoleAgriWorld:       {Energy: 0.55, Minerals: 0.25, Food: 2.30, Alloys: 0.15, ConsumerGoods: 0.35, Research: 0.20},
	RoleIndustrialHub:   {Energy: 0.65, Minerals: 0.45, Food: 0.30, Alloys: 1.95, ConsumerGoods: 1.35, Research: 0.45},
	RoleMiningStation:   {Energy: 0.35, Minerals: 2.40, Food: 0.0, Alloys: 0.65, ConsumerGoods: 0.0, Research: 0.15},
	RoleResearchStation: {Energy: 0.30, Minerals: 0.10, Food: 0.0, Alloys: 0.10, ConsumerGoods: 0.0, Research: 2.60},
	RoleEnergyStation:   {Energy: 2.85, Minerals: 0.15, Food: 0.0, Alloys: 0.20, ConsumerGoods: 0.0, Research: 0.20},
	RoleTourismStation:  {Energy: 0.75, Minerals: 0.10, Food: 0.20, Alloys: 0.10, ConsumerGoods: 2.35, Research: 0.75},
	RoleTradeStation:    {Energy: 1.45, Minerals: 0.55, Food: 0.0, Alloys: 0.85, ConsumerGoods: 1.95, Research: 0.35},
}

// jsRound matches JavaScript Math.round (half toward +Infinity).
func jsRound(n float64) float64 {
	return math.Floor(n + 0.5)
}

// Round2 matches JavaScript Math.round(n * 100) / 100.
func Round2(n float64) float64 {
	return jsRound(n*100.0) / 100.0
}

// BundleValue computes weighted credit value of a ResourceBundle rounded to 2 decimals.
func BundleValue(b ResourceBundle) float64 {
	sum := b.Energy*ResourceCreditValues.Energy +
		b.Minerals*ResourceCreditValues.Minerals +
		b.Food*ResourceCreditValues.Food +
		b.Alloys*ResourceCreditValues.Alloys +
		b.ConsumerGoods*ResourceCreditValues.ConsumerGoods +
		b.Research*ResourceCreditValues.Research
	return Round2(sum)
}

// FormatEconomyPopulation matches formatEconomyPopulation in colonyEconomy.ts.
func FormatEconomyPopulation(popCount float64) string {
	if popCount >= 1e9 {
		return fmt.Sprintf("%.2fB", popCount/1e9)
	}
	if popCount >= 1e6 {
		return fmt.Sprintf("%.1fM", popCount/1e6)
	}
	if popCount >= 1e3 {
		return fmt.Sprintf("%.1fK", popCount/1e3)
	}
	return fmt.Sprintf("%d", int64(jsRound(popCount)))
}

// ComputeColonyPopulation computes population in billions from cached habitability and role floor.
func ComputeColonyPopulation(role ColonyRole, cachedHabitability, rng01 float64) float64 {
	h := clampFloat(cachedHabitability, 0, 1)
	r := clampFloat(rng01, 0, 1)
	switch role {
	case RoleLargeColony:
		return 2.0 + 4.0*h + 2.0*r
	case RoleAgriWorld:
		return 1.0 + 1.5*h + 0.5*r
	case RoleIndustrialHub:
		return 0.5 + 1.0*h + 0.5*r
	case RoleSmallColony:
		return 0.1 + 0.3*h + 0.1*r
	case RoleMiningStation, RoleResearchStation, RoleEnergyStation:
		return 0.006 + 0.008*r + 0.004*h
	case RoleTourismStation:
		return 0.008 + 0.012*r + 0.010*h
	case RoleTradeStation:
		return 0.010 + 0.015*r + 0.005*h
	default:
		return 0.1 + 0.3*h + 0.1*r
	}
}

// ComputeColonyEconomyParams supplies inputs to ComputeColonyEconomy.
type ComputeColonyEconomyParams struct {
	Role               ColonyRole
	PopulationBillions float64
	CachedHabitability float64
	TechLevel          float64 // normalized [0.0 .. 1.0]
	ProdMult           float64
	Biology            SpeciesBiology
	HasResourceFactor  bool
	ResourcesPct       int
	ResourceLabel      string
}

// ComputeColonyEconomy computes semi-log production, linear upkeep, net flows, and efficiency.
func ComputeColonyEconomy(params ComputeColonyEconomyParams) ColonyEconomyBreakdown {
	pop := math.Max(0, params.PopulationBillions)
	h := clampFloat(params.CachedHabitability, 0, 1)
	techLevel := clampFloat(params.TechLevel, 0, 1)
	isStation := IsLowPopStationRole(params.Role)
	isNonBioFood := params.Biology == BiologySynthetic || params.Biology == BiologyCybernetic

	effectivePop := math.Log10(1.0+pop*10.0) * 10.0
	techMult := 1.0 + 1.5*techLevel
	prodScale := effectivePop * techMult * params.ProdMult

	baseShares, ok := roleLaborShares[params.Role]
	if !ok {
		baseShares = roleLaborShares[RoleSmallColony]
	}
	energyShare := baseShares.Energy
	foodShare := baseShares.Food
	if isNonBioFood {
		energyShare += baseShares.Food
		foodShare = 0
	}

	production := ResourceBundle{
		Energy:        Round2(energyShare * prodScale),
		Minerals:      Round2(baseShares.Minerals * prodScale),
		Food:          Round2(foodShare * prodScale),
		Alloys:        Round2(baseShares.Alloys * prodScale),
		ConsumerGoods: Round2(baseShares.ConsumerGoods * prodScale),
		Research:      Round2(baseShares.Research * prodScale),
	}

	habPenalty := 1.0 + (1.0-h)*0.6
	stationBase := 0.0
	if isStation {
		habPenalty = 1.0 + (1.0-h)*1.6
		stationBase = 0.45
	}

	popLinear := pop * 10.0
	mineralsUpkeep := popLinear*0.12 + stationBase*0.2
	switch params.Role {
	case RoleIndustrialHub:
		mineralsUpkeep = popLinear * 0.85
	case RoleLargeColony:
		mineralsUpkeep = popLinear * 0.25
	}
	foodUpkeep := Round2(popLinear * 0.55)
	if isNonBioFood {
		foodUpkeep = 0
	}

	upkeep := ResourceBundle{
		Energy:        Round2((popLinear*0.36 + stationBase*2.4) * habPenalty),
		Minerals:      Round2(mineralsUpkeep),
		Food:          foodUpkeep,
		Alloys:        Round2((popLinear*0.14 + stationBase*1.1) * habPenalty),
		ConsumerGoods: Round2((popLinear*0.32 + stationBase*0.9) * habPenalty),
		Research:      0,
	}

	net := ResourceBundle{
		Energy:        Round2(production.Energy - upkeep.Energy),
		Minerals:      Round2(production.Minerals - upkeep.Minerals),
		Food:          Round2(production.Food - upkeep.Food),
		Alloys:        Round2(production.Alloys - upkeep.Alloys),
		ConsumerGoods: Round2(production.ConsumerGoods - upkeep.ConsumerGoods),
		Research:      Round2(production.Research - upkeep.Research),
	}

	grossValue := BundleValue(production)
	upkeepValue := BundleValue(upkeep)
	netValue := Round2(grossValue - upkeepValue)
	effPct, effRating := ComputeColonyEfficiency(params.Role, params.ProdMult, habPenalty, grossValue, upkeepValue)

	resPct := params.ResourcesPct
	resLabel := params.ResourceLabel
	if !params.HasResourceFactor {
		bounds := envProdBounds[params.Role]
		resPct = int(jsRound(clampFloat((params.ProdMult-bounds[0])/math.Max(0.01, bounds[1]-bounds[0]), 0, 1) * 100.0))
		resLabel = fmt.Sprintf("%.1f×", params.ProdMult)
	}

	return ColonyEconomyBreakdown{
		EffectivePop:     effectivePop,
		TechMult:         techMult,
		ProdMult:         params.ProdMult,
		HabPenalty:       habPenalty,
		EfficiencyPct:    effPct,
		EfficiencyRating: effRating,
		EfficiencyFactors: ColonyEfficiencyFactors{
			HabitabilityPct: int(jsRound(h * 100.0)),
			ResourcesPct:    resPct,
			ResourceLabel:   resLabel,
			PopulationPct:   ComputePopulationScalePct(params.Role, effectivePop),
			TechnologyPct:   int(jsRound(techLevel * 100.0)),
		},
		Production:  production,
		Upkeep:      upkeep,
		Net:         net,
		GrossValue:  grossValue,
		UpkeepValue: upkeepValue,
		NetValue:    netValue,
	}
}

// SpawnColonyParams supplies inputs for spawning a colony with spawn-time habitability caching.
type SpawnColonyParams struct {
	ID                 string
	Role               ColonyRole
	Planet             HabitabilityPlanetEnv
	SpeciesHomeworld   SpeciesHomeworldProfile
	TechLevel          *float64 // optional, defaults to 0.35
	RNGValue           *float64 // optional explicit RNG draw in [0,1]; defaults to Lehmer PRNG seeded from ID
	CachedHabitability *float64 // optional cached ledger habitability
	CachedPopBillions  *float64 // optional cached ledger population
	ProspectedFeatures []ProspectedFeature
}

// SpawnColony evaluates habitability once (or consumes cached ledger values) and derives full economy.
func SpawnColony(params SpawnColonyParams) SpawnedColony {
	var habitability float64
	if params.CachedHabitability != nil {
		habitability = clampFloat(*params.CachedHabitability, 0, 1)
	} else {
		habitability = ComputeHabitability(params.Planet, params.SpeciesHomeworld)
	}

	var popBillions float64
	if params.CachedPopBillions != nil && *params.CachedPopBillions >= 0 {
		popBillions = *params.CachedPopBillions
	} else {
		var rng01 float64
		if params.RNGValue != nil {
			rng01 = clampFloat(*params.RNGValue, 0, 1)
		} else {
			rng01 = prng.New(prng.SeedFromString(params.ID)).Next()
		}
		popBillions = ComputeColonyPopulation(params.Role, habitability, rng01)
	}

	population := int64(jsRound(popBillions * 1e9))
	techLevel := 0.35
	if params.TechLevel != nil {
		techLevel = clampFloat(*params.TechLevel, 0, 1)
	}

	prodMult := ComputeProductivityMultiplier(params.Role, params.Planet, params.SpeciesHomeworld, habitability)
	resPct, resLabel := ComputeColonyResourceFactor(params.Role, params.Planet, params.SpeciesHomeworld, habitability)

	econ := ComputeColonyEconomy(ComputeColonyEconomyParams{
		Role:               params.Role,
		PopulationBillions: popBillions,
		CachedHabitability: habitability,
		TechLevel:          techLevel,
		ProdMult:           prodMult,
		Biology:            params.SpeciesHomeworld.Biology,
		HasResourceFactor:  true,
		ResourcesPct:       resPct,
		ResourceLabel:      resLabel,
	})

	var bonusPtr *ProspectingBonus
	if len(params.ProspectedFeatures) > 0 {
		bonus := ComputeProspectingBonus(params.ProspectedFeatures)
		if bonus.FeatureCount > 0 {
			econ = ApplyProspectingBonus(econ, params.Role, bonus)
			bonusPtr = &bonus
		}
	}

	return SpawnedColony{
		ID:                  params.ID,
		Role:                params.Role,
		Habitability:        habitability,
		PopulationBillions:  popBillions,
		Population:          population,
		PopulationFormatted: FormatEconomyPopulation(float64(population)),
		TechLevel:           techLevel,
		Biology:             params.SpeciesHomeworld.Biology,
		Economy:             econ,
		ProspectingBonus:    bonusPtr,
	}
}

// ComputeSystemEconomyTotal rolls up spawned colonies into a SystemEconomyTotal.
func ComputeSystemEconomyTotal(colonies []SpawnedColony) SystemEconomyTotal {
	var prod, upkeep, net ResourceBundle
	totalPopB := 0.0
	totalGross := 0.0
	totalUpkeep := 0.0
	totalNet := 0.0

	for _, col := range colonies {
		totalPopB += col.PopulationBillions
		totalGross += col.Economy.GrossValue
		totalUpkeep += col.Economy.UpkeepValue
		totalNet += col.Economy.NetValue

		prod.Energy += col.Economy.Production.Energy
		prod.Minerals += col.Economy.Production.Minerals
		prod.Food += col.Economy.Production.Food
		prod.Alloys += col.Economy.Production.Alloys
		prod.ConsumerGoods += col.Economy.Production.ConsumerGoods
		prod.Research += col.Economy.Production.Research

		upkeep.Energy += col.Economy.Upkeep.Energy
		upkeep.Minerals += col.Economy.Upkeep.Minerals
		upkeep.Food += col.Economy.Upkeep.Food
		upkeep.Alloys += col.Economy.Upkeep.Alloys
		upkeep.ConsumerGoods += col.Economy.Upkeep.ConsumerGoods
		upkeep.Research += col.Economy.Upkeep.Research

		net.Energy += col.Economy.Net.Energy
		net.Minerals += col.Economy.Net.Minerals
		net.Food += col.Economy.Net.Food
		net.Alloys += col.Economy.Net.Alloys
		net.ConsumerGoods += col.Economy.Net.ConsumerGoods
		net.Research += col.Economy.Net.Research
	}

	prod = roundBundle(prod)
	upkeep = roundBundle(upkeep)
	net = roundBundle(net)
	totalGross = Round2(totalGross)
	totalUpkeep = Round2(totalUpkeep)
	totalNet = Round2(totalNet)

	threshold := totalGross * 0.05
	label := BalanceBalanced
	if totalNet > threshold {
		label = BalanceSurplus
	} else if totalNet < -threshold {
		label = BalanceDeficit
	}

	totalPop := int64(jsRound(totalPopB * 1e9))
	if colonies == nil {
		colonies = []SpawnedColony{}
	}

	return SystemEconomyTotal{
		ColonyCount:              len(colonies),
		TotalPopulationBillions:  totalPopB,
		TotalPopulation:          totalPop,
		TotalPopulationFormatted: FormatEconomyPopulation(float64(totalPop)),
		Production:               prod,
		Upkeep:                   upkeep,
		Net:                      net,
		TotalGrossValue:          totalGross,
		TotalUpkeepValue:         totalUpkeep,
		TotalNetValue:            totalNet,
		BalanceLabel:             label,
		Colonies:                 colonies,
	}
}

func roundBundle(b ResourceBundle) ResourceBundle {
	return ResourceBundle{
		Energy:        Round2(b.Energy),
		Minerals:      Round2(b.Minerals),
		Food:          Round2(b.Food),
		Alloys:        Round2(b.Alloys),
		ConsumerGoods: Round2(b.ConsumerGoods),
		Research:      Round2(b.Research),
	}
}

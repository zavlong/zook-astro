package economy

// SpeciesBiology identifies the metabolic class of a colonizing species.
type SpeciesBiology string

const (
	BiologyStandard   SpeciesBiology = "standard"
	BiologyPlantoid   SpeciesBiology = "plantoid"
	BiologyFungoid    SpeciesBiology = "fungoid"
	BiologySynthetic  SpeciesBiology = "synthetic"
	BiologyCybernetic SpeciesBiology = "cybernetic"
)

// SpeciesSolvent identifies the primary biological solvent of a species.
type SpeciesSolvent string

const (
	SolventWater   SpeciesSolvent = "water"
	SolventAmmonia SpeciesSolvent = "ammonia"
)

// NonAqueousLiquid identifies exotic or aqueous surface liquid classes.
type NonAqueousLiquid string

const (
	LiquidCH4 NonAqueousLiquid = "CH4"
	LiquidSO2 NonAqueousLiquid = "SO2"
	LiquidNH3 NonAqueousLiquid = "NH3"
	LiquidH2O NonAqueousLiquid = "H2O"
)

// ColonyRole is the authoritative economy role for a colonized world or orbital station.
type ColonyRole string

const (
	RoleLargeColony     ColonyRole = "large_colony"
	RoleSmallColony     ColonyRole = "small_colony"
	RoleAgriWorld       ColonyRole = "agri_world"
	RoleIndustrialHub   ColonyRole = "industrial_hub"
	RoleMiningStation   ColonyRole = "mining_station"
	RoleResearchStation ColonyRole = "research_station"
	RoleEnergyStation   ColonyRole = "energy_station"
	RoleTourismStation  ColonyRole = "tourism_station"
	RoleTradeStation    ColonyRole = "trade_station"
)

// AllColonyRoles lists all 9 authoritative economy roles.
var AllColonyRoles = []ColonyRole{
	RoleLargeColony,
	RoleSmallColony,
	RoleAgriWorld,
	RoleIndustrialHub,
	RoleMiningStation,
	RoleResearchStation,
	RoleEnergyStation,
	RoleTourismStation,
	RoleTradeStation,
}

// ResourceBundle carries the 6 core empire resources.
type ResourceBundle struct {
	Energy        float64 `json:"energy"`
	Minerals      float64 `json:"minerals"`
	Food          float64 `json:"food"`
	Alloys        float64 `json:"alloys"`
	ConsumerGoods float64 `json:"consumerGoods"`
	Research      float64 `json:"research"`
}

// HabitabilityPlanetEnv mirrors HabitabilityPlanetEnv in colonyEconomyTypes.ts.
type HabitabilityPlanetEnv struct {
	TempK               float64            `json:"tempK"`
	TotalPressureAtm    float64            `json:"totalPressureAtm"`
	O2                  float64            `json:"o2"`
	CO2                 float64            `json:"co2"`
	SO2                 float64            `json:"so2"`
	NH3                 float64            `json:"nh3"`
	H2O                 float64            `json:"h2o"`
	IsGasGiant          bool               `json:"isGasGiant"`
	IsBarren            bool               `json:"isBarren"`
	IsMolten            bool               `json:"isMolten"`
	IsFrozen            bool               `json:"isFrozen"`
	IronContent         float64            `json:"ironContent"`
	IsOceanWorld        bool               `json:"isOceanWorld"`
	NearGasGiant        bool               `json:"nearGasGiant,omitempty"`
	HasRings            bool               `json:"hasRings,omitempty"`
	HasBiosphere        bool               `json:"hasBiosphere,omitempty"`
	SystemOtherStations int                `json:"systemOtherStations,omitempty"`
	NonAqueousLiquids   []NonAqueousLiquid `json:"nonAqueousLiquids"`
}

// SpeciesHomeworldProfile mirrors SpeciesHomeworldProfile in colonyEconomyTypes.ts.
type SpeciesHomeworldProfile struct {
	TempK            float64        `json:"tempK"`
	TotalPressureAtm float64        `json:"totalPressureAtm"`
	O2               float64        `json:"o2"`
	CO2              float64        `json:"co2"`
	SO2              float64        `json:"so2"`
	NH3              float64        `json:"nh3"`
	H2O              float64        `json:"h2o"`
	Biology          SpeciesBiology `json:"biology"`
	Solvent          SpeciesSolvent `json:"solvent"`
}

// ColonyEfficiencyRating classifies overall colony output efficiency.
type ColonyEfficiencyRating string

const (
	RatingOptimal  ColonyEfficiencyRating = "Optimal"
	RatingHigh     ColonyEfficiencyRating = "High"
	RatingModerate ColonyEfficiencyRating = "Moderate"
	RatingLow      ColonyEfficiencyRating = "Low"
	RatingCritical ColonyEfficiencyRating = "Critical"
)

// ColonyEfficiencyFactors breaks down the causal drivers of colony efficiency.
type ColonyEfficiencyFactors struct {
	HabitabilityPct int    `json:"habitabilityPct"`
	ResourcesPct    int    `json:"resourcesPct"`
	ResourceLabel   string `json:"resourceLabel"`
	PopulationPct   int    `json:"populationPct"`
	TechnologyPct   int    `json:"technologyPct"`
}

// ColonyEconomyBreakdown captures semi-log production, linear upkeep, and credit totals.
type ColonyEconomyBreakdown struct {
	EffectivePop      float64                 `json:"effectivePop"`
	TechMult          float64                 `json:"techMult"`
	ProdMult          float64                 `json:"prodMult"`
	HabPenalty        float64                 `json:"habPenalty"`
	EfficiencyPct     int                     `json:"efficiencyPct"`
	EfficiencyRating  ColonyEfficiencyRating  `json:"efficiencyRating"`
	EfficiencyFactors ColonyEfficiencyFactors `json:"efficiencyFactors"`
	Production        ResourceBundle          `json:"production"`
	Upkeep            ResourceBundle          `json:"upkeep"`
	Net               ResourceBundle          `json:"net"`
	GrossValue        float64                 `json:"grossValue"`
	UpkeepValue       float64                 `json:"upkeepValue"`
	NetValue          float64                 `json:"netValue"`
}

// SpawnedColony caches spawn-time habitability alongside derived population and economy.
type SpawnedColony struct {
	ID                  string                 `json:"id"`
	Role                ColonyRole             `json:"role"`
	Habitability        float64                `json:"habitability"`
	PopulationBillions  float64                `json:"populationBillions"`
	Population          int64                  `json:"population"`
	PopulationFormatted string                 `json:"populationFormatted"`
	TechLevel           float64                `json:"techLevel"`
	Biology             SpeciesBiology         `json:"biology"`
	Economy             ColonyEconomyBreakdown `json:"economy"`
	ProspectingBonus    *ProspectingBonus      `json:"prospectingBonus,omitempty"`
}

// SystemBalanceLabel summarizes net economic credit balance.
type SystemBalanceLabel string

const (
	BalanceSurplus  SystemBalanceLabel = "Surplus"
	BalanceBalanced SystemBalanceLabel = "Balanced"
	BalanceDeficit  SystemBalanceLabel = "Deficit"
)

// SystemEconomyTotal rolls up all colonies in a star system or empire.
type SystemEconomyTotal struct {
	ColonyCount              int                `json:"colonyCount"`
	TotalPopulationBillions  float64            `json:"totalPopulationBillions"`
	TotalPopulation          int64              `json:"totalPopulation"`
	TotalPopulationFormatted string             `json:"totalPopulationFormatted"`
	Production               ResourceBundle     `json:"production"`
	Upkeep                   ResourceBundle     `json:"upkeep"`
	Net                      ResourceBundle     `json:"net"`
	TotalGrossValue          float64            `json:"totalGrossValue"`
	TotalUpkeepValue         float64            `json:"totalUpkeepValue"`
	TotalNetValue            float64            `json:"totalNetValue"`
	BalanceLabel             SystemBalanceLabel `json:"balanceLabel"`
	Colonies                 []SpawnedColony    `json:"colonies"`
}

// ProspectedFeature represents a surveyed planetary surface/orbital feature granting economy bonuses.
type ProspectedFeature struct {
	FeatureType string  `json:"featureType"` // volcano | crater | reef | ice_cliff | hydrothermal | ring
	Lat         float64 `json:"lat"`
	Lon         float64 `json:"lon"`
	BonusTarget string  `json:"bonusTarget,omitempty"` // mining | energy | research | tourism | food | alloys
	BonusPct    float64 `json:"bonusPct,omitempty"`
}

// ProspectingBonus summarizes capped per-resource production multipliers from surface prospecting.
type ProspectingBonus struct {
	FeatureCount     int      `json:"featureCount"`
	EnergyPct        float64  `json:"energyPct"`
	MineralsPct      float64  `json:"mineralsPct"`
	FoodPct          float64  `json:"foodPct"`
	AlloysPct        float64  `json:"alloysPct"`
	ConsumerGoodsPct float64  `json:"consumerGoodsPct"`
	ResearchPct      float64  `json:"researchPct"`
	TotalPct         float64  `json:"totalPct"`
	Sources          []string `json:"sources,omitempty"`
}

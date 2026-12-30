package sector

import (
	"math"
	"sort"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

func pickColonyBreakthroughs(designation string, tier int, ctx colonyBodyContext, rng *prng.Mulberry32) []string {
	basePool := techPoolByDes[designation]
	if len(basePool) == 0 {
		basePool = techPoolByDes["Colony"]
	}
	var pool []string
	if ctx.hasRings {
		pool = append(pool, "Ring-Arc Shepherding Drones")
	}
	if ctx.isNoSurface {
		pool = append(pool, "Atmospheric Skimming Arrays")
	}
	if ctx.isMolten {
		pool = append(pool, "Magma-Core Radiators")
	}
	if ctx.isIcy {
		pool = append(pool, "Sub-Glacial Geothermal Taps")
	}
	if ctx.hasBiosphere {
		pool = append(pool, "Exo-Biosphere Symbiosis")
	}
	pool = append(pool, basePool...)
	type scoredItem struct {
		item string
		k    float64
	}
	scored := make([]scoredItem, len(pool))
	for i, it := range pool {
		scored[i] = scoredItem{item: it, k: rng.Next()}
	}
	sort.SliceStable(scored, func(i, j int) bool { return scored[i].k < scored[j].k })
	btCount := 3
	if tier >= 4 {
		btCount = 4
	}
	if btCount > len(scored) {
		btCount = len(scored)
	}
	out := make([]string, btCount)
	for i := 0; i < btCount; i++ {
		out[i] = scored[i].item
	}
	return out
}

func buildColonyEconomy(
	designation, phenID string,
	ethicsSet map[string]bool,
	totalPopF, popLog, techLevel float64,
	ctx colonyBodyContext,
	rng *prng.Mulberry32,
) ColonyEconomyStats {
	perCapitaMap := map[string]float64{"Capital": 26000, "Research Station": 42000, "Industrial Hub": 22000, "Mining Outpost": 36000, "Agri-World": 14500, "Tourism Station": 38000, "Trade Station": 46000}
	perCapitaBase := perCapitaMap[designation]
	if perCapitaBase == 0 {
		perCapitaBase = 16500
	}
	gdpPerCapitaCr := int(JSRound(perCapitaBase * (0.65 + techLevel*0.14) * (0.85 + rng.Next()*0.35)))
	gdpBillions := math.Max(0.4, (totalPopF*float64(gdpPerCapitaCr))/1e9)

	surplusRatio := -0.05 + rng.Next()*0.14
	switch designation {
	case "Research Station":
		surplusRatio = -0.18 + rng.Next()*0.14
	case "Mining Outpost":
		surplusRatio = 0.08 + rng.Next()*0.18
	case "Industrial Hub":
		surplusRatio = 0.06 + rng.Next()*0.15
	case "Agri-World":
		surplusRatio = 0.04 + rng.Next()*0.12
	case "Tourism Station":
		surplusRatio = 0.10 + rng.Next()*0.18
	case "Trade Station":
		surplusRatio = 0.14 + rng.Next()*0.20
	case "Capital":
		surplusRatio = 0.02 + rng.Next()*0.12
	}
	netBalanceBillions := gdpBillions * surplusRatio
	netPrefix := ""
	if netBalanceBillions >= 0 {
		netPrefix = "+"
	}

	infraMap := map[string]float64{"Capital": 9, "Industrial Hub": 8, "Research Station": 6, "Agri-World": 6, "Colony": 5, "Tourism Station": 7, "Trade Station": 8}
	infraBase := infraMap[designation]
	if infraBase == 0 {
		infraBase = 4
	}
	infraScore := int(Clamp(JSRound(infraBase+(rng.Next()-0.5)*2), 2, 10))
	infraClass := "Class-II Frontier Rig"
	if infraScore >= 9 {
		infraClass = "Class-V Imperial Citadel"
	} else if infraScore >= 7 {
		infraClass = "Class-IV Orbital Starport"
	} else if infraScore >= 5 {
		infraClass = "Class-III Commercial Hub"
	}

	scale := Clamp(popLog*0.8+float64(infraScore)*0.9, 3, 18)
	exoticLabel := "Rare Isotopes"
	switch {
	case ctx.isMolten:
		exoticLabel = "Heavy Metals"
	case ctx.isNoSurface:
		exoticLabel = "He-3 / Gas"
	case ctx.isIcy:
		exoticLabel = "Cryo-Volatiles"
	case ctx.hasBiosphere:
		exoticLabel = "Bio-Catalysts"
	case ctx.hasRings:
		exoticLabel = "Ring Crystals"
	}

	enBase, minBase, alloyBase, foodBase, cgBase := 6.0, -6.0, -4.0, -9.0, -5.0
	switch designation {
	case "Mining Outpost":
		enBase, minBase, alloyBase = 8, 26, 6
	case "Industrial Hub":
		enBase, minBase, alloyBase, cgBase = -14, -18, 24, 8
	case "Capital":
		alloyBase, cgBase = 10, 14
	case "Colony":
		minBase, cgBase = 4, 4
		if ctx.hasLiquid {
			foodBase = 6
		}
	case "Agri-World":
		foodBase = 28
	}
	noSurfEn := 0.0
	if ctx.isNoSurface {
		noSurfEn = 18
	}
	foodPhen := 1.0
	if phenID == "synthetic" || phenID == "lithoid" {
		foodPhen = 0.15
	}
	exMult := 2.0
	if ctx.isMolten || ctx.isNoSurface || ctx.isIcy || ctx.hasBiosphere || ctx.hasRings {
		exMult = 6.0
	}
	flows := ColonyResourceFlows{
		Energy:        int(JSRound(enBase*scale + noSurfEn + (rng.Next()-0.35)*40)),
		Minerals:      int(JSRound(minBase*scale*(0.65+ctx.rockFrac*0.8) + (rng.Next()-0.4)*35)),
		Alloys:        int(JSRound(alloyBase*scale + (rng.Next()-0.45)*25)),
		Food:          int(JSRound(foodBase*scale*foodPhen + (rng.Next()-0.45)*22)),
		ConsumerGoods: int(JSRound(cgBase*scale + (rng.Next()-0.45)*18)),
		Exotics:       int(JSRound(exMult*(scale*0.35) + rng.Next()*14)),
		ExoticLabel:   exoticLabel,
	}

	var exports []string
	switch designation {
	case "Capital":
		exports = []string{"Imperial Bonds", "High-Tech Avionics", "Cultural Media"}
	case "Mining Outpost":
		ore := "Raw Silicate Ore"
		if ctx.isIcy {
			ore = "Water Ice & Propellant"
		}
		exports = []string{ore, "Refined Heavy Metals", exoticLabel}
	case "Industrial Hub":
		third := "Heavy Machinery"
		if ethicsSet["militarist"] {
			third = "Naval Ordnance"
		}
		exports = []string{"Starship Hull Alloys", "Fusion Reactors", third}
	case "Research Station":
		exports = []string{"Sensor Telemetry", "Licensed Patents", exoticLabel}
	case "Agri-World":
		prod := "Hydroponic Nutrients"
		if ctx.hasBiosphere {
			prod = "Exo-Produce & Grain"
		}
		exports = []string{prod, "Bio-Polymers", "Purified Water"}
	default:
		first := "Survey Data"
		if ctx.hasLiquid {
			first = "Marine Goods & Organics"
		}
		exports = []string{first, "Light Manufacturing", exoticLabel}
	}

	return ColonyEconomyStats{
		GDPBillions:         gdpBillions,
		GDPFormatted:        FormatGalacticCredits(gdpBillions),
		GDPPerCapitaCr:      gdpPerCapitaCr,
		NetBalanceBillions:  netBalanceBillions,
		NetBalanceFormatted: netPrefix + FormatGalacticCredits(netBalanceBillions) + "/yr",
		InfrastructureClass: infraClass,
		InfrastructureScore: infraScore,
		Flows:               flows,
		PrimaryExports:      exports,
	}
}

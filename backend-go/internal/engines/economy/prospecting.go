package economy

import (
	"fmt"
	"math"
	"sort"
	"strings"
)

const (
	// MaxProspectingBonusPct caps any single resource target multiplier from surface prospecting at +45%.
	MaxProspectingBonusPct = 45.0
	// DefaultProspectingFeaturePct is applied when a ProspectedFeature omits BonusPct.
	DefaultProspectingFeaturePct = 10.0
)

type prospectingTargets struct {
	primary   string
	secondary string
}

var featureTargetMap = map[string]prospectingTargets{
	"volcano":      {primary: "minerals", secondary: "energy"},
	"reef":         {primary: "consumerGoods", secondary: "research"},
	"crater":       {primary: "minerals", secondary: "alloys"},
	"ring":         {primary: "minerals", secondary: "alloys"},
	"ice_cliff":    {primary: "research", secondary: "food"},
	"hydrothermal": {primary: "research", secondary: "energy"},
}

func normalizeTargetResource(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "energy":
		return "energy"
	case "mining", "minerals", "mineral":
		return "minerals"
	case "food", "water", "agri":
		return "food"
	case "alloys", "alloy":
		return "alloys"
	case "tourism", "consumergoods", "consumer_goods", "goods":
		return "consumerGoods"
	case "research", "science":
		return "research"
	default:
		return ""
	}
}

func addTargetBonus(bonus *ProspectingBonus, resource string, pct float64) {
	if pct <= 0 {
		return
	}
	switch resource {
	case "energy":
		bonus.EnergyPct += pct
	case "minerals":
		bonus.MineralsPct += pct
	case "food":
		bonus.FoodPct += pct
	case "alloys":
		bonus.AlloysPct += pct
	case "consumerGoods":
		bonus.ConsumerGoodsPct += pct
	case "research":
		bonus.ResearchPct += pct
	}
}

// ComputeProspectingBonus aggregates surveyed surface/orbital features into capped
// per-resource production multipliers (each capped at <= MaxProspectingBonusPct = 45%).
func ComputeProspectingBonus(features []ProspectedFeature) ProspectingBonus {
	if len(features) == 0 {
		return ProspectingBonus{}
	}

	var bonus ProspectingBonus
	seen := make(map[string]struct{}, len(features))
	sourceSet := make(map[string]struct{}, len(features))

	for _, f := range features {
		ft := strings.ToLower(strings.TrimSpace(f.FeatureType))
		if ft == "" {
			continue
		}
		// Deduplicate features at the same rounded surface coordinate.
		dedupKey := fmt.Sprintf("%s:%.2f:%.2f:%s", ft, math.Round(f.Lat*100)/100, math.Round(f.Lon*100)/100, strings.ToLower(strings.TrimSpace(f.BonusTarget)))
		if _, dup := seen[dedupKey]; dup {
			continue
		}
		seen[dedupKey] = struct{}{}

		pct := f.BonusPct
		if pct <= 0 {
			pct = DefaultProspectingFeaturePct
		}
		// Guard against absurd single-feature inputs before accumulation.
		if pct > MaxProspectingBonusPct {
			pct = MaxProspectingBonusPct
		}

		explicitTarget := normalizeTargetResource(f.BonusTarget)
		mapping, hasMapping := featureTargetMap[ft]
		if explicitTarget != "" {
			addTargetBonus(&bonus, explicitTarget, pct)
			if hasMapping {
				if mapping.secondary != "" && mapping.secondary != explicitTarget {
					addTargetBonus(&bonus, mapping.secondary, pct*0.5)
				} else if mapping.primary != "" && mapping.primary != explicitTarget {
					addTargetBonus(&bonus, mapping.primary, pct*0.5)
				}
			}
		} else if hasMapping {
			addTargetBonus(&bonus, mapping.primary, pct)
			addTargetBonus(&bonus, mapping.secondary, pct*0.6)
		} else {
			// Unknown feature type without explicit target still rewards research slightly.
			addTargetBonus(&bonus, "research", pct*0.5)
		}

		bonus.FeatureCount++
		sourceSet[ft] = struct{}{}
	}

	bonus.EnergyPct = Round2(clampFloat(bonus.EnergyPct, 0, MaxProspectingBonusPct))
	bonus.MineralsPct = Round2(clampFloat(bonus.MineralsPct, 0, MaxProspectingBonusPct))
	bonus.FoodPct = Round2(clampFloat(bonus.FoodPct, 0, MaxProspectingBonusPct))
	bonus.AlloysPct = Round2(clampFloat(bonus.AlloysPct, 0, MaxProspectingBonusPct))
	bonus.ConsumerGoodsPct = Round2(clampFloat(bonus.ConsumerGoodsPct, 0, MaxProspectingBonusPct))
	bonus.ResearchPct = Round2(clampFloat(bonus.ResearchPct, 0, MaxProspectingBonusPct))
	bonus.TotalPct = Round2(
		bonus.EnergyPct + bonus.MineralsPct + bonus.FoodPct +
			bonus.AlloysPct + bonus.ConsumerGoodsPct + bonus.ResearchPct,
	)

	if len(sourceSet) > 0 {
		bonus.Sources = make([]string, 0, len(sourceSet))
		for s := range sourceSet {
			bonus.Sources = append(bonus.Sources, s)
		}
		sort.Strings(bonus.Sources)
	}
	return bonus
}

// ApplyProspectingBonus applies capped prospecting multipliers cleanly to production
// resource targets and recalculates net flows, credit totals, and efficiency rating.
func ApplyProspectingBonus(
	breakdown ColonyEconomyBreakdown,
	role ColonyRole,
	bonus ProspectingBonus,
) ColonyEconomyBreakdown {
	if bonus.FeatureCount <= 0 || bonus.TotalPct <= 0 {
		return breakdown
	}

	out := breakdown
	out.Production = ResourceBundle{
		Energy:        Round2(breakdown.Production.Energy * (1.0 + clampFloat(bonus.EnergyPct, 0, MaxProspectingBonusPct)/100.0)),
		Minerals:      Round2(breakdown.Production.Minerals * (1.0 + clampFloat(bonus.MineralsPct, 0, MaxProspectingBonusPct)/100.0)),
		Food:          Round2(breakdown.Production.Food * (1.0 + clampFloat(bonus.FoodPct, 0, MaxProspectingBonusPct)/100.0)),
		Alloys:        Round2(breakdown.Production.Alloys * (1.0 + clampFloat(bonus.AlloysPct, 0, MaxProspectingBonusPct)/100.0)),
		ConsumerGoods: Round2(breakdown.Production.ConsumerGoods * (1.0 + clampFloat(bonus.ConsumerGoodsPct, 0, MaxProspectingBonusPct)/100.0)),
		Research:      Round2(breakdown.Production.Research * (1.0 + clampFloat(bonus.ResearchPct, 0, MaxProspectingBonusPct)/100.0)),
	}
	out.Net = ResourceBundle{
		Energy:        Round2(out.Production.Energy - out.Upkeep.Energy),
		Minerals:      Round2(out.Production.Minerals - out.Upkeep.Minerals),
		Food:          Round2(out.Production.Food - out.Upkeep.Food),
		Alloys:        Round2(out.Production.Alloys - out.Upkeep.Alloys),
		ConsumerGoods: Round2(out.Production.ConsumerGoods - out.Upkeep.ConsumerGoods),
		Research:      Round2(out.Production.Research - out.Upkeep.Research),
	}
	out.GrossValue = BundleValue(out.Production)
	out.UpkeepValue = BundleValue(out.Upkeep)
	out.NetValue = Round2(out.GrossValue - out.UpkeepValue)
	out.EfficiencyPct, out.EfficiencyRating = ComputeColonyEfficiency(
		role,
		out.ProdMult,
		out.HabPenalty,
		out.GrossValue,
		out.UpkeepValue,
	)
	return out
}

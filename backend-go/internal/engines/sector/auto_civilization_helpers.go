package sector

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

var (
	speciesPrefixes = []string{
		"Val", "Keld", "Thol", "Zenn", "Vekt", "Silic", "Aethel", "Kyron", "Kryll", "Drax",
		"Orix", "Zeph", "Vor", "Sol", "Xel", "Naut", "Mor", "Astr", "Chron", "Pyth",
		"Illyr", "Zor", "Gorg", "Vand", "Phaer", "Nyx", "Cael", "Myr", "Lyra", "Scyth",
	}
	speciesSuffixes = []string{
		"ari", "ani", "ian", "or", "ex", "oid", "ids", "un", "ath", "ok",
		"ir", "prime", "kor", "eth", "on", "ark", "ix", "us", "ara", "ite",
	}
	govTypeNames = []string{
		"Dominion", "Directorate", "Hegemony", "Ascendancy", "Collective", "Commonwealth",
		"Concordat", "Sovereignty", "Republic", "Empire", "Star League", "Hivemind",
		"Synod", "Coalition", "Federation", "Compact", "Union", "Mandate",
	}
)

func generateSeededEmpireName(phenotypeID string, rand *prng.Mulberry32) string {
	prefix := speciesPrefixes[int(math.Floor(rand.Next()*float64(len(speciesPrefixes))))]
	suffix := speciesSuffixes[int(math.Floor(rand.Next()*float64(len(speciesSuffixes))))]
	species := prefix + suffix

	gov := govTypeNames[int(math.Floor(rand.Next()*float64(len(govTypeNames))))]
	if phenotypeID == "arthropoid" && rand.Next() < 0.4 {
		gov = "Hivemind"
	}
	if phenotypeID == "synthetic" && rand.Next() < 0.4 {
		gov = "Nexus Matrix"
	}
	if phenotypeID == "fungoid" && rand.Next() < 0.3 {
		gov = "Spore Colony"
	}
	if phenotypeID == "energy" && rand.Next() < 0.3 {
		gov = "Convergence"
	}

	pick := rand.Next()
	if pick < 0.25 {
		return species + " " + gov
	}
	if pick < 0.5 {
		return "United " + species + " " + gov
	}
	if pick < 0.75 {
		return "Grand " + gov + " of " + species
	}
	return species + " Star " + gov
}

func generateSeededEthicsAndGov(phenotypeID string, rand *prng.Mulberry32) ([]EmpireEthic, EmpireGovernmentType) {
	if phenotypeID == "synthetic" && rand.Next() < 0.5 {
		return []EmpireEthic{EmpireEthics["gestalt"]}, EmpireGovernments["hivemind"]
	}
	if (phenotypeID == "arthropoid" || phenotypeID == "fungoid") && rand.Next() < 0.42 {
		return []EmpireEthic{EmpireEthics["gestalt"]}, EmpireGovernments["hivemind"]
	}

	pool := []EmpireEthic{
		EmpireEthics["militarist"],
		EmpireEthics["pacifist"],
		EmpireEthics["authoritarian"],
		EmpireEthics["egalitarian"],
		EmpireEthics["materialist"],
		EmpireEthics["spiritualist"],
		EmpireEthics["xenophile"],
		EmpireEthics["xenophobe"],
	}
	for i := len(pool) - 1; i > 0; i-- {
		j := int(math.Floor(rand.Next() * float64(i+1)))
		pool[i], pool[j] = pool[j], pool[i]
	}

	chosen := make([]EmpireEthic, 0, 3)
	for _, eth := range pool {
		conflict := false
		for _, e := range chosen {
			if e.OppositeID == eth.ID || eth.OppositeID == e.ID {
				conflict = true
				break
			}
		}
		if !conflict {
			chosen = append(chosen, eth)
			if len(chosen) >= 3 {
				break
			}
		}
	}

	hasEthic := func(id string) bool {
		for _, e := range chosen {
			if e.ID == id {
				return true
			}
		}
		return false
	}

	gov := EmpireGovernments["democracy"]
	switch {
	case hasEthic("materialist"):
		if rand.Next() < 0.6 {
			gov = EmpireGovernments["technocracy"]
		} else {
			gov = EmpireGovernments["oligarchy"]
		}
	case hasEthic("spiritualist"):
		gov = EmpireGovernments["theocracy"]
	case hasEthic("authoritarian"):
		if rand.Next() < 0.6 {
			gov = EmpireGovernments["autocracy"]
		} else {
			gov = EmpireGovernments["feudal"]
		}
	case hasEthic("militarist"):
		if rand.Next() < 0.5 {
			gov = EmpireGovernments["feudal"]
		} else {
			gov = EmpireGovernments["autocracy"]
		}
	case hasEthic("egalitarian"):
		gov = EmpireGovernments["democracy"]
	default:
		fallback := []EmpireGovernmentType{
			EmpireGovernments["democracy"],
			EmpireGovernments["oligarchy"],
			EmpireGovernments["autocracy"],
		}
		gov = fallback[int(math.Floor(rand.Next()*float64(len(fallback))))]
	}
	return chosen, gov
}

type homeworldCandidate struct {
	planetKey     string
	isMoon        bool
	isTerrestrial bool
	bodyClass     string
	oceanCoverage float64
	tempK         float64
	isAmmonia     bool
	isIcy         bool
}

func findBestMulticellularWorld(system SectorHexSystem) *homeworldCandidate {
	if system.SysResult == nil || len(system.SysResult.Zones) == 0 {
		return nil
	}
	var best *homeworldCandidate
	bestPriority := -1

	for zi, z := range system.SysResult.Zones {
		for bi, b := range z.Bodies {
			if b.Kind != "planet" {
				continue
			}
			if HasMulticellularBiosphere(b.Hydrosphere) {
				cls := strings.ToLower(b.PlanetClass)
				solv := ""
				cov := 0.0
				if b.Hydrosphere != nil {
					solv = strings.ToLower(b.Hydrosphere.Solvent)
					if b.Hydrosphere.CoveragePct != nil {
						cov = *b.Hydrosphere.CoveragePct
					}
				}
				temp := b.SurfaceTempK
				if temp == 0 {
					temp = b.TEq
				}
				if temp == 0 {
					temp = 288
				}
				surfTemp := b.SurfaceTempK
				isTerr := HasTerrestrialBiosphere(b.PlanetClass, b.Hydrosphere, &BodyProps{
					RockFrac: &b.RockFrac, IceFrac: &b.IceFrac, SurfaceTempK: &surfTemp,
				})
				priority := 2
				if isTerr {
					priority = 4
				}
				if priority > bestPriority {
					bestPriority = priority
					best = &homeworldCandidate{
						planetKey:     MakePlanetKey(system.ID, fmt.Sprintf("z%d_p%d", zi, bi+1)),
						isMoon:        false,
						isTerrestrial: isTerr,
						bodyClass:     cls,
						oceanCoverage: cov,
						tempK:         temp,
						isAmmonia:     strings.Contains(solv, "nh3") || strings.Contains(solv, "ammonia") || strings.Contains(cls, "ammonia"),
						isIcy:         strings.Contains(cls, "ice") || strings.Contains(cls, "cryo") || temp < 225,
					}
					if bestPriority == 4 {
						return best
					}
				}
			}

			for mi, m := range b.Moons {
				if !HasMulticellularBiosphere(m.Hydrosphere) {
					continue
				}
				cls := strings.ToLower(m.MoonClass)
				solv := ""
				cov := 0.0
				if m.Hydrosphere != nil {
					solv = strings.ToLower(m.Hydrosphere.Solvent)
					if m.Hydrosphere.CoveragePct != nil {
						cov = *m.Hydrosphere.CoveragePct
					}
				}
				temp := m.SurfaceTempK
				if temp == 0 {
					temp = 260
				}
				mSurf := m.SurfaceTempK
				isTerr := HasTerrestrialBiosphere(m.MoonClass, m.Hydrosphere, &BodyProps{
					RockFrac: &m.RockFrac, IceFrac: &m.IceFrac, SurfaceTempK: &mSurf,
				})
				priority := 1
				if isTerr {
					priority = 3
				}
				if priority > bestPriority {
					bestPriority = priority
					best = &homeworldCandidate{
						planetKey:     MakeMoonKey(system.ID, zi, bi, mi),
						isMoon:        true,
						isTerrestrial: isTerr,
						bodyClass:     cls,
						oceanCoverage: cov,
						tempK:         temp,
						isAmmonia:     strings.Contains(solv, "nh3") || strings.Contains(solv, "ammonia") || strings.Contains(cls, "ammonia"),
						isIcy:         strings.Contains(cls, "ice") || strings.Contains(cls, "cryo") || temp < 225,
					}
				}
			}
		}
	}
	return best
}

func pickEcologyMatchedPhenotype(world *homeworldCandidate, rand *prng.Mulberry32) AlienPhenotype {
	rare := rand.Next()
	if rare < 0.045 {
		return AlienPhenotypes["synthetic"]
	}
	if rare < 0.08 {
		return AlienPhenotypes["energy"]
	}
	var pool []string
	switch {
	case !world.isTerrestrial:
		pool = []string{"aquatic", "molluscoid"}
	case world.isAmmonia || world.isIcy:
		pool = []string{"lithoid", "fungoid", "arthropoid"}
	case world.tempK > 325 || strings.Contains(world.bodyClass, "desert") || strings.Contains(world.bodyClass, "arid"):
		pool = []string{"reptilian", "arthropoid", "lithoid"}
	default:
		pool = []string{"humanoid", "avian", "reptilian", "plantoid", "arthropoid", "fungoid"}
	}
	pickedID := pool[int(math.Floor(rand.Next()*float64(len(pool))))]
	if phen, ok := AlienPhenotypes[pickedID]; ok {
		return phen
	}
	return AlienPhenotypes["humanoid"]
}

type colonyChoice struct {
	key         string
	designation string
	priority    int
}

func chooseColonyForSystem(
	system SectorHexSystem,
	excludeKeys map[string]bool,
	isLocalSibling bool,
	rand *prng.Mulberry32,
) *colonyChoice {
	if system.SysResult == nil || len(system.SysResult.Zones) == 0 {
		return nil
	}
	var candidates []colonyChoice
	for zi, z := range system.SysResult.Zones {
		for bi, b := range z.Bodies {
			if b.Kind != "planet" {
				continue
			}
			pKey := MakePlanetKey(system.ID, fmt.Sprintf("z%d_p%d", zi, bi+1))
			if !excludeKeys[pKey] {
				cls := strings.ToLower(b.PlanetClass)
				hasBio := b.Hydrosphere != nil && b.Hydrosphere.Biosphere != nil && *b.Hydrosphere.Biosphere != ""
				isHab := HasMulticellularBiosphere(b.Hydrosphere) || hasBio ||
					strings.Contains(cls, "habitable") || strings.Contains(cls, "ocean")
				isGiant := b.GasFrac >= 0.015 || strings.Contains(cls, "gas giant") || strings.Contains(cls, "ice giant")
				var designation string
				var priority int
				switch {
				case isHab:
					if isLocalSibling || rand.Next() < 0.38 {
						designation = "Agri-World"
					} else {
						designation = "Colony"
					}
					priority = 4
				case isGiant:
					designation = "Research Station"
					priority = 2
				case strings.Contains(cls, "lava") || strings.Contains(cls, "metal") || strings.Contains(cls, "coreless") || b.RockFrac > 0.65:
					if rand.Next() < 0.45 && !isLocalSibling {
						designation = "Industrial Hub"
					} else {
						designation = "Mining Outpost"
					}
					priority = 3
				default:
					if isLocalSibling || rand.Next() < 0.5 {
						designation = "Mining Outpost"
					} else {
						designation = "Research Station"
					}
					priority = 1
				}
				candidates = append(candidates, colonyChoice{key: pKey, designation: designation, priority: priority})
			}

			for mi, m := range b.Moons {
				mKey := MakeMoonKey(system.ID, zi, bi, mi)
				if excludeKeys[mKey] {
					continue
				}
				mCls := strings.ToLower(m.MoonClass)
				hasMoonBio := m.Hydrosphere != nil && m.Hydrosphere.Biosphere != nil && *m.Hydrosphere.Biosphere != ""
				isHabMoon := hasMoonBio || strings.Contains(mCls, "habitable")
				des := "Research Station"
				prio := 1
				if isHabMoon {
					des = "Agri-World"
					prio = 3
				} else if rand.Next() < 0.55 {
					des = "Mining Outpost"
				}
				candidates = append(candidates, colonyChoice{key: mKey, designation: des, priority: prio})
			}
		}
	}

	if len(candidates) == 0 {
		return nil
	}
	sort.SliceStable(candidates, func(a, b int) bool { return candidates[a].priority > candidates[b].priority })
	topN := len(candidates)
	if topN > 3 {
		topN = 3
	}
	picked := candidates[int(math.Floor(rand.Next()*float64(topN)))]
	return &picked
}

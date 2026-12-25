package sector

import (
	"fmt"
	"math"
	"strconv"

	"github.com/zookastro/backend-go/internal/engines/prng"
)

const (
	AutoCivTerrestrialSpawnChance = 0.50
	AutoCivOceanSpawnChance       = 0.10
)

// AutoGenerateCivilizationsForSector mirrors autoGenerateCivilizationsForSector in autoCivilizationGen.ts.
func AutoGenerateCivilizationsForSector(
	systems []SectorHexSystem,
	hyperlanes []SectorHyperlane,
	sectorSeed int64,
	terrestrialSpawnChance float64,
	oceanSpawnChance float64,
) []SectorEmpire {
	if len(systems) == 0 {
		return []SectorEmpire{}
	}

	empires := []SectorEmpire{}
	claimedSystems := make(map[string]bool)
	var targetSizes []int
	var frontiers [][]string
	systemByID := make(map[string]SectorHexSystem, len(systems))
	for _, s := range systems {
		systemByID[s.ID] = s
	}

	colorCursor := int(prng.FNV1a32(fmt.Sprintf("%d::civ_colors", sectorSeed)) % uint32(len(EmpireColorPalette)))
	for i, sys := range systems {
		if sys.Mass > 999999 {
			continue
		}
		world := findBestMulticellularWorld(sys)
		if world == nil {
			continue
		}

		sysRand := prng.NewMulberry32(prng.FNV1a32(fmt.Sprintf("%d::civ::%s", sectorSeed, sys.ID)))
		chance := oceanSpawnChance
		if world.isTerrestrial {
			chance = terrestrialSpawnChance
		}
		if sysRand.Next() >= chance {
			continue
		}

		phenotype := pickEcologyMatchedPhenotype(world, sysRand)
		ethics, government := generateSeededEthicsAndGov(phenotype.ID, sysRand)
		name := generateSeededEmpireName(phenotype.ID, sysRand)
		color := EmpireColorPalette[colorCursor%len(EmpireColorPalette)].Hex
		colorCursor = (colorCursor + 3) % len(EmpireColorPalette)

		claimedKeys := []string{world.planetKey}
		designations := map[string]string{world.planetKey: "Capital"}
		usedKeys := map[string]bool{world.planetKey: true}

		siblingCount := 2
		if sysRand.Next() < 0.35 {
			siblingCount = 0
		} else if sysRand.Next() < 0.78 {
			siblingCount = 1
		}
		for s := 0; s < siblingCount; s++ {
			sib := chooseColonyForSystem(sys, usedKeys, true, sysRand)
			if sib == nil {
				break
			}
			usedKeys[sib.key] = true
			claimedKeys = append(claimedKeys, sib.key)
			designations[sib.key] = sib.designation
		}

		empID := "civ-" + strconv.FormatUint(uint64(prng.FNV1a32(fmt.Sprintf("%d:%s", sectorSeed, sys.ID))), 36)
		empires = append(empires, SectorEmpire{
			ID:                 empID,
			Name:               name,
			Color:              color,
			Phenotype:          phenotype,
			Government:         government,
			Ethics:             ethics,
			HomeworldSystemID:  sys.ID,
			HomeworldName:      sys.Name,
			HomeworldCoord:     sys.Coord,
			HomeworldPlanetKey: world.planetKey,
			ClaimedSystemIDs:   []string{sys.ID},
			ClaimedPlanetKeys:  claimedKeys,
			PlanetDesignations: designations,
			CreatedAt:          1700000000000 + int64(i),
		})
		claimedSystems[sys.ID] = true

		sizeRoll := sysRand.Next()
		target := 1
		if sizeRoll < 0.50 {
			target = 1
		} else if sizeRoll < 0.85 {
			target = 2 + int(math.Floor(sysRand.Next()*3))
		} else {
			target = 5 + int(math.Floor(sysRand.Next()*3))
		}
		targetSizes = append(targetSizes, target)
		frontiers = append(frontiers, []string{sys.ID})
	}

	if len(empires) == 0 || len(hyperlanes) == 0 {
		return empires
	}

	// Phase 2: Conflict-free round-robin hyperlane expansion.
	adj := make(map[string][]string)
	for _, lane := range hyperlanes {
		if lane.IsWormhole {
			continue
		}
		if _, okA := systemByID[lane.SourceID]; !okA {
			continue
		}
		if _, okB := systemByID[lane.TargetID]; !okB {
			continue
		}
		adj[lane.SourceID] = append(adj[lane.SourceID], lane.TargetID)
		adj[lane.TargetID] = append(adj[lane.TargetID], lane.SourceID)
	}

	expandRand := prng.NewMulberry32(prng.FNV1a32(fmt.Sprintf("%d::civ_expand", sectorSeed)))
	progressed := true
	round := 0
	for progressed && round < 8 {
		progressed = false
		round++
		for eIdx := range empires {
			emp := &empires[eIdx]
			if len(emp.ClaimedSystemIDs) >= targetSizes[eIdx] {
				continue
			}
			frontier := frontiers[eIdx]
			claimedOne := false
			for len(frontier) > 0 && !claimedOne {
				currentID := frontier[0]
				neighbors := adj[currentID]
				var open []string
				for _, nid := range neighbors {
					if !claimedSystems[nid] && systemByID[nid].Mass <= 999999 {
						open = append(open, nid)
					}
				}
				if len(open) == 0 {
					frontier = frontier[1:]
					continue
				}
				nextID := open[int(math.Floor(expandRand.Next()*float64(len(open))))]
				nextSys := systemByID[nextID]
				claimedSystems[nextID] = true
				emp.ClaimedSystemIDs = append(emp.ClaimedSystemIDs, nextID)
				frontier = append(frontier, nextID)

				excl := make(map[string]bool, len(emp.ClaimedPlanetKeys))
				for _, k := range emp.ClaimedPlanetKeys {
					excl[k] = true
				}
				if col := chooseColonyForSystem(nextSys, excl, false, expandRand); col != nil {
					emp.ClaimedPlanetKeys = append(emp.ClaimedPlanetKeys, col.key)
					if emp.PlanetDesignations == nil {
						emp.PlanetDesignations = map[string]string{}
					}
					emp.PlanetDesignations[col.key] = col.designation
				}
				claimedOne = true
				progressed = true
			}
			frontiers[eIdx] = frontier
		}
	}

	return empires
}

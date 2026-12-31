package empires

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/engines/economy"
	"github.com/zookastro/backend-go/internal/engines/prng"
)

// SetProspectedFeaturesProvider injects the Phase 1B prospecting feature lookup provider.
func (s *Service) SetProspectedFeaturesProvider(p ProspectedFeaturesProvider) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.prospecting = p
}

// SetGalaxyTurnBridge injects the galaxies turn/stardate state bridge.
func (s *Service) SetGalaxyTurnBridge(b GalaxyTurnBridge) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.turnBridge = b
}

func (s *Service) getTurnBridge() GalaxyTurnBridge {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.turnBridge == nil {
		s.turnBridge = NewMemoryGalaxyTurnBridge()
	}
	return s.turnBridge
}

func (s *Service) getProspectingProvider() ProspectedFeaturesProvider {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.prospecting
}

func (s *Service) economyStore() (EconomyStore, error) {
	es, ok := s.store.(EconomyStore)
	if !ok {
		return nil, fmt.Errorf("%w: active empires store does not support economy persistence", ErrBadRequest)
	}
	return es, nil
}

// GetEmpireEconomy computes and caches the authoritative server-side economy breakdown
// for an empire, incorporating cached spawn habitability and surface prospecting bonuses.
func (s *Service) GetEmpireEconomy(ctx context.Context, actor contracts.Principal, galaxyID, empireID string) (EmpireEconomyResponse, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return EmpireEconomyResponse{}, ErrUnauthorized
	}
	galaxyID = strings.TrimSpace(galaxyID)
	empireID = strings.TrimSpace(empireID)
	if galaxyID == "" || empireID == "" {
		return EmpireEconomyResponse{}, fmt.Errorf("%w: galaxyId and empireId are required", ErrBadRequest)
	}

	scope := scopeFromPrincipal(actor, galaxyID)
	emp, ok, err := s.store.GetEmpire(ctx, scope, empireID)
	if err != nil {
		return EmpireEconomyResponse{}, err
	}
	if !ok || emp.GalaxyID != galaxyID {
		return EmpireEconomyResponse{}, ErrNotFound
	}

	turnState, err := s.getTurnBridge().GetTurnState(ctx, galaxyID)
	stardate := DefaultStardate
	if err == nil && turnState.CurrentStardate > 0 {
		stardate = turnState.CurrentStardate
	}

	return s.evaluateEmpireEconomy(ctx, scope, emp, stardate, true)
}

func (s *Service) evaluateEmpireEconomy(
	ctx context.Context,
	scope TenantScope,
	emp Empire,
	stardate int,
	persistLedger bool,
) (EmpireEconomyResponse, error) {
	es, err := s.economyStore()
	if err != nil {
		return EmpireEconomyResponse{}, err
	}

	treasury, hasTreasury, err := es.GetTreasury(ctx, scope, emp.ID)
	if err != nil {
		return EmpireEconomyResponse{}, err
	}
	if !hasTreasury {
		treasury = DefaultEmpireTreasury(emp.GalaxyID, emp.ID, stardate)
		if persistLedger {
			if saved, uErr := es.UpsertTreasury(ctx, scope, treasury); uErr == nil {
				treasury = saved
			}
		}
	}

	existingLedger, err := es.ListColonyLedger(ctx, scope, emp.GalaxyID, emp.ID)
	if err != nil {
		return EmpireEconomyResponse{}, err
	}
	ledgerByPlanet := make(map[string]ColonyLedgerEntry, len(existingLedger))
	for _, entry := range existingLedger {
		ledgerByPlanet[entry.PlanetKey] = entry
	}

	planetKeys := collectEmpirePlanetKeys(emp)
	species := resolveEmpireSpeciesProfile(emp)
	techNorm := normalizeTechLevel(treasury.TechLevel)
	prospProvider := s.getProspectingProvider()

	colonies := make([]economy.SpawnedColony, 0, len(planetKeys))
	for _, pk := range planetKeys {
		desig := emp.PlanetDesignations[pk]
		if strings.TrimSpace(desig) == "" {
			if pk == emp.HomeworldPlanetKey {
				desig = "Capital"
			} else {
				desig = "Colony"
			}
		}

		env := resolvePlanetEnvForEmpire(emp, pk, species)
		env.SystemOtherStations = countEmpireOtherStationsInSystem(emp, pk)
		role := economy.MapDesignationToColonyRole(desig, &env)

		var cachedHab *float64
		var cachedPop *float64
		if prev, ok := ledgerByPlanet[pk]; ok {
			h := prev.Habitability
			cachedHab = &h
			if prev.Role == role && prev.PopulationBillions > 0 {
				p := prev.PopulationBillions
				cachedPop = &p
			}
		}

		var engFeatures []economy.ProspectedFeature
		if prospProvider != nil {
			if rawFeatures, pErr := prospProvider.GetPlanetProspectedFeatures(ctx, emp.GalaxyID, pk); pErr == nil && len(rawFeatures) > 0 {
				engFeatures = make([]economy.ProspectedFeature, 0, len(rawFeatures))
				for _, rf := range rawFeatures {
					engFeatures = append(engFeatures, economy.ProspectedFeature{
						FeatureType: rf.FeatureType,
						Lat:         rf.Lat,
						Lon:         rf.Lon,
						BonusTarget: rf.BonusTarget,
						BonusPct:    rf.BonusPct,
					})
				}
			}
		}

		spawned := economy.SpawnColony(economy.SpawnColonyParams{
			ID:                 pk,
			Role:               role,
			Planet:             env,
			SpeciesHomeworld:   species,
			TechLevel:          &techNorm,
			CachedHabitability: cachedHab,
			CachedPopBillions:  cachedPop,
			ProspectedFeatures: engFeatures,
		})
		colonies = append(colonies, spawned)

		if persistLedger {
			var pb economy.ProspectingBonus
			if spawned.ProspectingBonus != nil {
				pb = *spawned.ProspectingBonus
			}
			sysID := ParseSystemIDFromPlanetKey(pk)
			if sysID == "" {
				sysID = emp.HomeworldSystemID
			}
			if sysID == "" {
				sysID = pk
			}
			_, _ = es.UpsertColonyLedger(ctx, scope, ColonyLedgerEntry{
				GalaxyID:           emp.GalaxyID,
				EmpireID:           emp.ID,
				SystemID:           sysID,
				PlanetKey:          pk,
				Role:               spawned.Role,
				Habitability:       spawned.Habitability,
				PopulationBillions: spawned.PopulationBillions,
				ProspectingBonus:   pb,
				CachedEconomy:      spawned.Economy,
			})
		}
	}

	total := economy.ComputeSystemEconomyTotal(colonies)
	return EmpireEconomyResponse{
		EmpireID:         emp.ID,
		GalaxyID:         emp.GalaxyID,
		Stardate:         stardate,
		Treasury:         treasury,
		Colonies:         total.Colonies,
		TotalNet:         total.Net,
		TotalProduction:  total.Production,
		TotalUpkeep:      total.Upkeep,
		TotalGrossValue:  total.TotalGrossValue,
		TotalUpkeepValue: total.TotalUpkeepValue,
		TotalNetValue:    total.TotalNetValue,
		BalanceLabel:     total.BalanceLabel,
	}, nil
}

func normalizeTechLevel(dbTech float64) float64 {
	if dbTech <= 1.0 {
		return 0.0
	}
	if dbTech >= 10.0 {
		return 1.0
	}
	return (dbTech - 1.0) / 9.0
}

func collectEmpirePlanetKeys(emp Empire) []string {
	seen := make(map[string]struct{}, len(emp.ClaimedPlanetKeys)+len(emp.PlanetDesignations)+1)
	for _, pk := range emp.ClaimedPlanetKeys {
		if k := strings.TrimSpace(pk); k != "" {
			seen[k] = struct{}{}
		}
	}
	for pk := range emp.PlanetDesignations {
		if k := strings.TrimSpace(pk); k != "" {
			seen[k] = struct{}{}
		}
	}
	if hw := strings.TrimSpace(emp.HomeworldPlanetKey); hw != "" {
		seen[hw] = struct{}{}
	}
	keys := make([]string, 0, len(seen))
	for k := range seen {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func countEmpireOtherStationsInSystem(emp Empire, selfKey string) int {
	selfSys := ParseSystemIDFromPlanetKey(selfKey)
	if selfSys == "" {
		return 0
	}
	keys := collectEmpirePlanetKeys(emp)
	count := 0
	for _, k := range keys {
		if k == selfKey {
			continue
		}
		if ParseSystemIDFromPlanetKey(k) != selfSys {
			continue
		}
		desig := emp.PlanetDesignations[k]
		if economy.IsStationDesignation(desig) {
			count++
		}
	}
	return count
}

func resolveEmpireSpeciesProfile(emp Empire) economy.SpeciesHomeworldProfile {
	phenID := "humanoid"
	if emp.Phenotype != nil {
		if idStr, ok := emp.Phenotype["id"].(string); ok && strings.TrimSpace(idStr) != "" {
			phenID = idStr
		}
	}
	profile := economy.ResolveSpeciesHomeworldFromPhenotypeID(phenID, nil)
	if emp.Phenotype != nil {
		if solv, ok := emp.Phenotype["solvent"].(string); ok && strings.EqualFold(strings.TrimSpace(solv), "ammonia") {
			profile.Solvent = economy.SolventAmmonia
			profile.TempK = 215
			profile.O2 = 0
			profile.CO2 = 0.002
			profile.NH3 = 0.08
			profile.H2O = 0
		}
		if bio, ok := emp.Phenotype["biology"].(string); ok && strings.TrimSpace(bio) != "" {
			switch strings.ToLower(strings.TrimSpace(bio)) {
			case "standard":
				profile.Biology = economy.BiologyStandard
			case "plantoid":
				profile.Biology = economy.BiologyPlantoid
			case "fungoid":
				profile.Biology = economy.BiologyFungoid
			case "synthetic":
				profile.Biology = economy.BiologySynthetic
			case "cybernetic":
				profile.Biology = economy.BiologyCybernetic
			}
		}
	}
	return profile
}

func resolvePlanetEnvForEmpire(emp Empire, planetKey string, species economy.SpeciesHomeworldProfile) economy.HabitabilityPlanetEnv {
	// Check optional client/seed-supplied planet environment overrides in empire metadata.
	if emp.Metadata != nil {
		if rawEnvs, ok := emp.Metadata["planetEnvs"].(map[string]any); ok {
			if rawPlanet, exists := rawEnvs[planetKey]; exists {
				if buf, err := json.Marshal(rawPlanet); err == nil {
					var env economy.HabitabilityPlanetEnv
					if err := json.Unmarshal(buf, &env); err == nil && env.TempK > 0 {
						return env
					}
				}
			}
		}
	}

	// Homeworld matches the species' homeworld conditions deterministically.
	if planetKey != "" && planetKey == emp.HomeworldPlanetKey {
		liq := economy.LiquidH2O
		if species.Solvent == economy.SolventAmmonia {
			liq = economy.LiquidNH3
		}
		return economy.HabitabilityPlanetEnv{
			TempK:             species.TempK,
			TotalPressureAtm:  species.TotalPressureAtm,
			O2:                species.O2,
			CO2:               species.CO2,
			SO2:               species.SO2,
			NH3:               species.NH3,
			H2O:               species.H2O,
			IronContent:       0.55,
			HasBiosphere:      true,
			NonAqueousLiquids: []economy.NonAqueousLiquid{liq},
		}
	}

	// Deterministic procedural planet environment fallback seeded from (galaxyID, planetKey).
	r := prng.New(prng.SeedFromString(emp.GalaxyID + ":" + planetKey))
	tempOffset := (r.Next()*2.0 - 1.0) * 55.0
	pressure := math.Max(0.25, 0.4+r.Next()*1.4)
	iron := 0.25 + r.Next()*0.7
	isOcean := r.Next() < 0.25
	hasRings := r.Next() < 0.20
	hasBio := r.Next() < 0.35
	o2 := species.O2 * (0.65 + r.Next()*0.55)
	co2 := species.CO2 + r.Next()*0.015
	nh3 := species.NH3
	h2o := species.H2O
	liquids := []economy.NonAqueousLiquid{economy.LiquidH2O}
	if species.Solvent == economy.SolventAmmonia {
		liquids = []economy.NonAqueousLiquid{economy.LiquidNH3}
	}

	return economy.HabitabilityPlanetEnv{
		TempK:             math.Max(170, species.TempK+tempOffset),
		TotalPressureAtm:  pressure,
		O2:                o2,
		CO2:               co2,
		SO2:               0.0,
		NH3:               nh3,
		H2O:               h2o,
		IronContent:       iron,
		IsOceanWorld:      isOcean,
		HasRings:          hasRings,
		HasBiosphere:      hasBio,
		NonAqueousLiquids: liquids,
	}
}

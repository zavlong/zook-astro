package empires

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/engines/economy"
)

// SetTurnReady toggles the calling user's turn readiness and auto-advances the stardate
// when turnConfig.mode == "all_ready" (or autoAdvanceAllReady is true) and all active
// players in the galaxy are ready.
func (s *Service) SetTurnReady(ctx context.Context, actor contracts.Principal, galaxyID string, ready bool) (TurnReadyResponse, error) {
	if !actor.IsAuthenticated() {
		return TurnReadyResponse{}, ErrUnauthorized
	}
	galaxyID = strings.TrimSpace(galaxyID)
	if galaxyID == "" {
		return TurnReadyResponse{}, fmt.Errorf("%w: galaxyId is required", ErrBadRequest)
	}

	bridge := s.getTurnBridge()
	state, err := bridge.SetMemberReady(ctx, galaxyID, actor.UserID, ready)
	if err != nil {
		return TurnReadyResponse{}, err
	}

	readyCount, totalPlayers := countActivePlayerReadiness(state.Members)
	stardate := state.CurrentStardate
	if stardate <= 0 {
		stardate = DefaultStardate
	}

	resp := TurnReadyResponse{
		GalaxyID:     galaxyID,
		Ready:        ready,
		ReadyCount:   readyCount,
		TotalPlayers: totalPlayers,
		AutoAdvanced: false,
		Stardate:     stardate,
	}

	shouldAuto := (state.TurnConfig.Mode == TurnModeAllReady || state.TurnConfig.AutoAdvanceAllReady) &&
		totalPlayers > 0 && readyCount == totalPlayers

	if shouldAuto {
		adv, advErr := s.AdvanceTurn(ctx, actor, galaxyID, TriggerAllReady)
		if advErr != nil {
			return TurnReadyResponse{}, advErr
		}
		resp.AutoAdvanced = true
		resp.Stardate = adv.Stardate
		resp.Ready = false
		resp.ReadyCount = 0
		entry := adv.HistoryEntry
		resp.TurnHistory = &entry
	}

	return resp, nil
}

// AdvanceTurn validates turn-clock rules (manual, all_ready, scheduled), atomically
// accrues all 6 resources across every empire in the galaxy, increments the stardate,
// resets ready_for_turn flags, persists galaxy_turn_history, and broadcasts galaxy.turn_advanced.
func (s *Service) AdvanceTurn(ctx context.Context, actor contracts.Principal, galaxyID, triggerKind string) (TurnAdvanceResponse, error) {
	if !actor.IsAuthenticated() {
		return TurnAdvanceResponse{}, ErrUnauthorized
	}
	galaxyID = strings.TrimSpace(galaxyID)
	if galaxyID == "" {
		return TurnAdvanceResponse{}, fmt.Errorf("%w: galaxyId is required", ErrBadRequest)
	}

	es, err := s.economyStore()
	if err != nil {
		return TurnAdvanceResponse{}, err
	}

	s.turnMu.Lock()
	defer s.turnMu.Unlock()

	bridge := s.getTurnBridge()
	state, err := bridge.GetTurnState(ctx, galaxyID)
	if err != nil {
		return TurnAdvanceResponse{}, err
	}

	trigger, err := normalizeTriggerKind(triggerKind, state.TurnConfig.Mode)
	if err != nil {
		return TurnAdvanceResponse{}, err
	}

	if err := validateTurnAdvancePermission(actor, state, trigger, time.Now().UTC()); err != nil {
		return TurnAdvanceResponse{}, err
	}

	curStardate := state.CurrentStardate
	if curStardate <= 0 {
		curStardate = DefaultStardate
	}
	newStardate := curStardate + 1

	scope := scopeFromPrincipal(actor, galaxyID)
	empireList, err := s.store.ListEmpires(ctx, scope, galaxyID)
	if err != nil {
		return TurnAdvanceResponse{}, err
	}

	treasuriesToSave := make([]EmpireTreasury, 0, len(empireList))
	scores := make([]EmpireScoreSnapshot, 0, len(empireList))

	for _, emp := range empireList {
		econResp, err := s.evaluateEmpireEconomy(ctx, scope, emp, curStardate, true)
		if err != nil {
			return TurnAdvanceResponse{}, err
		}

		t := econResp.Treasury
		t.Energy = clampNonNeg2(t.Energy + econResp.TotalNet.Energy)
		t.Minerals = clampNonNeg2(t.Minerals + econResp.TotalNet.Minerals)
		t.Food = clampNonNeg2(t.Food + econResp.TotalNet.Food)
		t.Alloys = clampNonNeg2(t.Alloys + econResp.TotalNet.Alloys)
		t.ConsumerGoods = clampNonNeg2(t.ConsumerGoods + econResp.TotalNet.ConsumerGoods)
		t.Research = clampNonNeg2(t.Research + econResp.TotalNet.Research)
		t.LastTickStardate = newStardate

		popBillions := 0.0
		for _, col := range econResp.Colonies {
			popBillions += col.PopulationBillions
		}
		score := computeEmpireScore(len(emp.ClaimedSystemIDs), len(econResp.Colonies), popBillions, econResp.TotalNetValue, t.TechLevel, t.Research)
		t.ScoreTotal = score

		treasuriesToSave = append(treasuriesToSave, t)
		scores = append(scores, EmpireScoreSnapshot{
			EmpireID:           emp.ID,
			EmpireName:         emp.Name,
			OwnerUserID:        emp.OwnerUserID,
			SystemCount:        len(emp.ClaimedSystemIDs),
			ColonyCount:        len(econResp.Colonies),
			PopulationBillions: economy.Round2(popBillions),
			NetValue:           econResp.TotalNetValue,
			TechLevel:          t.TechLevel,
			ScoreTotal:         t.ScoreTotal,
		})
	}

	sort.Slice(scores, func(i, j int) bool {
		if scores[i].ScoreTotal != scores[j].ScoreTotal {
			return scores[i].ScoreTotal > scores[j].ScoreTotal
		}
		return scores[i].EmpireID < scores[j].EmpireID
	})

	// Insert the immutable turn history row first so a duplicate-stardate conflict
	// never leaves treasuries or galaxies.current_stardate partially advanced.
	historyEntry, err := es.InsertTurnHistory(ctx, scope, GalaxyTurnHistoryEntry{
		ID:               uuid.NewString(),
		GalaxyID:         galaxyID,
		Stardate:         newStardate,
		AdvancedByUserID: actor.UserID,
		TriggerKind:      trigger,
		Scores:           scores,
		CreatedAt:        time.Now().UTC(),
	})
	if err != nil {
		return TurnAdvanceResponse{}, err
	}

	treasuries := make([]EmpireTreasury, 0, len(treasuriesToSave))
	for _, t := range treasuriesToSave {
		savedT, err := es.UpsertTreasury(ctx, scope, t)
		if err != nil {
			return TurnAdvanceResponse{}, err
		}
		treasuries = append(treasuries, savedT)
	}

	if err := bridge.AdvanceStardate(ctx, galaxyID, newStardate); err != nil {
		return TurnAdvanceResponse{}, err
	}

	resp := TurnAdvanceResponse{
		GalaxyID:     galaxyID,
		Stardate:     newStardate,
		TriggerKind:  trigger,
		Treasuries:   treasuries,
		Scores:       scores,
		HistoryEntry: historyEntry,
	}
	s.publish(ctx, EventTurnAdvanced, galaxyID, actor.OrgID, actor.UserID, map[string]any{
		"galaxyId":     galaxyID,
		"stardate":     newStardate,
		"triggerKind":  trigger,
		"scores":       scores,
		"historyEntry": historyEntry,
	})
	return resp, nil
}

// GetTurnHistory returns the current stardate and recent turn history entries for a galaxy.
func (s *Service) GetTurnHistory(ctx context.Context, actor contracts.Principal, galaxyID string, limit int) (TurnHistoryResponse, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return TurnHistoryResponse{}, ErrUnauthorized
	}
	galaxyID = strings.TrimSpace(galaxyID)
	if galaxyID == "" {
		return TurnHistoryResponse{}, fmt.Errorf("%w: galaxyId is required", ErrBadRequest)
	}
	es, err := s.economyStore()
	if err != nil {
		return TurnHistoryResponse{}, err
	}

	state, stateErr := s.getTurnBridge().GetTurnState(ctx, galaxyID)
	stardate := DefaultStardate
	if stateErr == nil && state.CurrentStardate > 0 {
		stardate = state.CurrentStardate
	}

	history, err := es.ListTurnHistory(ctx, scopeFromPrincipal(actor, galaxyID), galaxyID, limit)
	if err != nil {
		return TurnHistoryResponse{}, err
	}
	if history == nil {
		history = []GalaxyTurnHistoryEntry{}
	}
	return TurnHistoryResponse{
		GalaxyID:        galaxyID,
		CurrentStardate: stardate,
		History:         history,
	}, nil
}

func normalizeTriggerKind(raw, configMode string) (string, error) {
	t := strings.ToLower(strings.TrimSpace(raw))
	if t == "" {
		t = strings.ToLower(strings.TrimSpace(configMode))
	}
	if t == "" {
		t = TriggerManual
	}
	switch t {
	case TriggerManual, TriggerAllReady, TriggerScheduled:
		return t, nil
	default:
		return "", fmt.Errorf("%w: triggerKind must be 'manual', 'all_ready', or 'scheduled'", ErrBadRequest)
	}
}

func countActivePlayerReadiness(members []GalaxyMemberTurnState) (readyCount int, totalPlayers int) {
	for _, m := range members {
		if strings.EqualFold(strings.TrimSpace(m.Role), "spectator") {
			continue
		}
		totalPlayers++
		if m.ReadyForTurn {
			readyCount++
		}
	}
	return readyCount, totalPlayers
}

func findMemberRole(state GalaxyTurnState, userID string) (string, bool) {
	if state.OwnerUserID != "" && state.OwnerUserID == userID {
		return "owner", true
	}
	for _, m := range state.Members {
		if m.UserID == userID {
			return strings.ToLower(strings.TrimSpace(m.Role)), true
		}
	}
	return "", false
}

func validateTurnAdvancePermission(actor contracts.Principal, state GalaxyTurnState, trigger string, now time.Time) error {
	if actor.IsPlatformAdmin() {
		return nil
	}

	switch trigger {
	case TriggerManual:
		if state.IsMultiplayer {
			role, ok := findMemberRole(state, actor.UserID)
			if !ok || (role != "owner" && role != "officer") {
				return fmt.Errorf("%w: only galaxy host or officer may manually advance multiplayer turns", ErrForbidden)
			}
			return nil
		}
		if state.OwnerUserID != "" && state.OwnerUserID != actor.UserID {
			if _, ok := findMemberRole(state, actor.UserID); !ok {
				return fmt.Errorf("%w: only campaign owner may advance turns", ErrForbidden)
			}
		}
		return nil

	case TriggerAllReady:
		readyCount, totalPlayers := countActivePlayerReadiness(state.Members)
		if totalPlayers > 0 && readyCount < totalPlayers {
			return fmt.Errorf("%w: waiting on players (%d/%d ready)", ErrConflict, readyCount, totalPlayers)
		}
		return nil

	case TriggerScheduled:
		interval := state.TurnConfig.IntervalSeconds
		if interval <= 0 {
			return fmt.Errorf("%w: scheduled turn interval is not configured", ErrConflict)
		}
		if !state.LastTurnAt.IsZero() {
			elapsed := now.Sub(state.LastTurnAt)
			needed := time.Duration(interval) * time.Second
			if elapsed < needed {
				return fmt.Errorf("%w: scheduled turn interval has not elapsed (%ds remaining)", ErrConflict, int(math.Ceil((needed-elapsed).Seconds())))
			}
		}
		return nil
	}
	return nil
}

func clampNonNeg2(v float64) float64 {
	if v < 0 {
		return 0
	}
	return economy.Round2(v)
}

func computeEmpireScore(systems, colonies int, popBillions, netValue, techLevel, researchStockpile float64) float64 {
	netPart := 0.0
	if netValue > 0 {
		netPart = netValue * 2.0
	}
	score := float64(systems)*25.0 +
		float64(colonies)*40.0 +
		popBillions*15.0 +
		techLevel*50.0 +
		netPart +
		researchStockpile*0.25
	return economy.Round2(score)
}

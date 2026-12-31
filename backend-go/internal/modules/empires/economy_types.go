package empires

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/zookastro/backend-go/internal/engines/economy"
)

// Domain event and turn ticker constants for Phase 1C.
const (
	EventTurnAdvanced = "galaxy.turn_advanced"

	DefaultStardate = 2200

	TriggerManual    = "manual"
	TriggerAllReady  = "all_ready"
	TriggerScheduled = "scheduled"

	TurnModeManual    = "manual"
	TurnModeAllReady  = "all_ready"
	TurnModeScheduled = "scheduled"
)

// EmpireTreasury represents an empire's authoritative 6-resource stockpile and score.
type EmpireTreasury struct {
	EmpireID         string    `json:"empireId"`
	GalaxyID         string    `json:"galaxyId"`
	Energy           float64   `json:"energy"`
	Minerals         float64   `json:"minerals"`
	Food             float64   `json:"food"`
	Alloys           float64   `json:"alloys"`
	ConsumerGoods    float64   `json:"consumerGoods"`
	Research         float64   `json:"research"`
	TechLevel        float64   `json:"techLevel"`
	ScoreTotal       float64   `json:"scoreTotal"`
	LastTickStardate int       `json:"lastTickStardate"`
	UpdatedAt        time.Time `json:"updatedAt"`
}

// DefaultEmpireTreasury returns the initial starting stockpile for a newly evaluated empire.
func DefaultEmpireTreasury(galaxyID, empireID string, stardate int) EmpireTreasury {
	if stardate <= 0 {
		stardate = DefaultStardate
	}
	return EmpireTreasury{
		EmpireID:         empireID,
		GalaxyID:         galaxyID,
		Energy:           100.0,
		Minerals:         100.0,
		Food:             50.0,
		Alloys:           25.0,
		ConsumerGoods:    25.0,
		Research:         0.0,
		TechLevel:        1.0,
		ScoreTotal:       0.0,
		LastTickStardate: stardate,
		UpdatedAt:        time.Now().UTC(),
	}
}

// ColonyLedgerEntry persists a colony's spawn-cached habitability, population,
// prospecting bonus, and computed economy breakdown.
type ColonyLedgerEntry struct {
	ID                 string                         `json:"id"`
	GalaxyID           string                         `json:"galaxyId"`
	EmpireID           string                         `json:"empireId"`
	SystemID           string                         `json:"systemId"`
	PlanetKey          string                         `json:"planetKey"`
	Role               economy.ColonyRole             `json:"role"`
	Habitability       float64                        `json:"habitability"`
	PopulationBillions float64                        `json:"populationBillions"`
	ProspectingBonus   economy.ProspectingBonus       `json:"prospectingBonus"`
	CachedEconomy      economy.ColonyEconomyBreakdown `json:"cachedEconomy"`
	UpdatedAt          time.Time                      `json:"updatedAt"`
}

// EmpireScoreSnapshot captures one empire's score metrics at a stardate tick.
type EmpireScoreSnapshot struct {
	EmpireID           string  `json:"empireId"`
	EmpireName         string  `json:"empireName"`
	OwnerUserID        string  `json:"ownerUserId,omitempty"`
	SystemCount        int     `json:"systemCount"`
	ColonyCount        int     `json:"colonyCount"`
	PopulationBillions float64 `json:"populationBillions"`
	NetValue           float64 `json:"netValue"`
	TechLevel          float64 `json:"techLevel"`
	ScoreTotal         float64 `json:"scoreTotal"`
}

// GalaxyTurnHistoryEntry records an immutable stardate turn advancement snapshot.
type GalaxyTurnHistoryEntry struct {
	ID               string                `json:"id"`
	GalaxyID         string                `json:"galaxyId"`
	Stardate         int                   `json:"stardate"`
	AdvancedByUserID string                `json:"advancedByUserId,omitempty"`
	TriggerKind      string                `json:"triggerKind"` // manual | all_ready | scheduled
	Scores           []EmpireScoreSnapshot `json:"scores"`
	CreatedAt        time.Time             `json:"createdAt"`
}

// EmpireEconomyResponse is returned by GET /api/galaxies/{galaxyId}/empires/{empireId}/economy.
type EmpireEconomyResponse struct {
	EmpireID         string                     `json:"empireId"`
	GalaxyID         string                     `json:"galaxyId"`
	Stardate         int                        `json:"stardate"`
	Treasury         EmpireTreasury             `json:"treasury"`
	Colonies         []economy.SpawnedColony    `json:"colonies"`
	TotalNet         economy.ResourceBundle     `json:"totalNet"`
	TotalProduction  economy.ResourceBundle     `json:"totalProduction"`
	TotalUpkeep      economy.ResourceBundle     `json:"totalUpkeep"`
	TotalGrossValue  float64                    `json:"totalGrossValue"`
	TotalUpkeepValue float64                    `json:"totalUpkeepValue"`
	TotalNetValue    float64                    `json:"totalNetValue"`
	BalanceLabel     economy.SystemBalanceLabel `json:"balanceLabel"`
}

// TurnReadyResponse is returned by POST /api/galaxies/{galaxyId}/turns/ready.
type TurnReadyResponse struct {
	GalaxyID     string                  `json:"galaxyId"`
	Ready        bool                    `json:"ready"`
	ReadyCount   int                     `json:"readyCount"`
	TotalPlayers int                     `json:"totalPlayers"`
	AutoAdvanced bool                    `json:"autoAdvanced"`
	Stardate     int                     `json:"stardate"`
	TurnHistory  *GalaxyTurnHistoryEntry `json:"turnHistory,omitempty"`
}

// TurnAdvanceResponse is returned by POST /api/galaxies/{galaxyId}/turns/advance.
type TurnAdvanceResponse struct {
	GalaxyID     string                 `json:"galaxyId"`
	Stardate     int                    `json:"stardate"`
	TriggerKind  string                 `json:"triggerKind"`
	Treasuries   []EmpireTreasury       `json:"treasuries"`
	Scores       []EmpireScoreSnapshot  `json:"scores"`
	HistoryEntry GalaxyTurnHistoryEntry `json:"historyEntry"`
}

// TurnHistoryResponse is returned by GET /api/galaxies/{galaxyId}/turns/history.
type TurnHistoryResponse struct {
	GalaxyID        string                   `json:"galaxyId"`
	CurrentStardate int                      `json:"currentStardate"`
	History         []GalaxyTurnHistoryEntry `json:"history"`
}

// ProspectedFeature matches contracts.ProspectedFeature structurally without creating merge conflicts.
type ProspectedFeature struct {
	FeatureType string  `json:"featureType"`
	Lat         float64 `json:"lat"`
	Lon         float64 `json:"lon"`
	BonusTarget string  `json:"bonusTarget,omitempty"`
	BonusPct    float64 `json:"bonusPct,omitempty"`
}

// ProspectedFeaturesProvider supplies surveyed surface/orbital features for a planet.
type ProspectedFeaturesProvider interface {
	GetPlanetProspectedFeatures(ctx context.Context, galaxyID, planetKey string) ([]ProspectedFeature, error)
}

// GalaxyTurnConfig mirrors galaxies.TurnConfig without importing modules/galaxies.
type GalaxyTurnConfig struct {
	Mode                string `json:"mode"`
	IntervalSeconds     int    `json:"intervalSeconds"`
	AutoAdvanceAllReady bool   `json:"autoAdvanceAllReady"`
}

// GalaxyMemberTurnState tracks per-member role and turn readiness for a galaxy.
type GalaxyMemberTurnState struct {
	UserID       string `json:"userId"`
	Role         string `json:"role"` // owner | officer | player | spectator
	ReadyForTurn bool   `json:"readyForTurn"`
}

// GalaxyTurnState provides the turn clock, ruleset, and member readiness for a galaxy.
type GalaxyTurnState struct {
	GalaxyID        string                  `json:"galaxyId"`
	OwnerUserID     string                  `json:"ownerUserId"`
	IsMultiplayer   bool                    `json:"isMultiplayer"`
	CurrentStardate int                     `json:"currentStardate"`
	TurnConfig      GalaxyTurnConfig        `json:"turnConfig"`
	LastTurnAt      time.Time               `json:"lastTurnAt"`
	Members         []GalaxyMemberTurnState `json:"members"`
}

// GalaxyTurnBridge decouples empires turn orchestration from galaxies persistence.
type GalaxyTurnBridge interface {
	GetTurnState(ctx context.Context, galaxyID string) (GalaxyTurnState, error)
	SetMemberReady(ctx context.Context, galaxyID, userID string, ready bool) (GalaxyTurnState, error)
	AdvanceStardate(ctx context.Context, galaxyID string, newStardate int) error
}

// EconomyStore defines persistence for treasuries, colony ledgers, and turn history.
type EconomyStore interface {
	GetTreasury(ctx context.Context, scope TenantScope, empireID string) (EmpireTreasury, bool, error)
	UpsertTreasury(ctx context.Context, scope TenantScope, treasury EmpireTreasury) (EmpireTreasury, error)
	ListTreasuries(ctx context.Context, scope TenantScope, galaxyID string) ([]EmpireTreasury, error)

	UpsertColonyLedger(ctx context.Context, scope TenantScope, entry ColonyLedgerEntry) (ColonyLedgerEntry, error)
	ListColonyLedger(ctx context.Context, scope TenantScope, galaxyID, empireID string) ([]ColonyLedgerEntry, error)

	InsertTurnHistory(ctx context.Context, scope TenantScope, entry GalaxyTurnHistoryEntry) (GalaxyTurnHistoryEntry, error)
	ListTurnHistory(ctx context.Context, scope TenantScope, galaxyID string, limit int) ([]GalaxyTurnHistoryEntry, error)
}

// MemoryGalaxyTurnBridge is a concurrency-safe default GalaxyTurnBridge for offline/unit tests.
type MemoryGalaxyTurnBridge struct {
	mu     sync.RWMutex
	states map[string]*GalaxyTurnState
}

// NewMemoryGalaxyTurnBridge creates an in-memory turn bridge.
func NewMemoryGalaxyTurnBridge() *MemoryGalaxyTurnBridge {
	return &MemoryGalaxyTurnBridge{
		states: make(map[string]*GalaxyTurnState),
	}
}

// ConfigureGalaxy seeds or updates a galaxy's turn state in the in-memory bridge.
func (b *MemoryGalaxyTurnBridge) ConfigureGalaxy(st GalaxyTurnState) {
	b.mu.Lock()
	defer b.mu.Unlock()
	cp := cloneTurnState(st)
	if cp.CurrentStardate <= 0 {
		cp.CurrentStardate = DefaultStardate
	}
	if strings.TrimSpace(cp.TurnConfig.Mode) == "" {
		cp.TurnConfig.Mode = TurnModeManual
	}
	b.states[cp.GalaxyID] = &cp
}

func (b *MemoryGalaxyTurnBridge) ensureLocked(galaxyID string) *GalaxyTurnState {
	st, ok := b.states[galaxyID]
	if !ok {
		st = &GalaxyTurnState{
			GalaxyID:        galaxyID,
			CurrentStardate: DefaultStardate,
			TurnConfig:      GalaxyTurnConfig{Mode: TurnModeManual},
			Members:         []GalaxyMemberTurnState{},
		}
		b.states[galaxyID] = st
	}
	return st
}

// GetTurnState returns the current turn state for galaxyID.
func (b *MemoryGalaxyTurnBridge) GetTurnState(_ context.Context, galaxyID string) (GalaxyTurnState, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return cloneTurnState(*b.ensureLocked(galaxyID)), nil
}

// SetMemberReady marks a user's turn readiness and returns the updated galaxy state.
func (b *MemoryGalaxyTurnBridge) SetMemberReady(_ context.Context, galaxyID, userID string, ready bool) (GalaxyTurnState, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	st := b.ensureLocked(galaxyID)
	found := false
	for i := range st.Members {
		if st.Members[i].UserID == userID {
			st.Members[i].ReadyForTurn = ready
			found = true
			break
		}
	}
	if !found && userID != "" {
		role := "player"
		if st.OwnerUserID == "" || st.OwnerUserID == userID {
			st.OwnerUserID = userID
			role = "owner"
		}
		st.Members = append(st.Members, GalaxyMemberTurnState{
			UserID:       userID,
			Role:         role,
			ReadyForTurn: ready,
		})
	}
	return cloneTurnState(*st), nil
}

// AdvanceStardate increments the galaxy stardate and resets all member ready flags.
func (b *MemoryGalaxyTurnBridge) AdvanceStardate(_ context.Context, galaxyID string, newStardate int) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	st := b.ensureLocked(galaxyID)
	st.CurrentStardate = newStardate
	st.LastTurnAt = time.Now().UTC()
	for i := range st.Members {
		st.Members[i].ReadyForTurn = false
	}
	return nil
}

func cloneTurnState(st GalaxyTurnState) GalaxyTurnState {
	cp := st
	if st.Members != nil {
		cp.Members = make([]GalaxyMemberTurnState, len(st.Members))
		copy(cp.Members, st.Members)
	} else {
		cp.Members = []GalaxyMemberTurnState{}
	}
	return cp
}

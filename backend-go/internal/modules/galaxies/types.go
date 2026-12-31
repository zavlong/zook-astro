package galaxies

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// Domain constants matching SQL CHECK constraints in 0005 & 0011 migrations.
const (
	ModeSectors = "sectors"
	ModeCompact = "compact"

	VisibilityPrivate = "private"
	VisibilityOrg     = "org"
	VisibilityLobby   = "lobby"
	VisibilityPublic  = "public"

	RoleOwner     = "owner"
	RoleOfficer   = "officer"
	RolePlayer    = "player"
	RoleSpectator = "spectator"

	StageObservatory = "observatory"
	StageSpace       = "space"
	StageCell        = "cell"

	ScaleHome    = "home"
	ScaleGalaxy  = "galaxy"
	ScaleSector  = "sector"
	ScaleSystem  = "system"
	ScaleSurface = "surface"
	ScaleCell    = "cell"

	TurnModeManual    = "manual"
	TurnModeAllReady  = "all_ready"
	TurnModeScheduled = "scheduled"

	PromoteKeepEmpire = "keep_empire"
	PromoteFreshStart = "fresh_start"

	DefaultMaxPlayers = 16
	MaxAllowedPlayers = 256
	DefaultStardate   = 2200
)

// EventBus topic constants published by the galaxies module.
const (
	EventGalaxyCreated      = "galaxy.created"
	EventGalaxyUpdated      = "galaxy.updated"
	EventLobbyMemberJoined  = "lobby.member_joined"
	EventLobbyRulesUpdated  = "lobby.rules_updated"
	EventCheckpointCreated  = "galaxy.checkpoint_created"
	EventCheckpointRestored = "galaxy.checkpoint_restored"
	EventLobbyPromoted      = "lobby.promoted"
	EventSandboxImported    = "galaxy.sandbox_imported"
)

// Sentinel errors mapped to HTTP status codes in routes.go.
var (
	ErrNotFound     = errors.New("galaxies: not found")
	ErrForbidden    = errors.New("galaxies: forbidden")
	ErrConflict     = errors.New("galaxies: conflict")
	ErrLobbyFull    = errors.New("galaxies: lobby has reached max_players")
	ErrInvalidInput = errors.New("galaxies: invalid input")
)

// TurnConfig configures how stardates/turns advance in a solo or multiplayer galaxy.
type TurnConfig struct {
	Mode                string `json:"mode"`
	IntervalSeconds     int    `json:"intervalSeconds"`
	AutoAdvanceAllReady bool   `json:"autoAdvanceAllReady"`
}

// DefaultTurnConfig returns the default manual-advance turn configuration.
func DefaultTurnConfig() TurnConfig {
	return TurnConfig{
		Mode:                TurnModeManual,
		IntervalSeconds:     0,
		AutoAdvanceAllReady: false,
	}
}

// NormalizeTurnConfig validates and canonicalizes a TurnConfig payload.
func NormalizeTurnConfig(in TurnConfig) (TurnConfig, error) {
	mode := strings.ToLower(strings.TrimSpace(in.Mode))
	if mode == "" {
		mode = TurnModeManual
	}
	switch mode {
	case TurnModeManual, TurnModeAllReady, TurnModeScheduled:
	default:
		return TurnConfig{}, fmt.Errorf("%w: turnConfig.mode must be 'manual', 'all_ready', or 'scheduled'", ErrInvalidInput)
	}
	if in.IntervalSeconds < 0 {
		return TurnConfig{}, fmt.Errorf("%w: turnConfig.intervalSeconds must be >= 0", ErrInvalidInput)
	}
	return TurnConfig{
		Mode:                mode,
		IntervalSeconds:     in.IntervalSeconds,
		AutoAdvanceAllReady: in.AutoAdvanceAllReady,
	}, nil
}

// Galaxy represents a persisted canonical galaxy ("Seed + Delta" root) and
// optional multiplayer lobby configuration.
type Galaxy struct {
	ID              string         `json:"id"`
	OwnerUserID     string         `json:"ownerUserId"`
	OrgID           string         `json:"orgId,omitempty"`
	Name            string         `json:"name"`
	Seed            int64          `json:"seed"`
	Mode            string         `json:"mode"`
	CampaignStage   string         `json:"campaignStage"`
	IsMultiplayer   bool           `json:"isMultiplayer"`
	CurrentStardate int            `json:"currentStardate"`
	TurnConfig      TurnConfig     `json:"turnConfig"`
	LastPlayedAt    time.Time      `json:"lastPlayedAt"`
	Config          map[string]any `json:"config"`
	QuantizerMap    map[string]any `json:"quantizerMap"`
	IsPublic        bool           `json:"isPublic"`
	Visibility      string         `json:"visibility"`
	InviteCode      string         `json:"inviteCode"`
	MaxPlayers      int            `json:"maxPlayers"`
	Ruleset         map[string]any `json:"ruleset"`
	SnapshotMeta    map[string]any `json:"snapshotMeta"`
	MemberCount     int            `json:"memberCount,omitempty"`
	CreatedAt       time.Time      `json:"createdAt"`
	UpdatedAt       time.Time      `json:"updatedAt"`
}

// GalaxyMember represents a multiplayer lobby participant and per-user resume point.
type GalaxyMember struct {
	GalaxyID        string         `json:"galaxyId"`
	UserID          string         `json:"userId"`
	Role            string         `json:"role"`
	EmpireID        string         `json:"empireId,omitempty"`
	LastScale       string         `json:"lastScale"`
	LastSectorCoord string         `json:"lastSectorCoord"`
	LastSystemKey   string         `json:"lastSystemKey"`
	LastPlanetKey   string         `json:"lastPlanetKey"`
	LastSurfacePose map[string]any `json:"lastSurfacePose"`
	ReadyForTurn    bool           `json:"readyForTurn"`
	JoinedAt        time.Time      `json:"joinedAt"`
	LastSeenAt      time.Time      `json:"lastSeenAt"`
}

// GalaxySnapshot captures canonical galaxy config + quantizer map + sparse metadata.
type GalaxySnapshot struct {
	GalaxyID     string         `json:"galaxyId"`
	Seed         int64          `json:"seed"`
	Mode         string         `json:"mode"`
	Config       map[string]any `json:"config"`
	QuantizerMap map[string]any `json:"quantizerMap"`
	SnapshotMeta map[string]any `json:"snapshotMeta"`
	UpdatedAt    time.Time      `json:"updatedAt"`
}

// CampaignCheckpoint represents a named Seed + Delta rollback snapshot.
type CampaignCheckpoint struct {
	ID              string         `json:"id"`
	GalaxyID        string         `json:"galaxyId"`
	CreatedByUserID string         `json:"createdByUserId,omitempty"`
	Label           string         `json:"label"`
	Stardate        int            `json:"stardate"`
	Snapshot        map[string]any `json:"snapshot"`
	CreatedAt       time.Time      `json:"createdAt"`
}

// CreateGalaxyInput holds client parameters for POST /api/galaxies.
type CreateGalaxyInput struct {
	Name            string         `json:"name"`
	Seed            int64          `json:"seed"`
	Mode            string         `json:"mode"`
	OrgID           string         `json:"orgId,omitempty"`
	CampaignStage   string         `json:"campaignStage,omitempty"`
	IsMultiplayer   *bool          `json:"isMultiplayer,omitempty"`
	CurrentStardate *int           `json:"currentStardate,omitempty"`
	TurnConfig      *TurnConfig    `json:"turnConfig,omitempty"`
	Config          map[string]any `json:"config,omitempty"`
	QuantizerMap    map[string]any `json:"quantizerMap,omitempty"`
	IsPublic        bool           `json:"isPublic"`
	Visibility      string         `json:"visibility,omitempty"`
	MaxPlayers      int            `json:"maxPlayers,omitempty"`
	Ruleset         map[string]any `json:"ruleset,omitempty"`
	SnapshotMeta    map[string]any `json:"snapshotMeta,omitempty"`
}

// UpdateGalaxyInput holds mutable fields for PUT /api/galaxies/{id}.
type UpdateGalaxyInput struct {
	Name            *string        `json:"name,omitempty"`
	Seed            *int64         `json:"seed,omitempty"`
	Mode            *string        `json:"mode,omitempty"`
	CampaignStage   *string        `json:"campaignStage,omitempty"`
	IsMultiplayer   *bool          `json:"isMultiplayer,omitempty"`
	CurrentStardate *int           `json:"currentStardate,omitempty"`
	TurnConfig      *TurnConfig    `json:"turnConfig,omitempty"`
	Config          map[string]any `json:"config,omitempty"`
	QuantizerMap    map[string]any `json:"quantizerMap,omitempty"`
	IsPublic        *bool          `json:"isPublic,omitempty"`
	Visibility      *string        `json:"visibility,omitempty"`
	MaxPlayers      *int           `json:"maxPlayers,omitempty"`
	Ruleset         map[string]any `json:"ruleset,omitempty"`
	SnapshotMeta    map[string]any `json:"snapshotMeta,omitempty"`
}

// UpdateResumeStateInput holds payload for PATCH /api/galaxies/{id}/resume-state.
type UpdateResumeStateInput struct {
	LastScale       *string        `json:"lastScale,omitempty"`
	LastSectorCoord *string        `json:"lastSectorCoord,omitempty"`
	LastSystemKey   *string        `json:"lastSystemKey,omitempty"`
	LastPlanetKey   *string        `json:"lastPlanetKey,omitempty"`
	LastSurfacePose map[string]any `json:"lastSurfacePose,omitempty"`
	ReadyForTurn    *bool          `json:"readyForTurn,omitempty"`
}

// CreateCheckpointInput holds payload for POST /api/galaxies/{id}/checkpoints.
type CreateCheckpointInput struct {
	Label    string         `json:"label"`
	Snapshot map[string]any `json:"snapshot,omitempty"`
}

// PromoteLobbyInput holds payload for POST /api/galaxies/{id}/promote-lobby.
type PromoteLobbyInput struct {
	Mode       string      `json:"mode"` // keep_empire | fresh_start
	MaxPlayers *int        `json:"maxPlayers,omitempty"`
	TurnConfig *TurnConfig `json:"turnConfig,omitempty"`
	FogOfWar   *bool       `json:"fogOfWar,omitempty"`
	Name       string      `json:"name,omitempty"`
}

// PromoteLobbyResult captures the promoted lobby galaxy, fresh invite code, and mode.
type PromoteLobbyResult struct {
	Galaxy       Galaxy `json:"galaxy"`
	InviteCode   string `json:"inviteCode"`
	PromotedMode string `json:"promotedMode"`
}

// SaveSnapshotInput holds payload for POST /api/galaxies/{id}/snapshot.
type SaveSnapshotInput struct {
	Config       map[string]any `json:"config,omitempty"`
	QuantizerMap map[string]any `json:"quantizerMap,omitempty"`
	SnapshotMeta map[string]any `json:"snapshotMeta,omitempty"`
}

// JoinGalaxyInput holds payload for POST /api/galaxies/join.
type JoinGalaxyInput struct {
	InviteCode string `json:"inviteCode"`
	Role       string `json:"role,omitempty"`
	EmpireID   string `json:"empireId,omitempty"`
}

// UpdateRulesInput holds payload for PATCH /api/galaxies/{id}/rules.
type UpdateRulesInput struct {
	Ruleset    map[string]any `json:"ruleset"`
	MaxPlayers *int           `json:"maxPlayers,omitempty"`
	Visibility *string        `json:"visibility,omitempty"`
	IsPublic   *bool          `json:"isPublic,omitempty"`
}

// NormalizeMode validates and normalizes galaxy mode ("sectors" | "compact").
func NormalizeMode(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", ModeSectors:
		return ModeSectors, true
	case ModeCompact:
		return ModeCompact, true
	default:
		return "", false
	}
}

// NormalizeCampaignStage validates campaign_stage ("observatory" | "space" | "cell").
func NormalizeCampaignStage(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", StageSpace:
		return StageSpace, true
	case StageObservatory:
		return StageObservatory, true
	case StageCell:
		return StageCell, true
	default:
		return "", false
	}
}

// NormalizeScale validates member last_scale ("home" | "galaxy" | "sector" | "system" | "surface" | "cell").
func NormalizeScale(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", ScaleGalaxy:
		return ScaleGalaxy, true
	case ScaleHome, ScaleSector, ScaleSystem, ScaleSurface, ScaleCell:
		return strings.ToLower(strings.TrimSpace(raw)), true
	default:
		return "", false
	}
}

// NormalizePromoteMode validates lobby promotion mode ("keep_empire" | "fresh_start").
func NormalizePromoteMode(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case PromoteKeepEmpire:
		return PromoteKeepEmpire, true
	case PromoteFreshStart:
		return PromoteFreshStart, true
	default:
		return "", false
	}
}

// NormalizeVisibility validates visibility ("private" | "org" | "lobby" | "public").
func NormalizeVisibility(raw string, isPublic bool) (string, bool) {
	v := strings.ToLower(strings.TrimSpace(raw))
	if v == "" {
		if isPublic {
			return VisibilityPublic, true
		}
		return VisibilityPrivate, true
	}
	switch v {
	case VisibilityPrivate, VisibilityOrg, VisibilityLobby, VisibilityPublic:
		return v, true
	default:
		return "", false
	}
}

// NormalizeJoinRole validates self-join role ("player" or "spectator").
func NormalizeJoinRole(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", RolePlayer:
		return RolePlayer, true
	case RoleSpectator:
		return RoleSpectator, true
	default:
		return "", false
	}
}

func cloneMap(src map[string]any) map[string]any {
	if src == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

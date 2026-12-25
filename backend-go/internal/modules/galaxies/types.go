package galaxies

import (
	"errors"
	"strings"
	"time"
)

// Domain constants matching SQL CHECK constraints in 0005_universe_galaxies_sectors.sql.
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

	DefaultMaxPlayers = 16
	MaxAllowedPlayers = 256
)

// EventBus topic constants published by the galaxies module.
const (
	EventGalaxyCreated     = "galaxy.created"
	EventGalaxyUpdated     = "galaxy.updated"
	EventLobbyMemberJoined = "lobby.member_joined"
	EventLobbyRulesUpdated = "lobby.rules_updated"
)

// Sentinel errors mapped to HTTP status codes in routes.go.
var (
	ErrNotFound     = errors.New("galaxies: not found")
	ErrForbidden    = errors.New("galaxies: forbidden")
	ErrConflict     = errors.New("galaxies: conflict")
	ErrLobbyFull    = errors.New("galaxies: lobby has reached max_players")
	ErrInvalidInput = errors.New("galaxies: invalid input")
)

// Galaxy represents a persisted canonical galaxy ("Seed + Delta" root) and
// optional multiplayer lobby configuration.
type Galaxy struct {
	ID           string         `json:"id"`
	OwnerUserID  string         `json:"ownerUserId"`
	OrgID        string         `json:"orgId,omitempty"`
	Name         string         `json:"name"`
	Seed         int64          `json:"seed"`
	Mode         string         `json:"mode"`
	Config       map[string]any `json:"config"`
	QuantizerMap map[string]any `json:"quantizerMap"`
	IsPublic     bool           `json:"isPublic"`
	Visibility   string         `json:"visibility"`
	InviteCode   string         `json:"inviteCode"`
	MaxPlayers   int            `json:"maxPlayers"`
	Ruleset      map[string]any `json:"ruleset"`
	SnapshotMeta map[string]any `json:"snapshotMeta"`
	MemberCount  int            `json:"memberCount,omitempty"`
	CreatedAt    time.Time      `json:"createdAt"`
	UpdatedAt    time.Time      `json:"updatedAt"`
}

// GalaxyMember represents a multiplayer lobby participant inside a galaxy.
type GalaxyMember struct {
	GalaxyID   string    `json:"galaxyId"`
	UserID     string    `json:"userId"`
	Role       string    `json:"role"`
	EmpireID   string    `json:"empireId,omitempty"`
	JoinedAt   time.Time `json:"joinedAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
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

// CreateGalaxyInput holds client parameters for POST /api/galaxies.
type CreateGalaxyInput struct {
	Name         string         `json:"name"`
	Seed         int64          `json:"seed"`
	Mode         string         `json:"mode"`
	OrgID        string         `json:"orgId,omitempty"`
	Config       map[string]any `json:"config,omitempty"`
	QuantizerMap map[string]any `json:"quantizerMap,omitempty"`
	IsPublic     bool           `json:"isPublic"`
	Visibility   string         `json:"visibility,omitempty"`
	MaxPlayers   int            `json:"maxPlayers,omitempty"`
	Ruleset      map[string]any `json:"ruleset,omitempty"`
	SnapshotMeta map[string]any `json:"snapshotMeta,omitempty"`
}

// UpdateGalaxyInput holds mutable fields for PUT /api/galaxies/{id}.
type UpdateGalaxyInput struct {
	Name         *string        `json:"name,omitempty"`
	Seed         *int64         `json:"seed,omitempty"`
	Mode         *string        `json:"mode,omitempty"`
	Config       map[string]any `json:"config,omitempty"`
	QuantizerMap map[string]any `json:"quantizerMap,omitempty"`
	IsPublic     *bool          `json:"isPublic,omitempty"`
	Visibility   *string        `json:"visibility,omitempty"`
	MaxPlayers   *int           `json:"maxPlayers,omitempty"`
	Ruleset      map[string]any `json:"ruleset,omitempty"`
	SnapshotMeta map[string]any `json:"snapshotMeta,omitempty"`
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

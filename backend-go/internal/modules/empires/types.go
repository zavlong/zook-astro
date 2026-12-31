package empires

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// Domain event topic constants emitted on the shared core EventBus.
const (
	EventEmpireCreated         = "empire.created"
	EventEmpireUpdated         = "empire.updated"
	EventEmpireDeleted         = "empire.deleted"
	EventSystemClaimed         = "empire.system_claimed"
	EventSystemUnclaimed       = "empire.system_unclaimed"
	EventPlanetClaimed         = "empire.planet_claimed"
	EventPlanetUnclaimed       = "empire.planet_unclaimed"
	EventPlanetDesignated      = "empire.planet_designated"
	EventAllianceUpdated       = "empire.alliance_updated"
	EventDiplomacyUpdated      = "empire.diplomacy_updated"
)

// Alliance membership ranks (Last War governance hierarchy).
const (
	RankLeader  = "leader"
	RankOfficer = "officer"
	RankMember  = "member"
)

// Bilateral diplomacy treaty statuses.
const (
	DiplomacyNeutral       = "neutral"
	DiplomacyNAP           = "nap"
	DiplomacyDefensivePact = "defensive_pact"
	DiplomacyFederation    = "federation"
	DiplomacyWar           = "war"
	DiplomacyRival         = "rival"
)

// Diplomacy proposal lifecycle states.
const (
	ProposalPending  = "pending"
	ProposalActive   = "active"
	ProposalRejected = "rejected"
)

// Sentinel errors returned by empires service and store operations.
var (
	ErrNotFound        = errors.New("empires: resource not found")
	ErrForbidden       = errors.New("empires: forbidden")
	ErrUnauthorized    = errors.New("empires: authentication required")
	ErrBadRequest      = errors.New("empires: invalid request")
	ErrConflict        = errors.New("empires: conflict")
	ErrVersionConflict = errors.New("empires: optimistic version conflict")
)

// ClaimConflictError carries authoritative current-owner metadata when a
// concurrent or duplicate territory claim collides on (galaxy_id, system_id)
// or (galaxy_id, planet_key), enabling HTTP 409 Conflict responses with full context.
type ClaimConflictError struct {
	ResourceType      string `json:"resourceType"` // "system" | "planet"
	GalaxyID          string `json:"galaxyId"`
	ResourceID        string `json:"resourceId"`
	CurrentEmpireID   string `json:"currentEmpireId"`
	CurrentEmpireName string `json:"currentEmpireName,omitempty"`
	ClaimedByUserID   string `json:"claimedByUserId,omitempty"`
	CurrentVersion    int    `json:"currentVersion"`
	Message           string `json:"message"`
}

func (e *ClaimConflictError) Error() string {
	if e == nil {
		return ErrConflict.Error()
	}
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("%s %q in galaxy %q is already claimed by empire %s", e.ResourceType, e.ResourceID, e.GalaxyID, e.CurrentEmpireID)
}

func (e *ClaimConflictError) Unwrap() error {
	return ErrConflict
}

// ValidDesignations lists canonical planetary colony designations supported by
// both Zook Astro sector overlays and multiplayer galactic governance.
var ValidDesignations = map[string]string{
	"capital":          "Capital",
	"colony":           "Colony",
	"mining":           "Mining",
	"mining outpost":   "Mining Outpost",
	"research":         "Research",
	"research station": "Research Station",
	"fortress":         "Fortress",
	"ecumenopolis":     "Ecumenopolis",
	"industrial hub":   "Industrial Hub",
	"agri-world":       "Agri-World",
	"tourism":          "Tourism Station",
	"tourism station":  "Tourism Station",
	"trade":            "Trade Station",
	"trade station":    "Trade Station",
	"energy":           "Energy Station",
	"energy station":   "Energy Station",
}

// NormalizeDesignation canonicalizes a colony designation string.
func NormalizeDesignation(raw string) (string, bool) {
	key := strings.ToLower(strings.TrimSpace(raw))
	if key == "" {
		return "Colony", true
	}
	canon, ok := ValidDesignations[key]
	return canon, ok
}

// Empire represents a player or AI galactic civilization within a galaxy/seed.
type Empire struct {
	ID                 string            `json:"id"`
	GalaxyID           string            `json:"galaxyId"`
	OrgID              string            `json:"orgId,omitempty"`
	OwnerUserID        string            `json:"ownerUserId,omitempty"`
	Name               string            `json:"name"`
	ColorHex           string            `json:"colorHex"`
	Phenotype          map[string]any    `json:"phenotype"`
	GovernmentType     string            `json:"governmentType"`
	Ethics             []any             `json:"ethics"`
	HomeworldSystemID  string            `json:"homeworldSystemId,omitempty"`
	HomeworldName      string            `json:"homeworldName,omitempty"`
	HomeworldCoord     string            `json:"homeworldCoord,omitempty"`
	HomeworldPlanetKey string            `json:"homeworldPlanetKey,omitempty"`
	IsAI               bool              `json:"isAi"`
	Version            int               `json:"version"`
	Metadata           map[string]any    `json:"metadata,omitempty"`
	ClaimedSystemIDs   []string          `json:"claimedSystemIds"`
	ClaimedPlanetKeys  []string          `json:"claimedPlanetKeys"`
	PlanetDesignations map[string]string `json:"planetDesignations"`
	CreatedAt          time.Time         `json:"createdAt"`
	UpdatedAt          time.Time         `json:"updatedAt"`
}

// SystemClaim represents atomic ownership of a star system within a galaxy.
type SystemClaim struct {
	ID              string    `json:"id"`
	GalaxyID        string    `json:"galaxyId"`
	EmpireID        string    `json:"empireId"`
	SystemID        string    `json:"systemId"`
	SectorCoord     string    `json:"sectorCoord,omitempty"`
	ClaimedByUserID string    `json:"claimedByUserId,omitempty"`
	Version         int       `json:"version"`
	ClaimedAt       time.Time `json:"claimedAt"`
}

// PlanetClaim represents atomic ownership and colony designation of a planet/moon.
type PlanetClaim struct {
	ID              string    `json:"id"`
	GalaxyID        string    `json:"galaxyId"`
	EmpireID        string    `json:"empireId"`
	SystemID        string    `json:"systemId"`
	PlanetKey       string    `json:"planetKey"`
	Designation     string    `json:"designation"`
	Version         int       `json:"version"`
	ClaimedByUserID string    `json:"claimedByUserId,omitempty"`
	ClaimedAt       time.Time `json:"claimedAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

// Alliance represents a multiplayer coalition of empires inside a galaxy.
type Alliance struct {
	ID             string           `json:"id"`
	GalaxyID       string           `json:"galaxyId"`
	OrgID          string           `json:"orgId,omitempty"`
	Tag            string           `json:"tag"`
	Name           string           `json:"name"`
	LeaderEmpireID string           `json:"leaderEmpireId"`
	BannerColor    string           `json:"bannerColor"`
	Members        []AllianceMember `json:"members,omitempty"`
	CreatedAt      time.Time        `json:"createdAt"`
	UpdatedAt      time.Time        `json:"updatedAt"`
}

// AllianceMember links an empire to an alliance with a governance rank.
type AllianceMember struct {
	AllianceID string    `json:"allianceId"`
	EmpireID   string    `json:"empireId"`
	Rank       string    `json:"rank"` // leader | officer | member
	JoinedAt   time.Time `json:"joinedAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

// DiplomacyTreaty models the bilateral diplomatic state between two empires.
type DiplomacyTreaty struct {
	ID                 string    `json:"id"`
	GalaxyID           string    `json:"galaxyId"`
	EmpireAID          string    `json:"empireAId"`
	EmpireBID          string    `json:"empireBId"`
	Status             string    `json:"status"` // neutral | nap | defensive_pact | federation | war | rival
	ProposedByEmpireID string    `json:"proposedByEmpireId,omitempty"`
	ProposalStatus     string    `json:"proposalStatus"` // pending | active | rejected
	ProposedStatus     string    `json:"proposedStatus,omitempty"`
	ShareStarCharts    bool      `json:"shareStarCharts"`
	ShareSensors       bool      `json:"shareSensors"`
	UpdatedAt          time.Time `json:"updatedAt"`
}

// CreateEmpireInput carries parameters to create a new empire.
type CreateEmpireInput struct {
	GalaxyID           string         `json:"galaxyId"`
	OrgID              string         `json:"orgId,omitempty"`
	Name               string         `json:"name"`
	ColorHex           string         `json:"colorHex"`
	Color              string         `json:"color,omitempty"` // alias for frontend SectorEmpire.color
	Phenotype          map[string]any `json:"phenotype,omitempty"`
	GovernmentType     string         `json:"governmentType"`
	Ethics             []any          `json:"ethics,omitempty"`
	HomeworldSystemID  string         `json:"homeworldSystemId,omitempty"`
	HomeworldName      string         `json:"homeworldName,omitempty"`
	HomeworldCoord     string         `json:"homeworldCoord,omitempty"`
	HomeworldPlanetKey string         `json:"homeworldPlanetKey,omitempty"`
	IsAI               bool           `json:"isAi,omitempty"`
	Metadata           map[string]any `json:"metadata,omitempty"`
}

// UpdateEmpireInput carries partial update fields with optional optimistic version check.
type UpdateEmpireInput struct {
	Name               *string        `json:"name,omitempty"`
	ColorHex           *string        `json:"colorHex,omitempty"`
	Phenotype          map[string]any `json:"phenotype,omitempty"`
	GovernmentType     *string        `json:"governmentType,omitempty"`
	Ethics             []any          `json:"ethics,omitempty"`
	HomeworldSystemID  *string        `json:"homeworldSystemId,omitempty"`
	HomeworldName      *string        `json:"homeworldName,omitempty"`
	HomeworldCoord     *string        `json:"homeworldCoord,omitempty"`
	HomeworldPlanetKey *string        `json:"homeworldPlanetKey,omitempty"`
	Metadata           map[string]any `json:"metadata,omitempty"`
	ExpectedVersion    int            `json:"version,omitempty"`
}

// ExportEmpire matches frontend SectorEmpire JSON shape in empireGen.ts / empireExporter.ts.
type ExportEmpire struct {
	ID                 string            `json:"id"`
	Name               string            `json:"name"`
	Color              string            `json:"color"`
	Phenotype          map[string]any    `json:"phenotype"`
	Government         any               `json:"government"`
	Ethics             []any             `json:"ethics"`
	HomeworldSystemID  string            `json:"homeworldSystemId"`
	HomeworldName      string            `json:"homeworldName"`
	HomeworldCoord     string            `json:"homeworldCoord"`
	HomeworldPlanetKey string            `json:"homeworldPlanetKey,omitempty"`
	ClaimedSystemIDs   []string          `json:"claimedSystemIds"`
	ClaimedPlanetKeys  []string          `json:"claimedPlanetKeys"`
	PlanetDesignations map[string]string `json:"planetDesignations"`
	IsAI               bool              `json:"isAi,omitempty"`
	CreatedAt          int64             `json:"createdAt"`
}

// ExportBackup matches SectorEmpireStore in frontend/src/core/generation/empireGen.ts
// and frontend/src/core/export/empireExporter.ts.
type ExportBackup struct {
	Version                  int                       `json:"version"`
	Sectors                  map[string][]ExportEmpire `json:"sectors"`
	LastActiveEmpireBySector map[string]string         `json:"lastActiveEmpireBySector"`
	AutoSeededSectors        map[string]bool           `json:"autoSeededSectors,omitempty"`
	ExportedAt               time.Time                 `json:"exportedAt"`
}

// ParseSystemIDFromPlanetKey extracts the leading system ID from `<systemId>_<role>`.
func ParseSystemIDFromPlanetKey(planetKey string) string {
	trimmed := strings.TrimSpace(planetKey)
	if idx := strings.IndexByte(trimmed, '_'); idx > 0 {
		return trimmed[:idx]
	}
	return trimmed
}

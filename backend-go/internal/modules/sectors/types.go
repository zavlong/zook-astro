package sectors

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// DeltaType constants matching SQL CHECK constraints in 0005_universe_galaxies_sectors.sql.
const (
	DeltaSystemAdd       = "system_add"
	DeltaSystemEdit      = "system_edit"
	DeltaSystemDelete    = "system_delete"
	DeltaHyperlaneAdd    = "hyperlane_add"
	DeltaHyperlaneDelete = "hyperlane_delete"
	DeltaWormholeEdit    = "wormhole_edit"
	DeltaNebulaEdit      = "nebula_edit"
	DeltaSectorRename    = "sector_rename"
)

// EventBus topic constants published by the sectors module.
const (
	EventSectorRenamed      = "sector.renamed"
	EventSectorDeltaApplied = "sector.delta_applied"
	EventSectorDeltaDeleted = "sector.delta_deleted"
)

// Sentinel errors mapped to HTTP status codes in routes.go.
var (
	ErrNotFound     = errors.New("sectors: not found")
	ErrForbidden    = errors.New("sectors: forbidden")
	ErrConflict     = errors.New("sectors: conflict")
	ErrInvalidInput = errors.New("sectors: invalid input")
)

// VersionConflictError is returned on optimistic concurrency mismatch (HTTP 409 Conflict).
type VersionConflictError struct {
	ExpectedVersion int          `json:"expectedVersion"`
	CurrentVersion  int          `json:"currentVersion"`
	CurrentDelta    *SectorDelta `json:"currentDelta,omitempty"`
}

func (e *VersionConflictError) Error() string {
	return fmt.Sprintf("sectors: optimistic version conflict (expected %d, current %d)", e.ExpectedVersion, e.CurrentVersion)
}

func (e *VersionConflictError) Unwrap() error {
	return ErrConflict
}

// SectorConfig represents a canonical SectorHexConfig persisted per (galaxy_id, coord)
// or as a standalone saved sector.
type SectorConfig struct {
	ID          string         `json:"id"`
	GalaxyID    string         `json:"galaxyId,omitempty"`
	OwnerUserID string         `json:"ownerUserId"`
	OrgID       string         `json:"orgId,omitempty"`
	Coord       string         `json:"coord"`
	Seed        int64          `json:"seed"`
	Config      map[string]any `json:"config"`
	CustomName  string         `json:"customName"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// SectorDelta represents a single sparse override on top of a procedurally seeded sector.
type SectorDelta struct {
	ID        string         `json:"id"`
	SectorID  string         `json:"sectorId"`
	GalaxyID  string         `json:"galaxyId,omitempty"`
	DeltaType string         `json:"deltaType"`
	TargetKey string         `json:"targetKey"`
	Payload   map[string]any `json:"payload"`
	Version   int            `json:"version"`
	UpdatedBy string         `json:"updatedBy,omitempty"`
	UpdatedAt time.Time      `json:"updatedAt"`
}

// MergedSectorState is the deterministic sparse projection of SectorDelta rows
// folded onto a canonical SectorConfig.
type MergedSectorState struct {
	EffectiveName     string                    `json:"effectiveName"`
	SystemsAdded      map[string]map[string]any `json:"systemsAdded"`
	SystemsEdited     map[string]map[string]any `json:"systemsEdited"`
	SystemsDeleted    []string                  `json:"systemsDeleted"`
	HyperlanesAdded   map[string]map[string]any `json:"hyperlanesAdded"`
	HyperlanesDeleted []string                  `json:"hyperlanesDeleted"`
	WormholeEdits     map[string]map[string]any `json:"wormholeEdits"`
	NebulaEdits       map[string]map[string]any `json:"nebulaEdits"`
	TotalDeltas       int                       `json:"totalDeltas"`
	MaxVersion        int                       `json:"maxVersion"`
}

// SectorWithDeltas bundles a canonical sector config, its raw sparse deltas,
// and the merged override projection.
type SectorWithDeltas struct {
	Sector SectorConfig      `json:"sector"`
	Deltas []SectorDelta     `json:"deltas"`
	Merged MergedSectorState `json:"merged"`
}

// Sector3DPreset stores a saved SectorView3D (SectorConfiguration) preset.
type Sector3DPreset struct {
	ID          string         `json:"id"`
	OwnerUserID string         `json:"ownerUserId"`
	OrgID       string         `json:"orgId,omitempty"`
	Name        string         `json:"name"`
	Config      map[string]any `json:"config"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// CreateSectorInput holds client parameters for POST /api/sectors.
type CreateSectorInput struct {
	GalaxyID   string         `json:"galaxyId,omitempty"`
	OrgID      string         `json:"orgId,omitempty"`
	Coord      string         `json:"coord,omitempty"`
	Seed       int64          `json:"seed"`
	Config     map[string]any `json:"config,omitempty"`
	CustomName string         `json:"customName,omitempty"`
}

// UpdateSectorInput holds mutable fields for PUT /api/sectors/{id}.
type UpdateSectorInput struct {
	Coord      *string        `json:"coord,omitempty"`
	Seed       *int64         `json:"seed,omitempty"`
	Config     map[string]any `json:"config,omitempty"`
	CustomName *string        `json:"customName,omitempty"`
}

// RenameSectorInput holds payload for PUT /api/sectors/{id}/rename.
type RenameSectorInput struct {
	CustomName string `json:"customName"`
	Name       string `json:"name,omitempty"` // alias accepted for frontend ergonomics
}

// ApplyDeltaInput holds payload for POST /api/sectors/{id}/deltas.
type ApplyDeltaInput struct {
	DeltaID         string         `json:"deltaId,omitempty"`
	DeltaType       string         `json:"deltaType"`
	TargetKey       string         `json:"targetKey"`
	Payload         map[string]any `json:"payload,omitempty"`
	ExpectedVersion int            `json:"expectedVersion"`
}

// Create3DPresetInput holds payload for POST /api/sectors/presets-3d.
type Create3DPresetInput struct {
	OrgID  string         `json:"orgId,omitempty"`
	Name   string         `json:"name"`
	Config map[string]any `json:"config"`
}

// IsValidDeltaType validates delta_type against the SQL CHECK constraint list.
func IsValidDeltaType(dt string) bool {
	switch strings.TrimSpace(dt) {
	case DeltaSystemAdd,
		DeltaSystemEdit,
		DeltaSystemDelete,
		DeltaHyperlaneAdd,
		DeltaHyperlaneDelete,
		DeltaWormholeEdit,
		DeltaNebulaEdit,
		DeltaSectorRename:
		return true
	default:
		return false
	}
}

// NormalizeCoord trims and normalizes galaxy hex coordinates (e.g. "2525").
func NormalizeCoord(raw string) string {
	return strings.TrimSpace(raw)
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

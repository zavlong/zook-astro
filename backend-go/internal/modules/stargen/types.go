package stargen

import (
	"errors"
	"fmt"
	"time"

	engine "github.com/zookastro/backend-go/internal/engines/stargen"
)

// EventBus topic constants published by the stargen module.
const (
	EventOverrideCreated = "stargen.override_created"
	EventOverrideUpdated = "stargen.override_updated"
	EventOverrideDeleted = "stargen.override_deleted"
)

// Sentinel errors mapped to HTTP status codes in routes.go.
var (
	ErrNotFound     = errors.New("stargen: not found")
	ErrForbidden    = errors.New("stargen: forbidden")
	ErrConflict     = errors.New("stargen: conflict")
	ErrInvalidInput = errors.New("stargen: invalid input")
)

// VersionConflictError signals an optimistic concurrency mismatch on system overrides.
type VersionConflictError struct {
	ExpectedVersion int             `json:"expectedVersion"`
	CurrentVersion  int             `json:"currentVersion"`
	CurrentOverride *SystemOverride `json:"currentOverride,omitempty"`
}

func (e *VersionConflictError) Error() string {
	return fmt.Sprintf("stargen: version conflict (expected %d, current %d)", e.ExpectedVersion, e.CurrentVersion)
}

// SystemOverride represents a persisted Seed + Delta override record in `stargen_system_overrides`.
type SystemOverride struct {
	ID          string         `json:"id"`
	OwnerUserID string         `json:"ownerUserId"`
	OrgID       string         `json:"orgId,omitempty"`
	GalaxyID    string         `json:"galaxyId,omitempty"`
	SystemKey   string         `json:"systemKey"`
	Seed        int64          `json:"seed"`
	Params      map[string]any `json:"params"`
	Override    map[string]any `json:"override"`
	Version     int            `json:"version"`
	IsPublic    bool           `json:"isPublic"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// GenerateRequest accepts StarGenParams with an optional server-side Step 1 roll flag.
type GenerateRequest struct {
	engine.StarGenParams
	RollStep1 bool `json:"rollStep1,omitempty"`
}

// CreateOverrideInput holds client parameters for POST /api/stargen/systems.
type CreateOverrideInput struct {
	SystemKey string         `json:"systemKey"`
	GalaxyID  string         `json:"galaxyId,omitempty"`
	OrgID     string         `json:"orgId,omitempty"`
	Seed      int64          `json:"seed"`
	Params    map[string]any `json:"params,omitempty"`
	Override  map[string]any `json:"override,omitempty"`
	IsPublic  bool           `json:"isPublic"`
}

// UpdateOverrideInput holds client parameters for PUT /api/stargen/systems/{key}.
type UpdateOverrideInput struct {
	ExpectedVersion *int           `json:"expectedVersion,omitempty"`
	Version         *int           `json:"version,omitempty"`
	GalaxyID        *string        `json:"galaxyId,omitempty"`
	Seed            *int64         `json:"seed,omitempty"`
	Params          map[string]any `json:"params,omitempty"`
	Override        map[string]any `json:"override,omitempty"`
	IsPublic        *bool          `json:"isPublic,omitempty"`
}

// ResolvedSystemResponse bundles a persisted override with the deterministically
// regenerated base system and the merged system output.
type ResolvedSystemResponse struct {
	Visibility string                  `json:"visibility,omitempty"`
	Override   SystemOverride          `json:"override"`
	BaseSystem engine.StarSystemResult `json:"baseSystem"`
	System     map[string]any          `json:"system"`
}

// KeplerEval3DInput optionally evaluates a single 3D Keplerian orbital point.
type KeplerEval3DInput struct {
	CenterAU    engine.Vec2AU `json:"centerAU"`
	A           float64       `json:"a"`
	E           float64       `json:"e"`
	IncRad      float64       `json:"incRad"`
	OmegaNode   float64       `json:"omegaNode"`
	ArgPeri     float64       `json:"argPeri"`
	TrueAnomaly float64       `json:"trueAnomaly"`
}

// KeplerRequest accepts either a pre-generated system or StarGenParams to evaluate 2D/3D layout.
type KeplerRequest struct {
	System *engine.StarSystemResult `json:"system,omitempty"`
	Params *engine.StarGenParams    `json:"params,omitempty"`
	TimeYr float64                  `json:"timeYr"`
	Eval3D *KeplerEval3DInput       `json:"eval3d,omitempty"`
}

// KeplerResponse returns the computed 2D system layout and optional 3D Keplerian point.
type KeplerResponse struct {
	Layout *engine.System2DLayout `json:"layout,omitempty"`
	Eval3D *engine.Kepler3DPos    `json:"eval3d,omitempty"`
}

// BlackHoleRequest configures gravitational time dilation evaluation.
type BlackHoleRequest struct {
	DistScene           float64 `json:"distScene"`
	VisualRadius        float64 `json:"visualRadius"`
	IsSMBH              bool    `json:"isSMBH"`
	BHLabel             string  `json:"bhLabel"`
	BaseSpeedDaysPerSec float64 `json:"baseSpeedDaysPerSec,omitempty"`
}

// BlackHoleResponse returns the gravitational time dilation state and formatted telemetry.
type BlackHoleResponse struct {
	Dilation                 engine.BlackHoleTimeDilationState `json:"dilation"`
	FormattedFactor          string                            `json:"formattedFactor"`
	EffectiveSpeedDaysPerSec float64                           `json:"effectiveSpeedDaysPerSec"`
	FormattedEffectiveSpeed  string                            `json:"formattedEffectiveSpeed"`
}

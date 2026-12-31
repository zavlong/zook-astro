package celldesigner

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain event topics emitted for Phase 1D Cell Stage & Remix workflows.
const (
	EventCellStageSaveCreated = "celldesigner.cell_stage_save_created"
	EventCellStageSaveUpdated = "celldesigner.cell_stage_save_updated"
	EventCellStageSaveDeleted = "celldesigner.cell_stage_save_deleted"
	EventLoadoutRemixed       = "celldesigner.loadout_remixed"
)

// CellStageSaveRecord is a persisted Cell Stage game-mode save anchored to a planet environment.
type CellStageSaveRecord struct {
	ID              string         `json:"id"`
	OwnerUserID     string         `json:"ownerUserId"`
	OrgID           string         `json:"orgId,omitempty"`
	Name            string         `json:"name"`
	OriginGalaxyID  string         `json:"originGalaxyId,omitempty"`
	OriginPlanetKey string         `json:"originPlanetKey,omitempty"`
	PlanetEnv       map[string]any `json:"planetEnv"`
	LoadoutID       string         `json:"loadoutId,omitempty"`
	Generation      int            `json:"generation"`
	FitnessScore    float64        `json:"fitnessScore"`
	EvolutionState  map[string]any `json:"evolutionState"`
	IsPublic        bool           `json:"isPublic"`
	CreatedAt       time.Time      `json:"createdAt"`
	UpdatedAt       time.Time      `json:"updatedAt"`
}

// CellStageSaveInput is the create/update payload for a Cell Stage save.
type CellStageSaveInput struct {
	Name            string         `json:"name"`
	OriginGalaxyID  string         `json:"originGalaxyId,omitempty"`
	OriginPlanetKey string         `json:"originPlanetKey,omitempty"`
	PlanetEnv       map[string]any `json:"planetEnv"`
	LoadoutID       string         `json:"loadoutId,omitempty"`
	Generation      int            `json:"generation,omitempty"`
	FitnessScore    float64        `json:"fitnessScore,omitempty"`
	EvolutionState  map[string]any `json:"evolutionState,omitempty"`
	IsPublic        bool           `json:"isPublic"`
	OrgID           string         `json:"orgId,omitempty"`
}

// CellStageListFilter filters GET /api/celldesigner/cell-stage-saves queries.
type CellStageListFilter struct {
	Scope string // "mine" (default) | "public" | "all"
	Query string
}

// ShowcaseItem represents a public community discovery or design (strictly zero email/PII).
type ShowcaseItem struct {
	ID                 string         `json:"id"`
	ItemType           string         `json:"itemType"` // cell_design | molecule | planet | flora | fungi
	Title              string         `json:"title"`
	Subtitle           string         `json:"subtitle,omitempty"`
	CreatorDisplayName string         `json:"creatorDisplayName"`
	Rarity             string         `json:"rarity"`
	RemixCount         int            `json:"remixCount"`
	IsPublic           bool           `json:"isPublic"`
	PublishedAt        time.Time      `json:"publishedAt"`
	Summary            map[string]any `json:"summary,omitempty"`
}

// ShowcaseFilter filters GET /api/celldesigner/showcase queries.
type ShowcaseFilter struct {
	Kind   string // all | cell_design | molecule | planet | flora | fungi
	Rarity string
	Query  string
}

// RemixLoadoutInput carries optional overrides for POST /api/celldesigner/loadouts/{id}/remix.
type RemixLoadoutInput struct {
	Name     string `json:"name,omitempty"`
	IsPublic bool   `json:"isPublic,omitempty"`
}

// PublicCodexShowcaseFunc fetches public Codex showcase items (planets, flora, fungi)
// from the progression module without creating circular package imports.
type PublicCodexShowcaseFunc func(ctx context.Context, actor contracts.Principal, kind string, query string) ([]ShowcaseItem, error)

// ValidateAndNormalizeCellStageSave enforces server-side bounds and normalization.
func ValidateAndNormalizeCellStageSave(in CellStageSaveInput) (CellStageSaveInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return in, fmt.Errorf("%w: cell stage save name is required", ErrBadRequest)
	}
	if len(in.Name) > 160 {
		return in, fmt.Errorf("%w: cell stage save name exceeds 160 characters", ErrBadRequest)
	}
	in.OriginGalaxyID = strings.TrimSpace(in.OriginGalaxyID)
	in.OriginPlanetKey = strings.TrimSpace(in.OriginPlanetKey)
	in.LoadoutID = strings.TrimSpace(in.LoadoutID)
	if in.LoadoutID != "" {
		if _, err := uuid.Parse(in.LoadoutID); err != nil {
			return in, fmt.Errorf("%w: loadoutId must be a valid UUID", ErrBadRequest)
		}
	}
	if in.Generation < 0 {
		return in, fmt.Errorf("%w: generation must be >= 1", ErrBadRequest)
	}
	if in.Generation == 0 {
		in.Generation = 1
	}
	if math.IsNaN(in.FitnessScore) || math.IsInf(in.FitnessScore, 0) || in.FitnessScore < 0 {
		return in, fmt.Errorf("%w: fitnessScore must be a finite non-negative number", ErrBadRequest)
	}
	if in.PlanetEnv == nil {
		in.PlanetEnv = map[string]any{}
	}
	if in.EvolutionState == nil {
		in.EvolutionState = map[string]any{}
	}
	return in, nil
}

// NormalizeShowcaseKind validates the `kind` query parameter for GET /api/celldesigner/showcase.
func NormalizeShowcaseKind(raw string) (string, bool) {
	k := strings.ToLower(strings.TrimSpace(raw))
	if k == "" || k == "all" {
		return "all", true
	}
	switch k {
	case "cell_design", "molecule", "planet", "flora", "fungi":
		return k, true
	default:
		return "", false
	}
}

func cloneAnyMap(in map[string]any) map[string]any {
	if in == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(in))
	for k, v := range in {
		if nested, ok := v.(map[string]any); ok {
			out[k] = cloneAnyMap(nested)
		} else {
			out[k] = v
		}
	}
	return out
}

func cloneCellStageSave(rec CellStageSaveRecord) CellStageSaveRecord {
	cp := rec
	cp.PlanetEnv = cloneAnyMap(rec.PlanetEnv)
	cp.EvolutionState = cloneAnyMap(rec.EvolutionState)
	return cp
}

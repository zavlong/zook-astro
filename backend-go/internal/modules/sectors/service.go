package sectors

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Service orchestrates canonical sector configs, optimistic-versioned sparse
// deltas, 3D sector presets, and EventBus notifications.
type Service struct {
	store       Store
	publisher   contracts.EventPublisher
	fogResolver contracts.FogResolver
}

// NewService constructs a sectors domain Service.
func NewService(store Store, publisher contracts.EventPublisher) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{
		store:     store,
		publisher: publisher,
	}
}

// SetPublisher updates the EventPublisher used for domain event emission.
func (s *Service) SetPublisher(pub contracts.EventPublisher) {
	s.publisher = pub
}

// SetFogResolver attaches an optional competitive FogResolver to redact
// unscouted system and sector deltas in fog-of-war enabled galaxies.
func (s *Service) SetFogResolver(r contracts.FogResolver) {
	s.fogResolver = r
}

func (s *Service) filterDeltasForFog(ctx context.Context, actor contracts.Principal, galaxyID, coord string, deltas []SectorDelta) []SectorDelta {
	if s.fogResolver == nil || strings.TrimSpace(galaxyID) == "" || actor.IsPlatformAdmin() {
		return deltas
	}
	if !s.fogResolver.IsFogEnabled(ctx, galaxyID) {
		return deltas
	}
	secVis := s.fogResolver.ResolveVisibility(ctx, galaxyID, actor.UserID, "", "sector", coord, coord)
	filtered := make([]SectorDelta, 0, len(deltas))
	for _, d := range deltas {
		if d.UpdatedBy != "" && d.UpdatedBy == actor.UserID {
			filtered = append(filtered, d)
			continue
		}
		if secVis != contracts.FogVisibilityFogged {
			filtered = append(filtered, d)
			continue
		}
		if d.DeltaType == DeltaSystemAdd || d.DeltaType == DeltaSystemEdit || d.DeltaType == DeltaSystemDelete {
			if s.fogResolver.ResolveVisibility(ctx, galaxyID, actor.UserID, "", "system", d.TargetKey, coord) != contracts.FogVisibilityFogged {
				filtered = append(filtered, d)
			}
		}
	}
	return filtered
}

// CreateSector creates a canonical saved sector config.
func (s *Service) CreateSector(ctx context.Context, actor contracts.Principal, in CreateSectorInput) (SectorConfig, error) {
	if !actor.IsAuthenticated() {
		return SectorConfig{}, ErrForbidden
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	sec := SectorConfig{
		ID:          uuid.NewString(),
		GalaxyID:    strings.TrimSpace(in.GalaxyID),
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		Coord:       NormalizeCoord(in.Coord),
		Seed:        in.Seed,
		Config:      cloneMap(in.Config),
		CustomName:  strings.TrimSpace(in.CustomName),
	}
	return s.store.CreateSector(ctx, actor, sec)
}

// ListSectors returns all saved sector configs visible to actor (optionally filtered by galaxyID).
func (s *Service) ListSectors(ctx context.Context, actor contracts.Principal, galaxyID string) ([]SectorConfig, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrForbidden
	}
	list, err := s.store.ListSectors(ctx, actor, galaxyID)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []SectorConfig{}, nil
	}
	return list, nil
}

// GetSector retrieves a saved sector config by ID.
func (s *Service) GetSector(ctx context.Context, actor contracts.Principal, sectorID string) (SectorConfig, error) {
	if !actor.IsAuthenticated() {
		return SectorConfig{}, ErrForbidden
	}
	sec, ok, err := s.store.GetSectorByID(ctx, actor, strings.TrimSpace(sectorID))
	if err != nil {
		return SectorConfig{}, err
	}
	if !ok {
		return SectorConfig{}, ErrNotFound
	}
	return sec, nil
}

// GetGalaxySectorWithDeltas loads the canonical sector config at (galaxyID, coord)
// along with all sparse deltas and a merged override projection.
func (s *Service) GetGalaxySectorWithDeltas(ctx context.Context, actor contracts.Principal, galaxyID, coord string) (SectorWithDeltas, error) {
	if !actor.IsAuthenticated() {
		return SectorWithDeltas{}, ErrForbidden
	}
	galID := strings.TrimSpace(galaxyID)
	normCoord := NormalizeCoord(coord)
	if galID == "" || normCoord == "" {
		return SectorWithDeltas{}, fmt.Errorf("%w: galaxyId and coord are required", ErrInvalidInput)
	}
	sec, ok, err := s.store.GetSectorByGalaxyCoord(ctx, actor, galID, normCoord)
	if err != nil {
		return SectorWithDeltas{}, err
	}
	if !ok {
		return SectorWithDeltas{}, ErrNotFound
	}
	deltas, err := s.store.ListDeltas(ctx, actor, sec.ID)
	if err != nil {
		return SectorWithDeltas{}, err
	}
	if deltas == nil {
		deltas = []SectorDelta{}
	}
	deltas = s.filterDeltasForFog(ctx, actor, galID, normCoord, deltas)
	return SectorWithDeltas{
		Sector: sec,
		Deltas: deltas,
		Merged: MergeSectorDeltas(sec, deltas),
	}, nil
}

// UpdateSector updates mutable fields on a sector config.
func (s *Service) UpdateSector(ctx context.Context, actor contracts.Principal, sectorID string, in UpdateSectorInput) (SectorConfig, error) {
	if !actor.IsAuthenticated() {
		return SectorConfig{}, ErrForbidden
	}
	existing, err := s.GetSector(ctx, actor, sectorID)
	if err != nil {
		return SectorConfig{}, err
	}
	if in.Coord != nil {
		existing.Coord = NormalizeCoord(*in.Coord)
	}
	if in.Seed != nil {
		existing.Seed = *in.Seed
	}
	if in.Config != nil {
		existing.Config = cloneMap(in.Config)
	}
	if in.CustomName != nil {
		existing.CustomName = strings.TrimSpace(*in.CustomName)
	}
	return s.store.UpdateSector(ctx, actor, existing)
}

// RenameSector updates a sector's custom name and emits `sector.renamed`.
func (s *Service) RenameSector(ctx context.Context, actor contracts.Principal, sectorID string, in RenameSectorInput) (SectorConfig, error) {
	if !actor.IsAuthenticated() {
		return SectorConfig{}, ErrForbidden
	}
	name := strings.TrimSpace(in.CustomName)
	if name == "" {
		name = strings.TrimSpace(in.Name)
	}
	if name == "" {
		return SectorConfig{}, fmt.Errorf("%w: customName is required", ErrInvalidInput)
	}
	updated, err := s.store.RenameSector(ctx, actor, strings.TrimSpace(sectorID), name)
	if err != nil {
		return SectorConfig{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventSectorRenamed,
		GalaxyID: updated.GalaxyID,
		OrgID:    updated.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"sectorId":   updated.ID,
			"galaxyId":   updated.GalaxyID,
			"coord":      updated.Coord,
			"customName": updated.CustomName,
		},
	})
	return updated, nil
}

// DeleteSector removes a sector config and cascades its sparse deltas.
func (s *Service) DeleteSector(ctx context.Context, actor contracts.Principal, sectorID string) error {
	if !actor.IsAuthenticated() {
		return ErrForbidden
	}
	return s.store.DeleteSector(ctx, actor, strings.TrimSpace(sectorID))
}

// ListDeltas lists sparse deltas for a sector.
func (s *Service) ListDeltas(ctx context.Context, actor contracts.Principal, sectorID string) ([]SectorDelta, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrForbidden
	}
	deltas, err := s.store.ListDeltas(ctx, actor, strings.TrimSpace(sectorID))
	if err != nil {
		return nil, err
	}
	if deltas == nil {
		return []SectorDelta{}, nil
	}
	if s.fogResolver != nil && !actor.IsPlatformAdmin() {
		if sec, ok, err := s.store.GetSectorByID(ctx, actor, strings.TrimSpace(sectorID)); err == nil && ok {
			deltas = s.filterDeltasForFog(ctx, actor, sec.GalaxyID, sec.Coord, deltas)
		}
	}
	return deltas, nil
}

// ApplyDelta applies a sparse delta with optimistic concurrency versioning and emits `sector.delta_applied`.
func (s *Service) ApplyDelta(ctx context.Context, actor contracts.Principal, sectorID string, in ApplyDeltaInput) (SectorDelta, error) {
	if !actor.IsAuthenticated() {
		return SectorDelta{}, ErrForbidden
	}
	if !IsValidDeltaType(in.DeltaType) {
		return SectorDelta{}, fmt.Errorf("%w: unsupported deltaType %q", ErrInvalidInput, in.DeltaType)
	}
	targetKey := strings.TrimSpace(in.TargetKey)
	if targetKey == "" {
		return SectorDelta{}, fmt.Errorf("%w: targetKey is required", ErrInvalidInput)
	}
	if in.ExpectedVersion < 0 {
		return SectorDelta{}, fmt.Errorf("%w: expectedVersion must be >= 0", ErrInvalidInput)
	}

	delta := SectorDelta{
		ID:        strings.TrimSpace(in.DeltaID),
		SectorID:  strings.TrimSpace(sectorID),
		DeltaType: strings.TrimSpace(in.DeltaType),
		TargetKey: targetKey,
		Payload:   cloneMap(in.Payload),
		UpdatedBy: actor.UserID,
	}

	applied, err := s.store.ApplyDelta(ctx, actor, delta, in.ExpectedVersion)
	if err != nil {
		return SectorDelta{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventSectorDeltaApplied,
		GalaxyID: applied.GalaxyID,
		OrgID:    actor.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"deltaId":   applied.ID,
			"sectorId":  applied.SectorID,
			"galaxyId":  applied.GalaxyID,
			"deltaType": applied.DeltaType,
			"targetKey": applied.TargetKey,
			"version":   applied.Version,
			"payload":   applied.Payload,
		},
	})
	return applied, nil
}

// DeleteDelta removes a sparse delta (with optional optimistic version check) and emits `sector.delta_deleted`.
func (s *Service) DeleteDelta(ctx context.Context, actor contracts.Principal, sectorID, deltaID string, expectedVersion *int) error {
	if !actor.IsAuthenticated() {
		return ErrForbidden
	}
	deleted, err := s.store.DeleteDelta(ctx, actor, strings.TrimSpace(sectorID), strings.TrimSpace(deltaID), expectedVersion)
	if err != nil {
		return err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventSectorDeltaDeleted,
		GalaxyID: deleted.GalaxyID,
		OrgID:    actor.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"deltaId":   deleted.ID,
			"sectorId":  deleted.SectorID,
			"galaxyId":  deleted.GalaxyID,
			"deltaType": deleted.DeltaType,
			"targetKey": deleted.TargetKey,
			"version":   deleted.Version,
		},
	})
	return nil
}

// List3DPresets returns saved SectorView3D presets visible to actor.
func (s *Service) List3DPresets(ctx context.Context, actor contracts.Principal) ([]Sector3DPreset, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrForbidden
	}
	list, err := s.store.List3DPresets(ctx, actor)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []Sector3DPreset{}, nil
	}
	return list, nil
}

// Create3DPreset saves a SectorView3D (SectorConfiguration) preset.
func (s *Service) Create3DPreset(ctx context.Context, actor contracts.Principal, in Create3DPresetInput) (Sector3DPreset, error) {
	if !actor.IsAuthenticated() {
		return Sector3DPreset{}, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return Sector3DPreset{}, fmt.Errorf("%w: preset name is required", ErrInvalidInput)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	preset := Sector3DPreset{
		ID:          uuid.NewString(),
		OwnerUserID: actor.UserID,
		OrgID:       orgID,
		Name:        name,
		Config:      cloneMap(in.Config),
	}
	return s.store.Create3DPreset(ctx, actor, preset)
}

// Delete3DPreset removes a saved SectorView3D preset.
func (s *Service) Delete3DPreset(ctx context.Context, actor contracts.Principal, presetID string) error {
	if !actor.IsAuthenticated() {
		return ErrForbidden
	}
	if strings.TrimSpace(presetID) == "" {
		return fmt.Errorf("%w: preset id is required", ErrInvalidInput)
	}
	return s.store.Delete3DPreset(ctx, actor, strings.TrimSpace(presetID))
}

// MergeSectorDeltas deterministically folds sparse SectorDelta entries onto
// a canonical SectorConfig so clients can hydrate seeded sectors cleanly.
func MergeSectorDeltas(sec SectorConfig, deltas []SectorDelta) MergedSectorState {
	state := MergedSectorState{
		EffectiveName:     sec.CustomName,
		SystemsAdded:      make(map[string]map[string]any),
		SystemsEdited:     make(map[string]map[string]any),
		SystemsDeleted:    []string{},
		HyperlanesAdded:   make(map[string]map[string]any),
		HyperlanesDeleted: []string{},
		WormholeEdits:     make(map[string]map[string]any),
		NebulaEdits:       make(map[string]map[string]any),
		TotalDeltas:       len(deltas),
	}
	if state.EffectiveName == "" {
		if n, ok := sec.Config["name"].(string); ok && strings.TrimSpace(n) != "" {
			state.EffectiveName = strings.TrimSpace(n)
		}
	}

	sysDelSet := make(map[string]struct{})
	laneDelSet := make(map[string]struct{})

	for _, d := range deltas {
		if d.Version > state.MaxVersion {
			state.MaxVersion = d.Version
		}
		switch d.DeltaType {
		case DeltaSystemAdd:
			delete(sysDelSet, d.TargetKey)
			state.SystemsAdded[d.TargetKey] = cloneMap(d.Payload)
		case DeltaSystemEdit:
			state.SystemsEdited[d.TargetKey] = cloneMap(d.Payload)
		case DeltaSystemDelete:
			delete(state.SystemsAdded, d.TargetKey)
			sysDelSet[d.TargetKey] = struct{}{}
		case DeltaHyperlaneAdd:
			delete(laneDelSet, d.TargetKey)
			state.HyperlanesAdded[d.TargetKey] = cloneMap(d.Payload)
		case DeltaHyperlaneDelete:
			delete(state.HyperlanesAdded, d.TargetKey)
			laneDelSet[d.TargetKey] = struct{}{}
		case DeltaWormholeEdit:
			state.WormholeEdits[d.TargetKey] = cloneMap(d.Payload)
		case DeltaNebulaEdit:
			state.NebulaEdits[d.TargetKey] = cloneMap(d.Payload)
		case DeltaSectorRename:
			if name, ok := d.Payload["customName"].(string); ok && strings.TrimSpace(name) != "" {
				state.EffectiveName = strings.TrimSpace(name)
			} else if name, ok := d.Payload["name"].(string); ok && strings.TrimSpace(name) != "" {
				state.EffectiveName = strings.TrimSpace(name)
			}
		}
	}

	for k := range sysDelSet {
		state.SystemsDeleted = append(state.SystemsDeleted, k)
	}
	sort.Strings(state.SystemsDeleted)

	for k := range laneDelSet {
		state.HyperlanesDeleted = append(state.HyperlanesDeleted, k)
	}
	sort.Strings(state.HyperlanesDeleted)

	return state
}

func (s *Service) publish(ctx context.Context, evt contracts.Event) {
	if s.publisher == nil {
		return
	}
	evt.Timestamp = time.Now().UTC()
	s.publisher.Publish(ctx, evt)
}

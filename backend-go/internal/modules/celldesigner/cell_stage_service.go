package celldesigner

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// CreateCellStageSave validates and persists a planet-seeded Cell Stage save.
func (s *Service) CreateCellStageSave(ctx context.Context, actor contracts.Principal, in CellStageSaveInput) (CellStageSaveRecord, error) {
	if !actor.IsAuthenticated() {
		return CellStageSaveRecord{}, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)

	norm, err := ValidateAndNormalizeCellStageSave(in)
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	orgID := strings.TrimSpace(norm.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	rec, err := s.store.CreateCellStageSave(ctx, scopeFromPrincipal(actor), CellStageSaveRecord{
		ID:              uuid.NewString(),
		OwnerUserID:     actor.UserID,
		OrgID:           orgID,
		Name:            norm.Name,
		OriginGalaxyID:  norm.OriginGalaxyID,
		OriginPlanetKey: norm.OriginPlanetKey,
		PlanetEnv:       norm.PlanetEnv,
		LoadoutID:       norm.LoadoutID,
		Generation:      norm.Generation,
		FitnessScore:    norm.FitnessScore,
		EvolutionState:  norm.EvolutionState,
		IsPublic:        norm.IsPublic,
	})
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	s.publish(ctx, EventCellStageSaveCreated, rec.OrgID, actor.UserID, rec)
	return rec, nil
}

// ListCellStageSaves returns Cell Stage saves visible to actor (defaulting to caller's own saves).
func (s *Service) ListCellStageSaves(ctx context.Context, actor contracts.Principal, filter CellStageListFilter) ([]CellStageSaveRecord, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)

	list, err := s.store.ListCellStageSaves(ctx, scopeFromPrincipal(actor), filter)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []CellStageSaveRecord{}, nil
	}
	return list, nil
}

// GetCellStageSave returns a single Cell Stage save visible to actor.
func (s *Service) GetCellStageSave(ctx context.Context, actor contracts.Principal, id string) (CellStageSaveRecord, error) {
	if !actor.IsAuthenticated() {
		return CellStageSaveRecord{}, ErrUnauthorized
	}
	rec, ok, err := s.store.GetCellStageSave(ctx, scopeFromPrincipal(actor), strings.TrimSpace(id))
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	if !ok {
		return CellStageSaveRecord{}, ErrNotFound
	}
	return rec, nil
}

// UpdateCellStageSave updates an owned Cell Stage save.
func (s *Service) UpdateCellStageSave(ctx context.Context, actor contracts.Principal, id string, in CellStageSaveInput) (CellStageSaveRecord, error) {
	if !actor.IsAuthenticated() {
		return CellStageSaveRecord{}, ErrUnauthorized
	}
	s.store.RememberUserDisplay(actor.UserID, actor.DisplayName)

	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetCellStageSave(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	if !ok {
		return CellStageSaveRecord{}, ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return CellStageSaveRecord{}, ErrForbidden
	}

	norm, err := ValidateAndNormalizeCellStageSave(in)
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	cur.Name = norm.Name
	cur.OriginGalaxyID = norm.OriginGalaxyID
	cur.OriginPlanetKey = norm.OriginPlanetKey
	cur.PlanetEnv = norm.PlanetEnv
	cur.LoadoutID = norm.LoadoutID
	cur.Generation = norm.Generation
	cur.FitnessScore = norm.FitnessScore
	cur.EvolutionState = norm.EvolutionState
	cur.IsPublic = norm.IsPublic

	updated, err := s.store.UpdateCellStageSave(ctx, scope, cur)
	if err != nil {
		return CellStageSaveRecord{}, err
	}
	s.publish(ctx, EventCellStageSaveUpdated, updated.OrgID, actor.UserID, updated)
	return updated, nil
}

// DeleteCellStageSave deletes an owned Cell Stage save.
func (s *Service) DeleteCellStageSave(ctx context.Context, actor contracts.Principal, id string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor)
	cur, ok, err := s.store.GetCellStageSave(ctx, scope, strings.TrimSpace(id))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !canWrite(actor, cur.OwnerUserID) {
		return ErrForbidden
	}
	if err := s.store.DeleteCellStageSave(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventCellStageSaveDeleted, cur.OrgID, actor.UserID, map[string]any{"saveId": cur.ID})
	return nil
}

package architect

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain events emitted by the Architect vertical module.
const (
	EventProjectCreated  = "architect.project.created"
	EventProjectUpdated  = "architect.project.updated"
	EventProjectDeleted  = "architect.project.deleted"
	EventProjectCompiled = "architect.project.compiled"
)

// Service orchestrates cloud Architect projects and server-side Stellaris/SpaceEngine engines.
type Service struct {
	store Store

	mu        sync.RWMutex
	publisher contracts.EventPublisher
}

// NewService constructs an Architect domain service.
func NewService(store Store, publisher contracts.EventPublisher) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{
		store:     store,
		publisher: publisher,
	}
}

// SetPublisher updates the cross-module domain event publisher.
func (s *Service) SetPublisher(pub contracts.EventPublisher) {
	s.mu.Lock()
	s.publisher = pub
	s.mu.Unlock()
}

func (s *Service) publish(ctx context.Context, evt contracts.Event) {
	s.mu.RLock()
	pub := s.publisher
	s.mu.RUnlock()
	if pub != nil {
		pub.Publish(ctx, evt)
	}
}

// GetPresets returns the built-in Architect presets, Local Bubble galaxy graph, and class metadata.
func (s *Service) GetPresets() PresetsCatalog {
	return DefaultPresetsCatalog()
}

// ListProjects returns projects visible to principal.
func (s *Service) ListProjects(ctx context.Context, principal contracts.Principal, includePublic bool) ([]Project, error) {
	if !principal.IsAuthenticated() && !principal.IsPlatformAdmin() {
		return nil, ErrUnauthorized
	}
	return s.store.ListProjects(ctx, principal, includePublic)
}

// GetProject retrieves a single project by UUID.
func (s *Service) GetProject(ctx context.Context, principal contracts.Principal, id string) (Project, error) {
	if _, err := uuid.Parse(strings.TrimSpace(id)); err != nil {
		return Project{}, fmt.Errorf("%w: invalid project id", ErrInvalidInput)
	}
	return s.store.GetProject(ctx, principal, id)
}

// CreateProject validates and creates a new cloud Architect project.
func (s *Service) CreateProject(ctx context.Context, principal contracts.Principal, in CreateProjectInput) (Project, error) {
	if !principal.IsAuthenticated() && !principal.IsPlatformAdmin() {
		return Project{}, ErrUnauthorized
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return Project{}, fmt.Errorf("%w: project name is required", ErrInvalidInput)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(principal.OrgID)
	}
	scaling := DefaultScaling()
	if in.ScalingConfig != nil {
		scaling = *in.ScalingConfig
		if scaling.Scale <= 0 {
			scaling.Scale = 50
		}
		if scaling.Exponent <= 0 {
			scaling.Exponent = 0.667
		}
	}
	nodes := in.GalaxyNodes
	if nodes == nil {
		nodes = []GalaxySystemNode{}
	}
	lanes := in.Hyperlanes
	if lanes == nil {
		lanes = []Hyperlane{}
	}
	systems := in.Systems
	if systems == nil {
		systems = map[string]ArchitectSystem{}
	}
	now := time.Now().UTC()
	proj := Project{
		ID:            uuid.NewString(),
		OwnerUserID:   strings.TrimSpace(principal.UserID),
		OrgID:         orgID,
		Name:          name,
		Description:   strings.TrimSpace(in.Description),
		GalaxyNodes:   nodes,
		Hyperlanes:    lanes,
		Systems:       systems,
		ScalingConfig: scaling,
		IsPublic:      in.IsPublic,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	created, err := s.store.CreateProject(ctx, principal, proj)
	if err != nil {
		return Project{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:    EventProjectCreated,
		OrgID:   created.OrgID,
		ActorID: principal.UserID,
		Payload: map[string]any{"projectId": created.ID, "name": created.Name},
	})
	return created, nil
}

// UpdateProject applies partial updates to an existing project.
func (s *Service) UpdateProject(ctx context.Context, principal contracts.Principal, id string, in UpdateProjectInput) (Project, error) {
	if !principal.IsAuthenticated() && !principal.IsPlatformAdmin() {
		return Project{}, ErrUnauthorized
	}
	if _, err := uuid.Parse(strings.TrimSpace(id)); err != nil {
		return Project{}, fmt.Errorf("%w: invalid project id", ErrInvalidInput)
	}
	existing, err := s.store.GetProject(ctx, principal, id)
	if err != nil {
		return Project{}, err
	}
	if in.Name != nil {
		n := strings.TrimSpace(*in.Name)
		if n == "" {
			return Project{}, fmt.Errorf("%w: project name cannot be empty", ErrInvalidInput)
		}
		existing.Name = n
	}
	if in.Description != nil {
		existing.Description = strings.TrimSpace(*in.Description)
	}
	if in.GalaxyNodes != nil {
		existing.GalaxyNodes = *in.GalaxyNodes
	}
	if in.Hyperlanes != nil {
		existing.Hyperlanes = *in.Hyperlanes
	}
	if in.Systems != nil {
		existing.Systems = *in.Systems
	}
	if in.ScalingConfig != nil {
		existing.ScalingConfig = *in.ScalingConfig
	}
	if in.IsPublic != nil {
		existing.IsPublic = *in.IsPublic
	}
	existing.UpdatedAt = time.Now().UTC()
	updated, err := s.store.UpdateProject(ctx, principal, existing)
	if err != nil {
		return Project{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:    EventProjectUpdated,
		OrgID:   updated.OrgID,
		ActorID: principal.UserID,
		Payload: map[string]any{"projectId": updated.ID, "name": updated.Name},
	})
	return updated, nil
}

// DeleteProject permanently deletes a cloud Architect project.
func (s *Service) DeleteProject(ctx context.Context, principal contracts.Principal, id string) error {
	if !principal.IsAuthenticated() && !principal.IsPlatformAdmin() {
		return ErrUnauthorized
	}
	if _, err := uuid.Parse(strings.TrimSpace(id)); err != nil {
		return fmt.Errorf("%w: invalid project id", ErrInvalidInput)
	}
	if err := s.store.DeleteProject(ctx, principal, id); err != nil {
		return err
	}
	s.publish(ctx, contracts.Event{
		Type:    EventProjectDeleted,
		OrgID:   principal.OrgID,
		ActorID: principal.UserID,
		Payload: map[string]any{"projectId": id},
	})
	return nil
}

// ExportSystemRequest configures POST /api/architect/export/system.

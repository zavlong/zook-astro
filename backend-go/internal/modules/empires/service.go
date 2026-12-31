package empires

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Service orchestrates empire lifecycle, atomic claims, alliances, diplomacy,
// backup export/import, and EventBus publishing.
type Service struct {
	store       Store
	mu          sync.RWMutex
	publisher   contracts.EventPublisher
	realtime    contracts.RealtimeBroadcaster
	secrets     contracts.SecretProvider
	fogResolver contracts.FogResolver
	turnMu      sync.Mutex
	turnBridge  GalaxyTurnBridge
	prospecting ProspectedFeaturesProvider
}

// NewService constructs an empires domain Service.
func NewService(store Store) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{store: store}
}

// ConfigureDeps injects platform contracts from core.Deps.
func (s *Service) ConfigureDeps(deps core.Deps) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.publisher = deps.EffectivePublisher()
	s.realtime = deps.Realtime
	s.secrets = deps.Secrets
}

func (s *Service) publish(ctx context.Context, eventType, galaxyID, orgID, actorID string, payload any) {
	s.mu.RLock()
	pub := s.publisher
	rt := s.realtime
	s.mu.RUnlock()

	now := time.Now().UTC()
	if pub != nil {
		pub.Publish(ctx, contracts.Event{
			ID:        uuid.NewString(),
			Type:      eventType,
			GalaxyID:  galaxyID,
			OrgID:     orgID,
			ActorID:   actorID,
			Payload:   payload,
			Timestamp: now,
		})
	}
	if rt != nil && galaxyID != "" {
		_ = rt.BroadcastGalaxy(ctx, galaxyID, contracts.RealtimeMessage{
			Topic:     "empires",
			Event:     eventType,
			GalaxyID:  galaxyID,
			OrgID:     orgID,
			ActorID:   actorID,
			Payload:   payload,
			Timestamp: now,
		})
	}
}

func (s *Service) inviteSecret(ctx context.Context) string {
	s.mu.RLock()
	sec := s.secrets
	s.mu.RUnlock()
	if sec != nil {
		if val := strings.TrimSpace(sec.GetSecret(ctx, "alliance_invite_secret")); val != "" {
			return val
		}
	}
	return ""
}

func scopeFromPrincipal(p contracts.Principal, galaxyID string) TenantScope {
	return TenantScope{
		UserID:   strings.TrimSpace(p.UserID),
		OrgID:    strings.TrimSpace(p.OrgID),
		GalaxyID: strings.TrimSpace(galaxyID),
		IsAdmin:  p.IsPlatformAdmin(),
	}
}

func canMutateEmpire(p contracts.Principal, emp Empire) bool {
	if p.IsPlatformAdmin() {
		return true
	}
	if emp.OwnerUserID != "" && emp.OwnerUserID == p.UserID {
		return true
	}
	if emp.IsAI && emp.OwnerUserID == "" && p.IsAuthenticated() {
		return emp.OrgID == "" || emp.OrgID == p.OrgID
	}
	return false
}

// CreateEmpire validates input, persists the empire, optionally claims its
// homeworld system/planet, and emits `empire.created`.
func (s *Service) CreateEmpire(ctx context.Context, actor contracts.Principal, in CreateEmpireInput) (Empire, error) {
	if !actor.IsAuthenticated() {
		return Empire{}, ErrUnauthorized
	}
	galaxyID := strings.TrimSpace(in.GalaxyID)
	name := strings.TrimSpace(in.Name)
	if galaxyID == "" {
		return Empire{}, fmt.Errorf("%w: galaxyId is required", ErrBadRequest)
	}
	if name == "" {
		return Empire{}, fmt.Errorf("%w: name is required", ErrBadRequest)
	}

	color := strings.TrimSpace(in.ColorHex)
	if color == "" {
		color = strings.TrimSpace(in.Color)
	}
	if color == "" {
		color = "#10b981"
	}
	gov := strings.TrimSpace(in.GovernmentType)
	if gov == "" {
		gov = "democracy"
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	ownerID := actor.UserID
	if in.IsAI {
		ownerID = ""
	}

	emp := Empire{
		ID:                 uuid.NewString(),
		GalaxyID:           galaxyID,
		OrgID:              orgID,
		OwnerUserID:        ownerID,
		Name:               name,
		ColorHex:           color,
		Phenotype:          in.Phenotype,
		GovernmentType:     gov,
		Ethics:             in.Ethics,
		HomeworldSystemID:  strings.TrimSpace(in.HomeworldSystemID),
		HomeworldName:      strings.TrimSpace(in.HomeworldName),
		HomeworldCoord:     strings.TrimSpace(in.HomeworldCoord),
		HomeworldPlanetKey: strings.TrimSpace(in.HomeworldPlanetKey),
		IsAI:               in.IsAI,
		Metadata:           in.Metadata,
	}

	scope := scopeFromPrincipal(actor, galaxyID)
	created, err := s.store.CreateEmpire(ctx, scope, emp)
	if err != nil {
		return Empire{}, err
	}

	s.publish(ctx, EventEmpireCreated, created.GalaxyID, created.OrgID, actor.UserID, created)
	return created, nil
}

// GetEmpire fetches a single empire by ID.
func (s *Service) GetEmpire(ctx context.Context, actor contracts.Principal, galaxyID, empireID string) (Empire, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return Empire{}, ErrUnauthorized
	}
	emp, ok, err := s.store.GetEmpire(ctx, scopeFromPrincipal(actor, galaxyID), strings.TrimSpace(empireID))
	if err != nil {
		return Empire{}, err
	}
	if !ok || (galaxyID != "" && emp.GalaxyID != galaxyID) {
		return Empire{}, ErrNotFound
	}
	return s.redactEmpireForActor(ctx, actor, emp), nil
}

// ListEmpires lists empires visible to actor, optionally filtered to galaxyID.
func (s *Service) ListEmpires(ctx context.Context, actor contracts.Principal, galaxyID string) ([]Empire, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListEmpires(ctx, scopeFromPrincipal(actor, galaxyID), strings.TrimSpace(galaxyID))
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []Empire{}, nil
	}
	return s.redactEmpiresForActor(ctx, actor, list), nil
}

// UpdateEmpire updates mutable empire attributes with optional optimistic version check.
func (s *Service) UpdateEmpire(ctx context.Context, actor contracts.Principal, galaxyID, empireID string, in UpdateEmpireInput) (Empire, error) {
	if !actor.IsAuthenticated() {
		return Empire{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	cur, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return Empire{}, err
	}
	if !ok || (galaxyID != "" && cur.GalaxyID != galaxyID) {
		return Empire{}, ErrNotFound
	}
	if !canMutateEmpire(actor, cur) {
		return Empire{}, ErrForbidden
	}

	if in.Name != nil {
		trimmed := strings.TrimSpace(*in.Name)
		if trimmed == "" {
			return Empire{}, fmt.Errorf("%w: name cannot be empty", ErrBadRequest)
		}
		cur.Name = trimmed
	}
	if in.ColorHex != nil && strings.TrimSpace(*in.ColorHex) != "" {
		cur.ColorHex = strings.TrimSpace(*in.ColorHex)
	}
	if in.Phenotype != nil {
		cur.Phenotype = in.Phenotype
	}
	if in.GovernmentType != nil && strings.TrimSpace(*in.GovernmentType) != "" {
		cur.GovernmentType = strings.TrimSpace(*in.GovernmentType)
	}
	if in.Ethics != nil {
		cur.Ethics = in.Ethics
	}
	if in.HomeworldSystemID != nil {
		cur.HomeworldSystemID = strings.TrimSpace(*in.HomeworldSystemID)
	}
	if in.HomeworldName != nil {
		cur.HomeworldName = strings.TrimSpace(*in.HomeworldName)
	}
	if in.HomeworldCoord != nil {
		cur.HomeworldCoord = strings.TrimSpace(*in.HomeworldCoord)
	}
	if in.HomeworldPlanetKey != nil {
		cur.HomeworldPlanetKey = strings.TrimSpace(*in.HomeworldPlanetKey)
	}
	if in.Metadata != nil {
		cur.Metadata = in.Metadata
	}

	updated, err := s.store.UpdateEmpire(ctx, scope, cur, in.ExpectedVersion)
	if err != nil {
		return Empire{}, err
	}
	s.publish(ctx, EventEmpireUpdated, updated.GalaxyID, updated.OrgID, actor.UserID, updated)
	return updated, nil
}

// DeleteEmpire removes an empire and cascades its claims.
func (s *Service) DeleteEmpire(ctx context.Context, actor contracts.Principal, galaxyID, empireID string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	cur, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return err
	}
	if !ok || (galaxyID != "" && cur.GalaxyID != galaxyID) {
		return ErrNotFound
	}
	if !canMutateEmpire(actor, cur) {
		return ErrForbidden
	}
	if err := s.store.DeleteEmpire(ctx, scope, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventEmpireDeleted, cur.GalaxyID, cur.OrgID, actor.UserID, map[string]any{
		"empireId": cur.ID,
		"galaxyId": cur.GalaxyID,
		"name":     cur.Name,
	})
	return nil
}

// ClaimSystem atomically claims (galaxy_id, system_id) for empireID.
func (s *Service) ClaimSystem(ctx context.Context, actor contracts.Principal, galaxyID, empireID, systemID, sectorCoord string) (SystemClaim, error) {
	if !actor.IsAuthenticated() {
		return SystemClaim{}, ErrUnauthorized
	}
	systemID = strings.TrimSpace(systemID)
	if systemID == "" {
		return SystemClaim{}, fmt.Errorf("%w: systemId is required", ErrBadRequest)
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	emp, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return SystemClaim{}, err
	}
	if !ok || (galaxyID != "" && emp.GalaxyID != galaxyID) {
		return SystemClaim{}, ErrNotFound
	}
	if !canMutateEmpire(actor, emp) {
		return SystemClaim{}, ErrForbidden
	}
	scope.GalaxyID = emp.GalaxyID
	claim, err := s.store.ClaimSystem(ctx, scope, SystemClaim{
		GalaxyID:        emp.GalaxyID,
		EmpireID:        emp.ID,
		SystemID:        systemID,
		SectorCoord:     strings.TrimSpace(sectorCoord),
		ClaimedByUserID: actor.UserID,
	})
	if err != nil {
		return SystemClaim{}, err
	}
	s.publish(ctx, EventSystemClaimed, emp.GalaxyID, emp.OrgID, actor.UserID, claim)
	return claim, nil
}

// UnclaimSystem releases a star system claim owned by empireID.
func (s *Service) UnclaimSystem(ctx context.Context, actor contracts.Principal, galaxyID, empireID, systemID string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	emp, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return err
	}
	if !ok || (galaxyID != "" && emp.GalaxyID != galaxyID) {
		return ErrNotFound
	}
	if !canMutateEmpire(actor, emp) {
		return ErrForbidden
	}
	scope.GalaxyID = emp.GalaxyID
	if err := s.store.UnclaimSystem(ctx, scope, emp.GalaxyID, emp.ID, strings.TrimSpace(systemID)); err != nil {
		return err
	}
	s.publish(ctx, EventSystemUnclaimed, emp.GalaxyID, emp.OrgID, actor.UserID, map[string]any{
		"empireId": emp.ID,
		"galaxyId": emp.GalaxyID,
		"systemId": strings.TrimSpace(systemID),
	})
	return nil
}

// ClaimPlanet atomically claims (galaxy_id, planet_key) for empireID.
func (s *Service) ClaimPlanet(ctx context.Context, actor contracts.Principal, galaxyID, empireID, systemID, planetKey, designation string) (PlanetClaim, error) {
	if !actor.IsAuthenticated() {
		return PlanetClaim{}, ErrUnauthorized
	}
	planetKey = strings.TrimSpace(planetKey)
	if planetKey == "" {
		return PlanetClaim{}, fmt.Errorf("%w: planetKey is required", ErrBadRequest)
	}
	canonDes, ok := NormalizeDesignation(designation)
	if !ok {
		return PlanetClaim{}, fmt.Errorf("%w: invalid colony designation %q", ErrBadRequest, designation)
	}
	if strings.TrimSpace(systemID) == "" {
		systemID = ParseSystemIDFromPlanetKey(planetKey)
	}

	scope := scopeFromPrincipal(actor, galaxyID)
	emp, found, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return PlanetClaim{}, err
	}
	if !found || (galaxyID != "" && emp.GalaxyID != galaxyID) {
		return PlanetClaim{}, ErrNotFound
	}
	if !canMutateEmpire(actor, emp) {
		return PlanetClaim{}, ErrForbidden
	}
	scope.GalaxyID = emp.GalaxyID
	claim, err := s.store.ClaimPlanet(ctx, scope, PlanetClaim{
		GalaxyID:        emp.GalaxyID,
		EmpireID:        emp.ID,
		SystemID:        strings.TrimSpace(systemID),
		PlanetKey:       planetKey,
		Designation:     canonDes,
		ClaimedByUserID: actor.UserID,
	})
	if err != nil {
		return PlanetClaim{}, err
	}
	s.publish(ctx, EventPlanetClaimed, emp.GalaxyID, emp.OrgID, actor.UserID, claim)
	return claim, nil
}

// UpdatePlanetDesignation changes a claimed planet's colony designation with optional optimistic version check.
func (s *Service) UpdatePlanetDesignation(ctx context.Context, actor contracts.Principal, galaxyID, empireID, planetKey, designation string, expectedVersion int) (PlanetClaim, error) {
	if !actor.IsAuthenticated() {
		return PlanetClaim{}, ErrUnauthorized
	}
	canonDes, ok := NormalizeDesignation(designation)
	if !ok {
		return PlanetClaim{}, fmt.Errorf("%w: invalid colony designation %q", ErrBadRequest, designation)
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	emp, found, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return PlanetClaim{}, err
	}
	if !found || (galaxyID != "" && emp.GalaxyID != galaxyID) {
		return PlanetClaim{}, ErrNotFound
	}
	if !canMutateEmpire(actor, emp) {
		return PlanetClaim{}, ErrForbidden
	}
	scope.GalaxyID = emp.GalaxyID
	updated, err := s.store.UpdatePlanetDesignation(ctx, scope, emp.GalaxyID, emp.ID, strings.TrimSpace(planetKey), canonDes, expectedVersion)
	if err != nil {
		return PlanetClaim{}, err
	}
	s.publish(ctx, EventPlanetDesignated, emp.GalaxyID, emp.OrgID, actor.UserID, updated)
	return updated, nil
}

// UnclaimPlanet releases a planet claim owned by empireID.
func (s *Service) UnclaimPlanet(ctx context.Context, actor contracts.Principal, galaxyID, empireID, planetKey string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	emp, found, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return err
	}
	if !found || (galaxyID != "" && emp.GalaxyID != galaxyID) {
		return ErrNotFound
	}
	if !canMutateEmpire(actor, emp) {
		return ErrForbidden
	}
	scope.GalaxyID = emp.GalaxyID
	if err := s.store.UnclaimPlanet(ctx, scope, emp.GalaxyID, emp.ID, strings.TrimSpace(planetKey)); err != nil {
		return err
	}
	s.publish(ctx, EventPlanetUnclaimed, emp.GalaxyID, emp.OrgID, actor.UserID, map[string]any{
		"empireId":  emp.ID,
		"galaxyId":  emp.GalaxyID,
		"planetKey": strings.TrimSpace(planetKey),
	})
	return nil
}

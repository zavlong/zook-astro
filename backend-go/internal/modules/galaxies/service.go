package galaxies

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Service orchestrates galaxy CRUD, snapshot persistence, multiplayer lobby
// joins, invite rotation, ruleset updates, and EventBus notifications.
type Service struct {
	store     Store
	publisher contracts.EventPublisher
}

// NewService constructs a galaxies domain Service.
func NewService(store Store, publisher contracts.EventPublisher) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{store: store, publisher: publisher}
}

// SetPublisher updates the EventPublisher used for domain event emission.
func (s *Service) SetPublisher(pub contracts.EventPublisher) { s.publisher = pub }

// CreateGalaxy creates a canonical Seed+Delta galaxy and registers the creator as owner.
func (s *Service) CreateGalaxy(ctx context.Context, actor contracts.Principal, in CreateGalaxyInput) (Galaxy, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return Galaxy{}, fmt.Errorf("%w: name is required", ErrInvalidInput)
	}
	mode, ok := NormalizeMode(in.Mode)
	if !ok {
		return Galaxy{}, fmt.Errorf("%w: mode must be 'sectors' or 'compact'", ErrInvalidInput)
	}
	vis, ok := NormalizeVisibility(in.Visibility, in.IsPublic)
	if !ok {
		return Galaxy{}, fmt.Errorf("%w: invalid visibility", ErrInvalidInput)
	}
	stage, ok := NormalizeCampaignStage(in.CampaignStage)
	if !ok {
		return Galaxy{}, fmt.Errorf("%w: invalid campaignStage", ErrInvalidInput)
	}
	stardate := DefaultStardate
	if in.CurrentStardate != nil {
		if *in.CurrentStardate < 0 {
			return Galaxy{}, fmt.Errorf("%w: currentStardate must be >= 0", ErrInvalidInput)
		}
		stardate = *in.CurrentStardate
	}
	turnCfg := DefaultTurnConfig()
	if in.TurnConfig != nil {
		var err error
		turnCfg, err = NormalizeTurnConfig(*in.TurnConfig)
		if err != nil {
			return Galaxy{}, err
		}
	}
	isMultiplayer := vis == VisibilityLobby
	if in.IsMultiplayer != nil {
		isMultiplayer = *in.IsMultiplayer
	}
	maxPlayers := in.MaxPlayers
	if maxPlayers <= 0 {
		maxPlayers = DefaultMaxPlayers
	}
	if maxPlayers > MaxAllowedPlayers {
		return Galaxy{}, fmt.Errorf("%w: maxPlayers cannot exceed %d", ErrInvalidInput, MaxAllowedPlayers)
	}
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(actor.OrgID)
	}
	code, err := generateInviteCode()
	if err != nil {
		return Galaxy{}, err
	}
	gal := Galaxy{
		ID: uuid.NewString(), OwnerUserID: actor.UserID, OrgID: orgID,
		Name: name, Seed: in.Seed, Mode: mode,
		CampaignStage: stage, IsMultiplayer: isMultiplayer,
		CurrentStardate: stardate, TurnConfig: turnCfg,
		Config: cloneMap(in.Config), QuantizerMap: cloneMap(in.QuantizerMap),
		IsPublic: in.IsPublic || vis == VisibilityPublic, Visibility: vis,
		InviteCode: code, MaxPlayers: maxPlayers,
		Ruleset: cloneMap(in.Ruleset), SnapshotMeta: cloneMap(in.SnapshotMeta),
	}
	created, err := s.store.CreateGalaxy(ctx, actor, gal, GalaxyMember{GalaxyID: gal.ID, UserID: actor.UserID, Role: RoleOwner})
	if err != nil {
		return Galaxy{}, err
	}
	s.publish(ctx, contracts.Event{
		Type: EventGalaxyCreated, GalaxyID: created.ID, OrgID: created.OrgID, ActorID: actor.UserID,
		Payload: map[string]any{
			"galaxyId": created.ID, "name": created.Name, "seed": created.Seed,
			"mode": created.Mode, "visibility": created.Visibility, "maxPlayers": created.MaxPlayers,
		},
	})
	return created, nil
}

// ListGalaxies lists galaxies visible to actor (owned, org, lobby member, and optional public).
func (s *Service) ListGalaxies(ctx context.Context, actor contracts.Principal, includePublic bool) ([]Galaxy, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrForbidden
	}
	list, err := s.store.ListGalaxies(ctx, actor, includePublic)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []Galaxy{}, nil
	}
	return list, nil
}

// GetGalaxy fetches a single galaxy when visible to actor.
func (s *Service) GetGalaxy(ctx context.Context, actor contracts.Principal, galaxyID string) (Galaxy, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, ErrForbidden
	}
	g, ok, err := s.store.GetGalaxyByID(ctx, actor, strings.TrimSpace(galaxyID))
	if err != nil {
		return Galaxy{}, err
	}
	if !ok {
		return Galaxy{}, ErrNotFound
	}
	return g, nil
}

// UpdateGalaxy updates mutable fields on a galaxy (owner, officer, or platform admin).
func (s *Service) UpdateGalaxy(ctx context.Context, actor contracts.Principal, galaxyID string, in UpdateGalaxyInput) (Galaxy, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, ErrForbidden
	}
	existing, err := s.requireHostOrOfficer(ctx, actor, galaxyID)
	if err != nil {
		return Galaxy{}, err
	}

	if in.Name != nil {
		trimmed := strings.TrimSpace(*in.Name)
		if trimmed == "" {
			return Galaxy{}, fmt.Errorf("%w: name cannot be empty", ErrInvalidInput)
		}
		existing.Name = trimmed
	}
	if in.Seed != nil {
		existing.Seed = *in.Seed
	}
	if in.Mode != nil {
		mode, ok := NormalizeMode(*in.Mode)
		if !ok {
			return Galaxy{}, fmt.Errorf("%w: invalid mode", ErrInvalidInput)
		}
		existing.Mode = mode
	}
	if in.CampaignStage != nil {
		stage, ok := NormalizeCampaignStage(*in.CampaignStage)
		if !ok {
			return Galaxy{}, fmt.Errorf("%w: invalid campaignStage", ErrInvalidInput)
		}
		existing.CampaignStage = stage
	}
	if in.IsMultiplayer != nil {
		existing.IsMultiplayer = *in.IsMultiplayer
	}
	if in.CurrentStardate != nil {
		if *in.CurrentStardate < 0 {
			return Galaxy{}, fmt.Errorf("%w: currentStardate must be >= 0", ErrInvalidInput)
		}
		existing.CurrentStardate = *in.CurrentStardate
	}
	if in.TurnConfig != nil {
		norm, err := NormalizeTurnConfig(*in.TurnConfig)
		if err != nil {
			return Galaxy{}, err
		}
		existing.TurnConfig = norm
	}
	if in.Config != nil {
		existing.Config = cloneMap(in.Config)
	}
	if in.QuantizerMap != nil {
		existing.QuantizerMap = cloneMap(in.QuantizerMap)
	}
	if in.IsPublic != nil {
		existing.IsPublic = *in.IsPublic
	}
	if in.Visibility != nil {
		vis, ok := NormalizeVisibility(*in.Visibility, existing.IsPublic)
		if !ok {
			return Galaxy{}, fmt.Errorf("%w: invalid visibility", ErrInvalidInput)
		}
		existing.Visibility = vis
		if vis == VisibilityPublic {
			existing.IsPublic = true
		}
	}
	if in.MaxPlayers != nil {
		if *in.MaxPlayers < 1 || *in.MaxPlayers > MaxAllowedPlayers {
			return Galaxy{}, fmt.Errorf("%w: maxPlayers must be between 1 and %d", ErrInvalidInput, MaxAllowedPlayers)
		}
		existing.MaxPlayers = *in.MaxPlayers
	}
	if in.Ruleset != nil {
		existing.Ruleset = cloneMap(in.Ruleset)
	}
	if in.SnapshotMeta != nil {
		existing.SnapshotMeta = cloneMap(in.SnapshotMeta)
	}

	updated, err := s.store.UpdateGalaxy(ctx, actor, existing)
	if err != nil {
		return Galaxy{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventGalaxyUpdated,
		GalaxyID: updated.ID,
		OrgID:    updated.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":   updated.ID,
			"name":       updated.Name,
			"seed":       updated.Seed,
			"mode":       updated.Mode,
			"visibility": updated.Visibility,
			"updatedAt":  updated.UpdatedAt,
		},
	})
	return updated, nil
}

// DeleteGalaxy deletes a galaxy (owner or platform admin only).
func (s *Service) DeleteGalaxy(ctx context.Context, actor contracts.Principal, galaxyID string) error {
	if !actor.IsAuthenticated() {
		return ErrForbidden
	}
	g, ok, err := s.store.GetGalaxyByID(ctx, actor, strings.TrimSpace(galaxyID))
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	if !actor.IsPlatformAdmin() && g.OwnerUserID != actor.UserID {
		return ErrForbidden
	}
	return s.store.DeleteGalaxy(ctx, actor, g.ID)
}

// SaveSnapshot saves canonical galaxy config + quantizer map + sparse metadata.
func (s *Service) SaveSnapshot(ctx context.Context, actor contracts.Principal, galaxyID string, in SaveSnapshotInput) (GalaxySnapshot, error) {
	if !actor.IsAuthenticated() {
		return GalaxySnapshot{}, ErrForbidden
	}
	if _, err := s.requireHostOrOfficer(ctx, actor, galaxyID); err != nil {
		return GalaxySnapshot{}, err
	}

	updated, err := s.store.UpdateSnapshot(ctx, actor, strings.TrimSpace(galaxyID), in.Config, in.QuantizerMap, in.SnapshotMeta)
	if err != nil {
		return GalaxySnapshot{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventGalaxyUpdated,
		GalaxyID: updated.ID,
		OrgID:    updated.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":     updated.ID,
			"kind":         "snapshot",
			"snapshotMeta": updated.SnapshotMeta,
			"updatedAt":    updated.UpdatedAt,
		},
	})

	return toSnapshot(updated), nil
}

// GetSnapshot returns the canonical snapshot config + quantizer map + sparse metadata.
func (s *Service) GetSnapshot(ctx context.Context, actor contracts.Principal, galaxyID string) (GalaxySnapshot, error) {
	g, err := s.GetGalaxy(ctx, actor, galaxyID)
	if err != nil {
		return GalaxySnapshot{}, err
	}
	return toSnapshot(g), nil
}

func toSnapshot(g Galaxy) GalaxySnapshot {
	return GalaxySnapshot{
		GalaxyID:     g.ID,
		Seed:         g.Seed,
		Mode:         g.Mode,
		Config:       g.Config,
		QuantizerMap: g.QuantizerMap,
		SnapshotMeta: g.SnapshotMeta,
		UpdatedAt:    g.UpdatedAt,
	}
}

// JoinLobby joins a multiplayer galaxy lobby via inviteCode while enforcing max_players.
func (s *Service) JoinLobby(ctx context.Context, actor contracts.Principal, in JoinGalaxyInput) (Galaxy, GalaxyMember, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, GalaxyMember{}, ErrForbidden
	}
	code := strings.ToUpper(strings.TrimSpace(in.InviteCode))
	if code == "" {
		return Galaxy{}, GalaxyMember{}, fmt.Errorf("%w: inviteCode is required", ErrInvalidInput)
	}
	role, ok := NormalizeJoinRole(in.Role)
	if !ok {
		return Galaxy{}, GalaxyMember{}, fmt.Errorf("%w: join role must be 'player' or 'spectator'", ErrInvalidInput)
	}

	gal, mem, newlyJoined, err := s.store.JoinByInviteCode(ctx, actor, code, role, in.EmpireID)
	if err != nil {
		return Galaxy{}, GalaxyMember{}, err
	}

	if newlyJoined {
		s.publish(ctx, contracts.Event{
			Type:     EventLobbyMemberJoined,
			GalaxyID: gal.ID,
			OrgID:    gal.OrgID,
			ActorID:  actor.UserID,
			Payload: map[string]any{
				"galaxyId":    gal.ID,
				"userId":      mem.UserID,
				"role":        mem.Role,
				"empireId":    mem.EmpireID,
				"memberCount": gal.MemberCount,
				"maxPlayers":  gal.MaxPlayers,
			},
		})
	}
	return gal, mem, nil
}

// ListMembers lists multiplayer lobby members for a visible galaxy.
func (s *Service) ListMembers(ctx context.Context, actor contracts.Principal, galaxyID string) ([]GalaxyMember, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrForbidden
	}
	members, err := s.store.ListMembers(ctx, actor, strings.TrimSpace(galaxyID))
	if err != nil {
		return nil, err
	}
	if members == nil {
		return []GalaxyMember{}, nil
	}
	return members, nil
}

// RotateInviteCode issues a fresh lobby invite code (owner, officer, or platform admin).
func (s *Service) RotateInviteCode(ctx context.Context, actor contracts.Principal, galaxyID string) (Galaxy, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, ErrForbidden
	}
	if _, err := s.requireHostOrOfficer(ctx, actor, galaxyID); err != nil {
		return Galaxy{}, err
	}
	code, err := generateInviteCode()
	if err != nil {
		return Galaxy{}, err
	}
	updated, err := s.store.RotateInviteCode(ctx, actor, strings.TrimSpace(galaxyID), code)
	if err != nil {
		return Galaxy{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventGalaxyUpdated,
		GalaxyID: updated.ID,
		OrgID:    updated.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":      updated.ID,
			"inviteRotated": true,
		},
	})
	return updated, nil
}

// UpdateRules updates multiplayer lobby ruleset & capacity (owner, officer, or platform admin).
func (s *Service) UpdateRules(ctx context.Context, actor contracts.Principal, galaxyID string, in UpdateRulesInput) (Galaxy, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, ErrForbidden
	}
	if _, err := s.requireHostOrOfficer(ctx, actor, galaxyID); err != nil {
		return Galaxy{}, err
	}
	if in.MaxPlayers != nil && (*in.MaxPlayers < 1 || *in.MaxPlayers > MaxAllowedPlayers) {
		return Galaxy{}, fmt.Errorf("%w: maxPlayers must be between 1 and %d", ErrInvalidInput, MaxAllowedPlayers)
	}
	var visPtr *string
	if in.Visibility != nil {
		isPub := in.IsPublic != nil && *in.IsPublic
		v, ok := NormalizeVisibility(*in.Visibility, isPub)
		if !ok {
			return Galaxy{}, fmt.Errorf("%w: invalid visibility", ErrInvalidInput)
		}
		visPtr = &v
	}

	updated, err := s.store.UpdateRuleset(ctx, actor, strings.TrimSpace(galaxyID), in.Ruleset, in.MaxPlayers, visPtr, in.IsPublic)
	if err != nil {
		return Galaxy{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventLobbyRulesUpdated,
		GalaxyID: updated.ID,
		OrgID:    updated.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":   updated.ID,
			"ruleset":    updated.Ruleset,
			"maxPlayers": updated.MaxPlayers,
			"visibility": updated.Visibility,
			"isPublic":   updated.IsPublic,
		},
	})
	return updated, nil
}

func (s *Service) requireHostOrOfficer(ctx context.Context, actor contracts.Principal, galaxyID string) (Galaxy, error) {
	g, ok, err := s.store.GetGalaxyByID(ctx, actor, strings.TrimSpace(galaxyID))
	if err != nil {
		return Galaxy{}, err
	}
	if !ok {
		return Galaxy{}, ErrNotFound
	}
	if actor.IsPlatformAdmin() || g.OwnerUserID == actor.UserID {
		return g, nil
	}
	mem, exists, err := s.store.GetMember(ctx, actor, g.ID, actor.UserID)
	if err != nil {
		return Galaxy{}, err
	}
	if exists && (mem.Role == RoleOwner || mem.Role == RoleOfficer) {
		return g, nil
	}
	return Galaxy{}, ErrForbidden
}

func (s *Service) publish(ctx context.Context, evt contracts.Event) {
	if s.publisher == nil {
		return
	}
	evt.Timestamp = time.Now().UTC()
	s.publisher.Publish(ctx, evt)
}

func generateInviteCode() (string, error) {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("galaxies: generate invite code: %w", err)
	}
	return "GAL-" + strings.ToUpper(hex.EncodeToString(buf)), nil
}

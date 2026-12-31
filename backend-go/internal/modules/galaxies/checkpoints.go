package galaxies

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// UpdateResumeState persists the caller's latest view scale, sector/system/planet
// focus, and optional first-person surface pose, while updating galaxies.last_played_at.
func (s *Service) UpdateResumeState(ctx context.Context, actor contracts.Principal, galaxyID string, in UpdateResumeStateInput) (GalaxyMember, error) {
	if !actor.IsAuthenticated() {
		return GalaxyMember{}, ErrForbidden
	}
	gID := strings.TrimSpace(galaxyID)
	if gID == "" {
		return GalaxyMember{}, fmt.Errorf("%w: galaxy id is required", ErrInvalidInput)
	}
	if in.LastScale != nil {
		scale, ok := NormalizeScale(*in.LastScale)
		if !ok {
			return GalaxyMember{}, fmt.Errorf("%w: invalid lastScale", ErrInvalidInput)
		}
		in.LastScale = &scale
	}
	if in.LastSectorCoord != nil {
		v := strings.TrimSpace(*in.LastSectorCoord)
		in.LastSectorCoord = &v
	}
	if in.LastSystemKey != nil {
		v := strings.TrimSpace(*in.LastSystemKey)
		in.LastSystemKey = &v
	}
	if in.LastPlanetKey != nil {
		v := strings.TrimSpace(*in.LastPlanetKey)
		in.LastPlanetKey = &v
	}

	g, ok, err := s.store.GetGalaxyByID(ctx, actor, gID)
	if err != nil {
		return GalaxyMember{}, err
	}
	if !ok {
		return GalaxyMember{}, ErrNotFound
	}
	if _, isMember, err := s.store.GetMember(ctx, actor, g.ID, actor.UserID); err != nil {
		return GalaxyMember{}, err
	} else if !isMember {
		return GalaxyMember{}, ErrForbidden
	}

	return s.store.UpdateMemberResumeState(ctx, actor, g.ID, actor.UserID, in)
}

// ListCheckpoints returns named campaign checkpoints for a readable galaxy (newest first).
func (s *Service) ListCheckpoints(ctx context.Context, actor contracts.Principal, galaxyID string) ([]CampaignCheckpoint, error) {
	if !actor.IsAuthenticated() {
		return nil, ErrForbidden
	}
	g, err := s.GetGalaxy(ctx, actor, galaxyID)
	if err != nil {
		return nil, err
	}
	list, err := s.store.ListCheckpoints(ctx, actor, g.ID)
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []CampaignCheckpoint{}, nil
	}
	return list, nil
}

// CreateCheckpoint saves a named Seed + Delta manifest checkpoint for rollback/branching.
func (s *Service) CreateCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID string, in CreateCheckpointInput) (CampaignCheckpoint, error) {
	if !actor.IsAuthenticated() {
		return CampaignCheckpoint{}, ErrForbidden
	}
	label := strings.TrimSpace(in.Label)
	if label == "" {
		return CampaignCheckpoint{}, fmt.Errorf("%w: checkpoint label is required", ErrInvalidInput)
	}
	g, err := s.requireHostOrOfficer(ctx, actor, galaxyID)
	if err != nil {
		return CampaignCheckpoint{}, err
	}

	manifest := cloneMap(in.Snapshot)
	manifest["seed"] = g.Seed
	manifest["mode"] = g.Mode
	manifest["campaignStage"] = g.CampaignStage
	manifest["currentStardate"] = g.CurrentStardate
	manifest["turnConfig"] = map[string]any{
		"mode":                g.TurnConfig.Mode,
		"intervalSeconds":     g.TurnConfig.IntervalSeconds,
		"autoAdvanceAllReady": g.TurnConfig.AutoAdvanceAllReady,
	}
	manifest["config"] = cloneMap(g.Config)
	manifest["quantizerMap"] = cloneMap(g.QuantizerMap)
	manifest["ruleset"] = cloneMap(g.Ruleset)
	manifest["snapshotMeta"] = cloneMap(g.SnapshotMeta)

	cp := CampaignCheckpoint{
		ID:              uuid.NewString(),
		GalaxyID:        g.ID,
		CreatedByUserID: actor.UserID,
		Label:           label,
		Stardate:        g.CurrentStardate,
		Snapshot:        manifest,
	}
	created, err := s.store.CreateCheckpoint(ctx, actor, cp)
	if err != nil {
		return CampaignCheckpoint{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventCheckpointCreated,
		GalaxyID: g.ID,
		OrgID:    g.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":     g.ID,
			"checkpointId": created.ID,
			"label":        created.Label,
			"stardate":     created.Stardate,
		},
	})
	return created, nil
}

// RestoreCheckpoint rolls a galaxy's Seed + Delta manifest back to a saved checkpoint.
func (s *Service) RestoreCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID, checkpointID string) (Galaxy, CampaignCheckpoint, error) {
	if !actor.IsAuthenticated() {
		return Galaxy{}, CampaignCheckpoint{}, ErrForbidden
	}
	g, err := s.requireHostOrOfficer(ctx, actor, galaxyID)
	if err != nil {
		return Galaxy{}, CampaignCheckpoint{}, err
	}
	cp, ok, err := s.store.GetCheckpoint(ctx, actor, g.ID, strings.TrimSpace(checkpointID))
	if err != nil {
		return Galaxy{}, CampaignCheckpoint{}, err
	}
	if !ok {
		return Galaxy{}, CampaignCheckpoint{}, ErrNotFound
	}

	snap := cp.Snapshot
	if v, ok := asInt64(snap["seed"]); ok {
		g.Seed = v
	}
	if rawMode, ok := snap["mode"].(string); ok {
		if m, valid := NormalizeMode(rawMode); valid {
			g.Mode = m
		}
	}
	if rawStage, ok := snap["campaignStage"].(string); ok {
		if st, valid := NormalizeCampaignStage(rawStage); valid {
			g.CampaignStage = st
		}
	}
	if v, ok := asInt64(snap["currentStardate"]); ok && v >= 0 {
		g.CurrentStardate = int(v)
	} else {
		g.CurrentStardate = cp.Stardate
	}
	if tcMap, ok := snap["turnConfig"].(map[string]any); ok {
		if raw, err := json.Marshal(tcMap); err == nil {
			var parsed TurnConfig
			if err := json.Unmarshal(raw, &parsed); err == nil {
				if norm, err := NormalizeTurnConfig(parsed); err == nil {
					g.TurnConfig = norm
				}
			}
		}
	}
	if cfg, ok := snap["config"].(map[string]any); ok {
		g.Config = cloneMap(cfg)
	}
	if qm, ok := snap["quantizerMap"].(map[string]any); ok {
		g.QuantizerMap = cloneMap(qm)
	}
	if rs, ok := snap["ruleset"].(map[string]any); ok {
		g.Ruleset = cloneMap(rs)
	}
	if sm, ok := snap["snapshotMeta"].(map[string]any); ok {
		g.SnapshotMeta = cloneMap(sm)
	}
	g.LastPlayedAt = time.Now().UTC()

	restored, err := s.store.UpdateGalaxy(ctx, actor, g)
	if err != nil {
		return Galaxy{}, CampaignCheckpoint{}, err
	}
	if err := s.store.TruncateTurnHistoryAfter(ctx, actor, restored.ID, restored.CurrentStardate); err != nil {
		return Galaxy{}, CampaignCheckpoint{}, err
	}

	s.publish(ctx, contracts.Event{
		Type:     EventCheckpointRestored,
		GalaxyID: restored.ID,
		OrgID:    restored.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":     restored.ID,
			"checkpointId": cp.ID,
			"label":        cp.Label,
			"stardate":     restored.CurrentStardate,
		},
	})
	return restored, cp, nil
}

// DeleteCheckpoint deletes a named campaign checkpoint (host, officer, or admin).
func (s *Service) DeleteCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID, checkpointID string) error {
	if !actor.IsAuthenticated() {
		return ErrForbidden
	}
	g, err := s.requireHostOrOfficer(ctx, actor, galaxyID)
	if err != nil {
		return err
	}
	return s.store.DeleteCheckpoint(ctx, actor, g.ID, strings.TrimSpace(checkpointID))
}

// PromoteLobby promotes a solo cloud save into a multiplayer lobby using either
// `keep_empire` (in-place conversion with spawn exclusion zones) or `fresh_start`
// (cloned sibling lobby leaving the original solo save untouched).
func (s *Service) PromoteLobby(ctx context.Context, actor contracts.Principal, galaxyID string, in PromoteLobbyInput) (PromoteLobbyResult, error) {
	if !actor.IsAuthenticated() {
		return PromoteLobbyResult{}, ErrForbidden
	}
	mode, ok := NormalizePromoteMode(in.Mode)
	if !ok {
		return PromoteLobbyResult{}, fmt.Errorf("%w: mode must be 'keep_empire' or 'fresh_start'", ErrInvalidInput)
	}
	if in.MaxPlayers != nil && (*in.MaxPlayers < 1 || *in.MaxPlayers > MaxAllowedPlayers) {
		return PromoteLobbyResult{}, fmt.Errorf("%w: maxPlayers must be between 1 and %d", ErrInvalidInput, MaxAllowedPlayers)
	}
	var turnCfg *TurnConfig
	if in.TurnConfig != nil {
		norm, err := NormalizeTurnConfig(*in.TurnConfig)
		if err != nil {
			return PromoteLobbyResult{}, err
		}
		turnCfg = &norm
	}

	orig, err := s.requireHostOrOfficer(ctx, actor, galaxyID)
	if err != nil {
		return PromoteLobbyResult{}, err
	}

	newCode, err := generateInviteCode()
	if err != nil {
		return PromoteLobbyResult{}, err
	}

	fogOfWar := true
	if in.FogOfWar != nil {
		fogOfWar = *in.FogOfWar
	} else if existingFog, ok := orig.Ruleset["fogOfWar"].(bool); ok {
		fogOfWar = existingFog
	}

	if mode == PromoteKeepEmpire {
		next := orig
		next.IsMultiplayer = true
		next.Visibility = VisibilityLobby
		next.InviteCode = newCode
		if in.MaxPlayers != nil {
			next.MaxPlayers = *in.MaxPlayers
		} else if next.MaxPlayers < 2 {
			next.MaxPlayers = DefaultMaxPlayers
		}
		if turnCfg != nil {
			next.TurnConfig = *turnCfg
		}
		exclusions := s.collectSpawnExclusionCoords(ctx, actor, orig)
		ruleset := cloneMap(orig.Ruleset)
		ruleset["fogOfWar"] = fogOfWar
		ruleset["spawnExclusionCoords"] = exclusions
		ruleset["promotedMode"] = PromoteKeepEmpire
		next.Ruleset = ruleset
		next.LastPlayedAt = time.Now().UTC()

		updated, err := s.store.UpdateGalaxy(ctx, actor, next)
		if err != nil {
			return PromoteLobbyResult{}, err
		}
		s.publish(ctx, contracts.Event{
			Type:     EventLobbyPromoted,
			GalaxyID: updated.ID,
			OrgID:    updated.OrgID,
			ActorID:  actor.UserID,
			Payload: map[string]any{
				"galaxyId":     updated.ID,
				"promotedMode": PromoteKeepEmpire,
				"inviteCode":   updated.InviteCode,
				"maxPlayers":   updated.MaxPlayers,
			},
		})
		return PromoteLobbyResult{
			Galaxy:       updated,
			InviteCode:   updated.InviteCode,
			PromotedMode: PromoteKeepEmpire,
		}, nil
	}

	// fresh_start: clone canonical seed/mode/config/quantizerMap into a sibling lobby galaxy.
	cloneName := strings.TrimSpace(in.Name)
	if cloneName == "" {
		cloneName = orig.Name + " (Multiplayer)"
	}
	maxPlayers := orig.MaxPlayers
	if maxPlayers < 2 {
		maxPlayers = DefaultMaxPlayers
	}
	if in.MaxPlayers != nil {
		maxPlayers = *in.MaxPlayers
	}
	tc := orig.TurnConfig
	if turnCfg != nil {
		tc = *turnCfg
	}
	ruleset := cloneMap(orig.Ruleset)
	ruleset["fogOfWar"] = fogOfWar
	ruleset["spawnExclusionCoords"] = []string{}
	ruleset["clonedFromGalaxyId"] = orig.ID
	ruleset["promotedMode"] = PromoteFreshStart

	snapMeta := cloneMap(orig.SnapshotMeta)
	snapMeta["clonedFromGalaxyId"] = orig.ID

	sibling := Galaxy{
		ID:              uuid.NewString(),
		OwnerUserID:     actor.UserID,
		OrgID:           orig.OrgID,
		Name:            cloneName,
		Seed:            orig.Seed,
		Mode:            orig.Mode,
		CampaignStage:   orig.CampaignStage,
		IsMultiplayer:   true,
		CurrentStardate: DefaultStardate,
		TurnConfig:      tc,
		Config:          cloneMap(orig.Config),
		QuantizerMap:    cloneMap(orig.QuantizerMap),
		IsPublic:        false,
		Visibility:      VisibilityLobby,
		InviteCode:      newCode,
		MaxPlayers:      maxPlayers,
		Ruleset:         ruleset,
		SnapshotMeta:    snapMeta,
	}
	created, err := s.store.CreateGalaxy(ctx, actor, sibling, GalaxyMember{
		GalaxyID: sibling.ID,
		UserID:   actor.UserID,
		Role:     RoleOwner,
	})
	if err != nil {
		return PromoteLobbyResult{}, err
	}
	s.publish(ctx, contracts.Event{
		Type:     EventLobbyPromoted,
		GalaxyID: created.ID,
		OrgID:    created.OrgID,
		ActorID:  actor.UserID,
		Payload: map[string]any{
			"galaxyId":       created.ID,
			"sourceGalaxyId": orig.ID,
			"promotedMode":   PromoteFreshStart,
			"inviteCode":     created.InviteCode,
			"maxPlayers":     created.MaxPlayers,
		},
	})
	return PromoteLobbyResult{
		Galaxy:       created,
		InviteCode:   created.InviteCode,
		PromotedMode: PromoteFreshStart,
	}, nil
}

func (s *Service) collectSpawnExclusionCoords(ctx context.Context, actor contracts.Principal, g Galaxy) []string {
	seen := map[string]struct{}{}
	add := func(coord string) {
		c := strings.TrimSpace(coord)
		if c != "" {
			seen[c] = struct{}{}
		}
	}
	if raw, ok := g.Ruleset["spawnExclusionCoords"]; ok {
		switch items := raw.(type) {
		case []string:
			for _, c := range items {
				add(c)
			}
		case []any:
			for _, item := range items {
				if str, ok := item.(string); ok {
					add(str)
				}
			}
		}
	}
	if members, err := s.store.ListMembers(ctx, actor, g.ID); err == nil {
		for _, m := range members {
			add(m.LastSectorCoord)
		}
	}
	if coords, err := s.store.ListEmpireHomeworldCoords(ctx, actor, g.ID); err == nil {
		for _, c := range coords {
			add(c)
		}
	}
	out := make([]string, 0, len(seen))
	for c := range seen {
		out = append(out, c)
	}
	sort.Strings(out)
	return out
}

func asInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case int:
		return int64(n), true
	case int64:
		return n, true
	case float64:
		return int64(n), true
	case json.Number:
		parsed, err := n.Int64()
		return parsed, err == nil
	default:
		return 0, false
	}
}

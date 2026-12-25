package empires

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// CreateAlliance forms a new multiplayer alliance with leaderEmpireID as leader.
func (s *Service) CreateAlliance(ctx context.Context, actor contracts.Principal, galaxyID, tag, name, leaderEmpireID, bannerColor string) (Alliance, error) {
	if !actor.IsAuthenticated() {
		return Alliance{}, ErrUnauthorized
	}
	galaxyID = strings.TrimSpace(galaxyID)
	name = strings.TrimSpace(name)
	if galaxyID == "" || name == "" || strings.TrimSpace(leaderEmpireID) == "" {
		return Alliance{}, fmt.Errorf("%w: galaxyId, name, and leaderEmpireId are required", ErrBadRequest)
	}
	normTag, err := NormalizeAllianceTag(tag)
	if err != nil {
		return Alliance{}, err
	}
	if strings.TrimSpace(bannerColor) == "" {
		bannerColor = "#3b82f6"
	}

	scope := scopeFromPrincipal(actor, galaxyID)
	leaderEmp, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(leaderEmpireID))
	if err != nil {
		return Alliance{}, err
	}
	if !ok || leaderEmp.GalaxyID != galaxyID {
		return Alliance{}, ErrNotFound
	}
	if !canMutateEmpire(actor, leaderEmp) {
		return Alliance{}, ErrForbidden
	}
	if _, _, alreadyIn, err := s.store.GetEmpireAlliance(ctx, scope, galaxyID, leaderEmp.ID); err != nil {
		return Alliance{}, err
	} else if alreadyIn {
		return Alliance{}, fmt.Errorf("%w: empire already belongs to an alliance", ErrConflict)
	}

	created, err := s.store.CreateAlliance(ctx, scope, Alliance{
		ID:             uuid.NewString(),
		GalaxyID:       galaxyID,
		OrgID:          leaderEmp.OrgID,
		Tag:            normTag,
		Name:           name,
		LeaderEmpireID: leaderEmp.ID,
		BannerColor:    strings.TrimSpace(bannerColor),
	}, AllianceMember{
		EmpireID: leaderEmp.ID,
		Rank:     RankLeader,
	})
	if err != nil {
		return Alliance{}, err
	}
	s.publish(ctx, EventAllianceUpdated, galaxyID, created.OrgID, actor.UserID, map[string]any{
		"action":   "created",
		"alliance": created,
	})
	return created, nil
}

// GetAlliance returns a single alliance with its member roster.
func (s *Service) GetAlliance(ctx context.Context, actor contracts.Principal, galaxyID, allianceID string) (Alliance, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return Alliance{}, ErrUnauthorized
	}
	a, ok, err := s.store.GetAlliance(ctx, scopeFromPrincipal(actor, galaxyID), strings.TrimSpace(galaxyID), strings.TrimSpace(allianceID))
	if err != nil {
		return Alliance{}, err
	}
	if !ok {
		return Alliance{}, ErrNotFound
	}
	return a, nil
}

// ListAlliances lists all alliances in a galaxy.
func (s *Service) ListAlliances(ctx context.Context, actor contracts.Principal, galaxyID string) ([]Alliance, error) {
	if !actor.IsAuthenticated() && !actor.IsGuestShare {
		return nil, ErrUnauthorized
	}
	list, err := s.store.ListAlliances(ctx, scopeFromPrincipal(actor, galaxyID), strings.TrimSpace(galaxyID))
	if err != nil {
		return nil, err
	}
	if list == nil {
		return []Alliance{}, nil
	}
	return list, nil
}

// UpdateAlliance updates alliance tag, name, or banner color (leader/admin only).
func (s *Service) UpdateAlliance(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, actorEmpireID, tag, name, bannerColor string) (Alliance, error) {
	if !actor.IsAuthenticated() {
		return Alliance{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	cur, ok, err := s.store.GetAlliance(ctx, scope, galaxyID, allianceID)
	if err != nil {
		return Alliance{}, err
	}
	if !ok {
		return Alliance{}, ErrNotFound
	}
	actorRank, err := s.resolveAllianceActorRank(ctx, actor, scope, cur, actorEmpireID)
	if err != nil {
		return Alliance{}, err
	}
	if actorRank != RankLeader && !actor.IsPlatformAdmin() {
		return Alliance{}, fmt.Errorf("%w: only alliance leader may update alliance metadata", ErrForbidden)
	}
	if strings.TrimSpace(tag) != "" {
		normTag, err := NormalizeAllianceTag(tag)
		if err != nil {
			return Alliance{}, err
		}
		cur.Tag = normTag
	}
	if strings.TrimSpace(name) != "" {
		cur.Name = strings.TrimSpace(name)
	}
	if strings.TrimSpace(bannerColor) != "" {
		cur.BannerColor = strings.TrimSpace(bannerColor)
	}
	updated, err := s.store.UpdateAlliance(ctx, scope, cur)
	if err != nil {
		return Alliance{}, err
	}
	s.publish(ctx, EventAllianceUpdated, cur.GalaxyID, cur.OrgID, actor.UserID, map[string]any{
		"action":   "updated",
		"alliance": updated,
	})
	return updated, nil
}

// DeleteAlliance disbands an alliance (leader or admin).
func (s *Service) DeleteAlliance(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, actorEmpireID string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	cur, ok, err := s.store.GetAlliance(ctx, scope, galaxyID, allianceID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	actorRank, err := s.resolveAllianceActorRank(ctx, actor, scope, cur, actorEmpireID)
	if err != nil {
		return err
	}
	if actorRank != RankLeader && !actor.IsPlatformAdmin() {
		return fmt.Errorf("%w: only alliance leader may disband alliance", ErrForbidden)
	}
	if err := s.store.DeleteAlliance(ctx, scope, cur.GalaxyID, cur.ID); err != nil {
		return err
	}
	s.publish(ctx, EventAllianceUpdated, cur.GalaxyID, cur.OrgID, actor.UserID, map[string]any{
		"action":     "disbanded",
		"allianceId": cur.ID,
		"tag":        cur.Tag,
	})
	return nil
}

// CreateAllianceInvite generates a signed HMAC invite token (leader/officer).
func (s *Service) CreateAllianceInvite(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, actorEmpireID, assignedRank string, ttlHours int) (string, time.Time, error) {
	if !actor.IsAuthenticated() {
		return "", time.Time{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	a, ok, err := s.store.GetAlliance(ctx, scope, galaxyID, allianceID)
	if err != nil {
		return "", time.Time{}, err
	}
	if !ok {
		return "", time.Time{}, ErrNotFound
	}
	rank, err := s.resolveAllianceActorRank(ctx, actor, scope, a, actorEmpireID)
	if err != nil {
		return "", time.Time{}, err
	}
	if !CanManageAllianceInvites(rank) && !actor.IsPlatformAdmin() {
		return "", time.Time{}, fmt.Errorf("%w: leader or officer rank required to create invites", ErrForbidden)
	}
	if assignedRank == "" {
		assignedRank = RankMember
	}
	ttl := time.Duration(ttlHours) * time.Hour
	if ttl <= 0 {
		ttl = 7 * 24 * time.Hour
	}
	return SignAllianceInvite(AllianceInvitePayload{
		AllianceID:     a.ID,
		GalaxyID:       a.GalaxyID,
		AllianceTag:    a.Tag,
		IssuerEmpireID: actorEmpireID,
		IssuerUserID:   actor.UserID,
		AssignedRank:   assignedRank,
	}, s.inviteSecret(ctx), time.Now().UTC(), ttl)
}

// JoinAllianceByInvite validates a signed invite token and enrolls empireID.
func (s *Service) JoinAllianceByInvite(ctx context.Context, actor contracts.Principal, galaxyID, empireID, token string) (Alliance, AllianceMember, error) {
	if !actor.IsAuthenticated() {
		return Alliance{}, AllianceMember{}, ErrUnauthorized
	}
	payload, err := VerifyAllianceInvite(token, s.inviteSecret(ctx), time.Now().UTC())
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	if galaxyID != "" && payload.GalaxyID != galaxyID {
		return Alliance{}, AllianceMember{}, fmt.Errorf("%w: invite token is scoped to a different galaxy", ErrForbidden)
	}
	return s.addEmpireToAlliance(ctx, actor, payload.GalaxyID, payload.AllianceID, empireID, payload.AssignedRank)
}

// AddAllianceMember directly adds an empire to an alliance.
func (s *Service) AddAllianceMember(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, empireID, rank string) (Alliance, AllianceMember, error) {
	if !actor.IsAuthenticated() {
		return Alliance{}, AllianceMember{}, ErrUnauthorized
	}
	if rank == "" {
		rank = RankMember
	}
	normRank, ok := NormalizeRank(rank)
	if !ok || normRank == RankLeader {
		return Alliance{}, AllianceMember{}, fmt.Errorf("%w: initial member rank must be member or officer", ErrBadRequest)
	}
	return s.addEmpireToAlliance(ctx, actor, galaxyID, allianceID, empireID, normRank)
}

func (s *Service) addEmpireToAlliance(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, empireID, rank string) (Alliance, AllianceMember, error) {
	scope := scopeFromPrincipal(actor, galaxyID)
	emp, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(empireID))
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	if !ok || emp.GalaxyID != galaxyID {
		return Alliance{}, AllianceMember{}, ErrNotFound
	}
	if !canMutateEmpire(actor, emp) {
		return Alliance{}, AllianceMember{}, ErrForbidden
	}
	a, aOK, err := s.store.GetAlliance(ctx, scope, galaxyID, allianceID)
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	if !aOK {
		return Alliance{}, AllianceMember{}, ErrNotFound
	}
	if existingA, _, inAlliance, err := s.store.GetEmpireAlliance(ctx, scope, galaxyID, emp.ID); err != nil {
		return Alliance{}, AllianceMember{}, err
	} else if inAlliance && existingA.ID != a.ID {
		return Alliance{}, AllianceMember{}, fmt.Errorf("%w: empire already belongs to alliance %s", ErrConflict, existingA.Tag)
	}

	mem, err := s.store.UpsertAllianceMember(ctx, scope, galaxyID, AllianceMember{
		AllianceID: a.ID,
		EmpireID:   emp.ID,
		Rank:       rank,
	})
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	updated, _, _ := s.store.GetAlliance(ctx, scope, galaxyID, a.ID)
	s.publish(ctx, EventAllianceUpdated, galaxyID, updated.OrgID, actor.UserID, map[string]any{
		"action":     "member_joined",
		"allianceId": updated.ID,
		"member":     mem,
	})
	return updated, mem, nil
}

// UpdateAllianceMemberRank promotes, demotes, or transfers alliance leadership.
func (s *Service) UpdateAllianceMemberRank(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, actorEmpireID, targetEmpireID, desiredRank string) (Alliance, AllianceMember, error) {
	if !actor.IsAuthenticated() {
		return Alliance{}, AllianceMember{}, ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	a, ok, err := s.store.GetAlliance(ctx, scope, galaxyID, allianceID)
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	if !ok {
		return Alliance{}, AllianceMember{}, ErrNotFound
	}
	actorRank, err := s.resolveAllianceActorRank(ctx, actor, scope, a, actorEmpireID)
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	targetCurrentRank, found := findMemberRank(a, targetEmpireID)
	if !found {
		return Alliance{}, AllianceMember{}, ErrNotFound
	}
	if !actor.IsPlatformAdmin() {
		if err := ValidateRankChange(actorRank, targetCurrentRank, desiredRank, actorEmpireID == targetEmpireID); err != nil {
			return Alliance{}, AllianceMember{}, err
		}
	}
	normDesired, ok := NormalizeRank(desiredRank)
	if !ok {
		return Alliance{}, AllianceMember{}, fmt.Errorf("%w: invalid rank %q", ErrBadRequest, desiredRank)
	}

	if normDesired == RankLeader && targetEmpireID != a.LeaderEmpireID {
		prevLeaderID := a.LeaderEmpireID
		a.LeaderEmpireID = targetEmpireID
		if _, err := s.store.UpdateAlliance(ctx, scope, a); err != nil {
			return Alliance{}, AllianceMember{}, err
		}
		_, _ = s.store.UpsertAllianceMember(ctx, scope, galaxyID, AllianceMember{
			AllianceID: a.ID,
			EmpireID:   prevLeaderID,
			Rank:       RankOfficer,
		})
	}
	mem, err := s.store.UpsertAllianceMember(ctx, scope, galaxyID, AllianceMember{
		AllianceID: a.ID,
		EmpireID:   targetEmpireID,
		Rank:       normDesired,
	})
	if err != nil {
		return Alliance{}, AllianceMember{}, err
	}
	updated, _, _ := s.store.GetAlliance(ctx, scope, galaxyID, a.ID)
	s.publish(ctx, EventAllianceUpdated, galaxyID, updated.OrgID, actor.UserID, map[string]any{
		"action":     "rank_updated",
		"allianceId": updated.ID,
		"member":     mem,
	})
	return updated, mem, nil
}

// RemoveAllianceMember removes a member (self-leave or kick by higher rank).
func (s *Service) RemoveAllianceMember(ctx context.Context, actor contracts.Principal, galaxyID, allianceID, actorEmpireID, targetEmpireID string) error {
	if !actor.IsAuthenticated() {
		return ErrUnauthorized
	}
	scope := scopeFromPrincipal(actor, galaxyID)
	a, ok, err := s.store.GetAlliance(ctx, scope, galaxyID, allianceID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	targetRank, found := findMemberRank(a, targetEmpireID)
	if !found {
		return ErrNotFound
	}
	if !actor.IsPlatformAdmin() {
		actorRank, err := s.resolveAllianceActorRank(ctx, actor, scope, a, actorEmpireID)
		if err != nil {
			return err
		}
		if err := CanKickMember(actorRank, targetRank, actorEmpireID == targetEmpireID); err != nil {
			return err
		}
	}
	if err := s.store.DeleteAllianceMember(ctx, scope, galaxyID, a.ID, targetEmpireID); err != nil {
		return err
	}
	s.publish(ctx, EventAllianceUpdated, galaxyID, a.OrgID, actor.UserID, map[string]any{
		"action":     "member_removed",
		"allianceId": a.ID,
		"empireId":   targetEmpireID,
	})
	return nil
}

func (s *Service) resolveAllianceActorRank(ctx context.Context, actor contracts.Principal, scope TenantScope, a Alliance, actorEmpireID string) (string, error) {
	if actor.IsPlatformAdmin() {
		return RankLeader, nil
	}
	if strings.TrimSpace(actorEmpireID) != "" {
		emp, ok, err := s.store.GetEmpire(ctx, scope, strings.TrimSpace(actorEmpireID))
		if err != nil {
			return "", err
		}
		if !ok || !canMutateEmpire(actor, emp) {
			return "", ErrForbidden
		}
		if rank, found := findMemberRank(a, emp.ID); found {
			return rank, nil
		}
		return "", ErrForbidden
	}
	bestRank := ""
	for _, mem := range a.Members {
		emp, ok, err := s.store.GetEmpire(ctx, scope, mem.EmpireID)
		if err == nil && ok && canMutateEmpire(actor, emp) {
			if RankWeight(mem.Rank) > RankWeight(bestRank) {
				bestRank = mem.Rank
			}
		}
	}
	if bestRank == "" {
		return "", ErrForbidden
	}
	return bestRank, nil
}

func findMemberRank(a Alliance, empireID string) (string, bool) {
	for _, mem := range a.Members {
		if mem.EmpireID == empireID {
			return mem.Rank, true
		}
	}
	return "", false
}

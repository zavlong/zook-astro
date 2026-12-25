package orgs

import (
	"context"
	"crypto/rand"
	"fmt"
	"math/big"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	inviteCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	defaultMaxMembers  = 32
	defaultShareTTL    = 7 * 24 * time.Hour
)

var slugSanitizer = regexp.MustCompile(`[^a-z0-9_-]+`)

// ServiceConfig configures the orgs/lobbies/shares domain service.
type ServiceConfig struct {
	Store       Store
	ShareSecret string
	NowFn       func() time.Time
}

// Service implements workspaces, multiplayer lobbies, alliances, 3-scope RBAC, and guest shares.
type Service struct {
	store  Store
	secret []byte
	nowFn  func() time.Time
}

// NewService constructs an orgs Service.
func NewService(cfg ServiceConfig) *Service {
	nowFn := cfg.NowFn
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	return &Service{
		store:  cfg.Store,
		secret: []byte(cfg.ShareSecret),
		nowFn:  nowFn,
	}
}

func (s *Service) now() time.Time { return s.nowFn().UTC() }

// CreateOrg creates a workspace/lobby/alliance and enrolls the creator as owner.
func (s *Service) CreateOrg(ctx context.Context, ownerUserID, name, kind string, maxMembers int) (Org, error) {
	trimmedName := strings.TrimSpace(name)
	if len(trimmedName) < 2 || len(trimmedName) > 80 {
		return Org{}, fmt.Errorf("%w: org name must be 2-80 characters", ErrInvalidInput)
	}
	if kind == "" {
		kind = KindWorkspace
	}
	if !IsValidOrgKind(kind) {
		return Org{}, fmt.Errorf("%w: invalid org kind %q", ErrInvalidInput, kind)
	}
	if maxMembers <= 0 {
		maxMembers = defaultMaxMembers
	}

	inviteCode, err := generateInviteCode(8)
	if err != nil {
		return Org{}, err
	}
	orgID := uuid.NewString()
	slug := deriveSlug(trimmedName, orgID[:6])

	org := Org{
		ID:          orgID,
		Slug:        slug,
		Name:        trimmedName,
		Kind:        strings.ToLower(kind),
		OwnerUserID: ownerUserID,
		InviteCode:  inviteCode,
		MaxMembers:  maxMembers,
		Status:      StatusActive,
		Metadata:    map[string]any{},
	}
	owner := OrgMember{
		ID:     uuid.NewString(),
		OrgID:  orgID,
		UserID: ownerUserID,
		Role:   RoleOwner,
	}
	return s.store.CreateOrg(ctx, org, owner)
}

// ListOrgsForUser lists all orgs the user belongs to.
func (s *Service) ListOrgsForUser(ctx context.Context, userID string) ([]Org, error) {
	return s.store.ListOrgsForUser(ctx, userID)
}

// GetOrg returns an org if the caller is a member or platform admin.
func (s *Service) GetOrg(ctx context.Context, actorUserID, actorPlatformRole, orgID string) (Org, error) {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	o, ok, err := s.store.GetOrgByID(ctx, actorUserID, orgID, isAdmin)
	if err != nil {
		return Org{}, err
	}
	if !ok {
		return Org{}, ErrNotFound
	}
	return o, nil
}

// UpdateOrg updates mutable org fields (requires owner, officer, or platform admin).
func (s *Service) UpdateOrg(ctx context.Context, actorUserID, actorPlatformRole, orgID, name string, maxMembers int) (Org, error) {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	if !isAdmin {
		mem, ok, err := s.store.GetMember(ctx, orgID, actorUserID)
		if err != nil || !ok || !CanManageOrgMembers(mem.Role) {
			return Org{}, ErrForbidden
		}
	}
	org, ok, err := s.store.GetOrgByID(ctx, actorUserID, orgID, isAdmin)
	if err != nil || !ok {
		return Org{}, ErrNotFound
	}
	if trimmed := strings.TrimSpace(name); trimmed != "" {
		org.Name = trimmed
	}
	if maxMembers > 0 {
		org.MaxMembers = maxMembers
	}
	return s.store.UpdateOrg(ctx, actorUserID, org, isAdmin)
}

// DeleteOrg deletes an org (requires owner or super_admin).
func (s *Service) DeleteOrg(ctx context.Context, actorUserID, actorPlatformRole, orgID string) error {
	isSuper := HasPlatformRole(actorPlatformRole, PlatformRoleSuperAdmin)
	if !isSuper {
		mem, ok, err := s.store.GetMember(ctx, orgID, actorUserID)
		if err != nil || !ok || mem.Role != RoleOwner {
			return ErrForbidden
		}
	}
	return s.store.DeleteOrg(ctx, actorUserID, orgID, isSuper)
}

// RotateInviteCode generates a fresh invite code (owner/officer/admin).
func (s *Service) RotateInviteCode(ctx context.Context, actorUserID, actorPlatformRole, orgID string) (string, error) {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	if !isAdmin {
		mem, ok, err := s.store.GetMember(ctx, orgID, actorUserID)
		if err != nil || !ok || !CanManageOrgMembers(mem.Role) {
			return "", ErrForbidden
		}
	}
	org, ok, err := s.store.GetOrgByID(ctx, actorUserID, orgID, isAdmin)
	if err != nil || !ok {
		return "", ErrNotFound
	}
	code, err := generateInviteCode(8)
	if err != nil {
		return "", err
	}
	org.InviteCode = code
	updated, err := s.store.UpdateOrg(ctx, actorUserID, org, isAdmin)
	if err != nil {
		return "", err
	}
	return updated.InviteCode, nil
}

// JoinByInviteCode enrolls a user into an active org using its invite code.
// Allowed self-join roles are restricted to `player` (default) or `spectator`.
func (s *Service) JoinByInviteCode(ctx context.Context, userID, inviteCode, requestedRole string) (Org, OrgMember, error) {
	code := strings.ToUpper(strings.TrimSpace(inviteCode))
	if code == "" {
		return Org{}, OrgMember{}, fmt.Errorf("%w: invite code required", ErrInvalidInput)
	}
	org, ok, err := s.store.GetOrgByInviteCode(ctx, code)
	if err != nil {
		return Org{}, OrgMember{}, err
	}
	if !ok {
		return Org{}, OrgMember{}, ErrNotFound
	}
	if org.Status != StatusActive {
		return Org{}, OrgMember{}, ErrOrgSuspended
	}
	if existing, exists, err := s.store.GetMember(ctx, org.ID, userID); err == nil && exists {
		return org, existing, nil
	}
	members, err := s.store.ListMembers(ctx, userID, org.ID, true)
	if err != nil {
		return Org{}, OrgMember{}, err
	}
	if org.MaxMembers > 0 && len(members) >= org.MaxMembers {
		return Org{}, OrgMember{}, ErrOrgFull
	}
	role := RolePlayer
	if strings.EqualFold(strings.TrimSpace(requestedRole), RoleSpectator) {
		role = RoleSpectator
	}
	mem, err := s.store.UpsertMember(ctx, userID, OrgMember{
		ID:     uuid.NewString(),
		OrgID:  org.ID,
		UserID: userID,
		Role:   role,
	}, false)
	return org, mem, err
}

// ListMembers returns all members of an org for members or platform admins.
func (s *Service) ListMembers(ctx context.Context, actorUserID, actorPlatformRole, orgID string) ([]OrgMember, error) {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	if !isAdmin {
		if _, ok, err := s.store.GetMember(ctx, orgID, actorUserID); err != nil || !ok {
			return nil, ErrForbidden
		}
	}
	return s.store.ListMembers(ctx, actorUserID, orgID, isAdmin)
}

// UpdateMemberRole updates a member's role enforcing hierarchy and last-owner protection.
func (s *Service) UpdateMemberRole(ctx context.Context, actorUserID, actorPlatformRole, orgID, targetUserID, newRole string) (OrgMember, error) {
	newRole = strings.ToLower(strings.TrimSpace(newRole))
	if !IsValidOrgRole(newRole) {
		return OrgMember{}, fmt.Errorf("%w: invalid org role %q", ErrInvalidInput, newRole)
	}
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	var actorRole string
	if !isAdmin {
		actorMem, ok, err := s.store.GetMember(ctx, orgID, actorUserID)
		if err != nil || !ok || !CanManageOrgMembers(actorMem.Role) {
			return OrgMember{}, ErrForbidden
		}
		actorRole = actorMem.Role
	}

	targetMem, ok, err := s.store.GetMember(ctx, orgID, targetUserID)
	if err != nil || !ok {
		return OrgMember{}, ErrNotFound
	}
	if !isAdmin {
		if (newRole == RoleOwner || targetMem.Role == RoleOwner) && actorRole != RoleOwner {
			return OrgMember{}, ErrForbidden
		}
		if actorRole == RoleOfficer && OrgRoleRank(targetMem.Role) >= OrgRoleRank(actorRole) {
			return OrgMember{}, ErrForbidden
		}
	}

	if targetMem.Role == RoleOwner && newRole != RoleOwner {
		members, err := s.store.ListMembers(ctx, actorUserID, orgID, true)
		if err != nil {
			return OrgMember{}, err
		}
		if countOwners(members) <= 1 {
			return OrgMember{}, ErrLastOwner
		}
	}

	targetMem.Role = newRole
	return s.store.UpsertMember(ctx, actorUserID, targetMem, isAdmin)
}

// RemoveMember removes a member (self-leave or owner/officer kick), protecting the last owner.
func (s *Service) RemoveMember(ctx context.Context, actorUserID, actorPlatformRole, orgID, targetUserID string) error {
	isAdmin := IsPlatformAdmin(actorPlatformRole)
	targetMem, ok, err := s.store.GetMember(ctx, orgID, targetUserID)
	if err != nil || !ok {
		return ErrNotFound
	}
	if !isAdmin && actorUserID != targetUserID {
		actorMem, ok, err := s.store.GetMember(ctx, orgID, actorUserID)
		if err != nil || !ok || !CanManageOrgMembers(actorMem.Role) {
			return ErrForbidden
		}
		if OrgRoleRank(targetMem.Role) >= OrgRoleRank(actorMem.Role) {
			return ErrForbidden
		}
	}
	if targetMem.Role == RoleOwner {
		members, err := s.store.ListMembers(ctx, actorUserID, orgID, true)
		if err != nil {
			return err
		}
		if countOwners(members) <= 1 {
			return ErrLastOwner
		}
	}
	return s.store.DeleteMember(ctx, actorUserID, orgID, targetUserID, isAdmin)
}

// ResolveMembership looks up a user's org and role (used by middleware.OrgResolver).
func (s *Service) ResolveMembership(ctx context.Context, userID, platformRole, orgID string) (Org, OrgMember, error) {
	isAdmin := IsPlatformAdmin(platformRole)
	org, ok, err := s.store.GetOrgByID(ctx, userID, orgID, isAdmin)
	if err != nil || !ok {
		return Org{}, OrgMember{}, ErrNotFound
	}
	if org.Status == StatusSuspended && !isAdmin {
		return Org{}, OrgMember{}, ErrOrgSuspended
	}
	mem, ok, err := s.store.GetMember(ctx, orgID, userID)
	if err == nil && ok {
		return org, mem, nil
	}
	if isAdmin {
		return org, OrgMember{OrgID: org.ID, UserID: userID, Role: RoleOwner}, nil
	}
	return Org{}, OrgMember{}, ErrForbidden
}

func generateInviteCode(length int) (string, error) {
	alphaLen := big.NewInt(int64(len(inviteCodeAlphabet)))
	buf := make([]byte, length)
	for i := 0; i < length; i++ {
		n, err := rand.Int(rand.Reader, alphaLen)
		if err != nil {
			return "", err
		}
		buf[i] = inviteCodeAlphabet[n.Int64()]
	}
	return string(buf), nil
}

func deriveSlug(name, suffix string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = slugSanitizer.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-_")
	if s == "" {
		s = "org"
	}
	if len(s) > 48 {
		s = s[:48]
	}
	return s + "-" + strings.ToLower(suffix)
}

func countOwners(members []OrgMember) int {
	n := 0
	for _, m := range members {
		if m.Role == RoleOwner {
			n++
		}
	}
	return n
}

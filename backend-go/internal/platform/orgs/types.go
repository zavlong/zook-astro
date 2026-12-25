package orgs

import (
	"errors"
	"strings"
	"time"
)

// Scope 1: Platform Admin RBAC roles.
const (
	PlatformRoleUser             = "user"
	PlatformRoleSuperAdmin       = "super_admin"
	PlatformRoleOpsSupport       = "ops_support"
	PlatformRoleFinanceAnalytics = "finance_analytics"
	PlatformRoleSupportReadonly  = "support_readonly"
)

// Scope 2: Org / Multiplayer Lobby / Alliance RBAC roles.
const (
	RoleOwner     = "owner"
	RoleOfficer   = "officer"
	RolePlayer    = "player"
	RoleSpectator = "spectator"
)

// Org kinds.
const (
	KindWorkspace = "workspace"
	KindLobby     = "lobby"
	KindAlliance  = "alliance"
)

// Org lifecycle statuses.
const (
	StatusActive    = "active"
	StatusSuspended = "suspended"
	StatusArchived  = "archived"
)

var (
	ErrNotFound         = errors.New("not found")
	ErrForbidden        = errors.New("forbidden")
	ErrConflict         = errors.New("conflict")
	ErrInvalidInput     = errors.New("invalid input")
	ErrOrgFull          = errors.New("organization has reached max member capacity")
	ErrLastOwner        = errors.New("cannot demote or remove the last owner")
	ErrInvalidShare     = errors.New("share link is invalid, expired, or revoked")
	ErrOrgSuspended     = errors.New("organization is suspended")
)

// Org represents a Zook Astro workspace, multiplayer galaxy lobby, or alliance.
type Org struct {
	ID          string         `json:"id"`
	Slug        string         `json:"slug"`
	Name        string         `json:"name"`
	Kind        string         `json:"kind"`
	OwnerUserID string         `json:"ownerUserId"`
	InviteCode  string         `json:"inviteCode"`
	MaxMembers  int            `json:"maxMembers"`
	Status      string         `json:"status"`
	Metadata    map[string]any `json:"metadata,omitempty"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// OrgMember links a user to an Org with an Org/Lobby RBAC role.
type OrgMember struct {
	ID        string    `json:"id"`
	OrgID     string    `json:"orgId"`
	UserID    string    `json:"userId"`
	Role      string    `json:"role"`
	JoinedAt  time.Time `json:"joinedAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// GuestShare is Scope 3: a signed read-only share token scoped to a single resource.
type GuestShare struct {
	ID              string     `json:"id"`
	OrgID           string     `json:"orgId"`
	CreatedByUserID string     `json:"createdByUserId"`
	TokenHash       string     `json:"-"`
	ResourceType    string     `json:"resourceType"`
	ResourceID      string     `json:"resourceId"`
	Label           string     `json:"label,omitempty"`
	ExpiresAt       time.Time  `json:"expiresAt"`
	RevokedAt       *time.Time `json:"revokedAt,omitempty"`
	CreatedAt       time.Time  `json:"createdAt"`
}

// ShareClaims is the HMAC-SHA256 signed payload inside a guest share token.
type ShareClaims struct {
	ShareID      string    `json:"sid"`
	OrgID        string    `json:"org_id"`
	ResourceType string    `json:"resource_type"`
	ResourceID   string    `json:"resource_id"`
	ExpiresAt    time.Time `json:"exp"`
}

// CreatedGuestShare pairs the persisted record with the raw signed token returned once at creation.
type CreatedGuestShare struct {
	Share GuestShare `json:"share"`
	Token string     `json:"token"`
}

// --- 3-Scope RBAC Helpers ---

// IsPlatformAdmin returns true for any of the 4 platform admin roles.
func IsPlatformAdmin(role string) bool {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case PlatformRoleSuperAdmin, PlatformRoleOpsSupport, PlatformRoleFinanceAnalytics, PlatformRoleSupportReadonly:
		return true
	default:
		return false
	}
}

// HasPlatformRole checks if role matches any of allowedRoles.
func HasPlatformRole(role string, allowedRoles ...string) bool {
	r := strings.ToLower(strings.TrimSpace(role))
	if r == "" {
		return false
	}
	for _, a := range allowedRoles {
		if r == strings.ToLower(strings.TrimSpace(a)) {
			return true
		}
	}
	return false
}

// IsValidOrgRole validates Scope 2 Org/Lobby roles.
func IsValidOrgRole(role string) bool {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case RoleOwner, RoleOfficer, RolePlayer, RoleSpectator:
		return true
	default:
		return false
	}
}

// OrgRoleRank returns an integer privilege rank (higher = more privileged).
func OrgRoleRank(role string) int {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case RoleOwner:
		return 40
	case RoleOfficer:
		return 30
	case RolePlayer:
		return 20
	case RoleSpectator:
		return 10
	default:
		return 0
	}
}

// HasOrgRole checks whether role is in allowedRoles.
func HasOrgRole(role string, allowedRoles ...string) bool {
	r := strings.ToLower(strings.TrimSpace(role))
	if !IsValidOrgRole(r) {
		return false
	}
	for _, a := range allowedRoles {
		if r == strings.ToLower(strings.TrimSpace(a)) {
			return true
		}
	}
	return false
}

// CanManageOrgMembers returns true for owner and officer roles.
func CanManageOrgMembers(role string) bool {
	return HasOrgRole(role, RoleOwner, RoleOfficer)
}

// IsValidOrgKind checks whether kind is workspace, lobby, or alliance.
func IsValidOrgKind(kind string) bool {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case KindWorkspace, KindLobby, KindAlliance:
		return true
	default:
		return false
	}
}

func cloneOrg(o Org) Org {
	cp := o
	if o.Metadata != nil {
		cp.Metadata = make(map[string]any, len(o.Metadata))
		for k, v := range o.Metadata {
			cp.Metadata[k] = v
		}
	}
	return cp
}

func cloneShare(s GuestShare) GuestShare {
	cp := s
	if s.RevokedAt != nil {
		t := *s.RevokedAt
		cp.RevokedAt = &t
	}
	return cp
}

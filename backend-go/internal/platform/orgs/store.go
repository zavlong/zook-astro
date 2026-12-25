package orgs

import (
	"context"
	"time"
)

// Store defines the persistence contract implemented by MemoryStore and PGStore.
type Store interface {
	CreateOrg(ctx context.Context, org Org, ownerMember OrgMember) (Org, error)
	GetOrgByID(ctx context.Context, userID, orgID string, isAdmin bool) (Org, bool, error)
	GetOrgByInviteCode(ctx context.Context, inviteCode string) (Org, bool, error)
	ListOrgsForUser(ctx context.Context, userID string) ([]Org, error)
	UpdateOrg(ctx context.Context, userID string, org Org, isAdmin bool) (Org, error)
	DeleteOrg(ctx context.Context, userID, orgID string, isAdmin bool) error

	GetMember(ctx context.Context, orgID, userID string) (OrgMember, bool, error)
	ListMembers(ctx context.Context, actorUserID, orgID string, isAdmin bool) ([]OrgMember, error)
	UpsertMember(ctx context.Context, actorUserID string, member OrgMember, isAdmin bool) (OrgMember, error)
	DeleteMember(ctx context.Context, actorUserID, orgID, targetUserID string, isAdmin bool) error

	CreateGuestShare(ctx context.Context, actorUserID string, share GuestShare, isAdmin bool) (GuestShare, error)
	GetGuestShareByTokenHash(ctx context.Context, tokenHash string) (GuestShare, bool, error)
	GetGuestShareByID(ctx context.Context, actorUserID, shareID string, isAdmin bool) (GuestShare, bool, error)
	ListGuestShares(ctx context.Context, actorUserID, orgID string, isAdmin bool) ([]GuestShare, error)
	RevokeGuestShare(ctx context.Context, actorUserID, shareID string, revokedAt time.Time, isAdmin bool) error
}

package orgs

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is an offline, thread-safe in-memory twin of PGStore.
type MemoryStore struct {
	mu           sync.RWMutex
	orgsByID     map[string]Org
	orgsBySlug   map[string]string
	orgsByInvite map[string]string
	members      map[string]map[string]OrgMember // orgID -> userID -> member
	sharesByID   map[string]GuestShare
	sharesByHash map[string]string
}

// NewMemoryStore constructs an empty in-memory orgs/RBAC/shares store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		orgsByID:     make(map[string]Org),
		orgsBySlug:   make(map[string]string),
		orgsByInvite: make(map[string]string),
		members:      make(map[string]map[string]OrgMember),
		sharesByID:   make(map[string]GuestShare),
		sharesByHash: make(map[string]string),
	}
}

func (m *MemoryStore) CreateOrg(_ context.Context, org Org, owner OrgMember) (Org, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, exists := m.orgsBySlug[org.Slug]; exists {
		return Org{}, ErrConflict
	}
	if _, exists := m.orgsByInvite[org.InviteCode]; exists {
		return Org{}, ErrConflict
	}
	now := time.Now().UTC()
	if org.ID == "" {
		org.ID = uuid.NewString()
	}
	if org.CreatedAt.IsZero() {
		org.CreatedAt = now
	}
	org.UpdatedAt = now
	if owner.ID == "" {
		owner.ID = uuid.NewString()
	}
	owner.OrgID = org.ID
	owner.Role = RoleOwner
	if owner.JoinedAt.IsZero() {
		owner.JoinedAt = now
	}
	owner.UpdatedAt = now

	m.orgsByID[org.ID] = cloneOrg(org)
	m.orgsBySlug[org.Slug] = org.ID
	m.orgsByInvite[org.InviteCode] = org.ID
	m.members[org.ID] = map[string]OrgMember{owner.UserID: owner}
	return cloneOrg(org), nil
}

func (m *MemoryStore) GetOrgByID(_ context.Context, userID, orgID string, isAdmin bool) (Org, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	o, ok := m.orgsByID[orgID]
	if !ok {
		return Org{}, false, nil
	}
	if !isAdmin {
		if _, isMember := m.members[orgID][userID]; !isMember && o.OwnerUserID != userID {
			return Org{}, false, nil
		}
	}
	return cloneOrg(o), true, nil
}

func (m *MemoryStore) GetOrgByInviteCode(_ context.Context, inviteCode string) (Org, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	id, ok := m.orgsByInvite[strings.TrimSpace(inviteCode)]
	if !ok {
		return Org{}, false, nil
	}
	o, ok := m.orgsByID[id]
	if !ok {
		return Org{}, false, nil
	}
	return cloneOrg(o), true, nil
}

func (m *MemoryStore) ListOrgsForUser(_ context.Context, userID string) ([]Org, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var out []Org
	for orgID, members := range m.members {
		if _, ok := members[userID]; ok {
			if o, exists := m.orgsByID[orgID]; exists {
				out = append(out, cloneOrg(o))
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (m *MemoryStore) UpdateOrg(_ context.Context, _ string, org Org, _ bool) (Org, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	old, ok := m.orgsByID[org.ID]
	if !ok {
		return Org{}, ErrNotFound
	}
	if old.InviteCode != org.InviteCode {
		if other, taken := m.orgsByInvite[org.InviteCode]; taken && other != org.ID {
			return Org{}, ErrConflict
		}
		delete(m.orgsByInvite, old.InviteCode)
		m.orgsByInvite[org.InviteCode] = org.ID
	}
	org.UpdatedAt = time.Now().UTC()
	m.orgsByID[org.ID] = cloneOrg(org)
	return cloneOrg(org), nil
}

func (m *MemoryStore) DeleteOrg(_ context.Context, _ string, orgID string, _ bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	o, ok := m.orgsByID[orgID]
	if !ok {
		return ErrNotFound
	}
	delete(m.orgsByID, orgID)
	delete(m.orgsBySlug, o.Slug)
	delete(m.orgsByInvite, o.InviteCode)
	delete(m.members, orgID)
	for sid, sh := range m.sharesByID {
		if sh.OrgID == orgID {
			delete(m.sharesByHash, sh.TokenHash)
			delete(m.sharesByID, sid)
		}
	}
	return nil
}

func (m *MemoryStore) GetMember(_ context.Context, orgID, userID string) (OrgMember, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	mem, ok := m.members[orgID][userID]
	return mem, ok, nil
}

func (m *MemoryStore) ListMembers(_ context.Context, _ string, orgID string, _ bool) ([]OrgMember, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	mm := m.members[orgID]
	out := make([]OrgMember, 0, len(mm))
	for _, mem := range mm {
		out = append(out, mem)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].JoinedAt.Before(out[j].JoinedAt) })
	return out, nil
}

func (m *MemoryStore) UpsertMember(_ context.Context, _ string, member OrgMember, _ bool) (OrgMember, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.orgsByID[member.OrgID]; !ok {
		return OrgMember{}, ErrNotFound
	}
	now := time.Now().UTC()
	if m.members[member.OrgID] == nil {
		m.members[member.OrgID] = make(map[string]OrgMember)
	}
	if existing, ok := m.members[member.OrgID][member.UserID]; ok {
		member.ID = existing.ID
		member.JoinedAt = existing.JoinedAt
	} else {
		if member.ID == "" {
			member.ID = uuid.NewString()
		}
		if member.JoinedAt.IsZero() {
			member.JoinedAt = now
		}
	}
	member.UpdatedAt = now
	m.members[member.OrgID][member.UserID] = member
	return member, nil
}

func (m *MemoryStore) DeleteMember(_ context.Context, _ string, orgID, targetUserID string, _ bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	mm, ok := m.members[orgID]
	if !ok {
		return ErrNotFound
	}
	if _, exists := mm[targetUserID]; !exists {
		return ErrNotFound
	}
	delete(mm, targetUserID)
	return nil
}

func (m *MemoryStore) CreateGuestShare(_ context.Context, _ string, share GuestShare, _ bool) (GuestShare, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if share.ID == "" {
		share.ID = uuid.NewString()
	}
	if share.CreatedAt.IsZero() {
		share.CreatedAt = time.Now().UTC()
	}
	m.sharesByID[share.ID] = cloneShare(share)
	m.sharesByHash[share.TokenHash] = share.ID
	return cloneShare(share), nil
}

func (m *MemoryStore) GetGuestShareByTokenHash(_ context.Context, tokenHash string) (GuestShare, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	sid, ok := m.sharesByHash[tokenHash]
	if !ok {
		return GuestShare{}, false, nil
	}
	sh, ok := m.sharesByID[sid]
	if !ok {
		return GuestShare{}, false, nil
	}
	return cloneShare(sh), true, nil
}

func (m *MemoryStore) GetGuestShareByID(_ context.Context, _ string, shareID string, _ bool) (GuestShare, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	sh, ok := m.sharesByID[shareID]
	if !ok {
		return GuestShare{}, false, nil
	}
	return cloneShare(sh), true, nil
}

func (m *MemoryStore) ListGuestShares(_ context.Context, _ string, orgID string, _ bool) ([]GuestShare, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	var out []GuestShare
	for _, sh := range m.sharesByID {
		if sh.OrgID == orgID {
			out = append(out, cloneShare(sh))
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

func (m *MemoryStore) RevokeGuestShare(_ context.Context, _ string, shareID string, revokedAt time.Time, _ bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	sh, ok := m.sharesByID[shareID]
	if !ok {
		return ErrNotFound
	}
	t := revokedAt.UTC()
	sh.RevokedAt = &t
	m.sharesByID[shareID] = sh
	return nil
}

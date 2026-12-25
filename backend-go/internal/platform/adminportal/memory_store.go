package adminportal

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore is an offline-testable in-memory implementation of adminportal.Store.
type MemoryStore struct {
	mu           sync.RWMutex
	users        map[string]AdminUser
	lobbies      map[string]LobbySummary
	promos       map[string]PromoCode
	capabilities map[string]contracts.CapabilityFlag
	theme        ThemeDefaults
	team         map[string]TeamAdmin
	auditLogs    []contracts.AuditEntry
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore initializes an in-memory Admin HQ store seeded with default
// capability flags and theme/accessibility settings.
func NewMemoryStore() *MemoryStore {
	now := time.Now().UTC()
	caps := make(map[string]contracts.CapabilityFlag)
	for _, c := range DefaultCapabilities(now) {
		caps[c.ID] = c
	}
	return &MemoryStore{
		users:        make(map[string]AdminUser),
		lobbies:      make(map[string]LobbySummary),
		promos:       make(map[string]PromoCode),
		capabilities: caps,
		theme:        DefaultThemeDefaults(now),
		team:         make(map[string]TeamAdmin),
	}
}

// SeedUser adds a user fixture for tests or local dev bootstrap.
func (m *MemoryStore) SeedUser(u AdminUser) {
	m.mu.Lock()
	if u.ID == "" {
		u.ID = "usr-" + uuid.NewString()
	}
	if u.AccountStatus == "" {
		u.AccountStatus = AccountActive
	}
	if u.PlanTier == "" {
		u.PlanTier = "free"
	}
	if u.CreatedAt.IsZero() {
		u.CreatedAt = time.Now().UTC()
	}
	u.UpdatedAt = u.CreatedAt
	m.users[u.ID] = u
	m.mu.Unlock()
}

// SeedLobby adds a workspace/multiplayer lobby fixture for tests or local dev.
func (m *MemoryStore) SeedLobby(l LobbySummary) {
	m.mu.Lock()
	if l.ID == "" {
		l.ID = "org-" + uuid.NewString()
	}
	if l.CreatedAt.IsZero() {
		l.CreatedAt = time.Now().UTC()
	}
	l.UpdatedAt = l.CreatedAt
	m.lobbies[l.ID] = l
	m.mu.Unlock()
}

// SeedTeamAdmin adds a team admin record (e.g. protected founder super_admin).
func (m *MemoryStore) SeedTeamAdmin(a TeamAdmin) {
	m.mu.Lock()
	if a.ID == "" {
		a.ID = "adm-" + uuid.NewString()
	}
	if a.Status == "" {
		a.Status = AccountActive
	}
	if a.CreatedAt.IsZero() {
		a.CreatedAt = time.Now().UTC()
	}
	a.UpdatedAt = a.CreatedAt
	m.team[a.ID] = a
	m.mu.Unlock()
}

// ComputeOverview calculates executive KPIs from stored entities.
func (m *MemoryStore) ComputeOverview(_ context.Context) (OverviewKPIs, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	kpi := OverviewKPIs{
		SubscriptionsByTier:  make(map[string]int),
		TicketsByStatus:      make(map[string]int),
		CapabilitiesByStatus: make(map[string]int),
		GeneratedAt:          time.Now().UTC(),
	}
	for _, u := range m.users {
		kpi.TotalUsers++
		if u.AccountStatus == AccountSuspended {
			kpi.SuspendedUsers++
		} else {
			kpi.ActiveUsers++
		}
		if u.IsComp {
			kpi.CompedUsers++
		}
		tier := u.PlanTier
		if u.PlanOverride != "" {
			tier = u.PlanOverride
		}
		if tier == "" {
			tier = "free"
		}
		kpi.SubscriptionsByTier[tier]++
	}
	for _, l := range m.lobbies {
		kpi.TotalLobbies++
		if l.IsMultiplayer {
			kpi.ActiveMultiplayerLobbies++
		}
	}
	for _, p := range m.promos {
		if p.Active {
			kpi.ActivePromos++
		}
		kpi.TotalPromoRedemptions += p.UsesCount
	}
	for _, c := range m.capabilities {
		kpi.CapabilitiesByStatus[c.Status]++
	}
	return kpi, nil
}

// ListUsers returns users matching optional search query.
func (m *MemoryStore) ListUsers(_ context.Context, query string) ([]AdminUser, error) {
	q := strings.ToLower(strings.TrimSpace(query))
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]AdminUser, 0, len(m.users))
	for _, u := range m.users {
		if q != "" && !strings.Contains(strings.ToLower(u.Email+" "+u.DisplayName+" "+u.ID), q) {
			continue
		}
		out = append(out, u)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

// GetUser fetches a user by ID.
func (m *MemoryStore) GetUser(_ context.Context, userID string) (AdminUser, bool, error) {
	m.mu.RLock()
	u, ok := m.users[strings.TrimSpace(userID)]
	m.mu.RUnlock()
	return u, ok, nil
}

// UpdateUser applies partial mutations to a user record.
func (m *MemoryStore) UpdateUser(_ context.Context, userID string, patch UserPatch) (AdminUser, error) {
	id := strings.TrimSpace(userID)
	m.mu.Lock()
	defer m.mu.Unlock()

	u, ok := m.users[id]
	if !ok {
		return AdminUser{}, ErrNotFound
	}
	if patch.AccountStatus != nil {
		u.AccountStatus = strings.ToLower(strings.TrimSpace(*patch.AccountStatus))
	}
	if patch.IsComp != nil {
		u.IsComp = *patch.IsComp
	}
	if patch.CompNote != nil {
		u.CompNote = strings.TrimSpace(*patch.CompNote)
	}
	if patch.PlanOverride != nil {
		u.PlanOverride = strings.ToLower(strings.TrimSpace(*patch.PlanOverride))
	}
	u.UpdatedAt = time.Now().UTC()
	m.users[id] = u
	return u, nil
}

// CreateCompUser inserts a comped user account.
func (m *MemoryStore) CreateCompUser(_ context.Context, in CompUserInput) (AdminUser, error) {
	email := strings.ToLower(strings.TrimSpace(in.Email))
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, existing := range m.users {
		if strings.EqualFold(existing.Email, email) {
			return AdminUser{}, ErrConflict
		}
	}
	now := time.Now().UTC()
	tier := strings.ToLower(strings.TrimSpace(in.PlanOverride))
	if tier == "" {
		tier = "pro"
	}
	u := AdminUser{
		ID:            "usr-" + uuid.NewString(),
		Email:         email,
		DisplayName:   strings.TrimSpace(in.DisplayName),
		PlatformRole:  contracts.RoleUser,
		AccountStatus: AccountActive,
		PlanTier:      tier,
		PlanOverride:  tier,
		IsComp:        true,
		CompNote:      strings.TrimSpace(in.CompNote),
		EmailVerified: true,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	m.users[u.ID] = u
	return u, nil
}

// DeleteUser removes a non-founder user account.
func (m *MemoryStore) DeleteUser(_ context.Context, userID string) error {
	id := strings.TrimSpace(userID)
	m.mu.Lock()
	defer m.mu.Unlock()

	u, ok := m.users[id]
	if !ok {
		return ErrNotFound
	}
	for _, adm := range m.team {
		if (adm.UserID == id || strings.EqualFold(adm.Email, u.Email)) && adm.IsFounder {
			return ErrProtectedFounder
		}
	}
	delete(m.users, id)
	return nil
}

// CleanupQAUsers deletes accounts flagged `IsQA` or matching `@qa.zook.local` / `+qa@` test patterns.
func (m *MemoryStore) CleanupQAUsers(_ context.Context) (QACleanupResult, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	deletedUsers := 0
	deletedUserIDs := make(map[string]bool)
	for id, u := range m.users {
		lower := strings.ToLower(u.Email)
		isQA := u.IsQA || strings.HasSuffix(lower, "@qa.zook.local") || strings.HasSuffix(lower, "@example.test") || strings.Contains(lower, "+qa@")
		if !isQA || u.PlatformRole == RoleSuperAdmin {
			continue
		}
		delete(m.users, id)
		deletedUserIDs[id] = true
		deletedUsers++
	}
	deletedLobbies := 0
	for id, l := range m.lobbies {
		if deletedUserIDs[l.OwnerID] {
			delete(m.lobbies, id)
			deletedLobbies++
		}
	}
	return QACleanupResult{
		OK:             true,
		DeletedUsers:   deletedUsers,
		DeletedLobbies: deletedLobbies,
		Message:        "QA and ephemeral test records cleaned.",
		CleanedAt:      time.Now().UTC(),
	}, nil
}

// ListLobbies lists workspaces and multiplayer lobbies.
func (m *MemoryStore) ListLobbies(_ context.Context, query string) ([]LobbySummary, error) {
	q := strings.ToLower(strings.TrimSpace(query))
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]LobbySummary, 0, len(m.lobbies))
	for _, l := range m.lobbies {
		if q != "" && !strings.Contains(strings.ToLower(l.Name+" "+l.Slug+" "+l.OwnerEmail), q) {
			continue
		}
		out = append(out, l)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

// BoostLobbyBudget increases a lobby's unit and USD budget limits.
func (m *MemoryStore) BoostLobbyBudget(_ context.Context, lobbyID string, addUnits int, addBudgetUSD float64) (LobbySummary, error) {
	id := strings.TrimSpace(lobbyID)
	m.mu.Lock()
	defer m.mu.Unlock()

	l, ok := m.lobbies[id]
	if !ok {
		return LobbySummary{}, ErrNotFound
	}
	l.QuotaUnits += addUnits
	l.BudgetCapUSD += addBudgetUSD
	l.UpdatedAt = time.Now().UTC()
	m.lobbies[id] = l
	return l, nil
}

// ListPromos returns all promotional codes sorted newest first.
func (m *MemoryStore) ListPromos(_ context.Context) ([]PromoCode, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]PromoCode, 0, len(m.promos))
	for _, p := range m.promos {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

// CreatePromo stores a new promo code, rejecting duplicates.
func (m *MemoryStore) CreatePromo(_ context.Context, p PromoCode) (PromoCode, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, exists := m.promos[p.Code]; exists {
		return PromoCode{}, ErrConflict
	}
	m.promos[p.Code] = p
	return p, nil
}

// UpdatePromo mutates an existing promo code.
func (m *MemoryStore) UpdatePromo(_ context.Context, code string, patch PromoPatch) (PromoCode, error) {
	norm := strings.ToUpper(strings.TrimSpace(code))
	m.mu.Lock()
	defer m.mu.Unlock()

	p, ok := m.promos[norm]
	if !ok {
		return PromoCode{}, ErrNotFound
	}
	if patch.Label != nil {
		p.Label = strings.TrimSpace(*patch.Label)
	}
	if patch.PlanTier != nil {
		p.PlanTier = strings.ToLower(strings.TrimSpace(*patch.PlanTier))
	}
	if patch.DiscountPercent != nil {
		p.DiscountPercent = *patch.DiscountPercent
	}
	if patch.BonusCredits != nil {
		p.BonusCredits = *patch.BonusCredits
	}
	if patch.MaxUses != nil {
		p.MaxUses = *patch.MaxUses
	}
	if patch.Active != nil {
		p.Active = *patch.Active
	}
	if patch.ExpiresAt != nil {
		p.ExpiresAt = patch.ExpiresAt
	}
	p.UpdatedAt = time.Now().UTC()
	m.promos[norm] = p
	return p, nil
}

// DeletePromo removes a promo code by code.
func (m *MemoryStore) DeletePromo(_ context.Context, code string) error {
	norm := strings.ToUpper(strings.TrimSpace(code))
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.promos[norm]; !ok {
		return ErrNotFound
	}
	delete(m.promos, norm)
	return nil
}

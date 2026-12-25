package adminportal

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// ListCapabilities returns all capability flags ordered by SortOrder, ID.
func (m *MemoryStore) ListCapabilities(_ context.Context) ([]contracts.CapabilityFlag, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]contracts.CapabilityFlag, 0, len(m.capabilities))
	for _, c := range m.capabilities {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].SortOrder != out[j].SortOrder {
			return out[i].SortOrder < out[j].SortOrder
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

// GetCapability looks up a single capability flag.
func (m *MemoryStore) GetCapability(_ context.Context, id string) (contracts.CapabilityFlag, bool, error) {
	m.mu.RLock()
	c, ok := m.capabilities[strings.ToLower(strings.TrimSpace(id))]
	m.mu.RUnlock()
	return c, ok, nil
}

// SetCapabilityStatus updates a capability kill-switch (`GA` / `BETA` / `DISABLED`).
func (m *MemoryStore) SetCapabilityStatus(_ context.Context, id, status, actor string) (contracts.CapabilityFlag, error) {
	normID := strings.ToLower(strings.TrimSpace(id))
	m.mu.Lock()
	defer m.mu.Unlock()

	c, ok := m.capabilities[normID]
	if !ok {
		return contracts.CapabilityFlag{}, ErrNotFound
	}
	c.Status = status
	c.UpdatedBy = strings.TrimSpace(actor)
	c.UpdatedAt = time.Now().UTC()
	m.capabilities[normID] = c
	return c, nil
}

// GetThemeDefaults returns current platform theme & accessibility defaults.
func (m *MemoryStore) GetThemeDefaults(_ context.Context) (ThemeDefaults, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.theme, nil
}

// SaveThemeDefaults updates platform theme & accessibility defaults.
func (m *MemoryStore) SaveThemeDefaults(_ context.Context, td ThemeDefaults) (ThemeDefaults, error) {
	m.mu.Lock()
	m.theme = td
	m.mu.Unlock()
	return td, nil
}

// ListTeamAdmins returns all registered Admin HQ team members.
func (m *MemoryStore) ListTeamAdmins(_ context.Context) ([]TeamAdmin, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]TeamAdmin, 0, len(m.team))
	for _, a := range m.team {
		out = append(out, a)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

// GetTeamAdminByUserOrEmail looks up a team member by UserID or Email.
func (m *MemoryStore) GetTeamAdminByUserOrEmail(_ context.Context, userID, email string) (TeamAdmin, bool, error) {
	uid := strings.TrimSpace(userID)
	em := strings.ToLower(strings.TrimSpace(email))
	m.mu.RLock()
	defer m.mu.RUnlock()

	for _, a := range m.team {
		if (uid != "" && a.UserID == uid) || (em != "" && strings.EqualFold(a.Email, em)) {
			return a, true, nil
		}
	}
	return TeamAdmin{}, false, nil
}

// CreateTeamAdmin adds an Admin HQ team member.
func (m *MemoryStore) CreateTeamAdmin(_ context.Context, admin TeamAdmin) (TeamAdmin, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, existing := range m.team {
		if strings.EqualFold(existing.Email, admin.Email) {
			return TeamAdmin{}, ErrConflict
		}
	}
	m.team[admin.ID] = admin
	return admin, nil
}

// UpdateTeamAdmin mutates a team member, protecting founder super_admins.
func (m *MemoryStore) UpdateTeamAdmin(_ context.Context, id string, patch TeamAdminPatch) (TeamAdmin, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	a, ok := m.team[strings.TrimSpace(id)]
	if !ok {
		return TeamAdmin{}, ErrNotFound
	}
	if a.IsFounder {
		if (patch.Role != nil && *patch.Role != RoleSuperAdmin) ||
			(patch.Status != nil && *patch.Status != AccountActive) {
			return TeamAdmin{}, ErrProtectedFounder
		}
	}
	if patch.DisplayName != nil {
		a.DisplayName = strings.TrimSpace(*patch.DisplayName)
	}
	if patch.Role != nil {
		a.Role = strings.ToLower(strings.TrimSpace(*patch.Role))
	}
	if patch.Status != nil {
		a.Status = strings.ToLower(strings.TrimSpace(*patch.Status))
	}
	if patch.Notes != nil {
		a.Notes = strings.TrimSpace(*patch.Notes)
	}
	a.UpdatedAt = time.Now().UTC()
	m.team[a.ID] = a
	return a, nil
}

// DeleteTeamAdmin removes a non-founder team member.
func (m *MemoryStore) DeleteTeamAdmin(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	a, ok := m.team[strings.TrimSpace(id)]
	if !ok {
		return ErrNotFound
	}
	if a.IsFounder {
		return ErrProtectedFounder
	}
	delete(m.team, a.ID)
	return nil
}

// AppendAuditLog appends an immutable record to `admin_audit_logs`.
func (m *MemoryStore) AppendAuditLog(_ context.Context, entry contracts.AuditEntry) error {
	if entry.ID == "" {
		entry.ID = "aud-" + uuid.NewString()
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now().UTC()
	}
	m.mu.Lock()
	m.auditLogs = append(m.auditLogs, entry)
	m.mu.Unlock()
	return nil
}

// ListAuditLogs returns immutable audit log records newest first.
func (m *MemoryStore) ListAuditLogs(_ context.Context, filter AuditFilter) ([]contracts.AuditEntry, error) {
	act := strings.ToLower(strings.TrimSpace(filter.Action))
	limit := filter.Limit
	if limit <= 0 {
		limit = 100
	}
	m.mu.RLock()
	defer m.mu.RUnlock()

	var out []contracts.AuditEntry
	for i := len(m.auditLogs) - 1; i >= 0; i-- {
		e := m.auditLogs[i]
		if act != "" && !strings.EqualFold(e.Action, act) {
			continue
		}
		out = append(out, e)
		if len(out) >= limit {
			break
		}
	}
	return out, nil
}

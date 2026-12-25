package architect

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"sync"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore provides a thread-safe in-memory Store enforcing the same tenant
// isolation semantics as PostgreSQL FORCE RLS on `architect_projects`.
type MemoryStore struct {
	mu       sync.RWMutex
	projects map[string]Project
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore creates an empty in-memory Architect project store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		projects: make(map[string]Project),
	}
}

func canReadProject(p contracts.Principal, proj Project) bool {
	if p.IsPlatformAdmin() {
		return true
	}
	if proj.IsPublic {
		return true
	}
	if p.UserID != "" && proj.OwnerUserID == p.UserID {
		return true
	}
	if p.OrgID != "" && proj.OrgID != "" && proj.OrgID == p.OrgID {
		return true
	}
	return false
}

func canWriteProject(p contracts.Principal, proj Project) bool {
	if p.IsPlatformAdmin() {
		return true
	}
	if p.UserID != "" && proj.OwnerUserID == p.UserID {
		return true
	}
	if p.OrgID != "" && proj.OrgID != "" && proj.OrgID == p.OrgID {
		return true
	}
	return false
}

func canDeleteProject(p contracts.Principal, proj Project) bool {
	if p.IsPlatformAdmin() {
		return true
	}
	return p.UserID != "" && proj.OwnerUserID == p.UserID
}

func cloneProject(in Project) Project {
	raw, err := json.Marshal(in)
	if err != nil {
		return in
	}
	var out Project
	if err := json.Unmarshal(raw, &out); err != nil {
		return in
	}
	if out.GalaxyNodes == nil {
		out.GalaxyNodes = []GalaxySystemNode{}
	}
	if out.Hyperlanes == nil {
		out.Hyperlanes = []Hyperlane{}
	}
	if out.Systems == nil {
		out.Systems = map[string]ArchitectSystem{}
	}
	return out
}

func (m *MemoryStore) ListProjects(_ context.Context, principal contracts.Principal, includePublic bool) ([]Project, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Project, 0, len(m.projects))
	for _, proj := range m.projects {
		isTenantOwned := principal.IsPlatformAdmin() ||
			(principal.UserID != "" && proj.OwnerUserID == principal.UserID) ||
			(principal.OrgID != "" && proj.OrgID != "" && proj.OrgID == principal.OrgID)
		if isTenantOwned || (includePublic && proj.IsPublic) {
			out = append(out, cloneProject(proj))
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].UpdatedAt.After(out[j].UpdatedAt)
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func (m *MemoryStore) GetProject(_ context.Context, principal contracts.Principal, id string) (Project, error) {
	key := strings.TrimSpace(id)
	m.mu.RLock()
	proj, ok := m.projects[key]
	m.mu.RUnlock()
	if !ok {
		return Project{}, ErrNotFound
	}
	if !canReadProject(principal, proj) {
		return Project{}, ErrNotFound
	}
	return cloneProject(proj), nil
}

func (m *MemoryStore) CreateProject(_ context.Context, _ contracts.Principal, proj Project) (Project, error) {
	cp := cloneProject(proj)
	m.mu.Lock()
	m.projects[cp.ID] = cp
	m.mu.Unlock()
	return cloneProject(cp), nil
}

func (m *MemoryStore) UpdateProject(_ context.Context, principal contracts.Principal, proj Project) (Project, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	existing, ok := m.projects[proj.ID]
	if !ok {
		return Project{}, ErrNotFound
	}
	if !canWriteProject(principal, existing) {
		return Project{}, ErrForbidden
	}
	cp := cloneProject(proj)
	m.projects[cp.ID] = cp
	return cloneProject(cp), nil
}

func (m *MemoryStore) DeleteProject(_ context.Context, principal contracts.Principal, id string) error {
	key := strings.TrimSpace(id)
	m.mu.Lock()
	defer m.mu.Unlock()

	existing, ok := m.projects[key]
	if !ok {
		return ErrNotFound
	}
	if !canDeleteProject(principal, existing) {
		return ErrForbidden
	}
	delete(m.projects, key)
	return nil
}

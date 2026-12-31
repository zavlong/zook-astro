package celldesigner

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore is a thread-safe in-memory Store enforcing owner/org/public/admin visibility.
type MemoryStore struct {
	mu             sync.RWMutex
	molecules      map[string]MoleculeRecord
	loadouts       map[string]LoadoutRecord
	cellStageSaves map[string]CellStageSaveRecord
	displays       map[string]string // userID -> non-PII displayName
}

// NewMemoryStore constructs an empty MemoryStore.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		molecules:      make(map[string]MoleculeRecord),
		loadouts:       make(map[string]LoadoutRecord),
		cellStageSaves: make(map[string]CellStageSaveRecord),
		displays:       make(map[string]string),
	}
}

func canReadRecord(scope TenantScope, ownerUserID, orgID string, isPublic bool) bool {
	if scope.IsAdmin {
		return true
	}
	if ownerUserID != "" && ownerUserID == scope.UserID {
		return true
	}
	if orgID != "" && scope.OrgID != "" && orgID == scope.OrgID {
		return true
	}
	return isPublic
}

func cloneMolecule(m MoleculeRecord) MoleculeRecord {
	cp := m
	cp.Atoms = append([]Atom(nil), m.Atoms...)
	cp.Bonds = append([]Bond(nil), m.Bonds...)
	if m.Metadata != nil {
		cp.Metadata = make(map[string]any, len(m.Metadata))
		for k, v := range m.Metadata {
			cp.Metadata[k] = v
		}
	}
	return cp
}

func cloneLoadout(l LoadoutRecord) LoadoutRecord {
	cp := l
	if l.Config != nil {
		cp.Config = make(map[string]any, len(l.Config))
		for k, v := range l.Config {
			cp.Config[k] = v
		}
	} else {
		cp.Config = map[string]any{}
	}
	cp.Organelles = make([]map[string]any, len(l.Organelles))
	for i, org := range l.Organelles {
		item := make(map[string]any, len(org))
		for k, v := range org {
			item[k] = v
		}
		cp.Organelles[i] = item
	}
	return cp
}

func (m *MemoryStore) CreateMolecule(_ context.Context, _ TenantScope, mol MoleculeRecord) (MoleculeRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now().UTC()
	if mol.ID == "" {
		mol.ID = uuid.NewString()
	}
	if mol.CreatedAt.IsZero() {
		mol.CreatedAt = now
	}
	mol.UpdatedAt = now
	m.molecules[mol.ID] = cloneMolecule(mol)
	return cloneMolecule(mol), nil
}

func (m *MemoryStore) GetMolecule(_ context.Context, scope TenantScope, id string) (MoleculeRecord, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	mol, ok := m.molecules[id]
	if !ok || !canReadRecord(scope, mol.OwnerUserID, mol.OrgID, mol.IsPublic) {
		return MoleculeRecord{}, false, nil
	}
	return cloneMolecule(mol), true, nil
}

func (m *MemoryStore) ListMolecules(_ context.Context, scope TenantScope, filter ListFilter) ([]MoleculeRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	roleFilter := strings.ToLower(strings.TrimSpace(filter.Role))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	out := make([]MoleculeRecord, 0)
	for _, mol := range m.molecules {
		if !canReadRecord(scope, mol.OwnerUserID, mol.OrgID, mol.IsPublic) {
			continue
		}
		switch listScope {
		case "mine":
			if mol.OwnerUserID != scope.UserID {
				continue
			}
		case "public":
			if !mol.IsPublic {
				continue
			}
		}
		if roleFilter != "" && strings.ToLower(mol.Role) != roleFilter {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(mol.Name), q) && !strings.Contains(strings.ToLower(mol.Formula), q) {
			continue
		}
		out = append(out, cloneMolecule(mol))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

func (m *MemoryStore) UpdateMolecule(_ context.Context, _ TenantScope, mol MoleculeRecord) (MoleculeRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.molecules[mol.ID]
	if !ok {
		return MoleculeRecord{}, ErrNotFound
	}
	mol.CreatedAt = cur.CreatedAt
	mol.UpdatedAt = time.Now().UTC()
	m.molecules[mol.ID] = cloneMolecule(mol)
	return cloneMolecule(mol), nil
}

func (m *MemoryStore) DeleteMolecule(_ context.Context, _ TenantScope, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.molecules[id]; !ok {
		return ErrNotFound
	}
	delete(m.molecules, id)
	return nil
}

func (m *MemoryStore) CreateLoadout(_ context.Context, _ TenantScope, loadout LoadoutRecord) (LoadoutRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now().UTC()
	if loadout.ID == "" {
		loadout.ID = uuid.NewString()
	}
	if loadout.CreatedAt.IsZero() {
		loadout.CreatedAt = now
	}
	loadout.UpdatedAt = now
	m.loadouts[loadout.ID] = cloneLoadout(loadout)
	return cloneLoadout(loadout), nil
}

func (m *MemoryStore) GetLoadout(_ context.Context, scope TenantScope, id string) (LoadoutRecord, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	l, ok := m.loadouts[id]
	if !ok || !canReadRecord(scope, l.OwnerUserID, l.OrgID, l.IsPublic) {
		return LoadoutRecord{}, false, nil
	}
	return cloneLoadout(l), true, nil
}

func (m *MemoryStore) ListLoadouts(_ context.Context, scope TenantScope, filter ListFilter) ([]LoadoutRecord, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	listScope := strings.ToLower(strings.TrimSpace(filter.Scope))
	solventFilter := strings.ToLower(strings.TrimSpace(filter.Solvent))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	out := make([]LoadoutRecord, 0)
	for _, l := range m.loadouts {
		if !canReadRecord(scope, l.OwnerUserID, l.OrgID, l.IsPublic) {
			continue
		}
		switch listScope {
		case "mine":
			if l.OwnerUserID != scope.UserID {
				continue
			}
		case "public":
			if !l.IsPublic {
				continue
			}
		}
		if solventFilter != "" && strings.ToLower(l.Solvent) != solventFilter {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(l.Name), q) {
			continue
		}
		out = append(out, cloneLoadout(l))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

func (m *MemoryStore) UpdateLoadout(_ context.Context, _ TenantScope, loadout LoadoutRecord) (LoadoutRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	cur, ok := m.loadouts[loadout.ID]
	if !ok {
		return LoadoutRecord{}, ErrNotFound
	}
	loadout.CreatedAt = cur.CreatedAt
	loadout.RemixCount = cur.RemixCount
	loadout.UpdatedAt = time.Now().UTC()
	m.loadouts[loadout.ID] = cloneLoadout(loadout)
	return cloneLoadout(loadout), nil
}

func (m *MemoryStore) DeleteLoadout(_ context.Context, _ TenantScope, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, ok := m.loadouts[id]; !ok {
		return ErrNotFound
	}
	delete(m.loadouts, id)
	return nil
}

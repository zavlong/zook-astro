package celldesigner

import "context"

// TenantScope passes authenticated RLS identity into store queries.
type TenantScope struct {
	UserID  string
	OrgID   string
	IsAdmin bool
}

// Store defines the persistence contract shared by MemoryStore and PGStore.
type Store interface {
	CreateMolecule(ctx context.Context, scope TenantScope, mol MoleculeRecord) (MoleculeRecord, error)
	GetMolecule(ctx context.Context, scope TenantScope, id string) (MoleculeRecord, bool, error)
	ListMolecules(ctx context.Context, scope TenantScope, filter ListFilter) ([]MoleculeRecord, error)
	UpdateMolecule(ctx context.Context, scope TenantScope, mol MoleculeRecord) (MoleculeRecord, error)
	DeleteMolecule(ctx context.Context, scope TenantScope, id string) error

	CreateLoadout(ctx context.Context, scope TenantScope, loadout LoadoutRecord) (LoadoutRecord, error)
	GetLoadout(ctx context.Context, scope TenantScope, id string) (LoadoutRecord, bool, error)
	ListLoadouts(ctx context.Context, scope TenantScope, filter ListFilter) ([]LoadoutRecord, error)
	UpdateLoadout(ctx context.Context, scope TenantScope, loadout LoadoutRecord) (LoadoutRecord, error)
	DeleteLoadout(ctx context.Context, scope TenantScope, id string) error
	IncrementLoadoutRemixCount(ctx context.Context, scope TenantScope, id string) (int, error)

	CreateCellStageSave(ctx context.Context, scope TenantScope, save CellStageSaveRecord) (CellStageSaveRecord, error)
	GetCellStageSave(ctx context.Context, scope TenantScope, id string) (CellStageSaveRecord, bool, error)
	ListCellStageSaves(ctx context.Context, scope TenantScope, filter CellStageListFilter) ([]CellStageSaveRecord, error)
	UpdateCellStageSave(ctx context.Context, scope TenantScope, save CellStageSaveRecord) (CellStageSaveRecord, error)
	DeleteCellStageSave(ctx context.Context, scope TenantScope, id string) error

	RememberUserDisplay(userID, displayName string)
	GetUserDisplayName(ctx context.Context, scope TenantScope, userID string) (string, error)
}

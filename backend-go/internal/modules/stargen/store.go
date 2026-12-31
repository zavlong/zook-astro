package stargen

import (
	"context"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Store defines the persistence contract implemented identically by MemoryStore
// (offline/tests) and PGStore (PostgreSQL 16 + FORCE RLS).
type Store interface {
	List(ctx context.Context, actor contracts.Principal, galaxyID string, includePublic bool) ([]SystemOverride, error)
	GetByKey(ctx context.Context, actor contracts.Principal, systemKey, galaxyID string) (SystemOverride, bool, error)
	Create(ctx context.Context, actor contracts.Principal, rec SystemOverride) (SystemOverride, error)
	Update(ctx context.Context, actor contracts.Principal, systemKey, scopeGalaxyID string, expectedVersion int, patch SystemOverride, updateGalaxy, updateSeed, updateParams, updateOverride, updatePublic bool) (SystemOverride, error)
	Delete(ctx context.Context, actor contracts.Principal, systemKey, galaxyID string, expectedVersion *int) (SystemOverride, error)
}

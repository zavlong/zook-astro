package sectors

import (
	"context"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Store abstracts persistence for canonical sector configs, sparse deltas,
// and 3D sector presets across MemoryStore and PostgreSQL FORCE RLS PGStore.
type Store interface {
	CreateSector(ctx context.Context, actor contracts.Principal, s SectorConfig) (SectorConfig, error)
	GetSectorByID(ctx context.Context, actor contracts.Principal, sectorID string) (SectorConfig, bool, error)
	GetSectorByGalaxyCoord(ctx context.Context, actor contracts.Principal, galaxyID, coord string) (SectorConfig, bool, error)
	ListSectors(ctx context.Context, actor contracts.Principal, galaxyID string) ([]SectorConfig, error)
	UpdateSector(ctx context.Context, actor contracts.Principal, s SectorConfig) (SectorConfig, error)
	RenameSector(ctx context.Context, actor contracts.Principal, sectorID, customName string) (SectorConfig, error)
	DeleteSector(ctx context.Context, actor contracts.Principal, sectorID string) error

	ListDeltas(ctx context.Context, actor contracts.Principal, sectorID string) ([]SectorDelta, error)
	ApplyDelta(ctx context.Context, actor contracts.Principal, delta SectorDelta, expectedVersion int) (SectorDelta, error)
	DeleteDelta(ctx context.Context, actor contracts.Principal, sectorID, deltaID string, expectedVersion *int) (SectorDelta, error)

	List3DPresets(ctx context.Context, actor contracts.Principal) ([]Sector3DPreset, error)
	Create3DPreset(ctx context.Context, actor contracts.Principal, preset Sector3DPreset) (Sector3DPreset, error)
	Delete3DPreset(ctx context.Context, actor contracts.Principal, presetID string) error
}

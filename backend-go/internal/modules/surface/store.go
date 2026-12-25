package surface

import "context"

// Store defines tenant-scoped persistence for surface bookmarks, colony cityscapes,
// and xenobiology discoveries.
type Store interface {
	CreateBookmark(ctx context.Context, scope TenantScope, rec BookmarkRecord) (BookmarkRecord, error)
	GetBookmark(ctx context.Context, scope TenantScope, id string) (BookmarkRecord, bool, error)
	ListBookmarks(ctx context.Context, scope TenantScope, filter ListFilter) ([]BookmarkRecord, error)
	DeleteBookmark(ctx context.Context, scope TenantScope, id string) error

	CreateColony(ctx context.Context, scope TenantScope, rec ColonyRecord) (ColonyRecord, error)
	GetColony(ctx context.Context, scope TenantScope, id string) (ColonyRecord, bool, error)
	ListColonies(ctx context.Context, scope TenantScope, filter ListFilter) ([]ColonyRecord, error)
	UpdateColony(ctx context.Context, scope TenantScope, rec ColonyRecord) (ColonyRecord, error)
	DeleteColony(ctx context.Context, scope TenantScope, id string) error

	CreateDiscovery(ctx context.Context, scope TenantScope, rec DiscoveryRecord) (DiscoveryRecord, error)
	GetDiscovery(ctx context.Context, scope TenantScope, id string) (DiscoveryRecord, bool, error)
	ListDiscoveries(ctx context.Context, scope TenantScope, filter ListFilter) ([]DiscoveryRecord, error)
	DeleteDiscovery(ctx context.Context, scope TenantScope, id string) error
}

package empires

import "context"

// TenantScope passes RLS identity into PostgreSQL store implementations.
type TenantScope struct {
	UserID   string
	OrgID    string
	GalaxyID string
	IsAdmin  bool
}

// Store defines the persistence contract shared by MemoryStore and PGStore.
type Store interface {
	// Empires CRUD
	CreateEmpire(ctx context.Context, scope TenantScope, emp Empire) (Empire, error)
	GetEmpire(ctx context.Context, scope TenantScope, empireID string) (Empire, bool, error)
	ListEmpires(ctx context.Context, scope TenantScope, galaxyID string) ([]Empire, error)
	UpdateEmpire(ctx context.Context, scope TenantScope, emp Empire, expectedVersion int) (Empire, error)
	DeleteEmpire(ctx context.Context, scope TenantScope, empireID string) error

	// Atomic Territory Claims
	ClaimSystem(ctx context.Context, scope TenantScope, claim SystemClaim) (SystemClaim, error)
	UnclaimSystem(ctx context.Context, scope TenantScope, galaxyID, empireID, systemID string) error
	ListSystemClaims(ctx context.Context, scope TenantScope, galaxyID string) ([]SystemClaim, error)

	ClaimPlanet(ctx context.Context, scope TenantScope, claim PlanetClaim) (PlanetClaim, error)
	UpdatePlanetDesignation(ctx context.Context, scope TenantScope, galaxyID, empireID, planetKey, designation string, expectedVersion int) (PlanetClaim, error)
	UnclaimPlanet(ctx context.Context, scope TenantScope, galaxyID, empireID, planetKey string) error
	ListPlanetClaims(ctx context.Context, scope TenantScope, galaxyID string) ([]PlanetClaim, error)

	// Alliances & Members
	CreateAlliance(ctx context.Context, scope TenantScope, alliance Alliance, leader AllianceMember) (Alliance, error)
	GetAlliance(ctx context.Context, scope TenantScope, galaxyID, allianceID string) (Alliance, bool, error)
	ListAlliances(ctx context.Context, scope TenantScope, galaxyID string) ([]Alliance, error)
	UpdateAlliance(ctx context.Context, scope TenantScope, alliance Alliance) (Alliance, error)
	DeleteAlliance(ctx context.Context, scope TenantScope, galaxyID, allianceID string) error
	UpsertAllianceMember(ctx context.Context, scope TenantScope, galaxyID string, member AllianceMember) (AllianceMember, error)
	DeleteAllianceMember(ctx context.Context, scope TenantScope, galaxyID, allianceID, empireID string) error
	GetEmpireAlliance(ctx context.Context, scope TenantScope, galaxyID, empireID string) (Alliance, AllianceMember, bool, error)

	// Bilateral Diplomacy
	UpsertDiplomacy(ctx context.Context, scope TenantScope, treaty DiplomacyTreaty) (DiplomacyTreaty, error)
	GetDiplomacy(ctx context.Context, scope TenantScope, galaxyID, empireAID, empireBID string) (DiplomacyTreaty, bool, error)
	ListDiplomacy(ctx context.Context, scope TenantScope, galaxyID string) ([]DiplomacyTreaty, error)
}

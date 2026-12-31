package galaxies

import (
	"context"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Store abstracts persistence for galaxies, multiplayer lobby members,
// named campaign checkpoints, and atomic sandbox imports.
// Both MemoryStore (offline/unit tests) and PGStore (PostgreSQL 16 + FORCE RLS)
// implement this interface identically.
type Store interface {
	CreateGalaxy(ctx context.Context, actor contracts.Principal, galaxy Galaxy, owner GalaxyMember) (Galaxy, error)
	GetGalaxyByID(ctx context.Context, actor contracts.Principal, galaxyID string) (Galaxy, bool, error)
	ListGalaxies(ctx context.Context, actor contracts.Principal, includePublic bool) ([]Galaxy, error)
	UpdateGalaxy(ctx context.Context, actor contracts.Principal, galaxy Galaxy) (Galaxy, error)
	DeleteGalaxy(ctx context.Context, actor contracts.Principal, galaxyID string) error

	GetMember(ctx context.Context, actor contracts.Principal, galaxyID, userID string) (GalaxyMember, bool, error)
	ListMembers(ctx context.Context, actor contracts.Principal, galaxyID string) ([]GalaxyMember, error)
	UpdateMemberResumeState(ctx context.Context, actor contracts.Principal, galaxyID, userID string, in UpdateResumeStateInput) (GalaxyMember, error)
	JoinByInviteCode(ctx context.Context, actor contracts.Principal, inviteCode, role, empireID string) (Galaxy, GalaxyMember, bool, error)
	RotateInviteCode(ctx context.Context, actor contracts.Principal, galaxyID, newCode string) (Galaxy, error)
	UpdateSnapshot(ctx context.Context, actor contracts.Principal, galaxyID string, config, quantizerMap, snapshotMeta map[string]any) (Galaxy, error)
	UpdateRuleset(ctx context.Context, actor contracts.Principal, galaxyID string, ruleset map[string]any, maxPlayers *int, visibility *string, isPublic *bool) (Galaxy, error)

	ListCheckpoints(ctx context.Context, actor contracts.Principal, galaxyID string) ([]CampaignCheckpoint, error)
	CreateCheckpoint(ctx context.Context, actor contracts.Principal, cp CampaignCheckpoint) (CampaignCheckpoint, error)
	GetCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID, checkpointID string) (CampaignCheckpoint, bool, error)
	DeleteCheckpoint(ctx context.Context, actor contracts.Principal, galaxyID, checkpointID string) error
	TruncateTurnHistoryAfter(ctx context.Context, actor contracts.Principal, galaxyID string, stardate int) error

	ListEmpireHomeworldCoords(ctx context.Context, actor contracts.Principal, galaxyID string) ([]string, error)
	ImportSandbox(ctx context.Context, actor contracts.Principal, galaxy Galaxy, owner GalaxyMember, bundle SandboxImportBundle) (Galaxy, ImportSandboxCounts, error)
}

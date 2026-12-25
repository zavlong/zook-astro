package adminportal

import (
	"context"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// CompUserHook optionally delegates password hashing & auth-table creation to
// `platform/auth` during Phase 1 integration without cross-package imports.
type CompUserHook func(ctx context.Context, actor contracts.Principal, in CompUserInput) (AdminUser, error)

// QACleanupHook optionally triggers cross-table QA/demo user cleanup in `platform/db` / `platform/auth`.
type QACleanupHook func(ctx context.Context, actor contracts.Principal) (QACleanupResult, error)

// AuditFilter filters immutable `admin_audit_logs` queries.
type AuditFilter struct {
	Action string
	Limit  int
}

// Store abstracts persistence for Admin Center HQ entities (`users`, `orgs`/lobbies,
// `promo_codes`, `capability_flags`, `theme_defaults`, `team_admins`, `admin_audit_logs`,
// plus fallback `billing_plans` when BillingCatalogAdmin is not attached).
type Store interface {
	// Overview & Users
	ComputeOverview(ctx context.Context) (OverviewKPIs, error)
	ListUsers(ctx context.Context, query string) ([]AdminUser, error)
	GetUser(ctx context.Context, userID string) (AdminUser, bool, error)
	UpdateUser(ctx context.Context, userID string, patch UserPatch) (AdminUser, error)
	CreateCompUser(ctx context.Context, in CompUserInput) (AdminUser, error)
	DeleteUser(ctx context.Context, userID string) error
	CleanupQAUsers(ctx context.Context) (QACleanupResult, error)

	// Lobbies / Orgs
	ListLobbies(ctx context.Context, query string) ([]LobbySummary, error)
	BoostLobbyBudget(ctx context.Context, lobbyID string, addUnits int, addBudgetUSD float64) (LobbySummary, error)

	// Promo Codes
	ListPromos(ctx context.Context) ([]PromoCode, error)
	CreatePromo(ctx context.Context, p PromoCode) (PromoCode, error)
	UpdatePromo(ctx context.Context, code string, patch PromoPatch) (PromoCode, error)
	DeletePromo(ctx context.Context, code string) error

	// Capability Kill-Switches (`capability_flags`)
	ListCapabilities(ctx context.Context) ([]contracts.CapabilityFlag, error)
	GetCapability(ctx context.Context, id string) (contracts.CapabilityFlag, bool, error)
	SetCapabilityStatus(ctx context.Context, id, status, actor string) (contracts.CapabilityFlag, error)

	// Theme & Accessibility Defaults (`theme_defaults`)
	GetThemeDefaults(ctx context.Context) (ThemeDefaults, error)
	SaveThemeDefaults(ctx context.Context, td ThemeDefaults) (ThemeDefaults, error)

	// Team RBAC
	ListTeamAdmins(ctx context.Context) ([]TeamAdmin, error)
	GetTeamAdminByUserOrEmail(ctx context.Context, userID, email string) (TeamAdmin, bool, error)
	CreateTeamAdmin(ctx context.Context, admin TeamAdmin) (TeamAdmin, error)
	UpdateTeamAdmin(ctx context.Context, id string, patch TeamAdminPatch) (TeamAdmin, error)
	DeleteTeamAdmin(ctx context.Context, id string) error

	// Immutable `admin_audit_logs` (append-only: SELECT + INSERT only!)
	AppendAuditLog(ctx context.Context, entry contracts.AuditEntry) error
	ListAuditLogs(ctx context.Context, filter AuditFilter) ([]contracts.AuditEntry, error)
}

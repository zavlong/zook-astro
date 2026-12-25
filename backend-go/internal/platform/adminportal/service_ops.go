package adminportal

import (
	"context"
	"fmt"
	"runtime"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// GetAITelemetry returns the AI spend breakdown report (any active admin tier).
func (s *Service) GetAITelemetry(ctx context.Context, caller contracts.Principal, days int) (contracts.AISpendReport, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return contracts.AISpendReport{}, err
	}
	if days <= 0 {
		days = 30
	}
	if s.deps.AITelemetry != nil {
		return s.deps.AITelemetry.SummarizeAISpend(ctx, days)
	}
	return contracts.AISpendReport{
		Days:        days,
		ByModel:     []contracts.AISpendByModel{},
		ByOperation: []contracts.AISpendByOperation{},
		DailySeries: []contracts.AISpendDailyPoint{},
		TopSubjects: []contracts.AISpendSubjectRow{},
		GeneratedAt: time.Now().UTC(),
	}, nil
}

// ListPlans returns all billing plans for Admin HQ (any active admin tier).
func (s *Service) ListPlans(ctx context.Context, caller contracts.Principal) ([]contracts.CatalogPlan, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	if s.deps.Billing != nil {
		return s.deps.Billing.ListAllPlans(ctx)
	}
	return []contracts.CatalogPlan{}, nil
}

// SavePlan creates or updates a pricing plan (`super_admin` only).
func (s *Service) SavePlan(ctx context.Context, caller contracts.Principal, plan contracts.CatalogPlan) (contracts.CatalogPlan, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return contracts.CatalogPlan{}, err
	}
	if s.deps.Billing == nil {
		return contracts.CatalogPlan{}, ErrInvalidInput
	}
	saved, err := s.deps.Billing.UpsertPlan(ctx, plan, actor.Email)
	if err != nil {
		return contracts.CatalogPlan{}, fmt.Errorf("%w: %v", ErrInvalidInput, err)
	}
	s.recordAudit(ctx, actor, "billing_plan.saved", "billing_plan", saved.ID, map[string]any{
		"monthlyPriceUsd": saved.MonthlyPriceUSD,
		"active":          saved.Active,
	})
	return saved, nil
}

// ArchivePlan archives a pricing plan (`super_admin` only).
func (s *Service) ArchivePlan(ctx context.Context, caller contracts.Principal, planID string) (bool, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return false, err
	}
	if s.deps.Billing == nil {
		return false, ErrNotFound
	}
	archived, err := s.deps.Billing.DeleteOrArchivePlan(ctx, planID, actor.Email)
	if err != nil {
		return false, err
	}
	s.recordAudit(ctx, actor, "billing_plan.archived", "billing_plan", strings.TrimSpace(planID), nil)
	return archived, nil
}

// GetSystemHealth returns windowed Go 1.24 runtime, HTTP latency, and PG 16 health (any active admin tier).
func (s *Service) GetSystemHealth(ctx context.Context, caller contracts.Principal, window string) (any, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	if s.deps.SystemHealth != nil {
		return s.deps.SystemHealth.SystemHealthSnapshot(ctx, window)
	}
	return map[string]any{
		"window":      window,
		"goVersion":   runtime.Version(),
		"goroutines":  runtime.NumGoroutine(),
		"generatedAt": time.Now().UTC(),
	}, nil
}

// ListVaultSecrets returns masked integration key views (`super_admin` ONLY — zero plaintext!).
func (s *Service) ListVaultSecrets(ctx context.Context, caller contracts.Principal) ([]contracts.SecretView, error) {
	if _, err := s.Authorize(ctx, caller, RoleSuperAdmin); err != nil {
		return nil, err
	}
	if s.deps.Vault == nil {
		return nil, ErrVaultUnconfigured
	}
	return s.deps.Vault.ListSecretViews(ctx)
}

// SetVaultSecret encrypts and stores an integration credential (`super_admin` ONLY).
func (s *Service) SetVaultSecret(ctx context.Context, caller contracts.Principal, key, plaintext string) (contracts.SecretView, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return contracts.SecretView{}, err
	}
	if s.deps.Vault == nil {
		return contracts.SecretView{}, ErrVaultUnconfigured
	}
	view, err := s.deps.Vault.SetSecret(ctx, key, plaintext, actor.Email)
	if err != nil {
		return contracts.SecretView{}, err
	}
	// Audit log NEVER records plaintext — only key name and masked hint!
	s.recordAudit(ctx, actor, "vault.secret_updated", "integration_secret", view.Key, map[string]any{
		"provider":   view.Provider,
		"maskedHint": view.MaskedHint,
	})
	return view, nil
}

// DeleteVaultSecret removes a DB secret override (`super_admin` ONLY).
func (s *Service) DeleteVaultSecret(ctx context.Context, caller contracts.Principal, key string) (contracts.SecretView, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return contracts.SecretView{}, err
	}
	if s.deps.Vault == nil {
		return contracts.SecretView{}, ErrVaultUnconfigured
	}
	view, err := s.deps.Vault.DeleteSecret(ctx, key, actor.Email)
	if err != nil {
		return contracts.SecretView{}, err
	}
	s.recordAudit(ctx, actor, "vault.secret_deleted", "integration_secret", view.Key, nil)
	return view, nil
}

// ProbeVaultIntegration triggers a live provider connectivity probe (`super_admin` ONLY).
func (s *Service) ProbeVaultIntegration(ctx context.Context, caller contracts.Principal, providerOrKey string) (contracts.SecretProbeResult, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return contracts.SecretProbeResult{}, err
	}
	if s.deps.Vault == nil {
		return contracts.SecretProbeResult{}, ErrVaultUnconfigured
	}
	res, err := s.deps.Vault.ProbeConnectivity(ctx, providerOrKey)
	if err != nil {
		return res, fmt.Errorf("%w: %v", ErrInvalidInput, err)
	}
	s.recordAudit(ctx, actor, "vault.integration_probed", "integration_secret", res.Key, map[string]any{
		"provider": res.Provider,
		"ok":       res.OK,
		"mode":     res.Mode,
	})
	return res, nil
}

// ListPublicCapabilities returns platform capability flags for unauthenticated SPA boot (`/api/settings/capabilities`).
func (s *Service) ListPublicCapabilities(ctx context.Context) ([]contracts.CapabilityFlag, error) {
	return s.store.ListCapabilities(ctx)
}

// ListAdminCapabilities returns platform capability flags for Admin HQ (any active admin tier).
func (s *Service) ListAdminCapabilities(ctx context.Context, caller contracts.Principal) ([]contracts.CapabilityFlag, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	return s.store.ListCapabilities(ctx)
}

// UpdateCapabilityStatus toggles a capability kill-switch (`GA` / `BETA` / `DISABLED`) (`super_admin` ONLY).
func (s *Service) UpdateCapabilityStatus(ctx context.Context, caller contracts.Principal, id, rawStatus string) (contracts.CapabilityFlag, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return contracts.CapabilityFlag{}, err
	}
	normStatus, ok := contracts.NormalizeCapabilityStatus(rawStatus)
	if !ok {
		return contracts.CapabilityFlag{}, fmt.Errorf("%w: status must be GA, BETA, or DISABLED", ErrInvalidInput)
	}
	updated, err := s.store.SetCapabilityStatus(ctx, id, normStatus, actor.Email)
	if err != nil {
		return contracts.CapabilityFlag{}, err
	}
	s.recordAudit(ctx, actor, "capability.status_updated", "capability_flag", updated.ID, map[string]any{
		"status": updated.Status,
	})
	if s.deps.Publisher != nil {
		s.deps.Publisher.Publish(ctx, contracts.Event{
			Type:    "capability.updated",
			ActorID: actor.UserID,
			Payload: updated,
		})
	}
	return updated, nil
}

// GetCapabilityStatus implements contracts.CapabilityChecker for core.ModuleRegistry.
func (s *Service) GetCapabilityStatus(ctx context.Context, capabilityID string) string {
	c, ok, err := s.store.GetCapability(ctx, capabilityID)
	if err != nil || !ok {
		return contracts.CapabilityGA
	}
	if norm, valid := contracts.NormalizeCapabilityStatus(c.Status); valid {
		return norm
	}
	return contracts.CapabilityGA
}

// IsCapabilityEnabled implements contracts.CapabilityChecker (`DISABLED` returns false; `GA`/`BETA` return true).
func (s *Service) IsCapabilityEnabled(ctx context.Context, capabilityID string) bool {
	return s.GetCapabilityStatus(ctx, capabilityID) != contracts.CapabilityDisabled
}

// ListTeam returns the Admin HQ team roster and 4-tier RBAC permission matrix (any active admin tier).
func (s *Service) ListTeam(ctx context.Context, caller contracts.Principal) ([]TeamAdmin, []RBACRoleSummary, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, nil, err
	}
	team, err := s.store.ListTeamAdmins(ctx)
	if err != nil {
		return nil, nil, err
	}
	return team, DefaultRBACMatrix(), nil
}

// CreateTeamMember adds an admin staff member (`super_admin` ONLY).
func (s *Service) CreateTeamMember(ctx context.Context, caller contracts.Principal, in TeamAdminInput) (TeamAdmin, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return TeamAdmin{}, err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	role := strings.ToLower(strings.TrimSpace(in.Role))
	if !strings.Contains(email, "@") || !IsValidAdminRole(role) {
		return TeamAdmin{}, fmt.Errorf("%w: valid email and 4-tier admin role required", ErrInvalidInput)
	}
	now := time.Now().UTC()
	created, err := s.store.CreateTeamAdmin(ctx, TeamAdmin{
		ID:          "adm-" + uuid.NewString(),
		UserID:      strings.TrimSpace(in.UserID),
		Email:       email,
		DisplayName: strings.TrimSpace(in.DisplayName),
		Role:        role,
		Status:      AccountActive,
		Notes:       strings.TrimSpace(in.Notes),
		CreatedAt:   now,
		UpdatedAt:   now,
	})
	if err != nil {
		return TeamAdmin{}, err
	}
	s.recordAudit(ctx, actor, "team.member_added", "team_admin", created.ID, map[string]any{
		"email": created.Email,
		"role":  created.Role,
	})
	return created, nil
}

// UpdateTeamMember updates an admin staff member's role/status (`super_admin` ONLY).
func (s *Service) UpdateTeamMember(ctx context.Context, caller contracts.Principal, id string, patch TeamAdminPatch) (TeamAdmin, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return TeamAdmin{}, err
	}
	if patch.Role != nil && !IsValidAdminRole(*patch.Role) {
		return TeamAdmin{}, fmt.Errorf("%w: invalid admin role", ErrInvalidInput)
	}
	if patch.Status != nil {
		st := strings.ToLower(strings.TrimSpace(*patch.Status))
		if st != AccountActive && st != AccountSuspended {
			return TeamAdmin{}, fmt.Errorf("%w: status must be active or suspended", ErrInvalidInput)
		}
	}
	updated, err := s.store.UpdateTeamAdmin(ctx, id, patch)
	if err != nil {
		return TeamAdmin{}, err
	}
	s.recordAudit(ctx, actor, "team.member_updated", "team_admin", updated.ID, map[string]any{
		"role":   updated.Role,
		"status": updated.Status,
	})
	return updated, nil
}

// DeleteTeamMember removes a non-founder admin staff member (`super_admin` ONLY).
func (s *Service) DeleteTeamMember(ctx context.Context, caller contracts.Principal, id string) error {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return err
	}
	if err := s.store.DeleteTeamAdmin(ctx, id); err != nil {
		return err
	}
	s.recordAudit(ctx, actor, "team.member_removed", "team_admin", strings.TrimSpace(id), nil)
	return nil
}

// ListAuditLogs returns immutable `admin_audit_logs` records (any active admin tier).
func (s *Service) ListAuditLogs(ctx context.Context, caller contracts.Principal, filter AuditFilter) ([]contracts.AuditEntry, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	return s.store.ListAuditLogs(ctx, filter)
}

// GetPublicThemeDefaults returns global theme & accessibility defaults (`/api/settings/theme-defaults`).
func (s *Service) GetPublicThemeDefaults(ctx context.Context) (ThemeDefaults, error) {
	return s.store.GetThemeDefaults(ctx)
}

// GetAdminThemeDefaults returns global theme & accessibility defaults (any active admin tier).
func (s *Service) GetAdminThemeDefaults(ctx context.Context, caller contracts.Principal) (ThemeDefaults, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return ThemeDefaults{}, err
	}
	return s.store.GetThemeDefaults(ctx)
}

// SaveThemeDefaults validates and saves global theme & accessibility defaults (`super_admin` ONLY).
func (s *Service) SaveThemeDefaults(ctx context.Context, caller contracts.Principal, in ThemeDefaults) (ThemeDefaults, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return ThemeDefaults{}, err
	}
	clean, err := ValidateThemeDefaults(in)
	if err != nil {
		return ThemeDefaults{}, err
	}
	now := time.Now().UTC()
	clean.UpdatedBy = actor.Email
	clean.UpdatedAt = &now
	saved, err := s.store.SaveThemeDefaults(ctx, clean)
	if err != nil {
		return ThemeDefaults{}, err
	}
	s.recordAudit(ctx, actor, "theme_defaults.updated", "theme_defaults", "default", map[string]any{
		"appearance": saved.Appearance,
		"visionMode": saved.VisionMode,
		"uiScale":    saved.UIScale,
	})
	return saved, nil
}

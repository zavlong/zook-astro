package adminportal

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Deps wires sibling domain providers into Admin Center HQ strictly through
// dependency-free `contracts` interfaces (zero cross-module imports!).
type Deps struct {
	Vault        contracts.SecretVaultAdmin
	Billing      contracts.BillingCatalogAdmin
	Tickets      contracts.TicketAdminProvider
	SystemHealth contracts.SystemHealthProvider
	AITelemetry  contracts.AITelemetryProvider
	Quota        contracts.QuotaGuard
	Publisher    contracts.EventPublisher
	CompUserHook CompUserHook
	QACleanup    QACleanupHook
}

// Service implements the 4-tier RBAC Admin Center HQ control plane,
// contracts.CapabilityChecker, and contracts.AuditLogger.
type Service struct {
	store Store
	deps  Deps
}

var (
	_ contracts.CapabilityChecker = (*Service)(nil)
	_ contracts.AuditLogger       = (*Service)(nil)
)

// NewService constructs an Admin Center HQ Service.
func NewService(store Store, deps Deps) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Service{
		store: store,
		deps:  deps,
	}
}

// Authorize checks that caller is authenticated, not suspended in the team registry,
// and holds one of allowedRoles (or any valid 4-tier admin role when allowedRoles is empty).
func (s *Service) Authorize(ctx context.Context, caller contracts.Principal, allowedRoles ...string) (contracts.Principal, error) {
	if !caller.IsAuthenticated() {
		return contracts.Principal{}, ErrUnauthorized
	}
	role := strings.ToLower(strings.TrimSpace(caller.PlatformRole))

	// Check team registry override / suspension state if a matching team entry exists.
	if teamRec, ok, err := s.store.GetTeamAdminByUserOrEmail(ctx, caller.UserID, caller.Email); err == nil && ok {
		if teamRec.Status == AccountSuspended {
			return contracts.Principal{}, ErrForbidden
		}
		if IsValidAdminRole(teamRec.Role) {
			role = teamRec.Role
		}
	}
	if !IsValidAdminRole(role) {
		return contracts.Principal{}, ErrForbidden
	}
	caller.PlatformRole = role
	if len(allowedRoles) == 0 {
		return caller, nil
	}
	for _, r := range allowedRoles {
		if role == strings.ToLower(strings.TrimSpace(r)) {
			return caller, nil
		}
	}
	return contracts.Principal{}, ErrForbidden
}

func (s *Service) recordAudit(ctx context.Context, actor contracts.Principal, action, targetType, targetID string, details map[string]any) {
	_ = s.store.AppendAuditLog(ctx, contracts.AuditEntry{
		ID:         "aud-" + uuid.NewString(),
		ActorID:    actor.UserID,
		ActorEmail: actor.Email,
		ActorRole:  actor.PlatformRole,
		Action:     action,
		TargetType: targetType,
		TargetID:   targetID,
		Details:    details,
		CreatedAt:  time.Now().UTC(),
	})
}

// LogAudit implements contracts.AuditLogger.
func (s *Service) LogAudit(ctx context.Context, entry contracts.AuditEntry) error {
	return s.store.AppendAuditLog(ctx, entry)
}

// GetOverview returns aggregated executive KPIs across Users, Lobbies, Tickets, Promos, and AI Spend.
func (s *Service) GetOverview(ctx context.Context, caller contracts.Principal) (OverviewKPIs, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return OverviewKPIs{}, err
	}
	kpi, err := s.store.ComputeOverview(ctx)
	if err != nil {
		return OverviewKPIs{}, err
	}
	if s.deps.Tickets != nil {
		if list, counts, tErr := s.deps.Tickets.AdminListTickets(ctx, contracts.TicketFilter{}); tErr == nil {
			kpi.TotalTickets = counts.Total
			kpi.OpenTickets = counts.Open + counts.InProgress
			kpi.TicketsByStatus = map[string]int{
				"open":            counts.Open,
				"in_progress":     counts.InProgress,
				"waiting_on_user": counts.WaitingOnUser,
				"resolved":        counts.Resolved,
				"closed":          counts.Closed,
			}
			for _, t := range list {
				if t.Priority == "urgent" && t.Status != "resolved" && t.Status != "closed" {
					kpi.UrgentTickets++
				}
			}
		}
	}
	if s.deps.AITelemetry != nil {
		if ai, aErr := s.deps.AITelemetry.SummarizeAISpend(ctx, 30); aErr == nil {
			kpi.TotalAICalls = ai.TotalCalls
			kpi.TotalAITokens = ai.TotalTokens
			kpi.TotalAISpendUSD = ai.TotalCostUSD
		}
	}
	return kpi, nil
}

// ListUsers returns users filtered by optional search query (any active admin tier).
func (s *Service) ListUsers(ctx context.Context, caller contracts.Principal, query string) ([]AdminUser, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	return s.store.ListUsers(ctx, query)
}

// UpdateUser updates user status, comp flags, or plan overrides (`super_admin` or `ops_support`).
func (s *Service) UpdateUser(ctx context.Context, caller contracts.Principal, userID string, patch UserPatch) (AdminUser, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport)
	if err != nil {
		return AdminUser{}, err
	}
	if patch.AccountStatus != nil {
		st := strings.ToLower(strings.TrimSpace(*patch.AccountStatus))
		if st != AccountActive && st != AccountSuspended {
			return AdminUser{}, fmt.Errorf("%w: accountStatus must be active or suspended", ErrInvalidInput)
		}
	}
	updated, err := s.store.UpdateUser(ctx, userID, patch)
	if err != nil {
		return AdminUser{}, err
	}
	s.recordAudit(ctx, actor, "user.updated", "user", updated.ID, map[string]any{
		"accountStatus": updated.AccountStatus,
		"isComp":        updated.IsComp,
		"planOverride":  updated.PlanOverride,
	})
	return updated, nil
}

// CreateCompUser provisions a complimentary user account (`super_admin` or `ops_support`).
func (s *Service) CreateCompUser(ctx context.Context, caller contracts.Principal, in CompUserInput) (AdminUser, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport)
	if err != nil {
		return AdminUser{}, err
	}
	if !strings.Contains(strings.TrimSpace(in.Email), "@") {
		return AdminUser{}, fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	var created AdminUser
	if s.deps.CompUserHook != nil {
		created, err = s.deps.CompUserHook(ctx, actor, in)
	} else {
		created, err = s.store.CreateCompUser(ctx, in)
	}
	if err != nil {
		return AdminUser{}, err
	}
	s.recordAudit(ctx, actor, "user.comp_created", "user", created.ID, map[string]any{
		"email":        created.Email,
		"planOverride": created.PlanOverride,
		"compNote":     created.CompNote,
	})
	return created, nil
}

// DeleteUser permanently deletes a non-founder user (`super_admin` only).
func (s *Service) DeleteUser(ctx context.Context, caller contracts.Principal, userID string) error {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return err
	}
	if err := s.store.DeleteUser(ctx, userID); err != nil {
		return err
	}
	s.recordAudit(ctx, actor, "user.deleted", "user", strings.TrimSpace(userID), nil)
	return nil
}

// RunQACleanup removes QA/ephemeral test users (`super_admin` only).
func (s *Service) RunQACleanup(ctx context.Context, caller contracts.Principal) (QACleanupResult, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return QACleanupResult{}, err
	}
	var res QACleanupResult
	if s.deps.QACleanup != nil {
		res, err = s.deps.QACleanup(ctx, actor)
	} else {
		res, err = s.store.CleanupQAUsers(ctx)
	}
	if err != nil {
		return QACleanupResult{}, err
	}
	s.recordAudit(ctx, actor, "qa.cleanup_executed", "system", "qa_users", map[string]any{
		"deletedUsers":   res.DeletedUsers,
		"deletedLobbies": res.DeletedLobbies,
	})
	return res, nil
}

// ListLobbies lists workspaces and multiplayer lobbies (any active admin tier).
func (s *Service) ListLobbies(ctx context.Context, caller contracts.Principal, query string) ([]LobbySummary, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	return s.store.ListLobbies(ctx, query)
}

// BoostLobbyBudget increases quota units and USD budget cap (`super_admin`, `ops_support`, `finance_analytics`).
func (s *Service) BoostLobbyBudget(ctx context.Context, caller contracts.Principal, lobbyID string, in LobbyBudgetBoostInput) (LobbySummary, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport, RoleFinanceAnalytics)
	if err != nil {
		return LobbySummary{}, err
	}
	if in.AddUnits < 0 || in.AddBudgetUSD < 0 || (in.AddUnits == 0 && in.AddBudgetUSD == 0) {
		return LobbySummary{}, fmt.Errorf("%w: positive addUnits or addBudgetUsd required", ErrInvalidInput)
	}
	updated, err := s.store.BoostLobbyBudget(ctx, lobbyID, in.AddUnits, in.AddBudgetUSD)
	if err != nil {
		return LobbySummary{}, err
	}
	if s.deps.Quota != nil {
		_, _ = s.deps.Quota.GrantCredits(ctx, lobbyID, "admin.budget_boost", in.AddUnits, in.AddBudgetUSD, "boost:"+uuid.NewString())
	}
	s.recordAudit(ctx, actor, "lobby.budget_boosted", "org", lobbyID, map[string]any{
		"addUnits":     in.AddUnits,
		"addBudgetUsd": in.AddBudgetUSD,
		"reason":       in.Reason,
	})
	return updated, nil
}

// ListPromos lists all promotional codes (any active admin tier).
func (s *Service) ListPromos(ctx context.Context, caller contracts.Principal) ([]PromoCode, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, err
	}
	return s.store.ListPromos(ctx)
}

// CreatePromo creates a promotional code (`super_admin`, `ops_support`, `finance_analytics`).
func (s *Service) CreatePromo(ctx context.Context, caller contracts.Principal, in PromoInput) (PromoCode, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport, RoleFinanceAnalytics)
	if err != nil {
		return PromoCode{}, err
	}
	code, err := ValidatePromoCode(in.Code)
	if err != nil {
		return PromoCode{}, err
	}
	if in.DiscountPercent < 0 || in.DiscountPercent > 100 || in.BonusCredits < 0 || in.MaxUses < 0 {
		return PromoCode{}, fmt.Errorf("%w: invalid promo discount, credits, or maxUses", ErrInvalidInput)
	}
	active := true
	if in.Active != nil {
		active = *in.Active
	}
	maxUses := in.MaxUses
	if maxUses == 0 {
		maxUses = 100
	}
	tier := strings.ToLower(strings.TrimSpace(in.PlanTier))
	if tier == "" {
		tier = "pro"
	}
	now := time.Now().UTC()
	created, err := s.store.CreatePromo(ctx, PromoCode{
		Code:            code,
		Label:           strings.TrimSpace(in.Label),
		PlanTier:        tier,
		DiscountPercent: in.DiscountPercent,
		BonusCredits:    in.BonusCredits,
		MaxUses:         maxUses,
		Active:          active,
		ExpiresAt:       in.ExpiresAt,
		CreatedBy:       actor.Email,
		CreatedAt:       now,
		UpdatedAt:       now,
	})
	if err != nil {
		return PromoCode{}, err
	}
	s.recordAudit(ctx, actor, "promo.created", "promo_code", created.Code, map[string]any{
		"discountPercent": created.DiscountPercent,
		"planTier":        created.PlanTier,
	})
	return created, nil
}

// UpdatePromo updates a promotional code (`super_admin`, `ops_support`, `finance_analytics`).
func (s *Service) UpdatePromo(ctx context.Context, caller contracts.Principal, code string, patch PromoPatch) (PromoCode, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport, RoleFinanceAnalytics)
	if err != nil {
		return PromoCode{}, err
	}
	updated, err := s.store.UpdatePromo(ctx, code, patch)
	if err != nil {
		return PromoCode{}, err
	}
	s.recordAudit(ctx, actor, "promo.updated", "promo_code", updated.Code, map[string]any{"active": updated.Active})
	return updated, nil
}

// DeletePromo deletes a promotional code (`super_admin` only).
func (s *Service) DeletePromo(ctx context.Context, caller contracts.Principal, code string) error {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin)
	if err != nil {
		return err
	}
	norm := strings.ToUpper(strings.TrimSpace(code))
	if err := s.store.DeletePromo(ctx, norm); err != nil {
		return err
	}
	s.recordAudit(ctx, actor, "promo.deleted", "promo_code", norm, nil)
	return nil
}

// ListTickets returns Kanban tickets, column counts, and canned macros (any active admin tier).
func (s *Service) ListTickets(ctx context.Context, caller contracts.Principal, filter contracts.TicketFilter) ([]contracts.TicketRecord, contracts.TicketKanbanCounts, []CannedMacro, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return nil, contracts.TicketKanbanCounts{}, nil, err
	}
	macros := DefaultCannedMacros()
	if s.deps.Tickets == nil {
		return []contracts.TicketRecord{}, contracts.TicketKanbanCounts{}, macros, nil
	}
	list, counts, err := s.deps.Tickets.AdminListTickets(ctx, filter)
	if err != nil {
		return nil, contracts.TicketKanbanCounts{}, nil, err
	}
	return list, counts, macros, nil
}

// GetTicket returns a ticket with ALL messages including `is_internal_note=true` (any active admin tier).
func (s *Service) GetTicket(ctx context.Context, caller contracts.Principal, ticketID string) (contracts.TicketRecord, []contracts.TicketMessageRecord, error) {
	if _, err := s.Authorize(ctx, caller); err != nil {
		return contracts.TicketRecord{}, nil, err
	}
	if s.deps.Tickets == nil {
		return contracts.TicketRecord{}, nil, ErrNotFound
	}
	return s.deps.Tickets.AdminGetTicket(ctx, ticketID)
}

// UpdateTicket updates ticket Kanban status/priority/assignee (`super_admin` or `ops_support`).
func (s *Service) UpdateTicket(ctx context.Context, caller contracts.Principal, ticketID string, patch contracts.TicketPatch) (contracts.TicketRecord, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport)
	if err != nil {
		return contracts.TicketRecord{}, err
	}
	if s.deps.Tickets == nil {
		return contracts.TicketRecord{}, ErrNotFound
	}
	updated, err := s.deps.Tickets.AdminUpdateTicket(ctx, actor, ticketID, patch)
	if err != nil {
		return contracts.TicketRecord{}, err
	}
	s.recordAudit(ctx, actor, "ticket.triaged", "support_ticket", updated.TicketNumber, map[string]any{
		"status":     updated.Status,
		"priority":   updated.Priority,
		"assignedTo": updated.AssignedTo,
	})
	return updated, nil
}

// ReplyTicket posts an admin reply, canned macro expansion, or internal note (`super_admin` or `ops_support`).
func (s *Service) ReplyTicket(ctx context.Context, caller contracts.Principal, ticketID, body, macroID string, isInternalNote bool) (contracts.TicketMessageRecord, contracts.TicketRecord, error) {
	actor, err := s.Authorize(ctx, caller, RoleSuperAdmin, RoleOpsSupport)
	if err != nil {
		return contracts.TicketMessageRecord{}, contracts.TicketRecord{}, err
	}
	if s.deps.Tickets == nil {
		return contracts.TicketMessageRecord{}, contracts.TicketRecord{}, ErrNotFound
	}
	finalBody := strings.TrimSpace(body)
	if mid := strings.TrimSpace(macroID); mid != "" {
		for _, m := range DefaultCannedMacros() {
			if m.ID == mid {
				if finalBody == "" {
					finalBody = m.Body
				} else {
					finalBody = m.Body + "\n\n" + finalBody
				}
				break
			}
		}
	}
	msg, updated, err := s.deps.Tickets.AdminReplyTicket(ctx, actor, ticketID, finalBody, isInternalNote)
	if err != nil {
		return contracts.TicketMessageRecord{}, contracts.TicketRecord{}, err
	}
	s.recordAudit(ctx, actor, "ticket.message_posted", "support_ticket", updated.TicketNumber, map[string]any{
		"isInternalNote": isInternalNote,
		"macroId":        macroID,
	})
	return msg, updated, nil
}

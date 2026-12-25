package adminportal

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// 4-tier Admin Center HQ RBAC roles.
const (
	RoleSuperAdmin       = contracts.RoleSuperAdmin
	RoleOpsSupport       = contracts.RoleOpsSupport
	RoleFinanceAnalytics = contracts.RoleFinanceAnalytics
	RoleSupportReadonly  = contracts.RoleSupportReadonly
)

// Account statuses.
const (
	AccountActive    = "active"
	AccountSuspended = "suspended"
)

var (
	// ErrUnauthorized indicates no authenticated principal was found on the request.
	ErrUnauthorized = errors.New("adminportal: authentication required")
	// ErrForbidden indicates the caller lacks the required Admin HQ RBAC tier.
	ErrForbidden = errors.New("adminportal: insufficient admin permissions")
	// ErrNotFound indicates a target user, lobby, promo, ticket, plan, or capability was not found.
	ErrNotFound = errors.New("adminportal: record not found")
	// ErrConflict indicates a duplicate promo code or team email.
	ErrConflict = errors.New("adminportal: record already exists")
	// ErrInvalidInput indicates payload validation failed.
	ErrInvalidInput = errors.New("adminportal: invalid input")
	// ErrProtectedFounder indicates an attempt to delete, suspend, or demote a founder super_admin.
	ErrProtectedFounder = errors.New("adminportal: protected founder super_admin cannot be modified or deleted")
	// ErrVaultUnconfigured indicates API Vault operations were requested without a vault service.
	ErrVaultUnconfigured = errors.New("adminportal: secret vault is not attached")
)

var promoCodeRegex = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{2,39}$`)

// PrincipalExtractor extracts an authenticated caller Principal from ctx.
type PrincipalExtractor func(ctx context.Context) (contracts.Principal, bool)

// IsValidAdminRole reports whether role is one of the 4 Admin HQ RBAC tiers.
func IsValidAdminRole(role string) bool {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case RoleSuperAdmin, RoleOpsSupport, RoleFinanceAnalytics, RoleSupportReadonly:
		return true
	default:
		return false
	}
}

// OverviewKPIs aggregates executive KPIs for `GET /api/admin/overview`.
type OverviewKPIs struct {
	TotalUsers               int               `json:"totalUsers"`
	ActiveUsers              int               `json:"activeUsers"`
	SuspendedUsers           int               `json:"suspendedUsers"`
	CompedUsers              int               `json:"compedUsers"`
	TotalLobbies             int               `json:"totalLobbies"`
	ActiveMultiplayerLobbies int               `json:"activeMultiplayerLobbies"`
	SubscriptionsByTier      map[string]int    `json:"subscriptionsByTier"`
	TotalTickets             int               `json:"totalTickets"`
	OpenTickets              int               `json:"openTickets"`
	UrgentTickets            int               `json:"urgentTickets"`
	TicketsByStatus          map[string]int    `json:"ticketsByStatus"`
	ActivePromos             int               `json:"activePromos"`
	TotalPromoRedemptions    int               `json:"totalPromoRedemptions"`
	TotalAICalls             int               `json:"totalAiCalls"`
	TotalAITokens            int64             `json:"totalAiTokens"`
	TotalAISpendUSD          float64           `json:"totalAiSpendUsd"`
	CapabilitiesByStatus     map[string]int    `json:"capabilitiesByStatus"`
	GeneratedAt              time.Time         `json:"generatedAt"`
}

// AdminUser summarizes a platform user account in Admin Center HQ.
type AdminUser struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	DisplayName   string    `json:"displayName"`
	PlatformRole  string    `json:"platformRole"`
	AccountStatus string    `json:"accountStatus"`
	PlanTier      string    `json:"planTier"`
	PlanOverride  string    `json:"planOverride,omitempty"`
	IsComp        bool      `json:"isComp"`
	CompNote      string    `json:"compNote,omitempty"`
	IsQA          bool      `json:"isQa,omitempty"`
	EmailVerified bool      `json:"emailVerified"`
	MFAEnabled    bool      `json:"mfaEnabled"`
	LobbyCount    int       `json:"lobbyCount"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

// UserPatch defines partial admin mutations on a user account.
type UserPatch struct {
	AccountStatus *string `json:"accountStatus,omitempty"`
	IsComp        *bool   `json:"isComp,omitempty"`
	CompNote      *string `json:"compNote,omitempty"`
	PlanOverride  *string `json:"planOverride,omitempty"`
}

// CompUserInput defines parameters to create a complimentary VIP/reviewer account.
type CompUserInput struct {
	Email        string `json:"email"`
	DisplayName  string `json:"displayName"`
	PlanOverride string `json:"planOverride"`
	CompNote     string `json:"compNote"`
	Password     string `json:"password,omitempty"`
}

// LobbySummary represents a workspace or multiplayer galaxy lobby in Admin HQ.
type LobbySummary struct {
	ID             string    `json:"id"`
	Name           string    `json:"name"`
	Slug           string    `json:"slug"`
	OwnerID        string    `json:"ownerId"`
	OwnerEmail     string    `json:"ownerEmail"`
	PlanTier       string    `json:"planTier"`
	MemberCount    int       `json:"memberCount"`
	MaxPlayers     int       `json:"maxPlayers"`
	IsMultiplayer  bool      `json:"isMultiplayer"`
	BudgetCapUSD   float64   `json:"budgetCapUsd"`
	SpentUSD       float64   `json:"spentUsd"`
	QuotaUnits     int       `json:"quotaUnits"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

// LobbyBudgetBoostInput defines quota/budget boost mutations for a lobby/org.
type LobbyBudgetBoostInput struct {
	AddUnits     int     `json:"addUnits"`
	AddBudgetUSD float64 `json:"addBudgetUsd"`
	Reason       string  `json:"reason"`
}

// PromoCode models a row in `promo_codes`.
type PromoCode struct {
	Code            string     `json:"code"`
	Label           string     `json:"label"`
	PlanTier        string     `json:"planTier"`
	DiscountPercent int        `json:"discountPercent"`
	BonusCredits    int        `json:"bonusCredits"`
	MaxUses         int        `json:"maxUses"`
	UsesCount       int        `json:"usesCount"`
	Active          bool       `json:"active"`
	ExpiresAt       *time.Time `json:"expiresAt,omitempty"`
	CreatedBy       string     `json:"createdBy"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
}

// PromoInput defines fields for creating a promo code.
type PromoInput struct {
	Code            string     `json:"code"`
	Label           string     `json:"label"`
	PlanTier        string     `json:"planTier"`
	DiscountPercent int        `json:"discountPercent"`
	BonusCredits    int        `json:"bonusCredits"`
	MaxUses         int        `json:"maxUses"`
	Active          *bool      `json:"active,omitempty"`
	ExpiresAt       *time.Time `json:"expiresAt,omitempty"`
}

// PromoPatch defines partial fields for updating a promo code.
type PromoPatch struct {
	Label           *string    `json:"label,omitempty"`
	PlanTier        *string    `json:"planTier,omitempty"`
	DiscountPercent *int       `json:"discountPercent,omitempty"`
	BonusCredits    *int       `json:"bonusCredits,omitempty"`
	MaxUses         *int       `json:"maxUses,omitempty"`
	Active          *bool      `json:"active,omitempty"`
	ExpiresAt       *time.Time `json:"expiresAt,omitempty"`
}

// CannedMacro represents a reusable support response template for Admin HQ Tickets Kanban.
type CannedMacro struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Category string `json:"category"`
	Body     string `json:"body"`
}

// TeamAdmin represents an admin staff member in the 4-tier RBAC registry.
type TeamAdmin struct {
	ID          string    `json:"id"`
	UserID      string    `json:"userId,omitempty"`
	Email       string    `json:"email"`
	DisplayName string    `json:"displayName"`
	Role        string    `json:"role"`
	Status      string    `json:"status"`
	IsFounder   bool      `json:"isFounder"`
	Notes       string    `json:"notes,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

// TeamAdminInput defines fields for adding a team member to Admin HQ.
type TeamAdminInput struct {
	UserID      string `json:"userId,omitempty"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Role        string `json:"role"`
	Notes       string `json:"notes,omitempty"`
}

// TeamAdminPatch defines partial mutations on a team admin record.
type TeamAdminPatch struct {
	DisplayName *string `json:"displayName,omitempty"`
	Role        *string `json:"role,omitempty"`
	Status      *string `json:"status,omitempty"`
	Notes       *string `json:"notes,omitempty"`
}

// RBACRoleSummary documents permissions of each of the 4 Admin HQ RBAC tiers.
type RBACRoleSummary struct {
	Role        string   `json:"role"`
	Label       string   `json:"label"`
	Permissions []string `json:"permissions"`
}

// ThemeDefaults models global platform theme & accessibility defaults (`theme_defaults`).
type ThemeDefaults struct {
	Appearance         string     `json:"appearance"`
	VisionMode         string     `json:"visionMode"`
	UIScale            float64    `json:"uiScale"`
	ReducedMotion      bool       `json:"reducedMotion"`
	HighContrastLabels bool       `json:"highContrastLabels"`
	UpdatedBy          string     `json:"updatedBy,omitempty"`
	UpdatedAt          *time.Time `json:"updatedAt,omitempty"`
}

// QACleanupResult summarizes a QA / test user cleanup run.
type QACleanupResult struct {
	OK             bool      `json:"ok"`
	DeletedUsers   int       `json:"deletedUsers"`
	DeletedLobbies int       `json:"deletedLobbies"`
	DeletedTickets int       `json:"deletedTickets"`
	Message        string    `json:"message"`
	CleanedAt      time.Time `json:"cleanedAt"`
}

// ValidatePromoCode canonicalizes and validates a promo code slug.
func ValidatePromoCode(raw string) (string, error) {
	code := strings.ToUpper(strings.TrimSpace(raw))
	if !promoCodeRegex.MatchString(code) {
		return "", fmt.Errorf("%w: promo code must be 3-40 uppercase alphanumeric/_/- chars", ErrInvalidInput)
	}
	return code, nil
}

// ValidateThemeDefaults validates and normalizes ThemeDefaults.
func ValidateThemeDefaults(in ThemeDefaults) (ThemeDefaults, error) {
	app := strings.ToLower(strings.TrimSpace(in.Appearance))
	switch app {
	case "deep_space", "cosmic_slate", "obsidian_void", "solar_alabaster", "high_contrast_ink":
		in.Appearance = app
	default:
		return ThemeDefaults{}, fmt.Errorf("%w: unsupported appearance %q", ErrInvalidInput, in.Appearance)
	}
	vis := strings.ToLower(strings.TrimSpace(in.VisionMode))
	switch vis {
	case "", "default":
		in.VisionMode = "default"
	case "okabe_ito", "deuteranopia", "tritanopia", "high_contrast":
		in.VisionMode = vis
	default:
		return ThemeDefaults{}, fmt.Errorf("%w: unsupported visionMode %q", ErrInvalidInput, in.VisionMode)
	}
	if in.UIScale == 0 {
		in.UIScale = 1.0
	}
	if in.UIScale < 0.85 || in.UIScale > 1.35 {
		return ThemeDefaults{}, fmt.Errorf("%w: uiScale must be between 0.85 and 1.35", ErrInvalidInput)
	}
	return in, nil
}

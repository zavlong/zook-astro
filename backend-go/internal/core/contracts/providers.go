package contracts

import (
	"context"
	"strings"
	"time"
)

// Capability kill-switch states.
const (
	CapabilityGA       = "GA"
	CapabilityBeta     = "BETA"
	CapabilityDisabled = "DISABLED"
)

// NormalizeCapabilityStatus canonicalizes ga/beta/disabled values to GA/BETA/DISABLED.
func NormalizeCapabilityStatus(raw string) (string, bool) {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case CapabilityGA:
		return CapabilityGA, true
	case CapabilityBeta:
		return CapabilityBeta, true
	case CapabilityDisabled:
		return CapabilityDisabled, true
	default:
		return "", false
	}
}

// Event represents an immutable cross-module domain event published on the in-process bus.
type Event struct {
	ID        string    `json:"id,omitempty"`
	Type      string    `json:"type"`
	GalaxyID  string    `json:"galaxyId,omitempty"`
	OrgID     string    `json:"orgId,omitempty"`
	ActorID   string    `json:"actorId,omitempty"`
	Payload   any       `json:"payload,omitempty"`
	Timestamp time.Time `json:"timestamp"`
}

// EventPublisher publishes domain events without coupling producers to consumers.
type EventPublisher interface {
	Publish(ctx context.Context, evt Event)
}

// SecretProvider resolves decrypted integration keys (DB vault over env fallback).
type SecretProvider interface {
	GetSecret(ctx context.Context, key string) string
	IsConfigured(key string) bool
}

// SecretView is the masked, zero-plaintext representation of an integration key.
type SecretView struct {
	Key         string     `json:"key"`
	Provider    string     `json:"provider"`
	Label       string     `json:"label"`
	Description string     `json:"description"`
	IsSecret    bool       `json:"isSecret"`
	Configured  bool       `json:"configured"`
	Source      string     `json:"source"` // database | env | none
	MaskedHint  string     `json:"maskedHint"`
	UpdatedBy   string     `json:"updatedBy,omitempty"`
	UpdatedAt   *time.Time `json:"updatedAt,omitempty"`
}

// SecretProbeResult reports the non-destructive connectivity check outcome for a provider.
type SecretProbeResult struct {
	Provider   string    `json:"provider"`
	Key        string    `json:"key"`
	Configured bool      `json:"configured"`
	OK         bool      `json:"ok"`
	Mode       string    `json:"mode"` // live | sandbox | unconfigured | error
	LatencyMs  int64     `json:"latencyMs"`
	Message    string    `json:"message"`
	CheckedAt  time.Time `json:"checkedAt"`
}

// SecretVaultAdmin exposes masked vault CRUD and live connectivity probes to Admin HQ.
type SecretVaultAdmin interface {
	SecretProvider
	ListSecretViews(ctx context.Context) ([]SecretView, error)
	SetSecret(ctx context.Context, key, plaintext, actor string) (SecretView, error)
	DeleteSecret(ctx context.Context, key, actor string) (SecretView, error)
	ProbeConnectivity(ctx context.Context, providerOrKey string) (SecretProbeResult, error)
}

// AuditEntry describes an immutable audit log record.
type AuditEntry struct {
	ID         string         `json:"id,omitempty"`
	ActorID    string         `json:"actorId"`
	ActorEmail string         `json:"actorEmail"`
	ActorRole  string         `json:"actorRole,omitempty"`
	Action     string         `json:"action"`
	TargetType string         `json:"targetType"`
	TargetID   string         `json:"targetId"`
	Details    map[string]any `json:"details,omitempty"`
	CreatedAt  time.Time      `json:"createdAt"`
}

// AuditLogger appends immutable administrative and security events.
type AuditLogger interface {
	LogAudit(ctx context.Context, entry AuditEntry) error
}

// RealtimeMessage carries an outbound WebSocket / SSE payload for multiplayer lobbies.
type RealtimeMessage struct {
	Topic     string    `json:"topic"`
	Event     string    `json:"event"`
	GalaxyID  string    `json:"galaxyId,omitempty"`
	OrgID     string    `json:"orgId,omitempty"`
	ActorID   string    `json:"actorId,omitempty"`
	Payload   any       `json:"payload,omitempty"`
	Timestamp time.Time `json:"timestamp"`
}

// RealtimeBroadcaster fans out events to connected galaxy/lobby/user realtime sessions.
type RealtimeBroadcaster interface {
	BroadcastGalaxy(ctx context.Context, galaxyID string, msg RealtimeMessage) error
	BroadcastOrg(ctx context.Context, orgID string, msg RealtimeMessage) error
	SendUser(ctx context.Context, userID string, msg RealtimeMessage) error
}

// CatalogPlan represents a pricing tier in Zook Astro's authoritative billing catalog.
type CatalogPlan struct {
	ID               string    `json:"id"`
	Name             string    `json:"name"`
	Tagline          string    `json:"tagline"`
	Badge            string    `json:"badge,omitempty"`
	MonthlyPriceUSD  float64   `json:"monthlyPriceUsd"`
	AnnualPriceUSD   float64   `json:"annualPriceUsd"`
	StripePriceID    string    `json:"stripePriceId,omitempty"`
	AnnualStripeID   string    `json:"annualStripeId,omitempty"`
	MonthlyCredits   int       `json:"monthlyCredits"`
	MonthlyBudgetUSD float64   `json:"monthlyBudgetUsd"`
	MaxGalaxies      int       `json:"maxGalaxies"`
	MaxLobbyPlayers  int       `json:"maxLobbyPlayers"`
	Recurring        bool      `json:"recurring"`
	Metered          bool      `json:"metered"`
	Features         []string  `json:"features"`
	SortOrder        int       `json:"sortOrder"`
	IsSystem         bool      `json:"isSystem"`
	Active           bool      `json:"active"`
	Archived         bool      `json:"archived"`
	UpdatedBy        string    `json:"updatedBy,omitempty"`
	UpdatedAt        time.Time `json:"updatedAt"`
}

// CatalogProvider exposes active pricing plans without coupling callers to platform/billing.
type CatalogProvider interface {
	ListActivePlans(ctx context.Context) ([]CatalogPlan, error)
	GetPlan(ctx context.Context, planID string) (CatalogPlan, bool, error)
}

// BillingCatalogAdmin extends CatalogProvider with Admin HQ plan management.
type BillingCatalogAdmin interface {
	CatalogProvider
	ListAllPlans(ctx context.Context) ([]CatalogPlan, error)
	UpsertPlan(ctx context.Context, plan CatalogPlan, actor string) (CatalogPlan, error)
	DeleteOrArchivePlan(ctx context.Context, planID, actor string) (archived bool, err error)
}

// CapabilityFlag describes a platform feature flag / runtime kill-switch.
type CapabilityFlag struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Category     string    `json:"category"`
	Description  string    `json:"description"`
	Status       string    `json:"status"` // GA | BETA | DISABLED
	RequiredTier string    `json:"requiredTier"`
	SortOrder    int       `json:"sortOrder"`
	UpdatedBy    string    `json:"updatedBy,omitempty"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

// CapabilityChecker evaluates whether a vertical module or platform feature is enabled.
type CapabilityChecker interface {
	GetCapabilityStatus(ctx context.Context, capabilityID string) string
	IsCapabilityEnabled(ctx context.Context, capabilityID string) bool
}

// TicketRecord is the cross-module support ticket DTO shared with Admin HQ Kanban.
type TicketRecord struct {
	ID            string         `json:"id"`
	TicketNumber  string         `json:"ticketNumber"`
	OrgID         string         `json:"orgId,omitempty"`
	UserID        string         `json:"userId"`
	UserEmail     string         `json:"userEmail"`
	UserName      string         `json:"userName"`
	Category      string         `json:"category"`
	Priority      string         `json:"priority"`
	Status        string         `json:"status"`
	Subject       string         `json:"subject"`
	Description   string         `json:"description"`
	Context       map[string]any `json:"context,omitempty"`
	AssignedTo    string         `json:"assignedTo"`
	MessageCount  int            `json:"messageCount"`
	CreatedAt     time.Time      `json:"createdAt"`
	UpdatedAt     time.Time      `json:"updatedAt"`
	ResolvedAt    *time.Time     `json:"resolvedAt,omitempty"`
}

// TicketMessageRecord is the full message DTO (Admin HQ sees IsInternalNote; user routes strip it).
type TicketMessageRecord struct {
	ID             string    `json:"id"`
	TicketID       string    `json:"ticketId"`
	AuthorID       string    `json:"authorId"`
	AuthorEmail    string    `json:"authorEmail"`
	AuthorName     string    `json:"authorName"`
	AuthorRole     string    `json:"authorRole"` // user | admin | system
	IsInternalNote bool      `json:"isInternalNote"`
	Body           string    `json:"body"`
	CreatedAt      time.Time `json:"createdAt"`
}

// TicketFilter filters support tickets in Admin HQ.
type TicketFilter struct {
	Status   string
	Priority string
	Category string
	Query    string
}

// TicketPatch applies triage mutations to a support ticket.
type TicketPatch struct {
	Status     *string
	Priority   *string
	AssignedTo *string
}

// TicketKanbanCounts summarizes ticket counts across Kanban columns.
type TicketKanbanCounts struct {
	Open          int `json:"open"`
	InProgress    int `json:"inProgress"`
	WaitingOnUser int `json:"waitingOnUser"`
	Resolved      int `json:"resolved"`
	Closed        int `json:"closed"`
	Total         int `json:"total"`
}

// TicketAdminProvider exposes support ticket Kanban & internal-note triage to Admin HQ.
type TicketAdminProvider interface {
	AdminListTickets(ctx context.Context, filter TicketFilter) ([]TicketRecord, TicketKanbanCounts, error)
	AdminGetTicket(ctx context.Context, ticketID string) (TicketRecord, []TicketMessageRecord, error)
	AdminUpdateTicket(ctx context.Context, actor Principal, ticketID string, patch TicketPatch) (TicketRecord, error)
	AdminReplyTicket(ctx context.Context, actor Principal, ticketID, body string, isInternalNote bool) (TicketMessageRecord, TicketRecord, error)
}

// RouteTelemetryRecorder is the low-overhead hook implemented by platform/telemetry for HTTP middleware.
type RouteTelemetryRecorder interface {
	RecordRequest(method, path string, status int, latencyMs float64)
}

// SystemHealthProvider returns windowed Go runtime, HTTP latency, and PG diagnostics for Admin HQ.
type SystemHealthProvider interface {
	SystemHealthSnapshot(ctx context.Context, window string) (any, error)
}

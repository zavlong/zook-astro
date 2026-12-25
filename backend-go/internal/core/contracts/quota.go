package contracts

import (
	"context"
	"time"
)

// USD budget circuit-breaker states at <70% (ok), >=70% (warn), >=85% (throttle), >=100% (blocked).
const (
	BudgetStateOK       = "ok"
	BudgetStateWarn     = "warn"
	BudgetStateThrottle = "throttle"
	BudgetStateBlocked  = "blocked"
)

// QuotaStatus reports current unit and USD budget posture for a user or org.
type QuotaStatus struct {
	SubjectID       string    `json:"subjectId"`
	OrgID           string    `json:"orgId,omitempty"`
	UserID          string    `json:"userId,omitempty"`
	LimitUnits      int       `json:"limitUnits"`
	UsedUnits       int       `json:"usedUnits"`
	ReservedUnits   int       `json:"reservedUnits"`
	RemainingUnits  int       `json:"remainingUnits"`
	BudgetCapUSD    float64   `json:"budgetCapUsd"`
	SpentUSD        float64   `json:"spentUsd"`
	ReservedUSD     float64   `json:"reservedUsd"`
	RemainingUSD    float64   `json:"remainingUsd"`
	UsedPct         float64   `json:"usedPct"`
	BudgetState     string    `json:"budgetState"`
	ThrottleDelayMs int       `json:"throttleDelayMs"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

// QuotaReserveRequest describes a pre-execution quota & USD budget reservation.
type QuotaReserveRequest struct {
	SubjectID      string  `json:"subjectId"`
	OrgID          string  `json:"orgId,omitempty"`
	UserID         string  `json:"userId,omitempty"`
	IdempotencyKey string  `json:"idempotencyKey,omitempty"`
	Operation      string  `json:"operation"`
	Model          string  `json:"model,omitempty"`
	Units          int     `json:"units"`
	EstimatedUSD   float64 `json:"estimatedUsd"`
}

// QuotaReservation represents an active held quota/budget reservation that must
// later be committed or refunded.
type QuotaReservation struct {
	ReservationID   string      `json:"reservationId"`
	SubjectID       string      `json:"subjectId"`
	OrgID           string      `json:"orgId,omitempty"`
	UserID          string      `json:"userId,omitempty"`
	IdempotencyKey  string      `json:"idempotencyKey,omitempty"`
	Operation       string      `json:"operation"`
	Model           string      `json:"model,omitempty"`
	ReservedUnits   int         `json:"reservedUnits"`
	ReservedUSD     float64     `json:"reservedUsd"`
	BudgetState     string      `json:"budgetState"`
	UsedPct         float64     `json:"usedPct"`
	ThrottleDelayMs int         `json:"throttleDelayMs"`
	CreatedAt       time.Time   `json:"createdAt"`
	StatusAfter     QuotaStatus `json:"statusAfter"`
}

// QuotaGuard enforces per-user/org AI & generation quotas with 70%/85%/100%
// USD budget circuit breakers and reserve/commit/refund semantics.
type QuotaGuard interface {
	GetStatus(ctx context.Context, subjectID string) (QuotaStatus, error)
	GrantCredits(ctx context.Context, subjectID, action string, units int, addBudgetUSD float64, idempotencyKey string) (QuotaStatus, error)
	Reserve(ctx context.Context, req QuotaReserveRequest) (QuotaReservation, error)
	Commit(ctx context.Context, reservationID string, actualUnits int, actualUSD float64) (QuotaStatus, error)
	Refund(ctx context.Context, reservationID string, reason string) (QuotaStatus, error)
}

// AIUsageRecord captures token and USD cost telemetry for AI invocations.
type AIUsageRecord struct {
	SubjectID    string    `json:"subjectId"`
	OrgID        string    `json:"orgId,omitempty"`
	UserID       string    `json:"userId,omitempty"`
	Operation    string    `json:"operation"`
	Provider     string    `json:"provider"`
	Model        string    `json:"model"`
	InputTokens  int64     `json:"inputTokens"`
	OutputTokens int64     `json:"outputTokens"`
	CostUSD      float64   `json:"costUsd"`
	LatencyMs    int       `json:"latencyMs"`
	OccurredAt   time.Time `json:"occurredAt"`
}

// AIUsageRecorder records AI spend without coupling vertical modules to quota/telemetry.
type AIUsageRecorder interface {
	RecordAIUsage(ctx context.Context, rec AIUsageRecord) error
}

// AISpendByModel summarizes AI spend grouped by model/provider.
type AISpendByModel struct {
	Model        string  `json:"model"`
	Provider     string  `json:"provider,omitempty"`
	Calls        int     `json:"calls"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	TotalTokens  int64   `json:"totalTokens"`
	CostUSD      float64 `json:"costUsd"`
	SharePct     float64 `json:"sharePct"`
}

// AISpendByOperation summarizes AI spend grouped by domain operation.
type AISpendByOperation struct {
	Operation    string  `json:"operation"`
	Calls        int     `json:"calls"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	CostUSD      float64 `json:"costUsd"`
}

// AISpendDailyPoint summarizes one UTC calendar day of AI spend.
type AISpendDailyPoint struct {
	Date         string  `json:"date"`
	Calls        int     `json:"calls"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	CostUSD      float64 `json:"costUsd"`
}

// AISpendSubjectRow summarizes top tenant/user AI spend relative to circuit breakers.
type AISpendSubjectRow struct {
	SubjectID    string  `json:"subjectId"`
	Calls        int     `json:"calls"`
	TotalTokens  int64   `json:"totalTokens"`
	SpentUSD     float64 `json:"spentUsd"`
	BudgetCapUSD float64 `json:"budgetCapUsd"`
	UsedPct      float64 `json:"usedPct"`
	BudgetState  string  `json:"budgetState"`
}

// AISpendReport aggregates platform-wide AI spend for Admin Center HQ.
type AISpendReport struct {
	Days              int                  `json:"days"`
	TotalCalls        int                  `json:"totalCalls"`
	TotalInputTokens  int64                `json:"totalInputTokens"`
	TotalOutputTokens int64                `json:"totalOutputTokens"`
	TotalTokens       int64                `json:"totalTokens"`
	TotalCostUSD      float64              `json:"totalCostUsd"`
	ByModel           []AISpendByModel     `json:"byModel"`
	ByOperation       []AISpendByOperation `json:"byOperation"`
	DailySeries       []AISpendDailyPoint  `json:"dailySeries"`
	TopSubjects       []AISpendSubjectRow  `json:"topSubjects"`
	GeneratedAt       time.Time            `json:"generatedAt"`
}

// AITelemetryProvider exposes aggregated AI spend breakdowns to Admin Center HQ.
type AITelemetryProvider interface {
	SummarizeAISpend(ctx context.Context, days int) (AISpendReport, error)
}

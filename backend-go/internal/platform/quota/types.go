package quota

import (
	"context"
	"errors"
	"math"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Circuit breaker thresholds expressed as percentages of BudgetCapUSD (or LimitUnits).
const (
	WarnThresholdPct     = 70.0
	ThrottleThresholdPct = 85.0
	BlockThresholdPct    = 100.0

	DefaultLimitUnits   = 25
	DefaultBudgetCapUSD = 5.00

	minThrottleDelayMs = 250
	maxThrottleDelayMs = 1500
)

var (
	// ErrBudgetExceeded indicates the 100% USD budget circuit breaker has tripped.
	ErrBudgetExceeded = errors.New("quota: USD budget cap reached (100% circuit breaker open)")
	// ErrQuotaExceeded indicates the subject's unit quota has been exhausted.
	ErrQuotaExceeded = errors.New("quota: generation unit limit exceeded")
	// ErrReservationNotFound indicates an unknown reservation ID on Commit/Refund.
	ErrReservationNotFound = errors.New("quota: reservation not found")
	// ErrInvalidAmount indicates negative units or USD amounts were supplied.
	ErrInvalidAmount = errors.New("quota: units and USD amounts must be non-negative")
	// ErrEmptySubject indicates an empty subject/user/org identifier.
	ErrEmptySubject = errors.New("quota: subjectId is required")
)

// Entry types stored in `quota_usage_ledger`.
const (
	EntryGrant   = "grant"
	EntryReserve = "reserve"
	EntryCommit  = "commit"
	EntryRefund  = "refund"
	EntryUsage   = "usage"
)

// Reservation lifecycle states.
const (
	StateReserved  = "reserved"
	StateCommitted = "committed"
	StateRefunded  = "refunded"
	StateApplied   = "applied"
)

// Policy defines the unit ceiling and USD budget cap for a user or org.
type Policy struct {
	SubjectID    string  `json:"subjectId"`
	LimitUnits   int     `json:"limitUnits"`
	BudgetCapUSD float64 `json:"budgetCapUsd"`
}

// LedgerEntry models a row in `quota_usage_ledger`.
type LedgerEntry struct {
	ID             string    `json:"id"`
	SubjectID      string    `json:"subjectId"`
	OrgID          string    `json:"orgId,omitempty"`
	UserID         string    `json:"userId,omitempty"`
	ReservationID  string    `json:"reservationId,omitempty"`
	IdempotencyKey string    `json:"idempotencyKey,omitempty"`
	EntryType      string    `json:"entryType"` // grant | reserve | commit | refund | usage
	Status         string    `json:"status"`    // reserved | committed | refunded | applied
	Operation      string    `json:"operation"`
	Provider       string    `json:"provider,omitempty"`
	Model          string    `json:"model,omitempty"`
	UnitsDelta     int       `json:"unitsDelta"`
	USDDelta       float64   `json:"usdDelta"`
	InputTokens    int64     `json:"inputTokens,omitempty"`
	OutputTokens   int64     `json:"outputTokens,omitempty"`
	Reason         string    `json:"reason,omitempty"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

// Store persists quota policies, active reservations, and `quota_usage_ledger` rows.
type Store interface {
	SetPolicy(ctx context.Context, p Policy) error
	GetPolicy(ctx context.Context, subjectID string) (Policy, error)
	GetStatus(ctx context.Context, subjectID string) (contracts.QuotaStatus, error)
	Grant(ctx context.Context, subjectID, action string, addUnits int, addBudgetUSD float64, idempotencyKey string) (contracts.QuotaStatus, error)
	Reserve(ctx context.Context, req contracts.QuotaReserveRequest) (contracts.QuotaReservation, error)
	Commit(ctx context.Context, reservationID string, actualUnits int, actualUSD float64, inputTokens, outputTokens int64) (contracts.QuotaStatus, error)
	Refund(ctx context.Context, reservationID, reason string) (contracts.QuotaStatus, error)
	RecordDirectUsage(ctx context.Context, rec contracts.AIUsageRecord) error
	ListLedger(ctx context.Context, subjectID string, limit int) ([]LedgerEntry, error)
	SummarizeAISpend(ctx context.Context, since time.Time, days int) (contracts.AISpendReport, error)
}

// EvaluateCircuitBreaker classifies usedPct into ok (<70%), warn (>=70%),
// throttle (>=85%), or blocked (>=100%), returning a deterministic backoff hint.
func EvaluateCircuitBreaker(usedPct float64) (state string, throttleDelayMs int) {
	pct := round2(usedPct)
	switch {
	case pct >= BlockThresholdPct:
		return contracts.BudgetStateBlocked, maxThrottleDelayMs
	case pct >= ThrottleThresholdPct:
		// Scale delay smoothly from 250ms at 85% up to 1500ms approaching 100%.
		ratio := (pct - ThrottleThresholdPct) / (BlockThresholdPct - ThrottleThresholdPct)
		if ratio < 0 {
			ratio = 0
		}
		if ratio > 1 {
			ratio = 1
		}
		delay := minThrottleDelayMs + int(math.Round(ratio*float64(maxThrottleDelayMs-minThrottleDelayMs)))
		return contracts.BudgetStateThrottle, delay
	case pct >= WarnThresholdPct:
		return contracts.BudgetStateWarn, 0
	default:
		return contracts.BudgetStateOK, 0
	}
}

func computeQuotaStatus(subjectID, orgID, userID string, policy Policy, usedUnits, reservedUnits int, spentUSD, reservedUSD float64, now time.Time) contracts.QuotaStatus {
	limitUnits := policy.LimitUnits
	if limitUnits <= 0 {
		limitUnits = DefaultLimitUnits
	}
	capUSD := policy.BudgetCapUSD
	if capUSD <= 0 {
		capUSD = DefaultBudgetCapUSD
	}

	remUnits := limitUnits - (usedUnits + reservedUnits)
	if remUnits < 0 {
		remUnits = 0
	}
	remUSD := round4(capUSD - (spentUSD + reservedUSD))
	if remUSD < 0 {
		remUSD = 0
	}

	var usdPct float64
	if capUSD > 0 {
		usdPct = ((spentUSD + reservedUSD) / capUSD) * 100.0
	}
	state, delayMs := EvaluateCircuitBreaker(usdPct)

	return contracts.QuotaStatus{
		SubjectID:       subjectID,
		OrgID:           orgID,
		UserID:          userID,
		LimitUnits:      limitUnits,
		UsedUnits:       usedUnits,
		ReservedUnits:   reservedUnits,
		RemainingUnits:  remUnits,
		BudgetCapUSD:    round4(capUSD),
		SpentUSD:        round4(spentUSD),
		ReservedUSD:     round4(reservedUSD),
		RemainingUSD:    remUSD,
		UsedPct:         round2(usdPct),
		BudgetState:     state,
		ThrottleDelayMs: delayMs,
		UpdatedAt:       now,
	}
}

func round2(v float64) float64 {
	return math.Round(v*100.0) / 100.0
}

func round4(v float64) float64 {
	return math.Round(v*10000.0) / 10000.0
}

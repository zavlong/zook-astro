package quota

import (
	"context"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Domain event types emitted when a subject crosses USD budget circuit-breaker tiers.
const (
	EventQuotaWarn     = "quota.budget.warn"
	EventQuotaThrottle = "quota.budget.throttle"
	EventQuotaBlocked  = "quota.budget.blocked"
)

// Service implements contracts.QuotaGuard, contracts.AIUsageRecorder, and
// contracts.AITelemetryProvider with 70%/85%/100% USD budget circuit breakers.
type Service struct {
	store     Store
	publisher contracts.EventPublisher
}

var (
	_ contracts.QuotaGuard          = (*Service)(nil)
	_ contracts.AIUsageRecorder     = (*Service)(nil)
	_ contracts.AITelemetryProvider = (*Service)(nil)
)

// NewService creates a quota and USD budget circuit-breaker service.
func NewService(store Store, publisher ...contracts.EventPublisher) *Service {
	if store == nil {
		store = NewMemoryStore(DefaultLimitUnits, DefaultBudgetCapUSD)
	}
	var pub contracts.EventPublisher
	if len(publisher) > 0 {
		pub = publisher[0]
	}
	return &Service{
		store:     store,
		publisher: pub,
	}
}

// SetPolicy sets the unit quota and USD budget cap for a user or org.
func (s *Service) SetPolicy(ctx context.Context, subjectID string, limitUnits int, budgetCapUSD float64) error {
	return s.store.SetPolicy(ctx, Policy{
		SubjectID:    subjectID,
		LimitUnits:   limitUnits,
		BudgetCapUSD: budgetCapUSD,
	})
}

// GetStatus returns current unit/USD usage and 70%/85%/100% circuit-breaker state.
func (s *Service) GetStatus(ctx context.Context, subjectID string) (contracts.QuotaStatus, error) {
	return s.store.GetStatus(ctx, subjectID)
}

// GrantCredits adds unit quota and/or USD budget allowance idempotently.
func (s *Service) GrantCredits(ctx context.Context, subjectID, action string, units int, addBudgetUSD float64, idempotencyKey string) (contracts.QuotaStatus, error) {
	return s.store.Grant(ctx, subjectID, action, units, addBudgetUSD, idempotencyKey)
}

// Reserve places a pre-execution quota and USD budget hold, enforcing 70% warn,
// 85% throttle, and 100% block circuit breakers.
func (s *Service) Reserve(ctx context.Context, req contracts.QuotaReserveRequest) (contracts.QuotaReservation, error) {
	res, err := s.store.Reserve(ctx, req)
	if err != nil {
		if err == ErrBudgetExceeded && s.publisher != nil {
			s.publisher.Publish(ctx, contracts.Event{
				Type:    EventQuotaBlocked,
				OrgID:   req.OrgID,
				ActorID: req.UserID,
				Payload: map[string]any{
					"subjectId":    req.SubjectID,
					"operation":    req.Operation,
					"estimatedUsd": req.EstimatedUSD,
				},
			})
		}
		return contracts.QuotaReservation{}, err
	}
	s.emitThresholdEvent(ctx, res.OrgID, res.UserID, res.StatusAfter)
	return res, nil
}

// Commit finalizes a reservation with actual unit and USD spend.
func (s *Service) Commit(ctx context.Context, reservationID string, actualUnits int, actualUSD float64) (contracts.QuotaStatus, error) {
	return s.CommitWithTokens(ctx, reservationID, actualUnits, actualUSD, 0, 0)
}

// CommitWithTokens finalizes a reservation with actual unit, USD, and token telemetry.
func (s *Service) CommitWithTokens(ctx context.Context, reservationID string, actualUnits int, actualUSD float64, inputTokens, outputTokens int64) (contracts.QuotaStatus, error) {
	st, err := s.store.Commit(ctx, reservationID, actualUnits, actualUSD, inputTokens, outputTokens)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	s.emitThresholdEvent(ctx, st.OrgID, st.UserID, st)
	return st, nil
}

// Refund releases a held or committed reservation back to available headroom.
func (s *Service) Refund(ctx context.Context, reservationID, reason string) (contracts.QuotaStatus, error) {
	return s.store.Refund(ctx, reservationID, reason)
}

// RecordAIUsage implements contracts.AIUsageRecorder.
func (s *Service) RecordAIUsage(ctx context.Context, rec contracts.AIUsageRecord) error {
	return s.store.RecordDirectUsage(ctx, rec)
}

// ListLedger returns recent `quota_usage_ledger` entries for subjectID.
func (s *Service) ListLedger(ctx context.Context, subjectID string, limit int) ([]LedgerEntry, error) {
	return s.store.ListLedger(ctx, subjectID, limit)
}

// SummarizeAISpend implements contracts.AITelemetryProvider for Admin Center HQ.
func (s *Service) SummarizeAISpend(ctx context.Context, days int) (contracts.AISpendReport, error) {
	if days <= 0 {
		days = 30
	}
	if days > 365 {
		days = 365
	}
	since := time.Now().UTC().AddDate(0, 0, -days)
	return s.store.SummarizeAISpend(ctx, since, days)
}

func (s *Service) emitThresholdEvent(ctx context.Context, orgID, userID string, st contracts.QuotaStatus) {
	if s.publisher == nil {
		return
	}
	var evtType string
	switch st.BudgetState {
	case contracts.BudgetStateWarn:
		evtType = EventQuotaWarn
	case contracts.BudgetStateThrottle:
		evtType = EventQuotaThrottle
	case contracts.BudgetStateBlocked:
		evtType = EventQuotaBlocked
	default:
		return
	}
	s.publisher.Publish(ctx, contracts.Event{
		Type:    evtType,
		OrgID:   orgID,
		ActorID: userID,
		Payload: st,
	})
}

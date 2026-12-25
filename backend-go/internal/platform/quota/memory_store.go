package quota

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

type subjectAccount struct {
	policy        Policy
	orgID         string
	userID        string
	usedUnits     int
	reservedUnits int
	spentUSD      float64
	reservedUSD   float64
}

type reservationState struct {
	id             string
	subjectID      string
	orgID          string
	userID         string
	idempotencyKey string
	operation      string
	model          string
	reservedUnits  int
	reservedUSD    float64
	committedUnits int
	committedUSD   float64
	status         string // reserved | committed | refunded
	createdAt      time.Time
}

// MemoryStore is a thread-safe offline-testable implementation of Store.
type MemoryStore struct {
	mu           sync.Mutex
	defaultUnits int
	defaultUSD   float64
	accounts     map[string]*subjectAccount
	reservations map[string]*reservationState
	idempRes     map[string]string
	idempGrant   map[string]bool
	ledger       []LedgerEntry
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore creates an in-memory quota store with optional default limits.
func NewMemoryStore(defaultUnits int, defaultBudgetUSD float64) *MemoryStore {
	if defaultUnits <= 0 {
		defaultUnits = DefaultLimitUnits
	}
	if defaultBudgetUSD <= 0 {
		defaultBudgetUSD = DefaultBudgetCapUSD
	}
	return &MemoryStore{
		defaultUnits: defaultUnits,
		defaultUSD:   defaultBudgetUSD,
		accounts:     make(map[string]*subjectAccount),
		reservations: make(map[string]*reservationState),
		idempRes:     make(map[string]string),
		idempGrant:   make(map[string]bool),
	}
}

func (m *MemoryStore) ensureAccountLocked(subjectID string) *subjectAccount {
	acc, ok := m.accounts[subjectID]
	if !ok {
		acc = &subjectAccount{
			policy: Policy{
				SubjectID:    subjectID,
				LimitUnits:   m.defaultUnits,
				BudgetCapUSD: m.defaultUSD,
			},
		}
		m.accounts[subjectID] = acc
	}
	return acc
}

// SetPolicy configures explicit unit and USD budget limits for subjectID.
func (m *MemoryStore) SetPolicy(_ context.Context, p Policy) error {
	subj := strings.TrimSpace(p.SubjectID)
	if subj == "" {
		return ErrEmptySubject
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	acc := m.ensureAccountLocked(subj)
	if p.LimitUnits > 0 {
		acc.policy.LimitUnits = p.LimitUnits
	}
	if p.BudgetCapUSD > 0 {
		acc.policy.BudgetCapUSD = p.BudgetCapUSD
	}
	return nil
}

// GetPolicy returns the active Policy for subjectID.
func (m *MemoryStore) GetPolicy(_ context.Context, subjectID string) (Policy, error) {
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return Policy{}, ErrEmptySubject
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.ensureAccountLocked(subj).policy, nil
}

// GetStatus returns current unit/USD usage and circuit-breaker state for subjectID.
func (m *MemoryStore) GetStatus(_ context.Context, subjectID string) (contracts.QuotaStatus, error) {
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return contracts.QuotaStatus{}, ErrEmptySubject
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	acc := m.ensureAccountLocked(subj)
	return computeQuotaStatus(subj, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, time.Now().UTC()), nil
}

// Grant adds units and/or USD budget allowance idempotently.
func (m *MemoryStore) Grant(_ context.Context, subjectID, action string, addUnits int, addBudgetUSD float64, idempotencyKey string) (contracts.QuotaStatus, error) {
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return contracts.QuotaStatus{}, ErrEmptySubject
	}
	if addUnits < 0 || addBudgetUSD < 0 {
		return contracts.QuotaStatus{}, ErrInvalidAmount
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	acc := m.ensureAccountLocked(subj)
	now := time.Now().UTC()
	idem := strings.TrimSpace(idempotencyKey)
	if idem != "" {
		key := subj + "::grant::" + idem
		if m.idempGrant[key] {
			return computeQuotaStatus(subj, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now), nil
		}
		m.idempGrant[key] = true
	}

	acc.policy.LimitUnits += addUnits
	acc.policy.BudgetCapUSD = round4(acc.policy.BudgetCapUSD + addBudgetUSD)
	m.ledger = append(m.ledger, LedgerEntry{
		ID:             uuid.NewString(),
		SubjectID:      subj,
		IdempotencyKey: idem,
		EntryType:      EntryGrant,
		Status:         StateApplied,
		Operation:      strings.TrimSpace(action),
		UnitsDelta:     addUnits,
		USDDelta:       addBudgetUSD,
		CreatedAt:      now,
		UpdatedAt:      now,
	})
	return computeQuotaStatus(subj, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now), nil
}

// Reserve atomically checks unit quota and the 100% USD budget circuit breaker
// before placing a hold.
func (m *MemoryStore) Reserve(_ context.Context, req contracts.QuotaReserveRequest) (contracts.QuotaReservation, error) {
	subj := strings.TrimSpace(req.SubjectID)
	if subj == "" {
		subj = strings.TrimSpace(req.OrgID)
	}
	if subj == "" {
		subj = strings.TrimSpace(req.UserID)
	}
	if subj == "" {
		return contracts.QuotaReservation{}, ErrEmptySubject
	}
	if req.Units < 0 || req.EstimatedUSD < 0 {
		return contracts.QuotaReservation{}, ErrInvalidAmount
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	acc := m.ensureAccountLocked(subj)
	if req.OrgID != "" {
		acc.orgID = strings.TrimSpace(req.OrgID)
	}
	if req.UserID != "" {
		acc.userID = strings.TrimSpace(req.UserID)
	}
	now := time.Now().UTC()

	idem := strings.TrimSpace(req.IdempotencyKey)
	if idem != "" {
		if existingID, ok := m.idempRes[subj+"::res::"+idem]; ok {
			if existing, exists := m.reservations[existingID]; exists {
				st := computeQuotaStatus(subj, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now)
				return contracts.QuotaReservation{
					ReservationID:   existing.id,
					SubjectID:       subj,
					OrgID:           existing.orgID,
					UserID:          existing.userID,
					IdempotencyKey:  idem,
					Operation:       existing.operation,
					Model:           existing.model,
					ReservedUnits:   existing.reservedUnits,
					ReservedUSD:     existing.reservedUSD,
					BudgetState:     st.BudgetState,
					UsedPct:         st.UsedPct,
					ThrottleDelayMs: st.ThrottleDelayMs,
					CreatedAt:       existing.createdAt,
					StatusAfter:     st,
				}, nil
			}
		}
	}

	currentStatus := computeQuotaStatus(subj, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now)
	if currentStatus.BudgetState == contracts.BudgetStateBlocked {
		return contracts.QuotaReservation{}, ErrBudgetExceeded
	}
	if round4(acc.spentUSD+acc.reservedUSD+req.EstimatedUSD) > round4(acc.policy.BudgetCapUSD) && req.EstimatedUSD > 0 {
		return contracts.QuotaReservation{}, ErrBudgetExceeded
	}
	if acc.usedUnits+acc.reservedUnits+req.Units > acc.policy.LimitUnits && req.Units > 0 {
		return contracts.QuotaReservation{}, ErrQuotaExceeded
	}

	resID := "qres-" + uuid.NewString()
	acc.reservedUnits += req.Units
	acc.reservedUSD = round4(acc.reservedUSD + req.EstimatedUSD)

	rs := &reservationState{
		id:             resID,
		subjectID:      subj,
		orgID:          strings.TrimSpace(req.OrgID),
		userID:         strings.TrimSpace(req.UserID),
		idempotencyKey: idem,
		operation:      strings.TrimSpace(req.Operation),
		model:          strings.TrimSpace(req.Model),
		reservedUnits:  req.Units,
		reservedUSD:    round4(req.EstimatedUSD),
		status:         StateReserved,
		createdAt:      now,
	}
	m.reservations[resID] = rs
	if idem != "" {
		m.idempRes[subj+"::res::"+idem] = resID
	}

	m.ledger = append(m.ledger, LedgerEntry{
		ID:             uuid.NewString(),
		SubjectID:      subj,
		OrgID:          rs.orgID,
		UserID:         rs.userID,
		ReservationID:  resID,
		IdempotencyKey: idem,
		EntryType:      EntryReserve,
		Status:         StateReserved,
		Operation:      rs.operation,
		Model:          rs.model,
		UnitsDelta:     req.Units,
		USDDelta:       rs.reservedUSD,
		CreatedAt:      now,
		UpdatedAt:      now,
	})

	after := computeQuotaStatus(subj, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now)
	return contracts.QuotaReservation{
		ReservationID:   resID,
		SubjectID:       subj,
		OrgID:           rs.orgID,
		UserID:          rs.userID,
		IdempotencyKey:  idem,
		Operation:       rs.operation,
		Model:           rs.model,
		ReservedUnits:   req.Units,
		ReservedUSD:     rs.reservedUSD,
		BudgetState:     after.BudgetState,
		UsedPct:         after.UsedPct,
		ThrottleDelayMs: after.ThrottleDelayMs,
		CreatedAt:       now,
		StatusAfter:     after,
	}, nil
}

// Commit finalizes a reservation with actual unit/USD/token consumption, releasing unused held headroom.
func (m *MemoryStore) Commit(_ context.Context, reservationID string, actualUnits int, actualUSD float64, inputTokens, outputTokens int64) (contracts.QuotaStatus, error) {
	if actualUnits < 0 || actualUSD < 0 {
		return contracts.QuotaStatus{}, ErrInvalidAmount
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	rs, ok := m.reservations[strings.TrimSpace(reservationID)]
	if !ok {
		return contracts.QuotaStatus{}, ErrReservationNotFound
	}
	acc := m.ensureAccountLocked(rs.subjectID)
	now := time.Now().UTC()

	if rs.status == StateCommitted || rs.status == StateRefunded {
		return computeQuotaStatus(rs.subjectID, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now), nil
	}

	acc.reservedUnits -= rs.reservedUnits
	if acc.reservedUnits < 0 {
		acc.reservedUnits = 0
	}
	acc.reservedUSD = round4(acc.reservedUSD - rs.reservedUSD)
	if acc.reservedUSD < 0 {
		acc.reservedUSD = 0
	}

	acc.usedUnits += actualUnits
	acc.spentUSD = round4(acc.spentUSD + actualUSD)
	rs.committedUnits = actualUnits
	rs.committedUSD = round4(actualUSD)
	rs.status = StateCommitted

	m.ledger = append(m.ledger, LedgerEntry{
		ID:            uuid.NewString(),
		SubjectID:     rs.subjectID,
		OrgID:         rs.orgID,
		UserID:        rs.userID,
		ReservationID: rs.id,
		EntryType:     EntryCommit,
		Status:        StateCommitted,
		Operation:     rs.operation,
		Model:         rs.model,
		UnitsDelta:    actualUnits,
		USDDelta:      rs.committedUSD,
		InputTokens:   inputTokens,
		OutputTokens:  outputTokens,
		CreatedAt:     now,
		UpdatedAt:     now,
	})
	return computeQuotaStatus(rs.subjectID, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now), nil
}

// Refund releases a held reservation (or reverses a committed reservation) back to available balance.
func (m *MemoryStore) Refund(_ context.Context, reservationID, reason string) (contracts.QuotaStatus, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	rs, ok := m.reservations[strings.TrimSpace(reservationID)]
	if !ok {
		return contracts.QuotaStatus{}, ErrReservationNotFound
	}
	acc := m.ensureAccountLocked(rs.subjectID)
	now := time.Now().UTC()

	if rs.status == StateRefunded {
		return computeQuotaStatus(rs.subjectID, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now), nil
	}

	var refundUnits int
	var refundUSD float64
	if rs.status == StateReserved {
		refundUnits = rs.reservedUnits
		refundUSD = rs.reservedUSD
		acc.reservedUnits -= rs.reservedUnits
		if acc.reservedUnits < 0 {
			acc.reservedUnits = 0
		}
		acc.reservedUSD = round4(acc.reservedUSD - rs.reservedUSD)
		if acc.reservedUSD < 0 {
			acc.reservedUSD = 0
		}
	} else if rs.status == StateCommitted {
		refundUnits = rs.committedUnits
		refundUSD = rs.committedUSD
		acc.usedUnits -= rs.committedUnits
		if acc.usedUnits < 0 {
			acc.usedUnits = 0
		}
		acc.spentUSD = round4(acc.spentUSD - rs.committedUSD)
		if acc.spentUSD < 0 {
			acc.spentUSD = 0
		}
	}
	rs.status = StateRefunded

	m.ledger = append(m.ledger, LedgerEntry{
		ID:            uuid.NewString(),
		SubjectID:     rs.subjectID,
		OrgID:         rs.orgID,
		UserID:        rs.userID,
		ReservationID: rs.id,
		EntryType:     EntryRefund,
		Status:        StateRefunded,
		Operation:     rs.operation,
		Model:         rs.model,
		UnitsDelta:    -refundUnits,
		USDDelta:      -refundUSD,
		Reason:        strings.TrimSpace(reason),
		CreatedAt:     now,
		UpdatedAt:     now,
	})
	return computeQuotaStatus(rs.subjectID, acc.orgID, acc.userID, acc.policy, acc.usedUnits, acc.reservedUnits, acc.spentUSD, acc.reservedUSD, now), nil
}

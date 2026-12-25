package quota

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx cleanly.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Begin(ctx context.Context) (pgx.Tx, error)
}

// PGStore persists quota reservations, commits, refunds, and AI usage in `quota_usage_ledger`.
type PGStore struct {
	db           Querier
	defaultUnits int
	defaultUSD   float64

	mu       sync.RWMutex
	policies map[string]Policy
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed quota ledger store against `quota_usage_ledger`.
func NewPGStore(db Querier, defaultUnits int, defaultBudgetUSD float64) *PGStore {
	if defaultUnits <= 0 {
		defaultUnits = DefaultLimitUnits
	}
	if defaultBudgetUSD <= 0 {
		defaultBudgetUSD = DefaultBudgetCapUSD
	}
	return &PGStore{
		db:           db,
		defaultUnits: defaultUnits,
		defaultUSD:   defaultBudgetUSD,
		policies:     make(map[string]Policy),
	}
}

// SetPolicy sets in-process fallback ceiling overrides per subject (complemented by grant rows in PG).
func (p *PGStore) SetPolicy(_ context.Context, pol Policy) error {
	subj := strings.TrimSpace(pol.SubjectID)
	if subj == "" {
		return ErrEmptySubject
	}
	if pol.LimitUnits <= 0 {
		pol.LimitUnits = p.defaultUnits
	}
	if pol.BudgetCapUSD <= 0 {
		pol.BudgetCapUSD = p.defaultUSD
	}
	p.mu.Lock()
	p.policies[subj] = pol
	p.mu.Unlock()
	return nil
}

// GetPolicy returns the baseline Policy for subjectID.
func (p *PGStore) GetPolicy(_ context.Context, subjectID string) (Policy, error) {
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return Policy{}, ErrEmptySubject
	}
	p.mu.RLock()
	pol, ok := p.policies[subj]
	p.mu.RUnlock()
	if ok {
		return pol, nil
	}
	return Policy{
		SubjectID:    subj,
		LimitUnits:   p.defaultUnits,
		BudgetCapUSD: p.defaultUSD,
	}, nil
}

func (p *PGStore) queryStatus(ctx context.Context, q pgx.Tx, subjectID string) (contracts.QuotaStatus, error) {
	basePol, err := p.GetPolicy(ctx, subjectID)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	var (
		grantUnits    int
		grantUSD      float64
		usedUnits     int
		reservedUnits int
		spentUSD      float64
		reservedUSD   float64
	)
	sql := `
		SELECT
			COALESCE(SUM(units_delta) FILTER (WHERE entry_type = 'grant'), 0),
			COALESCE(SUM(usd_delta)   FILTER (WHERE entry_type = 'grant'), 0)::float8,
			COALESCE(SUM(units_delta) FILTER (WHERE entry_type IN ('commit', 'usage', 'refund') AND status <> 'reserved'), 0),
			COALESCE(SUM(units_delta) FILTER (WHERE entry_type = 'reserve' AND status = 'reserved'), 0),
			COALESCE(SUM(usd_delta)   FILTER (WHERE entry_type IN ('commit', 'usage', 'refund') AND status <> 'reserved'), 0)::float8,
			COALESCE(SUM(usd_delta)   FILTER (WHERE entry_type = 'reserve' AND status = 'reserved'), 0)::float8
		FROM quota_usage_ledger
		WHERE subject_id = $1
	`
	var row pgx.Row
	if q != nil {
		row = q.QueryRow(ctx, sql, subjectID)
	} else {
		row = p.db.QueryRow(ctx, sql, subjectID)
	}
	if err := row.Scan(&grantUnits, &grantUSD, &usedUnits, &reservedUnits, &spentUSD, &reservedUSD); err != nil {
		return contracts.QuotaStatus{}, err
	}
	if usedUnits < 0 {
		usedUnits = 0
	}
	if spentUSD < 0 {
		spentUSD = 0
	}
	basePol.LimitUnits += grantUnits
	basePol.BudgetCapUSD = round4(basePol.BudgetCapUSD + grantUSD)
	return computeQuotaStatus(subjectID, "", "", basePol, usedUnits, reservedUnits, spentUSD, reservedUSD, time.Now().UTC()), nil
}

// GetStatus queries `quota_usage_ledger` and computes circuit-breaker posture.
func (p *PGStore) GetStatus(ctx context.Context, subjectID string) (contracts.QuotaStatus, error) {
	if p == nil || p.db == nil {
		return contracts.QuotaStatus{}, errors.New("quota: pg store db is nil")
	}
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return contracts.QuotaStatus{}, ErrEmptySubject
	}
	return p.queryStatus(ctx, nil, subj)
}

// Grant inserts an idempotent credit/budget grant row into `quota_usage_ledger`.
func (p *PGStore) Grant(ctx context.Context, subjectID, action string, addUnits int, addBudgetUSD float64, idempotencyKey string) (contracts.QuotaStatus, error) {
	if p == nil || p.db == nil {
		return contracts.QuotaStatus{}, errors.New("quota: pg store db is nil")
	}
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return contracts.QuotaStatus{}, ErrEmptySubject
	}
	if addUnits < 0 || addBudgetUSD < 0 {
		return contracts.QuotaStatus{}, ErrInvalidAmount
	}
	now := time.Now().UTC()
	idem := strings.TrimSpace(idempotencyKey)
	if idem == "" {
		idem = uuid.NewString()
	}
	_, err := p.db.Exec(ctx, `
		INSERT INTO quota_usage_ledger (
			id, subject_id, idempotency_key, entry_type, status, operation,
			units_delta, usd_delta, created_at, updated_at
		)
		VALUES ($1, $2, $3, 'grant', 'applied', $4, $5, $6, $7, $7)
		ON CONFLICT (subject_id, idempotency_key) DO NOTHING
	`, uuid.NewString(), subj, idem, strings.TrimSpace(action), addUnits, round4(addBudgetUSD), now)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	return p.queryStatus(ctx, nil, subj)
}

// Reserve executes an atomic transaction checking the 100% USD budget circuit breaker
// and inserting a `status = 'reserved'` hold into `quota_usage_ledger`.
func (p *PGStore) Reserve(ctx context.Context, req contracts.QuotaReserveRequest) (contracts.QuotaReservation, error) {
	if p == nil || p.db == nil {
		return contracts.QuotaReservation{}, errors.New("quota: pg store db is nil")
	}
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

	tx, err := p.db.Begin(ctx)
	if err != nil {
		return contracts.QuotaReservation{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	st, err := p.queryStatus(ctx, tx, subj)
	if err != nil {
		return contracts.QuotaReservation{}, err
	}
	if st.BudgetState == contracts.BudgetStateBlocked {
		return contracts.QuotaReservation{}, ErrBudgetExceeded
	}
	if round4(st.SpentUSD+st.ReservedUSD+req.EstimatedUSD) > round4(st.BudgetCapUSD) && req.EstimatedUSD > 0 {
		return contracts.QuotaReservation{}, ErrBudgetExceeded
	}
	if st.UsedUnits+st.ReservedUnits+req.Units > st.LimitUnits && req.Units > 0 {
		return contracts.QuotaReservation{}, ErrQuotaExceeded
	}

	now := time.Now().UTC()
	resID := "qres-" + uuid.NewString()
	idem := strings.TrimSpace(req.IdempotencyKey)
	if idem == "" {
		idem = resID
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO quota_usage_ledger (
			id, subject_id, org_id, user_id, reservation_id, idempotency_key,
			entry_type, status, operation, model, units_delta, usd_delta,
			created_at, updated_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, 'reserve', 'reserved', $7, $8, $9, $10, $11, $11)
	`, uuid.NewString(), subj, strings.TrimSpace(req.OrgID), strings.TrimSpace(req.UserID),
		resID, idem, strings.TrimSpace(req.Operation), strings.TrimSpace(req.Model),
		req.Units, round4(req.EstimatedUSD), now)
	if err != nil {
		return contracts.QuotaReservation{}, err
	}

	after, err := p.queryStatus(ctx, tx, subj)
	if err != nil {
		return contracts.QuotaReservation{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return contracts.QuotaReservation{}, err
	}
	return contracts.QuotaReservation{
		ReservationID:   resID,
		SubjectID:       subj,
		OrgID:           strings.TrimSpace(req.OrgID),
		UserID:          strings.TrimSpace(req.UserID),
		IdempotencyKey:  idem,
		Operation:       strings.TrimSpace(req.Operation),
		Model:           strings.TrimSpace(req.Model),
		ReservedUnits:   req.Units,
		ReservedUSD:     round4(req.EstimatedUSD),
		BudgetState:     after.BudgetState,
		UsedPct:         after.UsedPct,
		ThrottleDelayMs: after.ThrottleDelayMs,
		CreatedAt:       now,
		StatusAfter:     after,
	}, nil
}

// Commit marks the reservation row committed and records actual units, USD, and tokens.
func (p *PGStore) Commit(ctx context.Context, reservationID string, actualUnits int, actualUSD float64, inputTokens, outputTokens int64) (contracts.QuotaStatus, error) {
	if p == nil || p.db == nil {
		return contracts.QuotaStatus{}, errors.New("quota: pg store db is nil")
	}
	if actualUnits < 0 || actualUSD < 0 {
		return contracts.QuotaStatus{}, ErrInvalidAmount
	}
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var subj, orgID, userID, status, op, model string
	err = tx.QueryRow(ctx, `
		SELECT subject_id, COALESCE(org_id, ''), COALESCE(user_id, ''), status, operation, COALESCE(model, '')
		FROM quota_usage_ledger
		WHERE reservation_id = $1 AND entry_type = 'reserve'
		FOR UPDATE
	`, strings.TrimSpace(reservationID)).Scan(&subj, &orgID, &userID, &status, &op, &model)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return contracts.QuotaStatus{}, ErrReservationNotFound
		}
		return contracts.QuotaStatus{}, err
	}
	now := time.Now().UTC()
	if status == StateReserved {
		if _, err := tx.Exec(ctx, `
			UPDATE quota_usage_ledger SET status = 'committed', updated_at = $2
			WHERE reservation_id = $1 AND entry_type = 'reserve'
		`, reservationID, now); err != nil {
			return contracts.QuotaStatus{}, err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO quota_usage_ledger (
				id, subject_id, org_id, user_id, reservation_id, idempotency_key,
				entry_type, status, operation, model, units_delta, usd_delta,
				input_tokens, output_tokens, created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, 'commit', 'committed', $7, $8, $9, $10, $11, $12, $13, $13)
		`, uuid.NewString(), subj, orgID, userID, reservationID, "commit:"+reservationID,
			op, model, actualUnits, round4(actualUSD), inputTokens, outputTokens, now); err != nil {
			return contracts.QuotaStatus{}, err
		}
	}
	after, err := p.queryStatus(ctx, tx, subj)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return contracts.QuotaStatus{}, err
	}
	return after, nil
}

// Refund releases an active reservation or appends a negative refund row for a committed reservation.
func (p *PGStore) Refund(ctx context.Context, reservationID, reason string) (contracts.QuotaStatus, error) {
	if p == nil || p.db == nil {
		return contracts.QuotaStatus{}, errors.New("quota: pg store db is nil")
	}
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var subj, orgID, userID, status, op, model string
	err = tx.QueryRow(ctx, `
		SELECT subject_id, COALESCE(org_id, ''), COALESCE(user_id, ''), status, operation, COALESCE(model, '')
		FROM quota_usage_ledger
		WHERE reservation_id = $1 AND entry_type = 'reserve'
		FOR UPDATE
	`, strings.TrimSpace(reservationID)).Scan(&subj, &orgID, &userID, &status, &op, &model)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return contracts.QuotaStatus{}, ErrReservationNotFound
		}
		return contracts.QuotaStatus{}, err
	}
	now := time.Now().UTC()
	if status == StateReserved {
		if _, err := tx.Exec(ctx, `
			UPDATE quota_usage_ledger SET status = 'refunded', updated_at = $2
			WHERE reservation_id = $1 AND entry_type = 'reserve'
		`, reservationID, now); err != nil {
			return contracts.QuotaStatus{}, err
		}
	} else if status == StateCommitted {
		var cUnits int
		var cUSD float64
		_ = tx.QueryRow(ctx, `
			SELECT COALESCE(units_delta, 0), COALESCE(usd_delta, 0)::float8
			FROM quota_usage_ledger WHERE reservation_id = $1 AND entry_type = 'commit'
		`, reservationID).Scan(&cUnits, &cUSD)
		if _, err := tx.Exec(ctx, `
			UPDATE quota_usage_ledger SET status = 'refunded', updated_at = $2
			WHERE reservation_id = $1 AND entry_type = 'reserve'
		`, reservationID, now); err != nil {
			return contracts.QuotaStatus{}, err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO quota_usage_ledger (
				id, subject_id, org_id, user_id, reservation_id, idempotency_key,
				entry_type, status, operation, model, units_delta, usd_delta,
				reason, created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, 'refund', 'refunded', $7, $8, $9, $10, $11, $12, $12)
		`, uuid.NewString(), subj, orgID, userID, reservationID, "refund:"+reservationID,
			op, model, -cUnits, -round4(cUSD), strings.TrimSpace(reason), now); err != nil {
			return contracts.QuotaStatus{}, err
		}
	}

	after, err := p.queryStatus(ctx, tx, subj)
	if err != nil {
		return contracts.QuotaStatus{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return contracts.QuotaStatus{}, err
	}
	return after, nil
}

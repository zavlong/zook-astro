package quota

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx cleanly.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Begin(ctx context.Context) (pgx.Tx, error)
}

type queryRunner interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type ledgerMeta struct {
	SubjectID      string `json:"subject_id,omitempty"`
	ReservationID  string `json:"reservation_id,omitempty"`
	IdempotencyKey string `json:"idempotency_key,omitempty"`
	Provider       string `json:"provider,omitempty"`
	Model          string `json:"model,omitempty"`
	InputTokens    int64  `json:"input_tokens,omitempty"`
	OutputTokens   int64  `json:"output_tokens,omitempty"`
	Reason         string `json:"reason,omitempty"`
}

// PGStore persists quota reservations, commits, refunds, and AI usage in `quota_usage_ledger`
// using transaction-local FORCE RLS context.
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

func (p *PGStore) withRLS(ctx context.Context, userID, orgID string, isAdmin bool, fn func(q queryRunner) error) error {
	if p == nil || p.db == nil {
		return errors.New("quota: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		uid := strings.TrimSpace(userID)
		oid := strings.TrimSpace(orgID)
		if _, err := uuid.Parse(uid); err != nil {
			uid = ""
		}
		if _, err := uuid.Parse(oid); err != nil {
			oid = ""
		}
		if uid == "" && oid == "" {
			isAdmin = true
		}
		return db.WithTenantContext(ctx, pool, uid, oid, isAdmin, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

func resolveLedgerUserAndOrg(ctx context.Context, q queryRunner, subjectID, userID, orgID string) (string, string, error) {
	uid := strings.TrimSpace(userID)
	oid := strings.TrimSpace(orgID)
	subj := strings.TrimSpace(subjectID)

	if _, err := uuid.Parse(uid); err != nil {
		uid = ""
	}
	if _, err := uuid.Parse(oid); err != nil {
		oid = ""
	}
	if uid == "" && subj != "" {
		if _, err := uuid.Parse(subj); err == nil {
			var ownerID string
			if err := q.QueryRow(ctx, `SELECT owner_user_id::text FROM orgs WHERE id = $1::uuid`, subj).Scan(&ownerID); err == nil && ownerID != "" {
				uid = ownerID
				if oid == "" {
					oid = subj
				}
			} else {
				uid = subj
			}
		}
	}
	if uid == "" && oid != "" {
		var ownerID string
		if err := q.QueryRow(ctx, `SELECT owner_user_id::text FROM orgs WHERE id = $1::uuid`, oid).Scan(&ownerID); err == nil && ownerID != "" {
			uid = ownerID
		}
	}
	if uid == "" {
		return "", oid, ErrEmptySubject
	}
	return uid, oid, nil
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

func (p *PGStore) queryStatus(ctx context.Context, q queryRunner, subjectID string) (contracts.QuotaStatus, error) {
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
			COALESCE(SUM(units)    FILTER (WHERE resource_type = 'grant'), 0),
			COALESCE(SUM(cost_usd) FILTER (WHERE resource_type = 'grant'), 0)::float8,
			COALESCE(SUM(CASE WHEN resource_type = 'refund' THEN -units ELSE units END)
			         FILTER (WHERE resource_type IN ('commit', 'usage', 'refund') AND status <> 'reserved'), 0),
			COALESCE(SUM(units)    FILTER (WHERE resource_type = 'reserve' AND status = 'reserved'), 0),
			COALESCE(SUM(CASE WHEN resource_type = 'refund' THEN -cost_usd ELSE cost_usd END)
			         FILTER (WHERE resource_type IN ('commit', 'usage', 'refund') AND status <> 'reserved'), 0)::float8,
			COALESCE(SUM(cost_usd) FILTER (WHERE resource_type = 'reserve' AND status = 'reserved'), 0)::float8
		FROM quota_usage_ledger
		WHERE COALESCE(metadata_json->>'subject_id', '') = $1
		   OR org_id::text = $1
		   OR user_id::text = $1
	`
	if err := q.QueryRow(ctx, sql, subjectID).Scan(
		&grantUnits, &grantUSD, &usedUnits, &reservedUnits, &spentUSD, &reservedUSD,
	); err != nil {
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
	subj := strings.TrimSpace(subjectID)
	if subj == "" {
		return contracts.QuotaStatus{}, ErrEmptySubject
	}
	var st contracts.QuotaStatus
	err := p.withRLS(ctx, subj, "", true, func(q queryRunner) error {
		var qErr error
		st, qErr = p.queryStatus(ctx, q, subj)
		return qErr
	})
	return st, err
}

// Grant inserts an idempotent credit/budget grant row into `quota_usage_ledger`.
func (p *PGStore) Grant(ctx context.Context, subjectID, action string, addUnits int, addBudgetUSD float64, idempotencyKey string) (contracts.QuotaStatus, error) {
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
	var st contracts.QuotaStatus
	err := p.withRLS(ctx, "", "", true, func(q queryRunner) error {
		var exists bool
		if err := q.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM quota_usage_ledger
				WHERE request_id = $1 AND resource_type = 'grant'
				  AND COALESCE(metadata_json->>'subject_id', '') = $2
			)
		`, idem, subj).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			uid, oid, err := resolveLedgerUserAndOrg(ctx, q, subj, "", "")
			if err != nil {
				return err
			}
			metaBytes, _ := json.Marshal(ledgerMeta{
				SubjectID:      subj,
				IdempotencyKey: idem,
			})
			if _, err := q.Exec(ctx, `
				INSERT INTO quota_usage_ledger (
					id, user_id, org_id, resource_type, operation, units, cost_usd,
					status, request_id, metadata_json, created_at, updated_at
				)
				VALUES ($1::uuid, $2::uuid, NULLIF($3, '')::uuid, 'grant', $4, $5, $6, 'committed', $7, $8::jsonb, $9, $9)
			`, uuid.NewString(), uid, oid, strings.TrimSpace(action), addUnits, round4(addBudgetUSD), idem, string(metaBytes), now); err != nil {
				return err
			}
		}
		var qErr error
		st, qErr = p.queryStatus(ctx, q, subj)
		return qErr
	})
	return st, err
}

// Reserve executes an atomic transaction checking the 100% USD budget circuit breaker
// and inserting a `status = 'reserved'` hold into `quota_usage_ledger`.
func (p *PGStore) Reserve(ctx context.Context, req contracts.QuotaReserveRequest) (contracts.QuotaReservation, error) {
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

	var out contracts.QuotaReservation
	err := p.withRLS(ctx, req.UserID, req.OrgID, true, func(q queryRunner) error {
		st, err := p.queryStatus(ctx, q, subj)
		if err != nil {
			return err
		}
		if st.BudgetState == contracts.BudgetStateBlocked {
			return ErrBudgetExceeded
		}
		if round4(st.SpentUSD+st.ReservedUSD+req.EstimatedUSD) > round4(st.BudgetCapUSD) && req.EstimatedUSD > 0 {
			return ErrBudgetExceeded
		}
		if st.UsedUnits+st.ReservedUnits+req.Units > st.LimitUnits && req.Units > 0 {
			return ErrQuotaExceeded
		}

		uid, oid, err := resolveLedgerUserAndOrg(ctx, q, subj, req.UserID, req.OrgID)
		if err != nil {
			return err
		}

		now := time.Now().UTC()
		resID := "qres-" + uuid.NewString()
		idem := strings.TrimSpace(req.IdempotencyKey)
		if idem == "" {
			idem = resID
		}
		metaBytes, _ := json.Marshal(ledgerMeta{
			SubjectID:      subj,
			ReservationID:  resID,
			IdempotencyKey: idem,
			Model:          strings.TrimSpace(req.Model),
		})
		if _, err := q.Exec(ctx, `
			INSERT INTO quota_usage_ledger (
				id, user_id, org_id, resource_type, operation, units, cost_usd,
				status, request_id, metadata_json, created_at, updated_at
			)
			VALUES ($1::uuid, $2::uuid, NULLIF($3, '')::uuid, 'reserve', $4, $5, $6, 'reserved', $7, $8::jsonb, $9, $9)
		`, uuid.NewString(), uid, oid, strings.TrimSpace(req.Operation), req.Units, round4(req.EstimatedUSD), resID, string(metaBytes), now); err != nil {
			return err
		}

		after, err := p.queryStatus(ctx, q, subj)
		if err != nil {
			return err
		}
		out = contracts.QuotaReservation{
			ReservationID:   resID,
			SubjectID:       subj,
			OrgID:           oid,
			UserID:          uid,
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
		}
		return nil
	})
	return out, err
}

// Commit marks the reservation row committed and records actual units, USD, and tokens.
func (p *PGStore) Commit(ctx context.Context, reservationID string, actualUnits int, actualUSD float64, inputTokens, outputTokens int64) (contracts.QuotaStatus, error) {
	if actualUnits < 0 || actualUSD < 0 {
		return contracts.QuotaStatus{}, ErrInvalidAmount
	}
	resKey := strings.TrimSpace(reservationID)
	var after contracts.QuotaStatus
	err := p.withRLS(ctx, "", "", true, func(q queryRunner) error {
		var userID, orgID, status, op string
		var metaRaw []byte
		err := q.QueryRow(ctx, `
			SELECT user_id::text, COALESCE(org_id::text, ''), status, operation, metadata_json
			FROM quota_usage_ledger
			WHERE request_id = $1 AND resource_type = 'reserve'
			FOR UPDATE
		`, resKey).Scan(&userID, &orgID, &status, &op, &metaRaw)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrReservationNotFound
			}
			return err
		}
		var meta ledgerMeta
		_ = json.Unmarshal(metaRaw, &meta)
		subj := meta.SubjectID
		if subj == "" {
			subj = userID
		}

		now := time.Now().UTC()
		if status == StateReserved {
			if _, err := q.Exec(ctx, `
				UPDATE quota_usage_ledger SET status = 'committed', updated_at = $2
				WHERE request_id = $1 AND resource_type = 'reserve'
			`, resKey, now); err != nil {
				return err
			}
			commitMeta, _ := json.Marshal(ledgerMeta{
				SubjectID:      subj,
				ReservationID:  resKey,
				IdempotencyKey: "commit:" + resKey,
				Model:          meta.Model,
				InputTokens:    inputTokens,
				OutputTokens:   outputTokens,
			})
			if _, err := q.Exec(ctx, `
				INSERT INTO quota_usage_ledger (
					id, user_id, org_id, resource_type, operation, units, cost_usd,
					status, request_id, metadata_json, created_at, updated_at
				)
				VALUES ($1::uuid, $2::uuid, NULLIF($3, '')::uuid, 'commit', $4, $5, $6, 'committed', $7, $8::jsonb, $9, $9)
			`, uuid.NewString(), userID, orgID, op, actualUnits, round4(actualUSD), "commit:"+resKey, string(commitMeta), now); err != nil {
				return err
			}
		}
		after, err = p.queryStatus(ctx, q, subj)
		return err
	})
	return after, err
}

// Refund releases an active reservation or appends a refund row for a committed reservation.
func (p *PGStore) Refund(ctx context.Context, reservationID, reason string) (contracts.QuotaStatus, error) {
	resKey := strings.TrimSpace(reservationID)
	var after contracts.QuotaStatus
	err := p.withRLS(ctx, "", "", true, func(q queryRunner) error {
		var userID, orgID, status, op string
		var metaRaw []byte
		err := q.QueryRow(ctx, `
			SELECT user_id::text, COALESCE(org_id::text, ''), status, operation, metadata_json
			FROM quota_usage_ledger
			WHERE request_id = $1 AND resource_type = 'reserve'
			FOR UPDATE
		`, resKey).Scan(&userID, &orgID, &status, &op, &metaRaw)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrReservationNotFound
			}
			return err
		}
		var meta ledgerMeta
		_ = json.Unmarshal(metaRaw, &meta)
		subj := meta.SubjectID
		if subj == "" {
			subj = userID
		}

		now := time.Now().UTC()
		if status == StateReserved {
			if _, err := q.Exec(ctx, `
				UPDATE quota_usage_ledger SET status = 'refunded', updated_at = $2
				WHERE request_id = $1 AND resource_type = 'reserve'
			`, resKey, now); err != nil {
				return err
			}
		} else if status == StateCommitted {
			var cUnits int
			var cUSD float64
			_ = q.QueryRow(ctx, `
				SELECT COALESCE(units, 0), COALESCE(cost_usd, 0)::float8
				FROM quota_usage_ledger WHERE request_id = $1 AND resource_type = 'commit'
			`, "commit:"+resKey).Scan(&cUnits, &cUSD)
			if _, err := q.Exec(ctx, `
				UPDATE quota_usage_ledger SET status = 'refunded', updated_at = $2
				WHERE request_id = $1 AND resource_type = 'reserve'
			`, resKey, now); err != nil {
				return err
			}
			refundMeta, _ := json.Marshal(ledgerMeta{
				SubjectID:      subj,
				ReservationID:  resKey,
				IdempotencyKey: "refund:" + resKey,
				Model:          meta.Model,
				Reason:         strings.TrimSpace(reason),
			})
			if _, err := q.Exec(ctx, `
				INSERT INTO quota_usage_ledger (
					id, user_id, org_id, resource_type, operation, units, cost_usd,
					status, request_id, metadata_json, created_at, updated_at
				)
				VALUES ($1::uuid, $2::uuid, NULLIF($3, '')::uuid, 'refund', $4, $5, $6, 'refunded', $7, $8::jsonb, $9, $9)
			`, uuid.NewString(), userID, orgID, op, cUnits, round4(cUSD), "refund:"+resKey, string(refundMeta), now); err != nil {
				return err
			}
		}
		after, err = p.queryStatus(ctx, q, subj)
		return err
	})
	return after, err
}

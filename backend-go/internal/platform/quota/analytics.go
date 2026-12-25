package quota

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// RecordDirectUsage appends an unreserved AI usage telemetry row and updates subject spend in memory.
func (m *MemoryStore) RecordDirectUsage(_ context.Context, rec contracts.AIUsageRecord) error {
	subj := strings.TrimSpace(rec.SubjectID)
	if subj == "" {
		subj = strings.TrimSpace(rec.OrgID)
	}
	if subj == "" {
		subj = strings.TrimSpace(rec.UserID)
	}
	if subj == "" {
		return ErrEmptySubject
	}
	ts := rec.OccurredAt.UTC()
	if rec.OccurredAt.IsZero() {
		ts = time.Now().UTC()
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	acc := m.ensureAccountLocked(subj)
	if rec.CostUSD > 0 {
		acc.spentUSD = round4(acc.spentUSD + rec.CostUSD)
	}
	m.ledger = append(m.ledger, LedgerEntry{
		ID:           uuid.NewString(),
		SubjectID:    subj,
		OrgID:        strings.TrimSpace(rec.OrgID),
		UserID:       strings.TrimSpace(rec.UserID),
		EntryType:    EntryUsage,
		Status:       StateCommitted,
		Operation:    strings.TrimSpace(rec.Operation),
		Provider:     strings.TrimSpace(rec.Provider),
		Model:        strings.TrimSpace(rec.Model),
		USDDelta:     round4(rec.CostUSD),
		InputTokens:  rec.InputTokens,
		OutputTokens: rec.OutputTokens,
		CreatedAt:    ts,
		UpdatedAt:    ts,
	})
	return nil
}

// ListLedger returns the most recent ledger rows for subjectID (newest first).
func (m *MemoryStore) ListLedger(_ context.Context, subjectID string, limit int) ([]LedgerEntry, error) {
	subj := strings.TrimSpace(subjectID)
	if limit <= 0 {
		limit = 50
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	var out []LedgerEntry
	for i := len(m.ledger) - 1; i >= 0; i-- {
		e := m.ledger[i]
		if subj == "" || e.SubjectID == subj {
			out = append(out, e)
			if len(out) >= limit {
				break
			}
		}
	}
	return out, nil
}

// SummarizeAISpend aggregates committed AI spend across models, operations, days, and top subjects.
func (m *MemoryStore) SummarizeAISpend(_ context.Context, since time.Time, days int) (contracts.AISpendReport, error) {
	m.mu.Lock()
	entries := append([]LedgerEntry(nil), m.ledger...)
	policies := make(map[string]Policy, len(m.accounts))
	for k, acc := range m.accounts {
		policies[k] = acc.policy
	}
	m.mu.Unlock()

	return buildAISpendReport(entries, policies, since, days), nil
}

// RecordDirectUsage appends an AI token/cost telemetry row to PostgreSQL `quota_usage_ledger`.
func (p *PGStore) RecordDirectUsage(ctx context.Context, rec contracts.AIUsageRecord) error {
	subj := strings.TrimSpace(rec.SubjectID)
	if subj == "" {
		subj = strings.TrimSpace(rec.OrgID)
	}
	if subj == "" {
		subj = strings.TrimSpace(rec.UserID)
	}
	if subj == "" {
		return ErrEmptySubject
	}
	ts := rec.OccurredAt.UTC()
	if rec.OccurredAt.IsZero() {
		ts = time.Now().UTC()
	}
	id := uuid.NewString()
	return p.withRLS(ctx, rec.UserID, rec.OrgID, true, func(q queryRunner) error {
		uid, oid, err := resolveLedgerUserAndOrg(ctx, q, subj, rec.UserID, rec.OrgID)
		if err != nil {
			return err
		}
		metaBytes, _ := json.Marshal(ledgerMeta{
			SubjectID:      subj,
			IdempotencyKey: id,
			Provider:       strings.TrimSpace(rec.Provider),
			Model:          strings.TrimSpace(rec.Model),
			InputTokens:    rec.InputTokens,
			OutputTokens:   rec.OutputTokens,
		})
		_, err = q.Exec(ctx, `
			INSERT INTO quota_usage_ledger (
				id, user_id, org_id, resource_type, operation, units, cost_usd,
				status, request_id, metadata_json, created_at, updated_at
			)
			VALUES ($1::uuid, $2::uuid, NULLIF($3, '')::uuid, 'usage', $4, 0, $5, 'committed', $1, $6::jsonb, $7, $7)
		`, id, uid, oid, strings.TrimSpace(rec.Operation), round4(rec.CostUSD), string(metaBytes), ts)
		return err
	})
}

// ListLedger fetches recent `quota_usage_ledger` rows ordered newest first.
func (p *PGStore) ListLedger(ctx context.Context, subjectID string, limit int) ([]LedgerEntry, error) {
	if limit <= 0 {
		limit = 50
	}
	subj := strings.TrimSpace(subjectID)
	var out []LedgerEntry
	err := p.withRLS(ctx, subj, "", true, func(q queryRunner) error {
		rows, err := q.Query(ctx, `
			SELECT
				id::text, user_id::text, COALESCE(org_id::text, ''),
				resource_type, status, operation, units, cost_usd::float8,
				COALESCE(request_id, ''), COALESCE(metadata_json, '{}'::jsonb),
				created_at, updated_at
			FROM quota_usage_ledger
			WHERE ($1 = '' OR COALESCE(metadata_json->>'subject_id', '') = $1 OR org_id::text = $1 OR user_id::text = $1)
			ORDER BY created_at DESC
			LIMIT $2
		`, subj, limit)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var e LedgerEntry
			var metaRaw []byte
			if err := rows.Scan(
				&e.ID, &e.UserID, &e.OrgID,
				&e.EntryType, &e.Status, &e.Operation, &e.UnitsDelta, &e.USDDelta,
				&e.IdempotencyKey, &metaRaw, &e.CreatedAt, &e.UpdatedAt,
			); err != nil {
				return err
			}
			var meta ledgerMeta
			_ = json.Unmarshal(metaRaw, &meta)
			e.SubjectID = meta.SubjectID
			if e.SubjectID == "" {
				e.SubjectID = e.UserID
			}
			e.ReservationID = meta.ReservationID
			e.Provider = meta.Provider
			e.Model = meta.Model
			e.InputTokens = meta.InputTokens
			e.OutputTokens = meta.OutputTokens
			e.Reason = meta.Reason
			if e.EntryType == EntryRefund {
				e.UnitsDelta = -e.UnitsDelta
				e.USDDelta = -e.USDDelta
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}

// SummarizeAISpend aggregates committed AI spend from `quota_usage_ledger` since cutoff.
func (p *PGStore) SummarizeAISpend(ctx context.Context, since time.Time, days int) (contracts.AISpendReport, error) {
	var entries []LedgerEntry
	err := p.withRLS(ctx, "", "", true, func(q queryRunner) error {
		rows, err := q.Query(ctx, `
			SELECT
				id::text, user_id::text, COALESCE(org_id::text, ''),
				resource_type, status, operation, units, cost_usd::float8,
				COALESCE(metadata_json, '{}'::jsonb), created_at
			FROM quota_usage_ledger
			WHERE resource_type IN ('commit', 'usage')
			  AND created_at >= $1
		`, since)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var e LedgerEntry
			var metaRaw []byte
			if err := rows.Scan(
				&e.ID, &e.UserID, &e.OrgID,
				&e.EntryType, &e.Status, &e.Operation, &e.UnitsDelta, &e.USDDelta,
				&metaRaw, &e.CreatedAt,
			); err != nil {
				return err
			}
			var meta ledgerMeta
			_ = json.Unmarshal(metaRaw, &meta)
			e.SubjectID = meta.SubjectID
			if e.SubjectID == "" {
				e.SubjectID = e.UserID
			}
			e.Provider = meta.Provider
			e.Model = meta.Model
			e.InputTokens = meta.InputTokens
			e.OutputTokens = meta.OutputTokens
			entries = append(entries, e)
		}
		return rows.Err()
	})
	if err != nil {
		return contracts.AISpendReport{}, err
	}
	p.mu.RLock()
	polCopy := make(map[string]Policy, len(p.policies))
	for k, v := range p.policies {
		polCopy[k] = v
	}
	p.mu.RUnlock()
	return buildAISpendReport(entries, polCopy, since, days), nil
}

func buildAISpendReport(entries []LedgerEntry, policies map[string]Policy, since time.Time, days int) contracts.AISpendReport {
	byModel := make(map[string]*contracts.AISpendByModel)
	byOp := make(map[string]*contracts.AISpendByOperation)
	byDay := make(map[string]*contracts.AISpendDailyPoint)
	bySubj := make(map[string]*contracts.AISpendSubjectRow)

	var totCalls int
	var totIn, totOut int64
	var totUSD float64

	for _, e := range entries {
		if (e.EntryType != EntryCommit && e.EntryType != EntryUsage) || e.CreatedAt.Before(since) {
			continue
		}
		totCalls++
		totIn += e.InputTokens
		totOut += e.OutputTokens
		totUSD = round4(totUSD + e.USDDelta)

		modelKey := e.Model
		if modelKey == "" {
			modelKey = "default"
		}
		bm := byModel[modelKey]
		if bm == nil {
			bm = &contracts.AISpendByModel{Model: modelKey, Provider: e.Provider}
			byModel[modelKey] = bm
		}
		bm.Calls++
		bm.InputTokens += e.InputTokens
		bm.OutputTokens += e.OutputTokens
		bm.TotalTokens += e.InputTokens + e.OutputTokens
		bm.CostUSD = round4(bm.CostUSD + e.USDDelta)

		opKey := e.Operation
		if opKey == "" {
			opKey = "general"
		}
		bo := byOp[opKey]
		if bo == nil {
			bo = &contracts.AISpendByOperation{Operation: opKey}
			byOp[opKey] = bo
		}
		bo.Calls++
		bo.InputTokens += e.InputTokens
		bo.OutputTokens += e.OutputTokens
		bo.CostUSD = round4(bo.CostUSD + e.USDDelta)

		dayKey := e.CreatedAt.UTC().Format("2006-01-02")
		bd := byDay[dayKey]
		if bd == nil {
			bd = &contracts.AISpendDailyPoint{Date: dayKey}
			byDay[dayKey] = bd
		}
		bd.Calls++
		bd.InputTokens += e.InputTokens
		bd.OutputTokens += e.OutputTokens
		bd.CostUSD = round4(bd.CostUSD + e.USDDelta)

		bs := bySubj[e.SubjectID]
		if bs == nil {
			capUSD := DefaultBudgetCapUSD
			if p, ok := policies[e.SubjectID]; ok && p.BudgetCapUSD > 0 {
				capUSD = p.BudgetCapUSD
			}
			bs = &contracts.AISpendSubjectRow{SubjectID: e.SubjectID, BudgetCapUSD: capUSD}
			bySubj[e.SubjectID] = bs
		}
		bs.Calls++
		bs.TotalTokens += e.InputTokens + e.OutputTokens
		bs.SpentUSD = round4(bs.SpentUSD + e.USDDelta)
	}

	models := make([]contracts.AISpendByModel, 0, len(byModel))
	for _, v := range byModel {
		if totUSD > 0 {
			v.SharePct = round2((v.CostUSD / totUSD) * 100.0)
		}
		models = append(models, *v)
	}
	sort.Slice(models, func(i, j int) bool { return models[i].CostUSD > models[j].CostUSD })

	ops := make([]contracts.AISpendByOperation, 0, len(byOp))
	for _, v := range byOp {
		ops = append(ops, *v)
	}
	sort.Slice(ops, func(i, j int) bool { return ops[i].CostUSD > ops[j].CostUSD })

	daily := make([]contracts.AISpendDailyPoint, 0, len(byDay))
	for _, v := range byDay {
		daily = append(daily, *v)
	}
	sort.Slice(daily, func(i, j int) bool { return daily[i].Date < daily[j].Date })

	subjects := make([]contracts.AISpendSubjectRow, 0, len(bySubj))
	for _, v := range bySubj {
		if v.BudgetCapUSD > 0 {
			v.UsedPct = round2((v.SpentUSD / v.BudgetCapUSD) * 100.0)
		}
		v.BudgetState, _ = EvaluateCircuitBreaker(v.UsedPct)
		subjects = append(subjects, *v)
	}
	sort.Slice(subjects, func(i, j int) bool { return subjects[i].SpentUSD > subjects[j].SpentUSD })

	return contracts.AISpendReport{
		Days:              days,
		TotalCalls:        totCalls,
		TotalInputTokens:  totIn,
		TotalOutputTokens: totOut,
		TotalTokens:       totIn + totOut,
		TotalCostUSD:      totUSD,
		ByModel:           models,
		ByOperation:       ops,
		DailySeries:       daily,
		TopSubjects:       subjects,
		GeneratedAt:       time.Now().UTC(),
	}
}

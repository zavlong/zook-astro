package quota

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

func TestCircuitBreakers70Warn85Throttle100BlockAndReserveCommitRefund(t *testing.T) {
	ctx := context.Background()
	bus := eventbus.New()

	var warnEvents, throttleEvents, blockEvents atomic.Int32
	bus.Subscribe(EventQuotaWarn, func(_ context.Context, _ eventbus.Event) { warnEvents.Add(1) })
	bus.Subscribe(EventQuotaThrottle, func(_ context.Context, _ eventbus.Event) { throttleEvents.Add(1) })
	bus.Subscribe(EventQuotaBlocked, func(_ context.Context, _ eventbus.Event) { blockEvents.Add(1) })

	svc := NewService(NewMemoryStore(100, 10.00), bus)

	// 1. Reserve $5.00 of $10.00 (50% -> ok).
	r1, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:      "org-nebula",
		OrgID:          "org-nebula",
		UserID:         "usr-1",
		IdempotencyKey: "req-1",
		Operation:      "aimedia.planet",
		Model:          "flux-1-schnell",
		Units:          10,
		EstimatedUSD:   5.00,
	})
	if err != nil {
		t.Fatalf("Reserve 50%% failed: %v", err)
	}
	if r1.BudgetState != contracts.BudgetStateOK || r1.UsedPct != 50.0 || r1.ThrottleDelayMs != 0 {
		t.Fatalf("expected ok at 50%%, got %+v", r1)
	}

	// Idempotent duplicate Reserve returns same ReservationID without double-holding.
	dup, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:      "org-nebula",
		IdempotencyKey: "req-1",
		Units:          10,
		EstimatedUSD:   5.00,
	})
	if err != nil || dup.ReservationID != r1.ReservationID {
		t.Fatalf("expected idempotent reservation match, got dup=%+v err=%v", dup, err)
	}

	// Commit r1 at lower actual cost ($4.00 instead of $5.00 -> releases $1.00 headroom!).
	st, err := svc.CommitWithTokens(ctx, r1.ReservationID, 8, 4.00, 1200, 400)
	if err != nil {
		t.Fatalf("Commit r1: %v", err)
	}
	if st.SpentUSD != 4.00 || st.ReservedUSD != 0 || st.UsedUnits != 8 {
		t.Fatalf("unexpected status after commit: %+v", st)
	}

	// 2. Push to 70% ($4.00 + $3.00 = $7.00 / $10.00 -> warn).
	r2, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:    "org-nebula",
		OrgID:        "org-nebula",
		Operation:    "xenobiology.lore",
		Model:        "gemini-2.5-flash",
		Units:        10,
		EstimatedUSD: 3.00,
	})
	if err != nil {
		t.Fatalf("Reserve 70%% failed: %v", err)
	}
	if r2.BudgetState != contracts.BudgetStateWarn || r2.UsedPct != 70.0 || warnEvents.Load() == 0 {
		t.Fatalf("expected warn at 70%%, got state=%s pct=%v warns=%d", r2.BudgetState, r2.UsedPct, warnEvents.Load())
	}

	// 3. Push to 85% ($7.00 + $1.50 = $8.50 / $10.00 -> throttle with delay >= 250ms).
	r3, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:    "org-nebula",
		OrgID:        "org-nebula",
		Operation:    "aimedia.nebula",
		Model:        "flux-1-pro",
		Units:        10,
		EstimatedUSD: 1.50,
	})
	if err != nil {
		t.Fatalf("Reserve 85%% failed: %v", err)
	}
	if r3.BudgetState != contracts.BudgetStateThrottle || r3.ThrottleDelayMs < minThrottleDelayMs || throttleEvents.Load() == 0 {
		t.Fatalf("expected throttle at 85%%, got %+v throttles=%d", r3, throttleEvents.Load())
	}

	// 4. Attempting to exceed 100% ($8.50 + $2.00 > $10.00) must trip block circuit breaker.
	if _, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:    "org-nebula",
		OrgID:        "org-nebula",
		Operation:    "aimedia.overcap",
		Units:        5,
		EstimatedUSD: 2.00,
	}); !errors.Is(err, ErrBudgetExceeded) {
		t.Fatalf("expected ErrBudgetExceeded over 100%%, got %v", err)
	}
	if blockEvents.Load() == 0 {
		t.Fatalf("expected blocked event to be published")
	}

	// 5. Reach exact 100% ($8.50 + $1.50 = $10.00 -> post-state blocked), then any subsequent reserve blocks.
	r4, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:    "org-nebula",
		Operation:    "aimedia.exact100",
		Units:        5,
		EstimatedUSD: 1.50,
	})
	if err != nil {
		t.Fatalf("expected spending remaining $1.50 headroom to succeed, got %v", err)
	}
	if r4.BudgetState != contracts.BudgetStateBlocked || r4.UsedPct != 100.0 {
		t.Fatalf("expected post-reserve state at 100%% to be blocked, got %+v", r4)
	}
	if _, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
		SubjectID:    "org-nebula",
		Operation:    "aimedia.blocked_at_100",
		Units:        1,
		EstimatedUSD: 0.01,
	}); !errors.Is(err, ErrBudgetExceeded) {
		t.Fatalf("expected ErrBudgetExceeded when at 100%%, got %v", err)
	}

	// 6. Refund r3 ($1.50) and r4 ($1.50) -> drops back to $7.00 (70% warn) and re-opens headroom!
	_, _ = svc.Refund(ctx, r4.ReservationID, "generation_failed")
	afterRefund, err := svc.Refund(ctx, r3.ReservationID, "upstream_timeout")
	if err != nil {
		t.Fatalf("Refund r3: %v", err)
	}
	if afterRefund.UsedPct != 70.0 || afterRefund.BudgetState != contracts.BudgetStateWarn {
		t.Fatalf("expected 70%% warn after refunding $3.00, got %+v", afterRefund)
	}

	// 7. Verify AI Spend Telemetry summary.
	if err := svc.RecordAIUsage(ctx, contracts.AIUsageRecord{
		SubjectID:    "org-nebula",
		Operation:    "stargen.narrative",
		Provider:     "gemini",
		Model:        "gemini-2.5-flash",
		InputTokens:  800,
		OutputTokens: 200,
		CostUSD:      0.25,
	}); err != nil {
		t.Fatalf("RecordAIUsage: %v", err)
	}
	report, err := svc.SummarizeAISpend(ctx, 30)
	if err != nil {
		t.Fatalf("SummarizeAISpend: %v", err)
	}
	if report.TotalCalls != 2 || report.TotalCostUSD != 4.25 || report.TotalTokens != 2600 {
		t.Fatalf("unexpected AI spend report: %+v", report)
	}
}

func TestConcurrentQuotaReservationsNeverExceedCap(t *testing.T) {
	ctx := context.Background()
	svc := NewService(NewMemoryStore(10, 10.00))

	const goroutines = 30
	var allowed atomic.Int32
	var wg sync.WaitGroup
	wg.Add(goroutines)
	for i := 0; i < goroutines; i++ {
		go func(idx int) {
			defer wg.Done()
			res, err := svc.Reserve(ctx, contracts.QuotaReserveRequest{
				SubjectID:    "user-concurrent",
				IdempotencyKey: fmt.Sprintf("conc-%d", idx),
				Operation:    "aimedia.render",
				Units:        1,
				EstimatedUSD: 1.00,
			})
			if err == nil {
				allowed.Add(1)
				_, _ = svc.Commit(ctx, res.ReservationID, 1, 1.00)
			}
		}(i)
	}
	wg.Wait()

	if allowed.Load() != 10 {
		t.Fatalf("expected exactly 10 reservations allowed under $10 cap, got %d", allowed.Load())
	}
	st, _ := svc.GetStatus(ctx, "user-concurrent")
	if st.SpentUSD != 10.00 || st.UsedUnits != 10 || st.BudgetState != contracts.BudgetStateBlocked {
		t.Fatalf("unexpected final concurrent status: %+v", st)
	}
}

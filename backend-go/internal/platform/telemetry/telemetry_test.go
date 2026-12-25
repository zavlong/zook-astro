package telemetry

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

func TestCollectorWindows1H24H7DPercentilesAndMiddleware(t *testing.T) {
	now := time.Date(2026, 7, 1, 15, 0, 0, 0, time.UTC)
	col := NewCollector("staging")
	col.SetClock(func() time.Time { return now })

	// 1. Record 10 requests within 1h (9 x 200 OK at 10..90ms, 1 x 500 error at 200ms).
	for i := 1; i <= 9; i++ {
		col.RecordRequestAt(now.Add(-15*time.Minute), "GET", "/api/galaxies/550e8400-e29b-41d4-a716-446655440000", 200, float64(i*10))
	}
	col.RecordRequestAt(now.Add(-5*time.Minute), "POST", "/api/tickets/ZK-1042/messages", 500, 200.0)

	// 2. Record 5 requests 6 hours ago (inside 24h, outside 1h).
	for i := 0; i < 5; i++ {
		col.RecordRequestAt(now.Add(-6*time.Hour), "GET", "/api/billing/catalog", 200, 30.0)
	}

	// 3. Record 5 requests 3 days ago (inside 7d, outside 24h).
	for i := 0; i < 5; i++ {
		col.RecordRequestAt(now.Add(-72*time.Hour), "GET", "/api/stars/99999", 404, 50.0)
	}

	snap1h := col.Snapshot("1h")
	if snap1h.Window != Window1H || snap1h.TotalRequests != 10 || snap1h.TotalErrors != 1 || snap1h.Errors5xx != 1 {
		t.Fatalf("unexpected 1h snapshot: %+v", snap1h)
	}
	if snap1h.ErrorRatePct != 10.0 || snap1h.MaxLatencyMs != 200.0 || snap1h.P95LatencyMs != 200.0 {
		t.Fatalf("unexpected 1h latency/error stats: errPct=%v p95=%v max=%v",
			snap1h.ErrorRatePct, snap1h.P95LatencyMs, snap1h.MaxLatencyMs)
	}
	if len(snap1h.TopRoutes) != 2 || snap1h.TopRoutes[0].Route != "/api/galaxies/{id}" {
		t.Fatalf("expected dynamic UUID normalized to /api/galaxies/{id}, got %+v", snap1h.TopRoutes)
	}

	snap24h := col.Snapshot("24h")
	if snap24h.TotalRequests != 15 || snap24h.TotalErrors != 1 {
		t.Fatalf("expected 15 requests in 24h window, got %d", snap24h.TotalRequests)
	}

	snap7d := col.Snapshot("7d")
	if snap7d.TotalRequests != 20 || snap7d.TotalErrors != 6 || snap7d.Errors4xx != 5 {
		t.Fatalf("expected 20 requests & 6 errors in 7d window, got req=%d err=%d 4xx=%d",
			snap7d.TotalRequests, snap7d.TotalErrors, snap7d.Errors4xx)
	}

	// Verify Go 1.24 runtime diagnostics populated.
	if snap1h.Runtime.NumCPU < 1 || snap1h.Runtime.Goroutines < 1 || snap1h.Runtime.GoVersion == "" {
		t.Fatalf("expected live Go 1.24 runtime diagnostics, got %+v", snap1h.Runtime)
	}

	// Verify HTTP Middleware wrapping & concurrent recording under -race.
	handler := col.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte("ok"))
	}))
	var wg sync.WaitGroup
	wg.Add(16)
	for g := 0; g < 16; g++ {
		go func() {
			defer wg.Done()
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/sectors/tkt-abcdef123456", nil))
			if rec.Code != http.StatusCreated {
				t.Errorf("expected 201, got %d", rec.Code)
			}
		}()
	}
	wg.Wait()
}

type stubPoolStat struct{}

func (stubPoolStat) AcquiredConns() int32           { return 3 }
func (stubPoolStat) IdleConns() int32               { return 5 }
func (stubPoolStat) TotalConns() int32              { return 8 }
func (stubPoolStat) MaxConns() int32                { return 20 }
func (stubPoolStat) EmptyAcquireCount() int64       { return 2 }
func (stubPoolStat) AcquireDuration() time.Duration { return 1500 * time.Microsecond }

type stubPGRow struct {
	sql string
}

func (r stubPGRow) Scan(dest ...any) error {
	switch {
	case len(dest) == 4:
		*(dest[0].(*string)) = "16.4"
		*(dest[1].(*string)) = "zookastro"
		*(dest[2].(*float64)) = 3600.0
		*(dest[3].(*string)) = "100"
	case len(dest) == 1:
		*(dest[0].(*int64)) = 52428800 // 50 MB
	case len(dest) == 5:
		*(dest[0].(*int64)) = 1200 // commits
		*(dest[1].(*int64)) = 4    // rollbacks
		*(dest[2].(*int64)) = 10   // blks_read
		*(dest[3].(*int64)) = 990  // blks_hit -> 99.0% hit ratio
		*(dest[4].(*int64)) = 0
	case len(dest) == 3:
		*(dest[0].(*int)) = 3
		*(dest[1].(*int)) = 5
		*(dest[2].(*int)) = 0
	}
	return nil
}

type stubPGQuerier struct{}

func (stubPGQuerier) Query(_ context.Context, _ string, _ ...any) (pgx.Rows, error) {
	return nil, nil
}
func (stubPGQuerier) QueryRow(_ context.Context, sql string, _ ...any) pgx.Row {
	return stubPGRow{sql: sql}
}

func TestPG16DiagnosticsOfflineAndConnected(t *testing.T) {
	offline := CollectDatabaseHealth(context.Background(), nil, nil)
	if offline.Connected || offline.Engine != "in_memory" {
		t.Fatalf("expected offline in_memory fallback, got %+v", offline)
	}

	diag := CollectDatabaseHealth(context.Background(), stubPGQuerier{}, stubPoolStat{})
	if !diag.Connected || diag.ServerVersion != "16.4" || diag.CacheHitRatioPct != 99.0 || diag.DatabaseSizeMB != 50.0 {
		t.Fatalf("unexpected PG 16 diagnostics: %+v", diag)
	}
	if diag.Pool == nil || diag.Pool.TotalConns != 8 || diag.Pool.AcquireWaitMs != 1.5 {
		t.Fatalf("unexpected PG pool stats: %+v", diag.Pool)
	}
}

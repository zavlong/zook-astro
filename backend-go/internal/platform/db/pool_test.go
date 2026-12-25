package db

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestDefaultPoolOptions(t *testing.T) {
	opts := DefaultPoolOptions()
	if opts.MaxConns != 20 {
		t.Errorf("MaxConns = %d, want 20", opts.MaxConns)
	}
	if opts.MinConns != 2 {
		t.Errorf("MinConns = %d, want 2", opts.MinConns)
	}
	if opts.ConnectTimeout != 10*time.Second {
		t.Errorf("ConnectTimeout = %s, want 10s", opts.ConnectTimeout)
	}
}

func TestNewPoolAndRetryValidation(t *testing.T) {
	ctx := context.Background()

	if _, err := NewPool(ctx, "   "); err == nil {
		t.Fatal("expected error for empty DSN in NewPool")
	}
	if _, err := NewPoolWithRetry(ctx, "   ", 3, 10*time.Millisecond); err == nil {
		t.Fatal("expected error for empty DSN in NewPoolWithRetry")
	}

	start := time.Now()
	if _, err := NewPoolWithRetry(ctx, "://bad-dsn", 5, 2*time.Second); err == nil {
		t.Fatal("expected error for malformed DSN in NewPoolWithRetry")
	} else if !strings.Contains(err.Error(), "parse database URL") {
		t.Errorf("unexpected malformed DSN error: %v", err)
	}
	if elapsed := time.Since(start); elapsed > 500*time.Millisecond {
		t.Errorf("malformed DSN should fail immediately without retry backoff, took %s", elapsed)
	}

	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	start = time.Now()
	if _, err := NewPoolWithRetry(canceledCtx, "postgres://user:pass@127.0.0.1:1/db?sslmode=disable", 5, 2*time.Second); err == nil {
		t.Fatal("expected error for canceled context")
	}
	if elapsed := time.Since(start); elapsed > 500*time.Millisecond {
		t.Errorf("canceled context should return immediately, took %s", elapsed)
	}
}

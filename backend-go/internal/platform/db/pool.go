package db

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// PoolOptions tunes pgxpool connection limits and timeouts.
type PoolOptions struct {
	MaxConns          int32
	MinConns          int32
	MaxConnLifetime   time.Duration
	MaxConnIdleTime   time.Duration
	HealthCheckPeriod time.Duration
	ConnectTimeout    time.Duration
}

// DefaultPoolOptions returns production-safe pgxpool defaults.
func DefaultPoolOptions() PoolOptions {
	return PoolOptions{
		MaxConns:          20,
		MinConns:          2,
		MaxConnLifetime:   30 * time.Minute,
		MaxConnIdleTime:   5 * time.Minute,
		HealthCheckPeriod: 30 * time.Second,
		ConnectTimeout:    10 * time.Second,
	}
}

// NewPool initializes a validated pgxpool.Pool and verifies connectivity with Ping.
func NewPool(ctx context.Context, databaseURL string, opts ...PoolOptions) (*pgxpool.Pool, error) {
	dsn := strings.TrimSpace(databaseURL)
	if dsn == "" {
		return nil, errors.New("db: empty DATABASE_URL")
	}

	opt := DefaultPoolOptions()
	if len(opts) > 0 {
		o := opts[0]
		if o.MaxConns > 0 {
			opt.MaxConns = o.MaxConns
		}
		if o.MinConns >= 0 {
			opt.MinConns = o.MinConns
		}
		if o.MaxConnLifetime > 0 {
			opt.MaxConnLifetime = o.MaxConnLifetime
		}
		if o.MaxConnIdleTime > 0 {
			opt.MaxConnIdleTime = o.MaxConnIdleTime
		}
		if o.HealthCheckPeriod > 0 {
			opt.HealthCheckPeriod = o.HealthCheckPeriod
		}
		if o.ConnectTimeout > 0 {
			opt.ConnectTimeout = o.ConnectTimeout
		}
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("db: parse database URL: %w", err)
	}
	cfg.MaxConns = opt.MaxConns
	cfg.MinConns = opt.MinConns
	cfg.MaxConnLifetime = opt.MaxConnLifetime
	cfg.MaxConnIdleTime = opt.MaxConnIdleTime
	cfg.HealthCheckPeriod = opt.HealthCheckPeriod
	if cfg.ConnConfig.ConnectTimeout == 0 {
		cfg.ConnConfig.ConnectTimeout = opt.ConnectTimeout
	}

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("db: create pool: %w", err)
	}

	pingCtx, cancel := context.WithTimeout(ctx, opt.ConnectTimeout)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("db: ping database: %w", err)
	}

	return pool, nil
}

// NewPoolWithRetry initializes a pgxpool.Pool with bounded retry/backoff for
// transient VPC or cold-boot PostgreSQL startup failures. Empty or malformed
// DSNs and canceled contexts return immediately without sleeping.
func NewPoolWithRetry(ctx context.Context, databaseURL string, maxAttempts int, backoff time.Duration, opts ...PoolOptions) (*pgxpool.Pool, error) {
	dsn := strings.TrimSpace(databaseURL)
	if dsn == "" {
		return nil, errors.New("db: empty DATABASE_URL")
	}
	if _, err := pgxpool.ParseConfig(dsn); err != nil {
		return nil, fmt.Errorf("db: parse database URL: %w", err)
	}
	if maxAttempts <= 1 {
		maxAttempts = 1
	}
	if backoff <= 0 {
		backoff = time.Second
	}

	var lastErr error
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		pool, err := NewPool(ctx, dsn, opts...)
		if err == nil {
			return pool, nil
		}
		lastErr = err
		if attempt < maxAttempts {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(backoff):
			}
		}
	}
	return nil, lastErr
}

// HealthStatus summarizes PostgreSQL pool readiness and RLS runtime diagnostics.
type HealthStatus struct {
	OK              bool    `json:"ok"`
	Mode            string  `json:"mode"`
	PingLatencyMs   float64 `json:"pingLatencyMs"`
	CurrentUser     string  `json:"currentUser,omitempty"`
	CurrentDatabase string  `json:"currentDatabase,omitempty"`
	RoleBypassRLS   bool    `json:"roleBypassRls"`
	TotalConns      int32   `json:"totalConns"`
	AcquiredConns   int32   `json:"acquiredConns"`
	IdleConns       int32   `json:"idleConns"`
	MaxConns        int32   `json:"maxConns"`
	Error           string  `json:"error,omitempty"`
}

// CheckHealth probes PostgreSQL connectivity, pool utilization, and confirms
// whether the active database role holds BYPASSRLS (must be false for zook_app).
func CheckHealth(ctx context.Context, pool *pgxpool.Pool) HealthStatus {
	if pool == nil {
		return HealthStatus{
			OK:    false,
			Mode:  "offline_memory",
			Error: "database pool not configured",
		}
	}

	start := time.Now()
	probeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	stat := pool.Stat()
	out := HealthStatus{
		Mode:          "postgres",
		TotalConns:    stat.TotalConns(),
		AcquiredConns: stat.AcquiredConns(),
		IdleConns:     stat.IdleConns(),
		MaxConns:      stat.MaxConns(),
	}

	var curUser, curDB string
	var bypassRLS bool
	err := pool.QueryRow(probeCtx, `
		SELECT current_user, current_database(),
		       COALESCE((SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user), false)
	`).Scan(&curUser, &curDB, &bypassRLS)
	out.PingLatencyMs = float64(time.Since(start).Microseconds()) / 1000.0
	if err != nil {
		out.OK = false
		out.Error = err.Error()
		return out
	}

	out.OK = true
	out.CurrentUser = curUser
	out.CurrentDatabase = curDB
	out.RoleBypassRLS = bypassRLS
	return out
}

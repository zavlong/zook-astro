package telemetry

import (
	"context"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	pgDiagTimeout     = 4 * time.Second
	maxTopTables      = 12
	maxSlowQueryLimit = 10
	maxQueryPreview   = 180
)

// PGQuerier matches *pgxpool.Pool and *pgx.Conn for PostgreSQL 16 catalog diagnostics.
type PGQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PoolStatReader abstracts connection-pool metrics (e.g. from *pgxpool.Stat).
type PoolStatReader interface {
	AcquiredConns() int32
	IdleConns() int32
	TotalConns() int32
	MaxConns() int32
	EmptyAcquireCount() int64
	AcquireDuration() time.Duration
}

// PGPoolDiagnostics summarizes connection pool utilization and acquire wait contention.
type PGPoolDiagnostics struct {
	AcquiredConns     int32   `json:"acquiredConns"`
	IdleConns         int32   `json:"idleConns"`
	TotalConns        int32   `json:"totalConns"`
	MaxConns          int32   `json:"maxConns"`
	EmptyAcquireCount int64   `json:"emptyAcquireCount"`
	AcquireWaitMs     float64 `json:"acquireWaitMs"`
}

// PGTableDiagnostic captures storage size, tuple health, and scan counts for a user table.
type PGTableDiagnostic struct {
	TableName   string  `json:"tableName"`
	TotalSizeMB float64 `json:"totalSizeMb"`
	LiveRows    int64   `json:"liveRows"`
	DeadRows    int64   `json:"deadRows"`
	SeqScan     int64   `json:"seqScan"`
	IdxScan     int64   `json:"idxScan"`
}

// PGSlowQuery captures an active query running longer than 1 second (truncated safely).
type PGSlowQuery struct {
	PID          int32   `json:"pid"`
	State        string  `json:"state"`
	DurationMs   float64 `json:"durationMs"`
	QueryPreview string  `json:"queryPreview"`
}

// PGDiagnostics summarizes PostgreSQL 16 pool, buffer cache hit ratio, activity, and table stats.
type PGDiagnostics struct {
	Connected        bool                `json:"connected"`
	Engine           string              `json:"engine"`
	ServerVersion    string              `json:"serverVersion,omitempty"`
	DatabaseName     string              `json:"databaseName,omitempty"`
	DatabaseSizeMB   float64             `json:"databaseSizeMb,omitempty"`
	UptimeSec        int64               `json:"uptimeSec,omitempty"`
	MaxConnections   int                 `json:"maxConnections,omitempty"`
	ActiveConns      int                 `json:"activeConns,omitempty"`
	IdleConns        int                 `json:"idleConns,omitempty"`
	WaitingConns     int                 `json:"waitingConns,omitempty"`
	CacheHitRatioPct float64             `json:"cacheHitRatioPct,omitempty"`
	Commits          int64               `json:"commits,omitempty"`
	Rollbacks        int64               `json:"rollbacks,omitempty"`
	Deadlocks        int64               `json:"deadlocks,omitempty"`
	Pool             *PGPoolDiagnostics  `json:"pool,omitempty"`
	TopTables        []PGTableDiagnostic `json:"topTables"`
	SlowQueries      []PGSlowQuery       `json:"slowQueries"`
	Error            string              `json:"error,omitempty"`
}

// SystemHealthReport combines windowed HTTP route latency, Go 1.24 runtime, and PG 16 diagnostics.
type SystemHealthReport struct {
	Window      string                `json:"window"`
	Environment string                `json:"environment"`
	HTTP        LatencyWindowSnapshot `json:"http"`
	Runtime     GoRuntimeStats        `json:"runtime"`
	Database    PGDiagnostics         `json:"database"`
	GeneratedAt time.Time             `json:"generatedAt"`
}

// CollectDatabaseHealth inspects PostgreSQL 16 server version, buffer cache hit ratio,
// pool utilization, active/waiting sessions, slow queries, and top user tables.
// When db is nil, it returns a safe offline `in_memory` snapshot.
func CollectDatabaseHealth(ctx context.Context, db PGQuerier, pool PoolStatReader) PGDiagnostics {
	out := PGDiagnostics{
		Connected:   false,
		Engine:      "in_memory",
		TopTables:   []PGTableDiagnostic{},
		SlowQueries: []PGSlowQuery{},
	}
	if pool != nil {
		out.Pool = &PGPoolDiagnostics{
			AcquiredConns:     pool.AcquiredConns(),
			IdleConns:         pool.IdleConns(),
			TotalConns:        pool.TotalConns(),
			MaxConns:          pool.MaxConns(),
			EmptyAcquireCount: pool.EmptyAcquireCount(),
			AcquireWaitMs:     round2(float64(pool.AcquireDuration().Microseconds()) / 1000.0),
		}
	}
	if db == nil {
		return out
	}

	if ctx == nil {
		ctx = context.Background()
	}
	qCtx, cancel := context.WithTimeout(ctx, pgDiagTimeout)
	defer cancel()

	out.Engine = "postgresql"

	var serverVer, dbName, maxConnsStr string
	var uptimeSec float64
	if err := db.QueryRow(qCtx, `
		SELECT
			current_setting('server_version'),
			current_database(),
			COALESCE(EXTRACT(EPOCH FROM (now() - pg_postmaster_start_time())), 0)::float8,
			current_setting('max_connections')
	`).Scan(&serverVer, &dbName, &uptimeSec, &maxConnsStr); err != nil {
		out.Error = err.Error()
		return out
	}
	out.Connected = true
	out.ServerVersion = strings.TrimSpace(serverVer)
	out.DatabaseName = strings.TrimSpace(dbName)
	out.UptimeSec = int64(math.Round(uptimeSec))
	if mc, err := strconv.Atoi(strings.TrimSpace(maxConnsStr)); err == nil && mc > 0 {
		out.MaxConnections = mc
	}

	var dbSizeBytes int64
	if err := db.QueryRow(qCtx, `SELECT pg_database_size(current_database())`).Scan(&dbSizeBytes); err == nil && dbSizeBytes >= 0 {
		out.DatabaseSizeMB = round2(float64(dbSizeBytes) / (1024.0 * 1024.0))
	}

	var commits, rollbacks, blksRead, blksHit, deadlocks int64
	if err := db.QueryRow(qCtx, `
		SELECT
			COALESCE(xact_commit, 0),
			COALESCE(xact_rollback, 0),
			COALESCE(blks_read, 0),
			COALESCE(blks_hit, 0),
			COALESCE(deadlocks, 0)
		FROM pg_stat_database
		WHERE datname = current_database()
	`).Scan(&commits, &rollbacks, &blksRead, &blksHit, &deadlocks); err == nil {
		out.Commits = commits
		out.Rollbacks = rollbacks
		out.Deadlocks = deadlocks
		totalBlks := blksHit + blksRead
		if totalBlks > 0 {
			out.CacheHitRatioPct = round2((float64(blksHit) / float64(totalBlks)) * 100.0)
		} else {
			out.CacheHitRatioPct = 100.0
		}
	}

	_ = db.QueryRow(qCtx, `
		SELECT
			COUNT(*) FILTER (WHERE state = 'active'),
			COUNT(*) FILTER (WHERE state = 'idle'),
			COUNT(*) FILTER (WHERE state = 'active' AND wait_event_type IS NOT NULL AND wait_event_type <> 'Client')
		FROM pg_stat_activity
		WHERE datname = current_database()
	`).Scan(&out.ActiveConns, &out.IdleConns, &out.WaitingConns)

	if rows, err := db.Query(qCtx, `
		SELECT
			relname,
			ROUND(pg_total_relation_size(relid)::numeric / (1024.0 * 1024.0), 2)::float8,
			COALESCE(n_live_tup, 0),
			COALESCE(n_dead_tup, 0),
			COALESCE(seq_scan, 0),
			COALESCE(idx_scan, 0)
		FROM pg_stat_user_tables
		WHERE has_table_privilege(relid, 'SELECT')
		ORDER BY pg_total_relation_size(relid) DESC, relname ASC
		LIMIT $1
	`, maxTopTables); err == nil && rows != nil {
		for rows.Next() {
			var t PGTableDiagnostic
			if rows.Scan(&t.TableName, &t.TotalSizeMB, &t.LiveRows, &t.DeadRows, &t.SeqScan, &t.IdxScan) == nil {
				out.TopTables = append(out.TopTables, t)
			}
		}
		rows.Close()
	}

	if rows, err := db.Query(qCtx, `
		SELECT
			pid,
			COALESCE(state, ''),
			ROUND((EXTRACT(EPOCH FROM (now() - query_start)) * 1000.0)::numeric, 2)::float8,
			COALESCE(query, '')
		FROM pg_stat_activity
		WHERE datname = current_database()
		  AND state = 'active'
		  AND pid <> pg_backend_pid()
		  AND query_start IS NOT NULL
		  AND now() - query_start > interval '1 second'
		ORDER BY query_start ASC
		LIMIT $1
	`, maxSlowQueryLimit); err == nil && rows != nil {
		for rows.Next() {
			var sq PGSlowQuery
			var rawSQL string
			if rows.Scan(&sq.PID, &sq.State, &sq.DurationMs, &rawSQL) == nil {
				sq.QueryPreview = truncateSQL(rawSQL, maxQueryPreview)
				out.SlowQueries = append(out.SlowQueries, sq)
			}
		}
		rows.Close()
	}

	return out
}

// BuildSystemHealthReport combines HTTP latency window stats, Go 1.24 runtime, and PG 16 diagnostics.
func BuildSystemHealthReport(
	ctx context.Context,
	collector *Collector,
	db PGQuerier,
	pool PoolStatReader,
	window string,
) SystemHealthReport {
	var snap LatencyWindowSnapshot
	if collector != nil {
		snap = collector.Snapshot(window)
	} else {
		snap = NewCollector("development").Snapshot(window)
	}
	dbDiag := CollectDatabaseHealth(ctx, db, pool)
	return SystemHealthReport{
		Window:      snap.Window,
		Environment: snap.AppEnv,
		HTTP:        snap,
		Runtime:     snap.Runtime,
		Database:    dbDiag,
		GeneratedAt: snap.GeneratedAt,
	}
}

func truncateSQL(raw string, maxChars int) string {
	collapsed := strings.Join(strings.Fields(raw), " ")
	runes := []rune(collapsed)
	if len(runes) <= maxChars {
		return collapsed
	}
	return string(runes[:maxChars-3]) + "..."
}

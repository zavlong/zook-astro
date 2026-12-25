package migrations

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// FS embeds all SQL schema migrations so cmd/server can apply pending
// migrations automatically on startup.
//
//go:embed *.sql
var FS embed.FS

// migrationAdvisoryLockKey serializes concurrent ApplyMigrations runs across
// multiple backend replicas booting against the same PostgreSQL database.
const migrationAdvisoryLockKey int64 = 842910537

// ListFiles returns all embedded *.sql migration filenames in lexical order.
func ListFiles() ([]string, error) {
	matches, err := fs.Glob(FS, "*.sql")
	if err != nil {
		return nil, fmt.Errorf("migrations: list embedded files: %w", err)
	}
	sort.Strings(matches)
	return matches, nil
}

// ApplyMigrations connects using databaseURL (must be migration owner DSN),
// ensures `schema_migrations` exists, and idempotently applies each pending
// embedded *.sql file in lexical order inside its own transaction.
func ApplyMigrations(ctx context.Context, databaseURL string) error {
	dsn := strings.TrimSpace(databaseURL)
	if dsn == "" {
		return fmt.Errorf("migrations: empty database URL")
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return fmt.Errorf("migrations: parse database URL: %w", err)
	}
	cfg.MaxConns = 2
	cfg.MinConns = 0
	if cfg.ConnConfig.ConnectTimeout == 0 {
		cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	}

	var pool *pgxpool.Pool
	var lastErr error
	const maxAttempts = 5
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		p, err := pgxpool.NewWithConfig(ctx, cfg)
		if err == nil {
			pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			pingErr := p.Ping(pingCtx)
			cancel()
			if pingErr == nil {
				pool = p
				break
			}
			p.Close()
			err = pingErr
		}
		lastErr = err
		if attempt < maxAttempts {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Second):
			}
		}
	}
	if pool == nil {
		return fmt.Errorf("migrations: connect pool after %d attempts: %w", maxAttempts, lastErr)
	}
	defer pool.Close()

	return ApplyMigrationsWithPool(ctx, pool)
}

// ApplyMigrationsWithPool applies all pending embedded *.sql migrations using
// an existing pgxpool.Pool (connected as the migration owner role).
func ApplyMigrationsWithPool(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return fmt.Errorf("migrations: nil connection pool")
	}

	files, err := ListFiles()
	if err != nil {
		return err
	}

	conn, err := pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("migrations: acquire connection: %w", err)
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationAdvisoryLockKey); err != nil {
		return fmt.Errorf("migrations: acquire advisory lock: %w", err)
	}
	defer func() {
		_, _ = conn.Exec(context.Background(), `SELECT pg_advisory_unlock($1)`, migrationAdvisoryLockKey)
	}()

	if _, err := conn.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			filename   TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)
	`); err != nil {
		return fmt.Errorf("migrations: ensure schema_migrations table: %w", err)
	}

	applied, err := loadAppliedMigrations(ctx, conn)
	if err != nil {
		return err
	}

	skipRolePassword := shouldSkipLocalRoleMigration()

	for _, filename := range files {
		if applied[filename] {
			continue
		}

		if filename == "0002_zook_app_role.sql" && skipRolePassword {
			if _, err := conn.Exec(
				ctx,
				`INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
				filename,
			); err != nil {
				return fmt.Errorf("migrations: record skipped %s: %w", filename, err)
			}
			continue
		}

		if err := applySingleFile(ctx, conn, filename); err != nil {
			return err
		}
	}

	return nil
}

func loadAppliedMigrations(ctx context.Context, conn *pgxpool.Conn) (map[string]bool, error) {
	rows, err := conn.Query(ctx, `SELECT filename FROM schema_migrations`)
	if err != nil {
		return nil, fmt.Errorf("migrations: query applied migrations: %w", err)
	}
	defer rows.Close()

	applied := make(map[string]bool)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("migrations: scan applied migration: %w", err)
		}
		applied[name] = true
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("migrations: iterate applied migrations: %w", err)
	}
	return applied, nil
}

func applySingleFile(ctx context.Context, conn *pgxpool.Conn, filename string) error {
	sqlBytes, err := FS.ReadFile(filename)
	if err != nil {
		return fmt.Errorf("migrations: read %s: %w", filename, err)
	}

	tx, err := conn.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("migrations: begin tx for %s: %w", filename, err)
	}

	if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
		_ = tx.Rollback(ctx)
		return fmt.Errorf("migrations: execute %s: %w", filename, err)
	}

	if _, err := tx.Exec(
		ctx,
		`INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
		filename,
	); err != nil {
		_ = tx.Rollback(ctx)
		return fmt.Errorf("migrations: record %s: %w", filename, err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("migrations: commit %s: %w", filename, err)
	}
	return nil
}

func shouldSkipLocalRoleMigration() bool {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("SKIP_LOCAL_ROLE_MIGRATION")), "true") {
		return true
	}
	env := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	return env == "staging" || env == "production"
}

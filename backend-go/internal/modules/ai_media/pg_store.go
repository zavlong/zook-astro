package ai_media

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists AI media cache entries in PostgreSQL `ai_media_cache`
// using transaction-local FORCE RLS via db.WithTenantContext.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore creates a PostgreSQL-backed AI media cache store.
func NewPGStore(q Querier) *PGStore {
	return &PGStore{db: q}
}

func (p *PGStore) withTenantTx(ctx context.Context, principal contracts.Principal, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("ai_media: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithTenantContext(
			ctx,
			pool,
			strings.TrimSpace(principal.UserID),
			strings.TrimSpace(principal.OrgID),
			principal.IsPlatformAdmin(),
			func(tx pgx.Tx) error { return fn(tx) },
		)
	}
	return fn(p.db)
}

func scanCacheEntry(row pgx.Row) (CacheEntry, error) {
	var e CacheEntry
	err := row.Scan(
		&e.ID,
		&e.CacheKey,
		&e.OwnerUserID,
		&e.OrgID,
		&e.Model,
		&e.Provider,
		&e.Prompt,
		&e.AspectRatio,
		&e.MimeType,
		&e.ImageDataURL,
		&e.DurationMs,
		&e.CreatedAt,
	)
	if err != nil {
		return CacheEntry{}, err
	}
	return e, nil
}

func (p *PGStore) GetByCacheKey(ctx context.Context, principal contracts.Principal, cacheKey string) (CacheEntry, bool, error) {
	var out CacheEntry
	var found bool
	err := p.withTenantTx(ctx, principal, func(q Querier) error {
		row := q.QueryRow(ctx, `
			SELECT
				id::text, cache_key, owner_user_id::text, COALESCE(org_id::text, ''),
				model, provider, prompt, aspect_ratio, mime_type, image_data_url,
				duration_ms, created_at
			FROM ai_media_cache
			WHERE cache_key = $1
			LIMIT 1
		`, strings.TrimSpace(cacheKey))
		entry, scanErr := scanCacheEntry(row)
		if errors.Is(scanErr, pgx.ErrNoRows) {
			return nil
		}
		if scanErr != nil {
			return scanErr
		}
		out = entry
		found = true
		return nil
	})
	return out, found, err
}

func (p *PGStore) Put(ctx context.Context, principal contracts.Principal, entry CacheEntry) (CacheEntry, error) {
	var saved CacheEntry
	err := p.withTenantTx(ctx, principal, func(q Querier) error {
		row := q.QueryRow(ctx, `
			INSERT INTO ai_media_cache (
				id, cache_key, owner_user_id, org_id,
				model, provider, prompt, aspect_ratio, mime_type,
				image_data_url, duration_ms, created_at
			)
			VALUES (
				$1::uuid, $2, $3::uuid, NULLIF($4, '')::uuid,
				$5, $6, $7, $8, $9,
				$10, $11, $12
			)
			ON CONFLICT (cache_key) DO UPDATE SET cache_key = EXCLUDED.cache_key
			RETURNING
				id::text, cache_key, owner_user_id::text, COALESCE(org_id::text, ''),
				model, provider, prompt, aspect_ratio, mime_type, image_data_url,
				duration_ms, created_at
		`,
			entry.ID, entry.CacheKey, entry.OwnerUserID, strings.TrimSpace(entry.OrgID),
			entry.Model, entry.Provider, entry.Prompt, entry.AspectRatio, entry.MimeType,
			entry.ImageDataURL, entry.DurationMs, entry.CreatedAt,
		)
		var scanErr error
		saved, scanErr = scanCacheEntry(row)
		return scanErr
	})
	if err != nil {
		return CacheEntry{}, err
	}
	return saved, nil
}

func (p *PGStore) ListHistory(ctx context.Context, principal contracts.Principal, limit int) ([]CacheEntry, error) {
	if limit <= 0 {
		limit = 25
	}
	if limit > 100 {
		limit = 100
	}
	var out []CacheEntry
	err := p.withTenantTx(ctx, principal, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT
				id::text, cache_key, owner_user_id::text, COALESCE(org_id::text, ''),
				model, provider, prompt, aspect_ratio, mime_type, image_data_url,
				duration_ms, created_at
			FROM ai_media_cache
			ORDER BY created_at DESC, id ASC
			LIMIT $1
		`, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			e, scanErr := scanCacheEntry(rows)
			if scanErr != nil {
				return scanErr
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	if out == nil {
		out = []CacheEntry{}
	}
	return out, nil
}

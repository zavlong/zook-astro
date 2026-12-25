package secrets

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx without coupling to pool internals.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists AES-256-GCM encrypted records in PostgreSQL `integration_secrets`.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore constructs a PostgreSQL-backed Store for `integration_secrets`.
func NewPGStore(db Querier) *PGStore {
	return &PGStore{db: db}
}

func (p *PGStore) withRLS(ctx context.Context, gucs map[string]string, fn func(q Querier) error) error {
	if p == nil || p.db == nil {
		return errors.New("secrets: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithScopedGUCs(ctx, pool, gucs, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

// List reads all encrypted rows from `integration_secrets`.
func (p *PGStore) List(ctx context.Context) ([]Record, error) {
	var out []Record
	err := p.withRLS(ctx, map[string]string{"app.vault_runtime_load": "true"}, func(q Querier) error {
		rows, err := q.Query(ctx, `
			SELECT key_name, encrypted_value, nonce, masked_hint, updated_by, updated_at
			FROM integration_secrets
			ORDER BY key_name ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var r Record
			if err := rows.Scan(
				&r.KeyName,
				&r.EncryptedValue,
				&r.Nonce,
				&r.MaskedHint,
				&r.UpdatedBy,
				&r.UpdatedAt,
			); err != nil {
				return err
			}
			out = append(out, cloneRecord(r))
		}
		return rows.Err()
	})
	return out, err
}

// Get fetches a single encrypted row from `integration_secrets`.
func (p *PGStore) Get(ctx context.Context, keyName string) (Record, bool, error) {
	norm := strings.ToUpper(strings.TrimSpace(keyName))
	var r Record
	var found bool
	err := p.withRLS(ctx, map[string]string{"app.vault_runtime_load": "true"}, func(q Querier) error {
		err := q.QueryRow(ctx, `
			SELECT key_name, encrypted_value, nonce, masked_hint, updated_by, updated_at
			FROM integration_secrets
			WHERE key_name = $1
		`, norm).Scan(
			&r.KeyName,
			&r.EncryptedValue,
			&r.Nonce,
			&r.MaskedHint,
			&r.UpdatedBy,
			&r.UpdatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		found = true
		return nil
	})
	if err != nil || !found {
		return Record{}, false, err
	}
	return cloneRecord(r), true, nil
}

// Upsert writes or updates an AES-256-GCM encrypted row in `integration_secrets`.
func (p *PGStore) Upsert(ctx context.Context, rec Record) error {
	norm := strings.ToUpper(strings.TrimSpace(rec.KeyName))
	return p.withRLS(ctx, map[string]string{"app.is_admin": "true"}, func(q Querier) error {
		_, err := q.Exec(ctx, `
			INSERT INTO integration_secrets (
				key_name, encrypted_value, nonce, masked_hint, updated_by, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (key_name) DO UPDATE SET
				encrypted_value = EXCLUDED.encrypted_value,
				nonce           = EXCLUDED.nonce,
				masked_hint     = EXCLUDED.masked_hint,
				updated_by      = EXCLUDED.updated_by,
				updated_at      = EXCLUDED.updated_at
		`, norm, rec.EncryptedValue, rec.Nonce, rec.MaskedHint, rec.UpdatedBy, rec.UpdatedAt)
		return err
	})
}

// Delete removes an encrypted key override from `integration_secrets`.
func (p *PGStore) Delete(ctx context.Context, keyName string) (bool, error) {
	norm := strings.ToUpper(strings.TrimSpace(keyName))
	var deleted bool
	err := p.withRLS(ctx, map[string]string{"app.is_admin": "true"}, func(q Querier) error {
		tag, err := q.Exec(ctx, `DELETE FROM integration_secrets WHERE key_name = $1`, norm)
		if err != nil {
			return err
		}
		deleted = tag.RowsAffected() > 0
		return nil
	})
	return deleted, err
}

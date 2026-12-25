package secrets

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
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

// List reads all encrypted rows from `integration_secrets`.
func (p *PGStore) List(ctx context.Context) ([]Record, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("secrets: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT key_name, encrypted_value, nonce, masked_hint, updated_by, updated_at
		FROM integration_secrets
		ORDER BY key_name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Record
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
			return nil, err
		}
		out = append(out, cloneRecord(r))
	}
	return out, rows.Err()
}

// Get fetches a single encrypted row from `integration_secrets`.
func (p *PGStore) Get(ctx context.Context, keyName string) (Record, bool, error) {
	if p == nil || p.db == nil {
		return Record{}, false, errors.New("secrets: pg store db is nil")
	}
	norm := strings.ToUpper(strings.TrimSpace(keyName))
	var r Record
	err := p.db.QueryRow(ctx, `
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
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Record{}, false, nil
		}
		return Record{}, false, err
	}
	return cloneRecord(r), true, nil
}

// Upsert writes or updates an AES-256-GCM encrypted row in `integration_secrets`.
func (p *PGStore) Upsert(ctx context.Context, rec Record) error {
	if p == nil || p.db == nil {
		return errors.New("secrets: pg store db is nil")
	}
	norm := strings.ToUpper(strings.TrimSpace(rec.KeyName))
	_, err := p.db.Exec(ctx, `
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
}

// Delete removes an encrypted key override from `integration_secrets`.
func (p *PGStore) Delete(ctx context.Context, keyName string) (bool, error) {
	if p == nil || p.db == nil {
		return false, errors.New("secrets: pg store db is nil")
	}
	norm := strings.ToUpper(strings.TrimSpace(keyName))
	tag, err := p.db.Exec(ctx, `DELETE FROM integration_secrets WHERE key_name = $1`, norm)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

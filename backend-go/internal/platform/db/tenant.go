package db

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrNilPool indicates a PostgreSQL query was attempted without a configured pool.
	ErrNilPool = errors.New("db: nil connection pool")

	// ErrInvalidTenantContext indicates missing or malformed user/org RLS scope.
	ErrInvalidTenantContext = errors.New("db: invalid tenant RLS context")

	// ErrInvalidGUCKey indicates a disallowed PostgreSQL GUC key was supplied.
	ErrInvalidGUCKey = errors.New("db: disallowed RLS GUC key")
)

// allowedGUCKeyPattern restricts transaction-local set_config keys strictly to `app.<ident>`.
var allowedGUCKeyPattern = regexp.MustCompile(`^app\.[a-z][a-z0-9_]{1,56}$`)

// ValidateTenantScope validates userID, orgID, and isAdmin before entering a
// transaction-local FORCE RLS block. Non-empty IDs must be canonical UUIDs,
// and at least one of userID, orgID, or isAdmin must be set (fail-closed).
func ValidateTenantScope(userID, orgID string, isAdmin bool) (string, string, error) {
	u := strings.TrimSpace(userID)
	o := strings.TrimSpace(orgID)

	if u != "" {
		parsed, err := uuid.Parse(u)
		if err != nil {
			return "", "", fmt.Errorf("%w: userID %q is not a valid UUID", ErrInvalidTenantContext, userID)
		}
		u = parsed.String()
	}
	if o != "" {
		parsed, err := uuid.Parse(o)
		if err != nil {
			return "", "", fmt.Errorf("%w: orgID %q is not a valid UUID", ErrInvalidTenantContext, orgID)
		}
		o = parsed.String()
	}
	if u == "" && o == "" && !isAdmin {
		return "", "", fmt.Errorf("%w: at least one of userID, orgID, or isAdmin must be set", ErrInvalidTenantContext)
	}
	return u, o, nil
}

// ValidateGUCKey checks that a custom RLS GUC key matches `app.<snake_case>`.
func ValidateGUCKey(key string) error {
	if !allowedGUCKeyPattern.MatchString(key) {
		return fmt.Errorf("%w: %q must match ^app\\.[a-z][a-z0-9_]{1,56}$", ErrInvalidGUCKey, key)
	}
	return nil
}

// WithTenantContext opens a PostgreSQL transaction and sets transaction-local
// (`is_local = true`) RLS GUCs:
//   - `app.current_user_id`
//   - `app.current_org_id`
//   - `app.is_admin`
//
// Because `set_config(..., true)` scopes settings to the active transaction,
// FORCE ROW LEVEL SECURITY holds strictly per request with zero connection-pool
// or PgBouncer session bleed.
func WithTenantContext(
	ctx context.Context,
	pool *pgxpool.Pool,
	userID string,
	orgID string,
	isAdmin bool,
	fn func(tx pgx.Tx) error,
) error {
	if pool == nil {
		return ErrNilPool
	}
	if fn == nil {
		return errors.New("db: nil transaction callback")
	}

	u, o, err := ValidateTenantScope(userID, orgID, isAdmin)
	if err != nil {
		return err
	}

	adminFlag := "false"
	if isAdmin {
		adminFlag = "true"
	}

	return runInTxWithGUCs(ctx, pool, map[string]string{
		"app.current_user_id": u,
		"app.current_org_id":  o,
		"app.is_admin":        adminFlag,
	}, fn)
}

// WithScopedGUCs executes fn inside a transaction after binding validated
// `app.*` transaction-local GUCs via `set_config(key, val, true)`.
// Used for tightly scoped pre-session auth lookups, share resolution, or
// public catalog reads under FORCE ROW LEVEL SECURITY.
func WithScopedGUCs(
	ctx context.Context,
	pool *pgxpool.Pool,
	gucs map[string]string,
	fn func(tx pgx.Tx) error,
) error {
	if pool == nil {
		return ErrNilPool
	}
	if fn == nil {
		return errors.New("db: nil transaction callback")
	}
	if len(gucs) == 0 {
		return fmt.Errorf("%w: at least one scoped GUC is required", ErrInvalidTenantContext)
	}
	for k := range gucs {
		if err := ValidateGUCKey(k); err != nil {
			return err
		}
	}
	return runInTxWithGUCs(ctx, pool, gucs, fn)
}

func runInTxWithGUCs(
	ctx context.Context,
	pool *pgxpool.Pool,
	gucs map[string]string,
	fn func(tx pgx.Tx) error,
) (retErr error) {
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("db: begin rls tx: %w", err)
	}

	defer func() {
		if r := recover(); r != nil {
			_ = tx.Rollback(context.Background())
			panic(r)
		}
		if retErr != nil {
			_ = tx.Rollback(context.Background())
		}
	}()

	for k, v := range gucs {
		if _, err := tx.Exec(ctx, `SELECT set_config($1, $2, true)`, k, v); err != nil {
			return fmt.Errorf("db: set_config %s: %w", k, err)
		}
	}

	if err := fn(tx); err != nil {
		return err
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("db: commit rls tx: %w", err)
	}
	return nil
}

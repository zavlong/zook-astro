package db

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func TestValidateTenantScope(t *testing.T) {
	uid := uuid.NewString()
	oid := uuid.NewString()

	if u, o, err := ValidateTenantScope(uid, oid, false); err != nil {
		t.Fatalf("expected valid user+org scope, got: %v", err)
	} else if u != uid || o != oid {
		t.Errorf("got (%q, %q), want (%q, %q)", u, o, uid, oid)
	}

	if u, o, err := ValidateTenantScope(uid, "", false); err != nil || u != uid || o != "" {
		t.Fatalf("expected user-only scope to pass, got u=%q o=%q err=%v", u, o, err)
	}

	if _, _, err := ValidateTenantScope("", "", true); err != nil {
		t.Fatalf("expected admin-only scope to pass, got: %v", err)
	}

	if _, _, err := ValidateTenantScope("", "", false); !errors.Is(err, ErrInvalidTenantContext) {
		t.Fatalf("expected ErrInvalidTenantContext for empty non-admin scope, got: %v", err)
	}

	if _, _, err := ValidateTenantScope("not-a-uuid", "", false); !errors.Is(err, ErrInvalidTenantContext) {
		t.Fatalf("expected ErrInvalidTenantContext for invalid user UUID, got: %v", err)
	}

	if _, _, err := ValidateTenantScope(uid, "bad-org-id", false); !errors.Is(err, ErrInvalidTenantContext) {
		t.Fatalf("expected ErrInvalidTenantContext for invalid org UUID, got: %v", err)
	}
}

func TestValidateGUCKey(t *testing.T) {
	valid := []string{
		"app.current_user_id",
		"app.current_org_id",
		"app.is_admin",
		"app.auth_lookup_email",
		"app.share_lookup_token_hash",
	}
	for _, k := range valid {
		if err := ValidateGUCKey(k); err != nil {
			t.Errorf("expected GUC %q to be valid, got: %v", k, err)
		}
	}

	invalid := []string{
		"",
		"search_path",
		"role",
		"app.",
		"app.UPPER",
		"app.bad;drop table users",
		"public.current_user_id",
	}
	for _, k := range invalid {
		if err := ValidateGUCKey(k); !errors.Is(err, ErrInvalidGUCKey) {
			t.Errorf("expected ErrInvalidGUCKey for %q, got: %v", k, err)
		}
	}
}

func TestFailClosedOnNilPool(t *testing.T) {
	ctx := context.Background()
	err := WithTenantContext(ctx, nil, uuid.NewString(), "", false, func(pgx.Tx) error { return nil })
	if !errors.Is(err, ErrNilPool) {
		t.Fatalf("expected ErrNilPool, got %v", err)
	}

	err = WithScopedGUCs(ctx, nil, map[string]string{"app.is_admin": "true"}, func(pgx.Tx) error { return nil })
	if !errors.Is(err, ErrNilPool) {
		t.Fatalf("expected ErrNilPool, got %v", err)
	}

	status := CheckHealth(ctx, nil)
	if status.OK || status.Mode != "offline_memory" {
		t.Fatalf("unexpected nil-pool health status: %+v", status)
	}

	if _, err := NewPool(ctx, "   "); err == nil {
		t.Fatalf("expected error for empty DSN")
	}
}

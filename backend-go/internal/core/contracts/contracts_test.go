package contracts

import (
	"context"
	"testing"
)

func TestPrincipalContextAndRoles(t *testing.T) {
	p := Principal{
		UserID:       "usr-1",
		Email:        "admin@zook.astro",
		PlatformRole: RoleOpsSupport,
		OrgID:        "org-7",
		OrgRole:      OrgRoleOfficer,
	}
	if !p.IsAuthenticated() || !p.IsPlatformAdmin() {
		t.Fatalf("expected authenticated platform admin: %+v", p)
	}
	if p.EffectiveSubjectID() != "org-7" {
		t.Fatalf("expected EffectiveSubjectID org-7, got %q", p.EffectiveSubjectID())
	}
	if !p.HasPlatformRole(RoleSuperAdmin, RoleOpsSupport) || p.HasPlatformRole(RoleSuperAdmin) {
		t.Fatalf("unexpected platform role matching")
	}
	if !p.HasOrgRole(OrgRoleOwner, OrgRoleOfficer) || p.HasOrgRole(OrgRoleOwner) {
		t.Fatalf("unexpected org role matching")
	}

	ctx := WithPrincipal(context.Background(), p)
	got, ok := ResolvePrincipal(ctx, nil)
	if !ok || got.UserID != "usr-1" {
		t.Fatalf("expected principal from context, got ok=%v %+v", ok, got)
	}

	st, ok := NormalizeCapabilityStatus("beta")
	if !ok || st != CapabilityBeta {
		t.Fatalf("expected BETA, got %q (ok=%v)", st, ok)
	}
	if _, ok := NormalizeCapabilityStatus("unknown"); ok {
		t.Fatalf("expected unknown capability status to fail validation")
	}
}

package migrations

import (
	"context"
	"regexp"
	"strings"
	"testing"
)

func TestListFilesOrderAndPresence(t *testing.T) {
	files, err := ListFiles()
	if err != nil {
		t.Fatalf("ListFiles failed: %v", err)
	}
	expected := []string{
		"0001_init_multi_tenant_rls.sql",
		"0002_zook_app_role.sql",
		"0003_auth_sessions_mfa_orgs.sql",
		"0004_admin_tickets_billing_vault.sql",
		"0005_universe_galaxies_sectors.sql",
		"0006_empires_celldesigner.sql",
		"0007_architect_ai_media.sql",
		"0008_stargen_overrides.sql",
		"0009_surface_discoveries.sql",
		"0010_ensure_zook_app_grants.sql",
		"0011_campaign_saves_and_designations.sql",
		"0012_explorer_profile_codex_fog.sql",
		"0013_empire_economy_turns_intel.sql",
		"0014_cell_stage_and_unlocks.sql",
	}
	if len(files) != len(expected) {
		t.Fatalf("expected %d migration files, got %d: %v", len(expected), len(files), files)
	}
	for i, want := range expected {
		if files[i] != want {
			t.Errorf("migration[%d] = %q, want %q", i, files[i], want)
		}
	}
}

func TestSecurityInvariantsAcrossMigrations(t *testing.T) {
	files, err := ListFiles()
	if err != nil {
		t.Fatalf("ListFiles failed: %v", err)
	}

	var combined strings.Builder
	for _, f := range files {
		raw, err := FS.ReadFile(f)
		if err != nil {
			t.Fatalf("read %s: %v", f, err)
		}
		combined.WriteString("\n-- FILE: " + f + "\n")
		combined.Write(raw)
	}
	sql := combined.String()

	// Strip SQL single-line comments before scanning for forbidden permissive policies.
	var nonComment strings.Builder
	for _, line := range strings.Split(sql, "\n") {
		if idx := strings.Index(line, "--"); idx >= 0 {
			line = line[:idx]
		}
		nonComment.WriteString(line)
		nonComment.WriteByte('\n')
	}

	// Zero USING (true) or WITH CHECK (true) policies anywhere in executable SQL.
	permissiveRe := regexp.MustCompile(`(?i)\b(USING|WITH\s+CHECK)\s*\(\s*true\s*\)`)
	if permissiveRe.MatchString(nonComment.String()) {
		t.Fatalf("found forbidden permissive USING (true) or WITH CHECK (true) policy")
	}

	// Required helper functions and role properties.
	requiredSnippets := []string{
		"CREATE OR REPLACE FUNCTION public.app_current_user_id()",
		"CREATE OR REPLACE FUNCTION public.app_current_org_id()",
		"CREATE OR REPLACE FUNCTION public.app_is_admin()",
		"NOBYPASSRLS",
		"REVOKE ALL ON admin_audit_logs FROM zook_app",
		"GRANT SELECT, INSERT ON admin_audit_logs TO zook_app",
		"is_internal_note = false",
	}
	for _, s := range requiredSnippets {
		if !strings.Contains(sql, s) {
			t.Errorf("missing required security SQL snippet: %q", s)
		}
	}

	// Every tenant/auth/admin table must enforce both ENABLE and FORCE RLS.
	tables := []string{
		"users",
		"orgs",
		"org_members",
		"guest_shares",
		"email_verifications",
		"password_resets",
		"mfa_challenges",
		"mfa_recovery_codes",
		"oauth_identities",
		"support_tickets",
		"ticket_messages",
		"billing_plans",
		"user_subscriptions",
		"quota_usage_ledger",
		"integration_secrets",
		"capability_flags",
		"theme_defaults",
		"promo_codes",
		"promo_code_redemptions",
		"admin_audit_logs",
		"galaxies",
		"galaxy_members",
		"sector_configs",
		"sector_deltas",
		"sector_3d_presets",
		"empires",
		"empire_system_claims",
		"empire_planet_claims",
		"empire_alliances",
		"empire_alliance_members",
		"empire_diplomacy",
		"celldesigner_molecules",
		"celldesigner_loadouts",
		"architect_projects",
		"ai_media_cache",
		"stargen_system_overrides",
		"surface_survey_bookmarks",
		"surface_colony_cityscapes",
		"xenobiology_discoveries",
		"campaign_checkpoints",
		"explorer_profiles",
		"explorer_achievements",
		"codex_entries",
		"galaxy_exploration_progress",
		"galaxy_first_discoveries",
		"empire_treasuries",
		"empire_colony_ledger",
		"galaxy_turn_history",
		"explorer_unlocks",
		"cell_stage_saves",
	}
	for _, tbl := range tables {
		enableStmt := "ALTER TABLE " + tbl + " ENABLE ROW LEVEL SECURITY;"
		forceStmt := "ALTER TABLE " + tbl + " FORCE ROW LEVEL SECURITY;"
		if !strings.Contains(sql, enableStmt) {
			t.Errorf("table %q missing %q", tbl, enableStmt)
		}
		if !strings.Contains(sql, forceStmt) {
			t.Errorf("table %q missing %q", tbl, forceStmt)
		}
	}
}

func TestStagingMigrationsGrantBaseTablesWithoutPassword(t *testing.T) {
	files, err := ListFiles()
	if err != nil {
		t.Fatalf("ListFiles failed: %v", err)
	}

	var combined strings.Builder
	for _, f := range files {
		if f == "0002_zook_app_role.sql" {
			continue
		}
		raw, err := FS.ReadFile(f)
		if err != nil {
			t.Fatalf("read %s: %v", f, err)
		}
		for _, line := range strings.Split(string(raw), "\n") {
			if idx := strings.Index(line, "--"); idx >= 0 {
				line = line[:idx]
			}
			combined.WriteString(line)
			combined.WriteByte('\n')
		}
	}
	sql := combined.String()

	passwordRe := regexp.MustCompile(`(?i)\bPASSWORD\b`)
	if passwordRe.MatchString(sql) {
		t.Fatalf("staging/production migrations (excluding 0002) must not contain PASSWORD statements")
	}

	grantRaw, err := FS.ReadFile("0010_ensure_zook_app_grants.sql")
	if err != nil {
		t.Fatalf("read 0010_ensure_zook_app_grants.sql: %v", err)
	}
	grantSQL := string(grantRaw)
	for _, required := range []string{"users", "orgs", "org_members", "guest_shares", "TO zook_app"} {
		if !strings.Contains(grantSQL, required) {
			t.Errorf("0010_ensure_zook_app_grants.sql missing %q", required)
		}
	}
	if !strings.Contains(grantSQL, "REVOKE UPDATE, DELETE, TRUNCATE ON admin_audit_logs FROM zook_app;") {
		t.Errorf("0010_ensure_zook_app_grants.sql must preserve append-only admin_audit_logs invariant")
	}
}

func TestApplyMigrationsRejectsInvalidInputs(t *testing.T) {
	if err := ApplyMigrations(context.Background(), "   "); err == nil {
		t.Fatalf("expected error for empty database URL")
	}
	if err := ApplyMigrationsWithPool(context.Background(), nil); err == nil {
		t.Fatalf("expected error for nil pool")
	}
}

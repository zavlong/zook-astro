package adminportal

import (
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// DefaultCapabilities returns Zook Astro's canonical platform capability kill-switches.
func DefaultCapabilities(now time.Time) []contracts.CapabilityFlag {
	ts := now.UTC()
	return []contracts.CapabilityFlag{
		{
			ID:           "galaxy",
			Name:         "Procedural Galaxy Generator",
			Category:     "Astrophysics Core",
			Description:  "Spiral, barred-spiral, and compact 4X galaxy generation with SMBH & 3D hyperlanes.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    10,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "stargen",
			Name:         "Multi-Star Orbital & Evolution Engine",
			Category:     "Astrophysics Core",
			Description:  "Unary, binary, triple, and quadruple star system synthesis with Roche & Frost Line physics.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    20,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "surface",
			Name:         "Radiative-Convective Planetary Surfaces",
			Category:     "Astrophysics Core",
			Description:  "Spherical climate, greenhouse transfer, hydrology, and biome grid simulation.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    30,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "xenobiology",
			Name:         "Xenoflora & Xenofungi Ecosystem Lab",
			Category:     "Xenobiology",
			Description:  "Gravity-, radiation-, and solvent-adapted alien flora/fungi synthesis with Latin/Greek binomials.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    40,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "sectors",
			Name:         "Hex Sectors & Planetary Nebulae",
			Category:     "4X Simulation",
			Description:  "3D sector hex maps, MST/loop hyperlanes, and WD/NS/BH remnant nebulae.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    50,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "empires",
			Name:         "4X Civilizations & Turn Engine",
			Category:     "4X Simulation",
			Description:  "Seeded civilizations, hyperlane expansion, fleets, and authoritative multiplayer turns.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    60,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "realtime",
			Name:         "Multiplayer WebSocket Realtime Lobbies",
			Category:     "Multiplayer",
			Description:  "Live turn broadcasts, alliance presence, and co-op spectator streams.",
			Status:       contracts.CapabilityBeta,
			RequiredTier: "multiplayer_host",
			SortOrder:    70,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "aimedia",
			Name:         "AI Cosmic & Xenobiology Media Studio",
			Category:     "AI Synthesis",
			Description:  "Together FLUX visual renders and Gemini astrophysical lore synthesis.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "pro",
			SortOrder:    80,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
		{
			ID:           "exports",
			Name:         "SpaceEngine & Stellaris Exporters",
			Category:     "Interoperability",
			Description:  "Round-trip SpaceEngine .sc catalogs and Stellaris solar_system_initializer scripts.",
			Status:       contracts.CapabilityGA,
			RequiredTier: "free",
			SortOrder:    90,
			UpdatedBy:    "system",
			UpdatedAt:    ts,
		},
	}
}

// DefaultThemeDefaults returns Zook Astro's default theme & accessibility configuration.
func DefaultThemeDefaults(now time.Time) ThemeDefaults {
	ts := now.UTC()
	return ThemeDefaults{
		Appearance:         "deep_space",
		VisionMode:         "default",
		UIScale:            1.0,
		ReducedMotion:      false,
		HighContrastLabels: false,
		UpdatedBy:          "system",
		UpdatedAt:          &ts,
	}
}

// DefaultCannedMacros returns Zook Astro's built-in support triage response macros.
func DefaultCannedMacros() []CannedMacro {
	return []CannedMacro{
		{
			ID:       "macro_seed_repro",
			Title:    "Request Galaxy / Star Seed for Deterministic Repro",
			Category: "galaxy_bug",
			Body:     "Thanks for reporting this! Because Zook Astro's astrophysics engine is 100% deterministic, please share the exact Galaxy/System Seed and generator mode so we can reproduce your star system byte-for-byte.",
		},
		{
			ID:       "macro_multiplayer_resync",
			Title:    "Multiplayer Lobby Turn Resync Completed",
			Category: "multiplayer",
			Body:     "We verified your multiplayer lobby state and triggered an authoritative turn snapshot resync. Reconnect to the lobby to pull the latest galaxy turn cleanly.",
		},
		{
			ID:       "macro_ai_quota_boost",
			Title:    "Complimentary AI Media Credit Grant Applied",
			Category: "ai_media",
			Body:     "We restored and topped up your workspace's AI generation credits and reset the USD budget circuit breaker so your cosmic renders can proceed immediately.",
		},
		{
			ID:       "macro_billing_confirmed",
			Title:    "Subscription Entitlement & Invoice Verified",
			Category: "billing",
			Body:     "Your subscription entitlement has been verified and synchronized with your Zook Astro workspace. Let us know if you need an itemized PDF receipt.",
		},
		{
			ID:       "macro_feature_logged",
			Title:    "Astrophysics / Xenobiology Feature Logged",
			Category: "feature_idea",
			Body:     "Great idea! We have logged this proposal on our astrophysics & 4X simulation roadmap for upcoming milestone review.",
		},
	}
}

// DefaultRBACMatrix returns the authoritative 4-tier Admin Center HQ permission summary.
func DefaultRBACMatrix() []RBACRoleSummary {
	return []RBACRoleSummary{
		{
			Role:  RoleSuperAdmin,
			Label: "Super Admin (Founder / Principal Ops)",
			Permissions: []string{
				"Full read/write across all Admin Center HQ domains",
				"Exclusive access to AES-256-GCM Integration API Vault & live probes",
				"Manage Plans & Pricing, Capability Kill-Switches (GA/BETA/DISABLED), Team RBAC, and Theme Defaults",
				"Execute QA/demo user cleanup and non-founder account deletion",
			},
		},
		{
			Role:  RoleOpsSupport,
			Label: "Operations & Player Support",
			Permissions: []string{
				"Triage Support Tickets Kanban, apply canned macros, and post internal notes",
				"Manage user status, comp accounts, plan overrides, lobby budget boosts, and promo codes",
				"Read-only visibility into Overview KPIs, Capabilities, System Health, and Audit Logs",
			},
		},
		{
			Role:  RoleFinanceAnalytics,
			Label: "Finance & Unit Economics",
			Permissions: []string{
				"Inspect Executive Overview KPIs, AI Telemetry spend breakdowns, and Billing Catalog",
				"Create/update promotional codes and boost workspace/lobby budgets",
				"No access to API Vault secrets, Kill-Switches, or Team RBAC mutations",
			},
		},
		{
			Role:  RoleSupportReadonly,
			Label: "Support Read-Only Auditor",
			Permissions: []string{
				"Read-only inspection of Overview, Users, Lobbies, Tickets, Promos, System Health, and Audit Logs",
				"Zero write/mutation permissions and zero access to the API Vault",
			},
		},
	}
}

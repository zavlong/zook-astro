package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/engines/sector"
	stargenengine "github.com/zookastro/backend-go/internal/engines/stargen"
	"github.com/zookastro/backend-go/internal/modules/ai_media"
	"github.com/zookastro/backend-go/internal/modules/architect"
	"github.com/zookastro/backend-go/internal/modules/celldesigner"
	"github.com/zookastro/backend-go/internal/modules/empires"
	"github.com/zookastro/backend-go/internal/modules/galaxies"
	"github.com/zookastro/backend-go/internal/modules/progression"
	"github.com/zookastro/backend-go/internal/modules/realtime"
	"github.com/zookastro/backend-go/internal/modules/sectors"
	"github.com/zookastro/backend-go/internal/modules/stargen"
	"github.com/zookastro/backend-go/internal/modules/surface"
)

// domainPublicExactPaths lists explicitly public stateless catalog/compiler/generator
// endpoints across Phase 2 & Phase 3 vertical modules; all tenant-owned, stateful,
// and mutating persistence routes remain protected (401 fail-closed) by AuthPrefixGuard.
var domainPublicExactPaths = []string{
	// Phase 2 public catalog/compiler/webhook routes
	"/api/billing/stripe/webhook",
	"/api/architect/presets",
	"/api/architect/export/system",
	"/api/architect/export/sector",
	"/api/architect/import/stellaris",
	"/api/ai-media/config",
	"/api/ai-media/prompt-preview",
	// Phase 3 stateless deterministic generator/physics routes (guest 3D preview)
	"/api/galaxies/generate",
	"/api/galaxies/neighbors",
	"/api/galaxies/generate-compact",
	"/api/sectors/generate",
	"/api/sectors/generate-3d",
	"/api/sectors/generate-empires",
	"/api/sectors/recompute-system",
	"/api/stargen/generate",
	"/api/stargen/presets",
	"/api/stargen/kepler",
	"/api/stargen/black-hole",
	"/api/surface/model",
	"/api/surface/sample",
	"/api/surface/xenobiology",
}

// wireDefaultStarGen connects the authoritative Go engines/stargen generator
// into engines/sector so stateless galaxy/sector generation endpoints produce
// full multi-star hierarchies, planets, moons, and habitable civilizations.
func wireDefaultStarGen() {
	toSGParams := func(params sector.StarGenParams) stargenengine.StarGenParams {
		return stargenengine.StarGenParams{
			SysMass:       params.SysMass,
			Age:           params.Age,
			FeH:           params.Feh,
			ForcedMult:    params.ForcedMult,
			Seed:          params.Seed,
			ID:            params.ID,
			Name:          params.Name,
			SectorSeed:    params.SectorSeed,
			SectorColumns: params.SectorColumns,
			SectorRows:    params.SectorRows,
			EmpireID:      params.EmpireID,
		}
	}
	sector.RegisterDefaultStarGen(func(params sector.StarGenParams) *sector.StarSystemResult {
		res := stargenengine.Generate(toSGParams(params))
		return convertStarGenToSector(&res)
	})
	sector.RegisterFastStarGen(func(params sector.StarGenParams) *sector.StarSystemResult {
		res := stargenengine.GenerateStarsOnly(toSGParams(params))
		return convertStarGenToSector(&res)
	})
}

// wireDomainModules instantiates all Phase 2 & Phase 3 vertical modules using PG stores
// when a PostgreSQL pool is active (or in-memory stores for offline tests),
// registers any module not overridden by WithModules, and starts the realtime
// Postgres LISTEN/NOTIFY bridge on the server lifecycle context.
func (s *Server) wireDomainModules(bgCtx context.Context, customModules []core.Module) error {
	wireDefaultStarGen()

	for _, mod := range customModules {
		if err := s.Registry.Register(mod); err != nil {
			return fmt.Errorf("httpapi: register custom module %s: %w", mod.ID(), err)
		}
	}

	var (
		galaxiesMod     *galaxies.Module
		sectorsMod      *sectors.Module
		realtimeMod     *realtime.Module
		empiresMod      *empires.Module
		celldesignerMod *celldesigner.Module
		architectMod    *architect.Module
		aiMediaMod      *ai_media.Module
		stargenMod      *stargen.Module
		surfaceMod      *surface.Module
		progressionMod  *progression.Module
	)

	if s.Pool != nil {
		galaxiesMod = galaxies.NewPGModule(s.Pool)
		sectorsMod = sectors.NewPGModule(s.Pool)
		realtimeMod = realtime.NewModule(s.Pool)
		empiresMod = empires.NewPGModule(s.Pool)
		celldesignerMod = celldesigner.NewPGModule(s.Pool)
		architectMod = architect.NewModule(architect.NewPGStore(s.Pool))
		aiMediaMod = ai_media.NewModule(ai_media.NewPGStore(s.Pool))
		stargenMod = stargen.NewPGModule(s.Pool)
		surfaceMod = surface.NewPGModule(s.Pool)
		progressionMod = progression.NewPGModule(s.Pool)
	} else {
		galaxiesMod = galaxies.NewMemoryModule()
		sectorsMod = sectors.NewMemoryModule()
		realtimeMod = realtime.NewMemoryModule()
		empiresMod = empires.NewMemoryModule()
		celldesignerMod = celldesigner.NewMemoryModule()
		architectMod = architect.NewModule(architect.NewMemoryStore())
		aiMediaMod = ai_media.NewModule(ai_media.NewMemoryStore())
		stargenMod = stargen.NewMemoryModule()
		surfaceMod = surface.NewMemoryModule()
		progressionMod = progression.NewMemoryModule()
	}

	defaults := []core.Module{
		galaxiesMod,
		sectorsMod,
		realtimeMod,
		empiresMod,
		celldesignerMod,
		architectMod,
		aiMediaMod,
		stargenMod,
		surfaceMod,
		progressionMod,
	}

	for _, mod := range defaults {
		if _, exists := s.Registry.Get(mod.ID()); exists {
			continue
		}
		if err := s.Registry.Register(mod); err != nil {
			return fmt.Errorf("httpapi: register module %s: %w", mod.ID(), err)
		}
	}

	if existing, ok := s.Registry.Get("realtime"); ok {
		if rt, ok := existing.(*realtime.Module); ok {
			s.Realtime = rt
		}
	}

	// Wire cross-module progression, Global Codex auto-sync, and Competitive Fog-of-War.
	s.wireGamificationCrossLinks()

	s.Registry.Mount(s.mux, s.ModuleDeps())

	if s.Realtime != nil && s.Pool != nil {
		s.Realtime.StartPGListener(bgCtx)
	}
	return nil
}

// ModuleDeps returns the dependency bundle injected into Phase 2/3 vertical core.Module plugins.
func (s *Server) ModuleDeps() core.Deps {
	var rt contracts.RealtimeBroadcaster
	if s.Realtime != nil {
		rt = s.Realtime
	}
	return core.Deps{
		Bus:          s.Bus,
		Publisher:    s.Bus,
		Auth:         s.AuthContext(),
		Quota:        s.Quota,
		Secrets:      s.Secrets,
		Audit:        s.Admin,
		Realtime:     rt,
		Catalog:      s.Billing,
		Capabilities: s.Admin,
		AIUsage:      s.Quota,
	}
}

// RegisterModule registers and mounts an additional vertical core.Module cleanly
// after Server creation (enabling Phase 2/3 modules with minimal server.go edits).
func (s *Server) RegisterModule(mod core.Module) error {
	if s == nil {
		return fmt.Errorf("httpapi: nil server")
	}
	if err := s.Registry.Register(mod); err != nil {
		return err
	}
	s.Registry.Mount(s.mux, s.ModuleDeps())
	return nil
}

type lazyAuditLogger struct {
	target contracts.AuditLogger
}

func (l *lazyAuditLogger) LogAudit(ctx context.Context, entry contracts.AuditEntry) error {
	if l == nil || l.target == nil {
		return nil
	}
	return l.target.LogAudit(ctx, entry)
}

type pgPoolStatAdapter struct {
	pool *pgxpool.Pool
}

func (a *pgPoolStatAdapter) AcquiredConns() int32           { return a.pool.Stat().AcquiredConns() }
func (a *pgPoolStatAdapter) IdleConns() int32               { return a.pool.Stat().IdleConns() }
func (a *pgPoolStatAdapter) TotalConns() int32              { return a.pool.Stat().TotalConns() }
func (a *pgPoolStatAdapter) MaxConns() int32                { return a.pool.Stat().MaxConns() }
func (a *pgPoolStatAdapter) EmptyAcquireCount() int64       { return a.pool.Stat().EmptyAcquireCount() }
func (a *pgPoolStatAdapter) AcquireDuration() time.Duration { return a.pool.Stat().AcquireDuration() }

var systemAdminPrincipal = contracts.Principal{
	UserID:       "00000000-0000-0000-0000-000000000000",
	PlatformRole: contracts.RoleSuperAdmin,
}

func (s *Server) wireGamificationCrossLinks() {
	progModRaw, ok := s.Registry.Get(progression.ModuleID)
	if !ok {
		return
	}
	progMod, ok := progModRaw.(*progression.Module)
	if !ok || progMod == nil {
		return
	}
	progSvc := progMod.Service()

	if galRaw, ok := s.Registry.Get("galaxies"); ok {
		if galMod, ok := galRaw.(*galaxies.Module); ok && galMod != nil {
			progSvc.SetFogEnabledLookup(func(ctx context.Context, galaxyID string) bool {
				g, err := galMod.Service().GetGalaxy(ctx, systemAdminPrincipal, galaxyID)
				if err != nil || g.Ruleset == nil {
					return false
				}
				v, ok := g.Ruleset["fogOfWar"].(bool)
				return ok && v
			})
		}
	}

	if empRaw, ok := s.Registry.Get(empires.ModuleID); ok {
		if empMod, ok := empRaw.(*empires.Module); ok && empMod != nil {
			empSvc := empMod.Service()
			empSvc.SetFogResolver(progSvc)
			empSvc.SetProspectedFeaturesProvider(&empiresProspectingAdapter{provider: progSvc})
			progSvc.SetIntelPartnerProvider(&empiresIntelAdapter{svc: empSvc})
			progSvc.SetEmpireOwnerLookup(func(ctx context.Context, galaxyID, userID string) []string {
				list, err := empSvc.ListEmpires(ctx, systemAdminPrincipal, galaxyID)
				if err != nil {
					return nil
				}
				var owned []string
				for _, e := range list {
					if e.OwnerUserID != "" && e.OwnerUserID == userID {
						owned = append(owned, e.ID)
					}
				}
				return owned
			})
			progSvc.SetEmpireSystemsLookup(func(ctx context.Context, galaxyID, empireID string) []string {
				emp, err := empSvc.GetEmpire(ctx, systemAdminPrincipal, galaxyID, empireID)
				if err != nil {
					return nil
				}
				return emp.ClaimedSystemIDs
			})
			if galRaw, ok := s.Registry.Get("galaxies"); ok {
				if galMod, ok := galRaw.(*galaxies.Module); ok && galMod != nil {
					empSvc.SetGalaxyTurnBridge(&galaxyTurnBridgeAdapter{svc: galMod.Service()})
				}
			}
		}
	}

	if secRaw, ok := s.Registry.Get("sectors"); ok {
		if secMod, ok := secRaw.(*sectors.Module); ok && secMod != nil {
			secMod.Service().SetFogResolver(progSvc)
		}
	}
	if sgRaw, ok := s.Registry.Get("stargen"); ok {
		if sgMod, ok := sgRaw.(*stargen.Module); ok && sgMod != nil {
			sgMod.Service().SetFogResolver(progSvc)
		}
	}
	if cdRaw, ok := s.Registry.Get(celldesigner.ModuleID); ok {
		if cdMod, ok := cdRaw.(*celldesigner.Module); ok && cdMod != nil {
			cdSvc := cdMod.Service()
			cdSvc.SetCodexSyncer(progSvc)
			cdSvc.SetPublicCodexProvider(buildPublicCodexShowcaseProvider(progSvc))
		}
	}
	if s.Realtime != nil {
		s.Realtime.SetFogFilter(progSvc.RealtimeFogFilter)
	}
}

func buildPublicCodexShowcaseProvider(progSvc *progression.Service) celldesigner.PublicCodexShowcaseFunc {
	return func(ctx context.Context, actor contracts.Principal, kind string, query string) ([]celldesigner.ShowcaseItem, error) {
		entryType := ""
		if kind == progression.EntryPlanet || kind == progression.EntryFlora || kind == progression.EntryFungi {
			entryType = kind
		}
		entries, err := progSvc.ListCodex(ctx, actor, progression.CodexFilter{
			EntryType: entryType,
			Query:     query,
			Scope:     "public",
		})
		if err != nil {
			return nil, err
		}
		out := make([]celldesigner.ShowcaseItem, 0, len(entries))
		for _, e := range entries {
			if e.EntryType != progression.EntryPlanet && e.EntryType != progression.EntryFlora && e.EntryType != progression.EntryFungi {
				continue
			}
			out = append(out, celldesigner.ShowcaseItem{
				ID:                 e.ID,
				ItemType:           e.EntryType,
				Title:              e.Title,
				Subtitle:           e.Subtitle,
				CreatorDisplayName: progSvc.ResolveUserDisplayName(ctx, actor, e.OwnerUserID),
				Rarity:             e.Rarity,
				RemixCount:         0,
				IsPublic:           true,
				PublishedAt:        e.DiscoveredAt,
				Summary:            e.Summary,
			})
		}
		return out, nil
	}
}

type empiresProspectingAdapter struct {
	provider contracts.ProspectedFeaturesProvider
}

func (a *empiresProspectingAdapter) GetPlanetProspectedFeatures(ctx context.Context, galaxyID, planetKey string) ([]empires.ProspectedFeature, error) {
	if a == nil || a.provider == nil {
		return nil, nil
	}
	feats, err := a.provider.GetPlanetProspectedFeatures(ctx, galaxyID, planetKey)
	if err != nil {
		return nil, err
	}
	out := make([]empires.ProspectedFeature, len(feats))
	for i, f := range feats {
		out[i] = empires.ProspectedFeature{
			FeatureType: f.FeatureType,
			Lat:         f.Lat,
			Lon:         f.Lon,
			BonusTarget: f.BonusTarget,
			BonusPct:    f.BonusPct,
		}
	}
	return out, nil
}

type empiresIntelAdapter struct {
	svc *empires.Service
}

func (a *empiresIntelAdapter) ListIntelPartners(ctx context.Context, galaxyID, userID string) ([]string, []string, error) {
	if a == nil || a.svc == nil {
		return nil, nil, nil
	}
	return a.svc.ListIntelPartnersForUser(ctx, galaxyID, userID)
}

type galaxyTurnBridgeAdapter struct {
	svc *galaxies.Service
}

func (a *galaxyTurnBridgeAdapter) GetTurnState(ctx context.Context, galaxyID string) (empires.GalaxyTurnState, error) {
	g, err := a.svc.GetGalaxy(ctx, systemAdminPrincipal, galaxyID)
	if err != nil {
		return empires.GalaxyTurnState{}, err
	}
	members, err := a.svc.ListMembers(ctx, systemAdminPrincipal, galaxyID)
	if err != nil {
		return empires.GalaxyTurnState{}, err
	}
	outMembers := make([]empires.GalaxyMemberTurnState, len(members))
	for i, m := range members {
		outMembers[i] = empires.GalaxyMemberTurnState{
			UserID:       m.UserID,
			Role:         m.Role,
			ReadyForTurn: m.ReadyForTurn,
		}
	}
	return empires.GalaxyTurnState{
		GalaxyID:        g.ID,
		OwnerUserID:     g.OwnerUserID,
		IsMultiplayer:   g.IsMultiplayer,
		CurrentStardate: g.CurrentStardate,
		TurnConfig: empires.GalaxyTurnConfig{
			Mode:                g.TurnConfig.Mode,
			IntervalSeconds:     g.TurnConfig.IntervalSeconds,
			AutoAdvanceAllReady: g.TurnConfig.AutoAdvanceAllReady,
		},
		LastTurnAt: g.LastPlayedAt,
		Members:    outMembers,
	}, nil
}

func (a *galaxyTurnBridgeAdapter) SetMemberReady(ctx context.Context, galaxyID, userID string, ready bool) (empires.GalaxyTurnState, error) {
	actor := contracts.Principal{UserID: userID}
	_, err := a.svc.UpdateResumeState(ctx, actor, galaxyID, galaxies.UpdateResumeStateInput{
		ReadyForTurn: &ready,
	})
	if err != nil {
		return empires.GalaxyTurnState{}, err
	}
	return a.GetTurnState(ctx, galaxyID)
}

func (a *galaxyTurnBridgeAdapter) AdvanceStardate(ctx context.Context, galaxyID string, newStardate int) error {
	_, err := a.svc.UpdateGalaxy(ctx, systemAdminPrincipal, galaxyID, galaxies.UpdateGalaxyInput{
		CurrentStardate: &newStardate,
	})
	if err != nil {
		return err
	}
	members, err := a.svc.ListMembers(ctx, systemAdminPrincipal, galaxyID)
	if err != nil {
		return err
	}
	f := false
	for _, m := range members {
		if m.ReadyForTurn {
			_, _ = a.svc.UpdateResumeState(ctx, contracts.Principal{UserID: m.UserID}, galaxyID, galaxies.UpdateResumeStateInput{
				ReadyForTurn: &f,
			})
		}
	}
	return nil
}

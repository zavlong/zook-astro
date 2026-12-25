package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/modules/ai_media"
	"github.com/zookastro/backend-go/internal/modules/architect"
	"github.com/zookastro/backend-go/internal/modules/celldesigner"
	"github.com/zookastro/backend-go/internal/modules/empires"
	"github.com/zookastro/backend-go/internal/modules/galaxies"
	"github.com/zookastro/backend-go/internal/modules/realtime"
	"github.com/zookastro/backend-go/internal/modules/sectors"
)

// phase2PublicExactPaths lists explicitly public stateless catalog/compiler
// endpoints across Phase 2 modules; all tenant-owned, stateful, and mutating
// domain routes remain protected (401 fail-closed) by AuthPrefixGuard.
var phase2PublicExactPaths = []string{
	"/api/billing/stripe/webhook",
	"/api/architect/presets",
	"/api/architect/export/system",
	"/api/architect/export/sector",
	"/api/architect/import/stellaris",
	"/api/ai-media/config",
	"/api/ai-media/prompt-preview",
}

// wirePhase2Modules instantiates all 7 Phase 2 vertical modules using PG stores
// when a PostgreSQL pool is active (or in-memory stores for offline tests),
// registers any module not overridden by WithModules, and starts the realtime
// Postgres LISTEN/NOTIFY bridge on the server lifecycle context.
func (s *Server) wirePhase2Modules(bgCtx context.Context, customModules []core.Module) error {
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
	)

	if s.Pool != nil {
		galaxiesMod = galaxies.NewPGModule(s.Pool)
		sectorsMod = sectors.NewPGModule(s.Pool)
		realtimeMod = realtime.NewModule(s.Pool)
		empiresMod = empires.NewPGModule(s.Pool)
		celldesignerMod = celldesigner.NewPGModule(s.Pool)
		architectMod = architect.NewModule(architect.NewPGStore(s.Pool))
		aiMediaMod = ai_media.NewModule(ai_media.NewPGStore(s.Pool))
	} else {
		galaxiesMod = galaxies.NewMemoryModule()
		sectorsMod = sectors.NewMemoryModule()
		realtimeMod = realtime.NewMemoryModule()
		empiresMod = empires.NewMemoryModule()
		celldesignerMod = celldesigner.NewMemoryModule()
		architectMod = architect.NewModule(architect.NewMemoryStore())
		aiMediaMod = ai_media.NewModule(ai_media.NewMemoryStore())
	}

	defaults := []core.Module{
		galaxiesMod,
		sectorsMod,
		realtimeMod,
		empiresMod,
		celldesignerMod,
		architectMod,
		aiMediaMod,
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

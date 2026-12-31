package progression

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// ModuleID is the canonical vertical module identifier for progression.
const ModuleID = "progression"

// Module implements core.Module for account-wide Explorer Profiles,
// Global Discovery Codex, atomic First-Discoverer scans, and Competitive Fog-of-War.
type Module struct {
	service *Service
}

var (
	_ core.Module              = (*Module)(nil)
	_ core.RoutePrefixProvider = (*Module)(nil)
)

// NewModule constructs a progression vertical Module backed by store.
func NewModule(store Store) *Module {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Module{service: NewService(store)}
}

// NewMemoryModule creates an in-memory progression Module for offline/dev tests.
func NewMemoryModule() *Module {
	return NewModule(NewMemoryStore())
}

// NewPGModule creates a PostgreSQL + FORCE RLS progression Module.
func NewPGModule(pool *pgxpool.Pool) *Module {
	if pool == nil {
		return NewMemoryModule()
	}
	return NewModule(NewPGStore(pool))
}

// Service returns the underlying domain service.
func (m *Module) Service() *Service {
	return m.service
}

// ID implements core.Module.
func (m *Module) ID() string {
	return ModuleID
}

// RoutePrefixes mounts `/api/progression` on rootMux without colliding with
// the `galaxies` module's `/api/galaxies` prefix; `/api/galaxies/{id}/scan`
// and `/api/galaxies/{id}/exploration` dispatch via KillSwitchMiddleware.
func (m *Module) RoutePrefixes() []string {
	return []string{"/api/progression", "/api/modules/progression"}
}

// RegisterRoutes mounts all progression and galaxy-scan routes onto mux.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	m.service.ConfigureDeps(deps)
	registerRoutes(mux, m.service, deps.Auth)
}

// Subscribe wires EventBus listeners (currently producer-only).
func (m *Module) Subscribe(_ *eventbus.Bus) {}

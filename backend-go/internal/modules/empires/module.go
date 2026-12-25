package empires

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// ModuleID is the canonical vertical module identifier for empires.
const ModuleID = "empires"

// Module implements core.Module for galactic empires, atomic territory claims,
// alliances, and bilateral diplomacy.
type Module struct {
	service *Service
}

var _ core.Module = (*Module)(nil)
var _ core.RoutePrefixProvider = (*Module)(nil)

// NewModule constructs an empires vertical Module backed by store.
func NewModule(store Store) *Module {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Module{service: NewService(store)}
}

// NewMemoryModule creates an in-memory empires Module for offline/dev tests.
func NewMemoryModule() *Module {
	return NewModule(NewMemoryStore())
}

// NewPGModule creates a PostgreSQL + FORCE RLS empires Module.
func NewPGModule(pool *pgxpool.Pool) *Module {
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

// RoutePrefixes returns only the `/api/empires` prefixes for rootMux mounting so
// `/api/galaxies/{galaxyId}/...` routes are dispatched via ModuleRegistry.KillSwitchMiddleware
// without colliding with the `galaxies` module's `/api/galaxies` prefix.
func (m *Module) RoutePrefixes() []string {
	return []string{"/api/empires", "/api/modules/empires"}
}

// RegisterRoutes mounts all empire, claim, alliance, and diplomacy routes onto mux.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	m.service.ConfigureDeps(deps)
	registerRoutes(mux, m.service, deps.Auth)
}

// Subscribe wires EventBus listeners (currently producer-only).
func (m *Module) Subscribe(_ *eventbus.Bus) {}

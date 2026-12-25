package surface

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// ModuleID is the canonical vertical module identifier for planetary surface & xenobiology.
const ModuleID = "surface"

// Module implements core.Module for surface modeling, point sampling, xenobiology synthesis,
// survey bookmarks, colony cityscapes, and xenobiology discovery logs.
type Module struct {
	service *Service
}

var _ core.Module = (*Module)(nil)

// NewModule constructs a surface vertical Module backed by store.
func NewModule(store Store) *Module {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Module{service: NewService(store)}
}

// NewMemoryModule creates an in-memory surface Module for offline/dev tests.
func NewMemoryModule() *Module {
	return NewModule(NewMemoryStore())
}

// NewPGModule creates a PostgreSQL + FORCE RLS surface Module.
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

// RegisterRoutes mounts all `/api/surface/*` endpoints onto mux.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	m.service.ConfigureDeps(deps)
	registerRoutes(mux, m.service, deps.Auth)
}

// Subscribe wires EventBus listeners (currently producer-only).
func (m *Module) Subscribe(_ *eventbus.Bus) {}

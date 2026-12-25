package celldesigner

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// ModuleID is the canonical vertical module identifier for celldesigner.
const ModuleID = "celldesigner"

// Module implements core.Module for cloud 3D CustomMolecule libraries and
// biochemistry/organelle loadouts.
type Module struct {
	service *Service
}

var _ core.Module = (*Module)(nil)

// NewModule constructs a celldesigner vertical Module backed by store.
func NewModule(store Store) *Module {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Module{service: NewService(store)}
}

// NewMemoryModule creates an in-memory celldesigner Module for offline/dev tests.
func NewMemoryModule() *Module {
	return NewModule(NewMemoryStore())
}

// NewPGModule creates a PostgreSQL + FORCE RLS celldesigner Module.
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

// RegisterRoutes mounts all `/api/celldesigner/*` endpoints onto mux.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	m.service.ConfigureDeps(deps)
	registerRoutes(mux, m.service, deps.Auth)
}

// Subscribe wires EventBus listeners (currently producer-only).
func (m *Module) Subscribe(_ *eventbus.Bus) {}

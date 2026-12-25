package sectors

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// Module implements core.Module for the vertical `sectors` domain.
type Module struct {
	service *Service
}

var _ core.Module = (*Module)(nil)

// NewModule constructs a sectors Module backed by the given Store.
func NewModule(store Store) *Module {
	return &Module{
		service: NewService(store, nil),
	}
}

// NewMemoryModule constructs an offline/in-memory sectors Module.
func NewMemoryModule() *Module {
	return NewModule(NewMemoryStore())
}

// NewPGModule constructs a PostgreSQL + FORCE RLS sectors Module.
func NewPGModule(pool *pgxpool.Pool) *Module {
	if pool == nil {
		return NewMemoryModule()
	}
	return NewModule(NewPGStore(pool))
}

// ID returns the canonical module identifier.
func (m *Module) ID() string {
	return "sectors"
}

// Service returns the underlying domain service.
func (m *Module) Service() *Service {
	return m.service
}

// RegisterRoutes attaches sector config, sparse delta, and 3D preset HTTP routes onto mux.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	if pub := deps.EffectivePublisher(); pub != nil {
		m.service.SetPublisher(pub)
	}
	RegisterRoutes(mux, m.service, deps.Auth)
}

// Subscribe wires EventBus subscriptions for the sectors module.
func (m *Module) Subscribe(_ *eventbus.Bus) {
	// Sectors acts as a domain event producer (sector.*); no inbound subscriptions required.
}

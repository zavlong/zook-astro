package architect

import (
	"net/http"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// ModuleID is the unique vertical module identifier registered with core.ModuleRegistry.
const ModuleID = "architect"

// Module implements core.Module for Zook Astro's Cloud Architect Projects and
// SpaceEngine / Stellaris export & import engines.
type Module struct {
	store   Store
	service *Service
}

var (
	_ core.Module              = (*Module)(nil)
	_ core.RoutePrefixProvider = (*Module)(nil)
)

// NewModule constructs an Architect vertical module backed by store (defaults
// to an in-memory store when store is nil).
func NewModule(store Store) *Module {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Module{
		store:   store,
		service: NewService(store, nil),
	}
}

// ID returns the unique module identifier ("architect").
func (m *Module) ID() string {
	return ModuleID
}

// RoutePrefixes declares the HTTP prefix owned by this module.
func (m *Module) RoutePrefixes() []string {
	return []string{"/api/architect"}
}

// Service returns the underlying Architect domain service.
func (m *Module) Service() *Service {
	return m.service
}

// RegisterRoutes binds all Architect HTTP endpoints onto mux using stdlib net/http.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	if m.service == nil {
		m.service = NewService(m.store, deps.EffectivePublisher())
	} else {
		m.service.SetPublisher(deps.EffectivePublisher())
	}
	registerRoutes(mux, m.service, deps.Auth)
}

// Subscribe attaches domain event bus handlers for the Architect module.
func (m *Module) Subscribe(_ *eventbus.Bus) {
	// Architect acts primarily as an authoritative producer of project & compile events.
}

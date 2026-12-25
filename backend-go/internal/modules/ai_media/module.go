package ai_media

import (
	"net/http"

	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// ModuleID is the unique vertical module identifier registered with core.ModuleRegistry.
const ModuleID = "ai_media"

// Module implements core.Module for Zook Astro's Vault-Backed AI Image Proxy.
type Module struct {
	store   Store
	options ServiceOptions
	service *Service
}

var (
	_ core.Module              = (*Module)(nil)
	_ core.RoutePrefixProvider = (*Module)(nil)
)

// NewModule constructs an AI Media vertical module backed by store (defaults to
// an in-memory store when store is nil).
func NewModule(store Store, opts ...ServiceOptions) *Module {
	if store == nil {
		store = NewMemoryStore()
	}
	var cfg ServiceOptions
	if len(opts) > 0 {
		cfg = opts[0]
	}
	return &Module{
		store:   store,
		options: cfg,
		service: NewService(store, core.Deps{}, cfg),
	}
}

// ID returns the unique module identifier ("ai_media").
func (m *Module) ID() string {
	return ModuleID
}

// RoutePrefixes declares the HTTP prefix owned by this module.
func (m *Module) RoutePrefixes() []string {
	return []string{"/api/ai-media"}
}

// Service returns the underlying AI Media domain service.
func (m *Module) Service() *Service {
	return m.service
}

// RegisterRoutes binds all AI Media HTTP endpoints onto mux using stdlib net/http.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	if m.service == nil {
		m.service = NewService(m.store, deps, m.options)
	} else {
		m.service.BindDeps(deps)
	}
	registerRoutes(mux, m.service, deps.Auth)
}

// Subscribe attaches domain event bus handlers for the AI Media module.
func (m *Module) Subscribe(_ *eventbus.Bus) {
	// AI Media publishes ai_media.image.generated events and consumes quota/vault via contracts.
}

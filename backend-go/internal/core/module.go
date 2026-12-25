package core

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

var (
	// ErrNilModule indicates a nil Module was passed to ModuleRegistry.Register.
	ErrNilModule = errors.New("core: module cannot be nil")
	// ErrEmptyModuleID indicates a Module returned an empty or whitespace ID().
	ErrEmptyModuleID = errors.New("core: module id cannot be empty")
	// ErrDuplicateModuleID indicates a Module ID was already registered.
	ErrDuplicateModuleID = errors.New("core: duplicate module id")
)

// Deps bundles shared platform capabilities injected into vertical modules so
// modules never import concrete platform implementations or each other.
type Deps struct {
	Bus          *eventbus.Bus
	Publisher    contracts.EventPublisher
	Auth         contracts.AuthContext
	Quota        contracts.QuotaGuard
	Secrets      contracts.SecretProvider
	Audit        contracts.AuditLogger
	Realtime     contracts.RealtimeBroadcaster
	Catalog      contracts.CatalogProvider
	Capabilities contracts.CapabilityChecker
	AIUsage      contracts.AIUsageRecorder
}

// EffectivePublisher returns Deps.Publisher when set, falling back to Deps.Bus.
func (d Deps) EffectivePublisher() contracts.EventPublisher {
	if d.Publisher != nil {
		return d.Publisher
	}
	if d.Bus != nil {
		return d.Bus
	}
	return nil
}

// Module is the contract every vertical domain module implements.
type Module interface {
	ID() string
	RegisterRoutes(mux *http.ServeMux, deps Deps)
	Subscribe(bus *eventbus.Bus)
}

// RoutePrefixProvider may optionally be implemented by a Module whose HTTP
// routes live outside the default `/api/<module-id>` prefix.
type RoutePrefixProvider interface {
	RoutePrefixes() []string
}

type registeredModule struct {
	mod    Module
	id     string
	subMux *http.ServeMux
}

// ModuleRegistry manages vertical modules, enforces unique module IDs, and
// applies live capability kill-switch checks (`GA`/`BETA`/`DISABLED`) across
// both HTTP routes and event bus subscriptions.
type ModuleRegistry struct {
	mu           sync.RWMutex
	modules      []registeredModule
	byID         map[string]int
	capabilities contracts.CapabilityChecker
}

// NewModuleRegistry constructs a ModuleRegistry with an optional CapabilityChecker.
func NewModuleRegistry(checker ...contracts.CapabilityChecker) *ModuleRegistry {
	var capChecker contracts.CapabilityChecker
	if len(checker) > 0 {
		capChecker = checker[0]
	}
	return &ModuleRegistry{
		byID:         make(map[string]int),
		capabilities: capChecker,
	}
}

// SetCapabilityChecker attaches or updates the runtime capability kill-switch checker.
func (r *ModuleRegistry) SetCapabilityChecker(checker contracts.CapabilityChecker) {
	if r == nil {
		return
	}
	r.mu.Lock()
	r.capabilities = checker
	r.mu.Unlock()
}

// Register validates that m has a non-empty unique ID and adds it to the registry.
func (r *ModuleRegistry) Register(m Module) error {
	if m == nil {
		return ErrNilModule
	}
	id := strings.TrimSpace(m.ID())
	if id == "" {
		return ErrEmptyModuleID
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if _, exists := r.byID[id]; exists {
		return fmt.Errorf("%w: %q", ErrDuplicateModuleID, id)
	}
	r.byID[id] = len(r.modules)
	r.modules = append(r.modules, registeredModule{
		mod: m,
		id:  id,
	})
	return nil
}

// Get returns a registered Module by ID.
func (r *ModuleRegistry) Get(id string) (Module, bool) {
	if r == nil {
		return nil, false
	}
	r.mu.RLock()
	defer r.mu.RUnlock()

	idx, ok := r.byID[strings.TrimSpace(id)]
	if !ok {
		return nil, false
	}
	return r.modules[idx].mod, true
}

// IDs returns registered module IDs in registration order.
func (r *ModuleRegistry) IDs() []string {
	if r == nil {
		return nil
	}
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]string, len(r.modules))
	for i, rm := range r.modules {
		out[i] = rm.id
	}
	return out
}

// IsModuleEnabled evaluates whether moduleID is currently active (`GA` or `BETA`, not `DISABLED`).
func (r *ModuleRegistry) IsModuleEnabled(ctx context.Context, moduleID string) bool {
	if r == nil {
		return true
	}
	r.mu.RLock()
	checker := r.capabilities
	r.mu.RUnlock()

	if checker == nil {
		return true
	}
	return checker.IsCapabilityEnabled(ctx, moduleID)
}

// GateHandler wraps next so requests to a module whose capability kill-switch is
// DISABLED fail closed with HTTP 503 Service Unavailable.
func (r *ModuleRegistry) GateHandler(moduleID string, next http.Handler) http.Handler {
	if next == nil {
		next = http.NotFoundHandler()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if !r.IsModuleEnabled(req.Context(), moduleID) {
			writeDisabledCapability(w, moduleID)
			return
		}
		next.ServeHTTP(w, req)
	})
}

// Mount wires each module's EventBus subscriptions (guarded by the live capability
// kill-switch) and mounts its HTTP routes onto rootMux.
//
// Each module also gets an isolated sub-ServeMux so arbitrary route patterns
// work both via prefix mounting on rootMux AND via KillSwitchMiddleware / Handler.
func (r *ModuleRegistry) Mount(rootMux *http.ServeMux, deps Deps) {
	if r == nil {
		return
	}
	if deps.Capabilities != nil {
		r.mu.Lock()
		if r.capabilities == nil {
			r.capabilities = deps.Capabilities
		}
		r.mu.Unlock()
	}

	r.mu.Lock()
	snapshot := make([]*registeredModule, len(r.modules))
	for i := range r.modules {
		snapshot[i] = &r.modules[i]
	}
	r.mu.Unlock()

	for _, entry := range snapshot {
		if deps.Bus != nil {
			gatedBus := newGatedSubscriberBus(deps.Bus, func(ctx context.Context) bool {
				return r.IsModuleEnabled(ctx, entry.id)
			})
			entry.mod.Subscribe(gatedBus)
		}

		subMux := http.NewServeMux()
		entry.mod.RegisterRoutes(subMux, deps)

		r.mu.Lock()
		entry.subMux = subMux
		r.mu.Unlock()

		if rootMux != nil {
			gated := r.GateHandler(entry.id, subMux)
			for _, prefix := range resolveModulePrefixes(entry.id, entry.mod) {
				trimmed := strings.TrimRight(prefix, "/")
				if trimmed == "" {
					continue
				}
				rootMux.Handle(trimmed, gated)
				rootMux.Handle(trimmed+"/", gated)
			}
		}
	}
}

// KillSwitchMiddleware intercepts any request matching a mounted module's subMux
// (even for custom route patterns outside `/api/<id>`) and enforces the live
// capability kill-switch before delegating to the module or fallback handler.
func (r *ModuleRegistry) KillSwitchMiddleware(fallback http.Handler) http.Handler {
	if fallback == nil {
		fallback = http.NotFoundHandler()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		r.mu.RLock()
		entries := make([]registeredModule, len(r.modules))
		copy(entries, r.modules)
		r.mu.RUnlock()

		for _, entry := range entries {
			if entry.subMux == nil {
				continue
			}
			if _, pattern := entry.subMux.Handler(req); pattern != "" {
				if !r.IsModuleEnabled(req.Context(), entry.id) {
					writeDisabledCapability(w, entry.id)
					return
				}
				entry.subMux.ServeHTTP(w, req)
				return
			}
		}
		fallback.ServeHTTP(w, req)
	})
}

func resolveModulePrefixes(id string, m Module) []string {
	if pp, ok := m.(RoutePrefixProvider); ok {
		if custom := pp.RoutePrefixes(); len(custom) > 0 {
			return custom
		}
	}
	slug := strings.ReplaceAll(strings.ToLower(id), "_", "-")
	out := []string{"/api/" + slug, "/api/modules/" + slug}
	if slug != id {
		out = append(out, "/api/"+id, "/api/modules/"+id)
	}
	return out
}

// newGatedSubscriberBus returns a lightweight proxy *eventbus.Bus whose
// subscriptions forward onto targetBus with a live kill-switch check.
func newGatedSubscriberBus(target *eventbus.Bus, enabled func(context.Context) bool) *eventbus.Bus {
	proxy := eventbus.New()
	// Forward any events published locally on proxy to target as well.
	// Wait: modules call bus.Subscribe(...) inside Module.Subscribe(bus).
	// To register gated handlers directly onto target while keeping Module.Subscribe(*eventbus.Bus)
	// typed cleanly on *eventbus.Bus, we intercept via target->proxy bridge!
	target.Subscribe("*", func(ctx context.Context, evt eventbus.Event) {
		if enabled == nil || enabled(ctx) {
			proxy.Publish(ctx, evt)
		}
	})
	return proxy
}

func writeDisabledCapability(w http.ResponseWriter, moduleID string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusServiceUnavailable)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"error":    "capability_disabled",
		"moduleId": moduleID,
		"status":   http.StatusServiceUnavailable,
		"message":  fmt.Sprintf("Module %q is currently disabled by a platform capability kill-switch.", moduleID),
	})
}

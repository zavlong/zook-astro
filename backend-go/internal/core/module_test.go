package core

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

type stubCapabilityChecker struct {
	mu     sync.RWMutex
	states map[string]string
}

func newStubCapabilityChecker() *stubCapabilityChecker {
	return &stubCapabilityChecker{states: make(map[string]string)}
}

func (s *stubCapabilityChecker) SetStatus(id, status string) {
	s.mu.Lock()
	s.states[id] = status
	s.mu.Unlock()
}

func (s *stubCapabilityChecker) GetCapabilityStatus(_ context.Context, id string) string {
	s.mu.RLock()
	st, ok := s.states[id]
	s.mu.RUnlock()
	if !ok {
		return contracts.CapabilityGA
	}
	norm, valid := contracts.NormalizeCapabilityStatus(st)
	if !valid {
		return contracts.CapabilityGA
	}
	return norm
}

func (s *stubCapabilityChecker) IsCapabilityEnabled(ctx context.Context, id string) bool {
	return s.GetCapabilityStatus(ctx, id) != contracts.CapabilityDisabled
}

type fakeModule struct {
	id       string
	prefixes []string
	events   atomic.Int32
}

func (m *fakeModule) ID() string { return m.id }

func (m *fakeModule) RoutePrefixes() []string { return m.prefixes }

func (m *fakeModule) RegisterRoutes(mux *http.ServeMux, _ Deps) {
	base := "/api/" + m.id
	if len(m.prefixes) > 0 {
		base = m.prefixes[0]
	}
	mux.HandleFunc("GET "+base+"/ping", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"module": m.id,
			"ok":     true,
		})
	})
}

func (m *fakeModule) Subscribe(bus *eventbus.Bus) {
	bus.Subscribe("galaxy.*", func(_ context.Context, _ eventbus.Event) {
		m.events.Add(1)
	})
}

func TestModuleRegistryUniqueValidation(t *testing.T) {
	reg := NewModuleRegistry()

	if err := reg.Register(nil); !errors.Is(err, ErrNilModule) {
		t.Fatalf("expected ErrNilModule, got %v", err)
	}
	if err := reg.Register(&fakeModule{id: "   "}); !errors.Is(err, ErrEmptyModuleID) {
		t.Fatalf("expected ErrEmptyModuleID, got %v", err)
	}
	if err := reg.Register(&fakeModule{id: "xenobiology"}); err != nil {
		t.Fatalf("unexpected register error: %v", err)
	}
	if err := reg.Register(&fakeModule{id: "xenobiology"}); !errors.Is(err, ErrDuplicateModuleID) {
		t.Fatalf("expected ErrDuplicateModuleID, got %v", err)
	}

	if _, ok := reg.Get("xenobiology"); !ok {
		t.Fatalf("expected to find registered module xenobiology")
	}
	ids := reg.IDs()
	if len(ids) != 1 || ids[0] != "xenobiology" {
		t.Fatalf("unexpected module IDs: %v", ids)
	}
}

func TestModuleRegistryKillSwitchHTTPAndEventBus(t *testing.T) {
	checker := newStubCapabilityChecker()
	checker.SetStatus("aimedia", contracts.CapabilityGA)
	checker.SetStatus("stargen", contracts.CapabilityBeta)

	bus := eventbus.New()
	reg := NewModuleRegistry(checker)

	aiMod := &fakeModule{id: "aimedia"}
	starMod := &fakeModule{id: "stargen", prefixes: []string{"/api/stars"}}

	if err := reg.Register(aiMod); err != nil {
		t.Fatalf("register aimedia: %v", err)
	}
	if err := reg.Register(starMod); err != nil {
		t.Fatalf("register stargen: %v", err)
	}

	rootMux := http.NewServeMux()
	reg.Mount(rootMux, Deps{
		Bus:          bus,
		Capabilities: checker,
	})

	// 1. Both GA and BETA modules respond 200 OK and receive events.
	rec := httptest.NewRecorder()
	rootMux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/aimedia/ping", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for GA module, got %d: %s", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	rootMux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/stars/ping", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for BETA custom-prefix module, got %d", rec.Code)
	}

	bus.Publish(context.Background(), eventbus.Event{Type: "galaxy.generated", GalaxyID: "g-1"})
	if aiMod.events.Load() != 1 || starMod.events.Load() != 1 {
		t.Fatalf("expected both modules to receive event, got ai=%d star=%d", aiMod.events.Load(), starMod.events.Load())
	}

	// 2. Flip kill-switch on aimedia -> DISABLED; verify HTTP 503 and event gating!
	checker.SetStatus("aimedia", contracts.CapabilityDisabled)

	rec = httptest.NewRecorder()
	rootMux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/aimedia/ping", nil))
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when module disabled, got %d", rec.Code)
	}

	bus.Publish(context.Background(), eventbus.Event{Type: "galaxy.generated", GalaxyID: "g-2"})
	if aiMod.events.Load() != 1 || starMod.events.Load() != 2 {
		t.Fatalf("disabled module must not process events: ai=%d star=%d", aiMod.events.Load(), starMod.events.Load())
	}

	// 3. Re-enable aimedia -> BETA; verify instant recovery without remount.
	checker.SetStatus("aimedia", "beta")
	rec = httptest.NewRecorder()
	rootMux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/aimedia/ping", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after re-enabling capability, got %d", rec.Code)
	}
}

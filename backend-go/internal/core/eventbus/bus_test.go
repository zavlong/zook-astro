package eventbus

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestBusExactAndWildcardSubscriptions(t *testing.T) {
	bus := New()

	var (
		exactCount   atomic.Int32
		prefixCount  atomic.Int32
		segmentCount atomic.Int32
		globalCount  atomic.Int32
		lastEvent    Event
		mu           sync.Mutex
	)

	unsubExact := bus.Subscribe("empire.turn.submitted", func(_ context.Context, evt Event) {
		exactCount.Add(1)
		mu.Lock()
		lastEvent = evt
		mu.Unlock()
	})
	bus.Subscribe("empire.*", func(_ context.Context, _ Event) {
		prefixCount.Add(1)
	})
	bus.Subscribe("*.created", func(_ context.Context, _ Event) {
		segmentCount.Add(1)
	})
	bus.Subscribe("*", func(_ context.Context, _ Event) {
		globalCount.Add(1)
	})

	if got := bus.SubscriberCount(); got != 4 {
		t.Fatalf("expected 4 subscribers, got %d", got)
	}

	bus.Publish(context.Background(), Event{
		Type:     "empire.turn.submitted",
		GalaxyID: "gal-42",
		OrgID:    "org-alpha",
		ActorID:  "usr-1",
		Payload:  map[string]any{"turn": 12},
	})

	if exactCount.Load() != 1 || prefixCount.Load() != 1 || globalCount.Load() != 1 || segmentCount.Load() != 0 {
		t.Fatalf("unexpected counts after empire.turn.submitted: exact=%d prefix=%d seg=%d global=%d",
			exactCount.Load(), prefixCount.Load(), segmentCount.Load(), globalCount.Load())
	}

	mu.Lock()
	if lastEvent.GalaxyID != "gal-42" || lastEvent.OrgID != "org-alpha" || lastEvent.ActorID != "usr-1" || lastEvent.Timestamp.IsZero() {
		t.Fatalf("unexpected event metadata: %+v", lastEvent)
	}
	mu.Unlock()

	bus.Publish(context.Background(), Event{
		Type:     "sector.created",
		GalaxyID: "gal-42",
	})
	if segmentCount.Load() != 1 || globalCount.Load() != 2 || prefixCount.Load() != 1 {
		t.Fatalf("unexpected counts after sector.created: seg=%d global=%d prefix=%d",
			segmentCount.Load(), globalCount.Load(), prefixCount.Load())
	}

	// Unsubscribe exact listener and ensure idempotency.
	unsubExact()
	unsubExact()
	if got := bus.SubscriberCount(); got != 3 {
		t.Fatalf("expected 3 subscribers after unsubscribe, got %d", got)
	}

	bus.Publish(context.Background(), Event{Type: "empire.turn.submitted"})
	if exactCount.Load() != 1 || prefixCount.Load() != 2 {
		t.Fatalf("unsubscribed exact handler should not fire: exact=%d prefix=%d", exactCount.Load(), prefixCount.Load())
	}
}

func TestBusPanicIsolationAndConcurrency(t *testing.T) {
	bus := New()

	var panics atomic.Int32
	var delivered atomic.Int32

	bus.SetPanicHandler(func(_ Event, _ any) {
		panics.Add(1)
	})

	bus.Subscribe("realtime.*", func(_ context.Context, _ Event) {
		panic("simulated subscriber panic")
	})
	bus.Subscribe("realtime.*", func(_ context.Context, _ Event) {
		delivered.Add(1)
	})

	const workers = 16
	const perWorker = 25
	var wg sync.WaitGroup
	wg.Add(workers)
	for w := 0; w < workers; w++ {
		go func(id int) {
			defer wg.Done()
			for i := 0; i < perWorker; i++ {
				if i%5 == 0 {
					unsub := bus.Subscribe("ephemeral.*", func(_ context.Context, _ Event) {})
					unsub()
				}
				bus.PublishConcurrent(context.Background(), Event{
					Type:      "realtime.lobby.delta",
					GalaxyID:  "gal-race",
					OrgID:     "org-race",
					ActorID:   "actor",
					Timestamp: time.Now().UTC(),
				})
			}
		}(w)
	}
	wg.Wait()

	want := int32(workers * perWorker)
	if panics.Load() != want || delivered.Load() != want {
		t.Fatalf("expected panics=%d delivered=%d, got panics=%d delivered=%d",
			want, want, panics.Load(), delivered.Load())
	}
}

func TestMatchTopicPatterns(t *testing.T) {
	cases := []struct {
		pattern string
		topic   string
		want    bool
	}{
		{"*", "galaxy.created", true},
		{"empire.*", "empire.created", true},
		{"empire.*", "empire.fleet.moved", true},
		{"empire.*", "empire", false},
		{"*.updated", "sector.updated", true},
		{"*.updated", "sector.hex.updated", false},
		{"**.updated", "sector.hex.updated", true},
		{"galaxy.*.colonized", "galaxy.hex.colonized", true},
		{"galaxy.*.colonized", "galaxy.colonized", false},
	}
	for _, tc := range cases {
		if got := MatchTopic(tc.pattern, tc.topic); got != tc.want {
			t.Errorf("MatchTopic(%q, %q) = %v, want %v", tc.pattern, tc.topic, got, tc.want)
		}
	}
}

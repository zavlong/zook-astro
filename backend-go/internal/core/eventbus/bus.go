package eventbus

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Event aliases contracts.Event (`Event{ID, Type, GalaxyID, OrgID, ActorID, Payload, Timestamp}`)
// so Bus satisfies contracts.EventPublisher directly with zero adapter allocation.
type Event = contracts.Event

// Handler processes a published domain event.
type Handler func(ctx context.Context, evt Event)

// PanicHandler receives any recovered panic raised inside a subscriber Handler.
type PanicHandler func(evt Event, recovered any)

type subscription struct {
	id      uint64
	pattern string
	isWild  bool
	handler Handler
}

// Bus is a thread-safe in-process pub/sub event bus supporting exact topic and
// wildcard subscriptions (`*`, `empire.*`, `*.updated`, `sector.**`).
type Bus struct {
	mu           sync.RWMutex
	nextID       atomic.Uint64
	exactSubs    map[string][]subscription
	wildcardSubs []subscription
	onPanic      PanicHandler
}

var _ contracts.EventPublisher = (*Bus)(nil)

// New constructs an empty thread-safe EventBus.
func New() *Bus {
	return &Bus{
		exactSubs: make(map[string][]subscription),
	}
}

// SetPanicHandler configures an optional callback invoked if a subscriber panics.
// Regardless of whether onPanic is set, panics inside subscribers are recovered
// so a faulty listener cannot crash the server or block sibling subscribers.
func (b *Bus) SetPanicHandler(fn PanicHandler) {
	if b == nil {
		return
	}
	b.mu.Lock()
	b.onPanic = fn
	b.mu.Unlock()
}

// Subscribe registers handler for pattern (an exact topic like "empire.turn.ended",
// global "*", prefix wildcard "empire.*", or segment wildcard "*.created") and
// returns an idempotent unsubscribe closure.
func (b *Bus) Subscribe(pattern string, handler Handler) func() {
	if b == nil || handler == nil {
		return func() {}
	}
	norm := strings.TrimSpace(pattern)
	if norm == "" {
		return func() {}
	}

	subID := b.nextID.Add(1)
	isWild := strings.Contains(norm, "*")
	sub := subscription{
		id:      subID,
		pattern: norm,
		isWild:  isWild,
		handler: handler,
	}

	b.mu.Lock()
	if isWild {
		b.wildcardSubs = append(b.wildcardSubs, sub)
	} else {
		b.exactSubs[norm] = append(b.exactSubs[norm], sub)
	}
	b.mu.Unlock()

	var once sync.Once
	return func() {
		once.Do(func() {
			b.unsubscribe(subID, norm, isWild)
		})
	}
}

func (b *Bus) unsubscribe(id uint64, pattern string, isWild bool) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if isWild {
		filtered := b.wildcardSubs[:0]
		for _, s := range b.wildcardSubs {
			if s.id != id {
				filtered = append(filtered, s)
			}
		}
		b.wildcardSubs = filtered
		return
	}
	list := b.exactSubs[pattern]
	if len(list) == 0 {
		return
	}
	filtered := list[:0]
	for _, s := range list {
		if s.id != id {
			filtered = append(filtered, s)
		}
	}
	if len(filtered) == 0 {
		delete(b.exactSubs, pattern)
	} else {
		b.exactSubs[pattern] = filtered
	}
}

// Publish dispatches evt synchronously to all matching exact and wildcard subscribers.
func (b *Bus) Publish(ctx context.Context, evt Event) {
	if b == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	evt = normalizeEvent(evt)
	if evt.Type == "" {
		return
	}

	handlers, panicFn := b.matchingHandlers(evt.Type)
	for _, h := range handlers {
		invokeSafely(ctx, h, evt, panicFn)
	}
}

// PublishConcurrent fans out evt concurrently across all matching subscribers
// and waits for them to complete.
func (b *Bus) PublishConcurrent(ctx context.Context, evt Event) {
	if b == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	evt = normalizeEvent(evt)
	if evt.Type == "" {
		return
	}

	handlers, panicFn := b.matchingHandlers(evt.Type)
	if len(handlers) == 0 {
		return
	}

	var wg sync.WaitGroup
	wg.Add(len(handlers))
	for _, h := range handlers {
		go func(fn Handler) {
			defer wg.Done()
			invokeSafely(ctx, fn, evt, panicFn)
		}(h)
	}
	wg.Wait()
}

// SubscriberCount returns the total number of registered subscriptions.
func (b *Bus) SubscriberCount() int {
	if b == nil {
		return 0
	}
	b.mu.RLock()
	defer b.mu.RUnlock()

	total := len(b.wildcardSubs)
	for _, subs := range b.exactSubs {
		total += len(subs)
	}
	return total
}

func normalizeEvent(evt Event) Event {
	evt.Type = strings.TrimSpace(evt.Type)
	if evt.ID == "" {
		evt.ID = uuid.NewString()
	}
	if evt.Timestamp.IsZero() {
		evt.Timestamp = time.Now().UTC()
	}
	return evt
}

func (b *Bus) matchingHandlers(eventType string) ([]Handler, PanicHandler) {
	b.mu.RLock()
	defer b.mu.RUnlock()

	exact := b.exactSubs[eventType]
	out := make([]Handler, 0, len(exact)+len(b.wildcardSubs))
	for _, s := range exact {
		out = append(out, s.handler)
	}
	for _, s := range b.wildcardSubs {
		if MatchTopic(s.pattern, eventType) {
			out = append(out, s.handler)
		}
	}
	return out, b.onPanic
}

func invokeSafely(ctx context.Context, fn Handler, evt Event, onPanic PanicHandler) {
	defer func() {
		if r := recover(); r != nil && onPanic != nil {
			onPanic(evt, r)
		}
	}()
	fn(ctx, evt)
}

// MatchTopic matches dot-delimited event types against exact topics and wildcards:
//   - "*" or "**" matches any non-empty event type
//   - Trailing ".*" (e.g. "empire.*") matches any event with prefix "empire." (1+ sub-segments)
//   - Segment "*" (e.g. "*.created" or "galaxy.*.updated") matches exactly one dot segment
//   - Segment "**" matches zero or more dot segments
func MatchTopic(pattern, eventType string) bool {
	pattern = strings.TrimSpace(pattern)
	eventType = strings.TrimSpace(eventType)
	if pattern == "" || eventType == "" {
		return false
	}
	if pattern == "*" || pattern == "**" || pattern == eventType {
		return true
	}
	if strings.HasSuffix(pattern, ".*") && !strings.Contains(strings.TrimSuffix(pattern, ".*"), "*") {
		prefix := strings.TrimSuffix(pattern, "*")
		return strings.HasPrefix(eventType, prefix) && len(eventType) > len(prefix)
	}
	pSegs := strings.Split(pattern, ".")
	eSegs := strings.Split(eventType, ".")
	return matchSegments(pSegs, eSegs)
}

func matchSegments(pSegs, eSegs []string) bool {
	if len(pSegs) == 0 {
		return len(eSegs) == 0
	}
	if pSegs[0] == "**" {
		if matchSegments(pSegs[1:], eSegs) {
			return true
		}
		return len(eSegs) > 0 && matchSegments(pSegs, eSegs[1:])
	}
	if len(eSegs) == 0 {
		return false
	}
	if pSegs[0] == "*" || pSegs[0] == eSegs[0] {
		return matchSegments(pSegs[1:], eSegs[1:])
	}
	return false
}

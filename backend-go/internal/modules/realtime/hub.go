package realtime

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

const (
	defaultRingCapacity      = 256
	defaultClientBuffer      = 64
	defaultPresenceTTL       = 60 * time.Second
	defaultHeartbeatInterval = 15 * time.Second
)

// StreamEnvelope wraps a RealtimeMessage with a monotonic sequence ID for SSE
// Last-Event-ID replay and an OriginNodeID for multi-replica deduplication.
type StreamEnvelope struct {
	Seq          uint64                    `json:"seq"`
	EventID      string                    `json:"eventId"`
	OriginNodeID string                    `json:"originNodeId,omitempty"`
	Scope        string                    `json:"scope"` // galaxy | org | user
	ScopeID      string                    `json:"scopeId"`
	Message      contracts.RealtimeMessage `json:"message"`
}

// RemotePublisher forwards local envelopes to other replicas (e.g. Postgres NOTIFY).
type RemotePublisher interface {
	Publish(ctx context.Context, env StreamEnvelope) error
}

// FogFilterFunc determines whether a galaxy-scoped realtime message may be
// delivered (live or replayed) to userID under competitive fog-of-war rules.
type FogFilterFunc func(ctx context.Context, galaxyID, userID string, msg contracts.RealtimeMessage) bool

// Client represents a single active SSE or WebSocket subscription channel.
type Client struct {
	ID       string
	UserID   string
	GalaxyID string
	OrgID    string
	ch       chan StreamEnvelope
}

// Events returns the read-only delivery channel for this client.
func (c *Client) Events() <-chan StreamEnvelope {
	return c.ch
}

type galaxyRing struct {
	cap   int
	items []StreamEnvelope
}

func newGalaxyRing(capacity int) *galaxyRing {
	if capacity <= 0 {
		capacity = defaultRingCapacity
	}
	return &galaxyRing{
		cap:   capacity,
		items: make([]StreamEnvelope, 0, capacity),
	}
}

func (r *galaxyRing) Push(env StreamEnvelope) {
	if len(r.items) < r.cap {
		r.items = append(r.items, env)
		return
	}
	copy(r.items, r.items[1:])
	r.items[len(r.items)-1] = env
}

func (r *galaxyRing) Since(lastSeq uint64) []StreamEnvelope {
	if len(r.items) == 0 {
		return nil
	}
	var out []StreamEnvelope
	for _, env := range r.items {
		if env.Seq > lastSeq {
			out = append(out, env)
		}
	}
	return out
}

// Hub coordinates per-galaxy/org/user fan-out, Last-Event-ID replay buffers,
// in-memory lobby presence, and multi-replica PG LISTEN/NOTIFY bridging.
type Hub struct {
	nodeID            string
	ringCap           int
	presenceTTL       time.Duration
	heartbeatInterval time.Duration
	seq               atomic.Uint64

	mu           sync.RWMutex
	galaxySubs   map[string]map[string]*Client
	orgSubs      map[string]map[string]*Client
	userSubs     map[string]map[string]*Client
	rings        map[string]*galaxyRing
	presence     map[string]map[string]PresenceEntry // galaxyID -> userID -> entry
	remotePub    RemotePublisher
	fogFilter    FogFilterFunc
}

var _ contracts.RealtimeBroadcaster = (*Hub)(nil)

// HubOption customizes Hub parameters (e.g. shorter heartbeats in tests).
type HubOption func(*Hub)

// WithRingCapacity configures per-galaxy replay buffer size.
func WithRingCapacity(n int) HubOption {
	return func(h *Hub) {
		if n > 0 {
			h.ringCap = n
		}
	}
}

// WithPresenceTTL configures when idle presence entries expire.
func WithPresenceTTL(d time.Duration) HubOption {
	return func(h *Hub) {
		if d > 0 {
			h.presenceTTL = d
		}
	}
}

// WithHeartbeatInterval configures SSE keepalive & WS ping cadence.
func WithHeartbeatInterval(d time.Duration) HubOption {
	return func(h *Hub) {
		if d > 0 {
			h.heartbeatInterval = d
		}
	}
}

// NewHub constructs a Realtime Hub.
func NewHub(opts ...HubOption) *Hub {
	h := &Hub{
		nodeID:            uuid.NewString(),
		ringCap:           defaultRingCapacity,
		presenceTTL:       defaultPresenceTTL,
		heartbeatInterval: defaultHeartbeatInterval,
		galaxySubs:        make(map[string]map[string]*Client),
		orgSubs:           make(map[string]map[string]*Client),
		userSubs:          make(map[string]map[string]*Client),
		rings:             make(map[string]*galaxyRing),
		presence:          make(map[string]map[string]PresenceEntry),
	}
	for _, fn := range opts {
		if fn != nil {
			fn(h)
		}
	}
	return h
}

// NodeID returns this replica's unique origin identifier.
func (h *Hub) NodeID() string {
	return h.nodeID
}

// HeartbeatInterval returns the configured keepalive interval.
func (h *Hub) HeartbeatInterval() time.Duration {
	return h.heartbeatInterval
}

// SetRemotePublisher attaches an optional multi-replica transport (such as PGListener).
func (h *Hub) SetRemotePublisher(pub RemotePublisher) {
	h.mu.Lock()
	h.remotePub = pub
	h.mu.Unlock()
}

// SetFogFilter attaches a competitive fog-of-war filter enforced on both live
// galaxy broadcasts and Last-Event-ID event replays.
func (h *Hub) SetFogFilter(fn FogFilterFunc) {
	h.mu.Lock()
	h.fogFilter = fn
	h.mu.Unlock()
}

// SubscribeGalaxy registers a live client for a galaxy stream and returns an unsubscribe closure.
func (h *Hub) SubscribeGalaxy(galaxyID, userID, orgID string) (*Client, func()) {
	galID := strings.TrimSpace(galaxyID)
	c := &Client{
		ID:       uuid.NewString(),
		UserID:   strings.TrimSpace(userID),
		GalaxyID: galID,
		OrgID:    strings.TrimSpace(orgID),
		ch:       make(chan StreamEnvelope, defaultClientBuffer),
	}

	h.mu.Lock()
	if galID != "" {
		if h.galaxySubs[galID] == nil {
			h.galaxySubs[galID] = make(map[string]*Client)
		}
		h.galaxySubs[galID][c.ID] = c
	}
	if c.OrgID != "" {
		if h.orgSubs[c.OrgID] == nil {
			h.orgSubs[c.OrgID] = make(map[string]*Client)
		}
		h.orgSubs[c.OrgID][c.ID] = c
	}
	if c.UserID != "" {
		if h.userSubs[c.UserID] == nil {
			h.userSubs[c.UserID] = make(map[string]*Client)
		}
		h.userSubs[c.UserID][c.ID] = c
	}
	h.mu.Unlock()

	var once sync.Once
	return c, func() {
		once.Do(func() {
			h.unsubscribe(c)
		})
	}
}

func (h *Hub) unsubscribe(c *Client) {
	h.mu.Lock()
	if c.GalaxyID != "" {
		if m := h.galaxySubs[c.GalaxyID]; m != nil {
			delete(m, c.ID)
			if len(m) == 0 {
				delete(h.galaxySubs, c.GalaxyID)
			}
		}
	}
	if c.OrgID != "" {
		if m := h.orgSubs[c.OrgID]; m != nil {
			delete(m, c.ID)
			if len(m) == 0 {
				delete(h.orgSubs, c.OrgID)
			}
		}
	}
	if c.UserID != "" {
		if m := h.userSubs[c.UserID]; m != nil {
			delete(m, c.ID)
			if len(m) == 0 {
				delete(h.userSubs, c.UserID)
			}
		}
	}
	h.mu.Unlock()
}

// ReplayGalaxy returns buffered envelopes after lastEventID (numeric sequence string).
func (h *Hub) ReplayGalaxy(galaxyID, lastEventID string) []StreamEnvelope {
	trimmed := strings.TrimSpace(lastEventID)
	if trimmed == "" {
		return nil
	}
	lastSeq, err := strconv.ParseUint(trimmed, 10, 64)
	if err != nil {
		return nil
	}
	h.mu.RLock()
	defer h.mu.RUnlock()

	ring := h.rings[strings.TrimSpace(galaxyID)]
	if ring == nil {
		return nil
	}
	return ring.Since(lastSeq)
}

// ReplayGalaxyForUser returns buffered envelopes after lastEventID filtered
// through the configured FogFilterFunc so SSE/WS replay never leaks fogged events.
func (h *Hub) ReplayGalaxyForUser(ctx context.Context, galaxyID, userID, lastEventID string) []StreamEnvelope {
	raw := h.ReplayGalaxy(galaxyID, lastEventID)
	if len(raw) == 0 {
		return nil
	}
	h.mu.RLock()
	filter := h.fogFilter
	h.mu.RUnlock()
	if filter == nil {
		return raw
	}
	galID := strings.TrimSpace(galaxyID)
	uid := strings.TrimSpace(userID)
	filtered := make([]StreamEnvelope, 0, len(raw))
	for _, env := range raw {
		if filter(ctx, galID, uid, env.Message) {
			filtered = append(filtered, env)
		}
	}
	return filtered
}

// BroadcastGalaxy implements contracts.RealtimeBroadcaster.
func (h *Hub) BroadcastGalaxy(ctx context.Context, galaxyID string, msg contracts.RealtimeMessage) error {
	galID := strings.TrimSpace(galaxyID)
	if galID == "" {
		return nil
	}
	if msg.GalaxyID == "" {
		msg.GalaxyID = galID
	}
	return h.broadcast(ctx, "galaxy", galID, msg, true)
}

// BroadcastOrg implements contracts.RealtimeBroadcaster.
func (h *Hub) BroadcastOrg(ctx context.Context, orgID string, msg contracts.RealtimeMessage) error {
	id := strings.TrimSpace(orgID)
	if id == "" {
		return nil
	}
	if msg.OrgID == "" {
		msg.OrgID = id
	}
	return h.broadcast(ctx, "org", id, msg, true)
}

// SendUser implements contracts.RealtimeBroadcaster.
func (h *Hub) SendUser(ctx context.Context, userID string, msg contracts.RealtimeMessage) error {
	id := strings.TrimSpace(userID)
	if id == "" {
		return nil
	}
	return h.broadcast(ctx, "user", id, msg, true)
}

// DispatchRemote fans out an envelope received from another replica (e.g. PG NOTIFY),
// ignoring envelopes originating from this node to prevent echo loops.
func (h *Hub) DispatchRemote(env StreamEnvelope) {
	if env.OriginNodeID == h.nodeID {
		return
	}
	_ = h.broadcast(context.Background(), env.Scope, env.ScopeID, env.Message, false)
}

func (h *Hub) broadcast(ctx context.Context, scope, scopeID string, msg contracts.RealtimeMessage, publishRemote bool) error {
	if msg.Timestamp.IsZero() {
		msg.Timestamp = time.Now().UTC()
	}
	if msg.Topic == "" && msg.Event != "" {
		if idx := strings.IndexByte(msg.Event, '.'); idx > 0 {
			msg.Topic = msg.Event[:idx]
		} else {
			msg.Topic = msg.Event
		}
	}

	seq := h.seq.Add(1)
	env := StreamEnvelope{
		Seq:          seq,
		EventID:      strconv.FormatUint(seq, 10),
		OriginNodeID: h.nodeID,
		Scope:        scope,
		ScopeID:      scopeID,
		Message:      msg,
	}

	h.mu.Lock()
	var targets []*Client
	switch scope {
	case "galaxy":
		ring := h.rings[scopeID]
		if ring == nil {
			ring = newGalaxyRing(h.ringCap)
			h.rings[scopeID] = ring
		}
		ring.Push(env)
		for _, c := range h.galaxySubs[scopeID] {
			targets = append(targets, c)
		}
	case "org":
		for _, c := range h.orgSubs[scopeID] {
			targets = append(targets, c)
		}
	case "user":
		for _, c := range h.userSubs[scopeID] {
			targets = append(targets, c)
		}
	}
	remotePub := h.remotePub
	fogFilter := h.fogFilter
	h.mu.Unlock()

	for _, c := range targets {
		if scope == "galaxy" && fogFilter != nil && !fogFilter(ctx, scopeID, c.UserID, msg) {
			continue
		}
		select {
		case c.ch <- env:
		default:
			// Slow consumer: drop oldest unread message to stay non-blocking.
			select {
			case <-c.ch:
			default:
			}
			select {
			case c.ch <- env:
			default:
			}
		}
	}

	if publishRemote && remotePub != nil {
		if err := remotePub.Publish(ctx, env); err != nil {
			return err
		}
	}
	return nil
}

// MarshalEnvelope serializes a StreamEnvelope to JSON.
func MarshalEnvelope(env StreamEnvelope) ([]byte, error) {
	return json.Marshal(env)
}

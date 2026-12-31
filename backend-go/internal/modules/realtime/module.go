package realtime

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
)

// Module implements core.Module (`ID() == "realtime"`) and contracts.RealtimeBroadcaster.
// It subscribes to EventBus `**`, fans out events per galaxy/org, tracks lobby
// presence, and serves SSE + stdlib RFC6455 WebSocket streams.
type Module struct {
	hub        *Hub
	pgListener *PGListener
}

var (
	_ core.Module                   = (*Module)(nil)
	_ contracts.RealtimeBroadcaster = (*Module)(nil)
)

// NewModule constructs a realtime Module with optional PostgreSQL LISTEN/NOTIFY
// backing (nil pool cleanly runs in offline/single-node memory mode).
func NewModule(pool *pgxpool.Pool, opts ...HubOption) *Module {
	hub := NewHub(opts...)
	m := &Module{hub: hub}
	if pool != nil {
		listener := NewPGListener(pool, hub, DefaultPGChannel)
		hub.SetRemotePublisher(listener)
		m.pgListener = listener
	}
	return m
}

// NewMemoryModule constructs an offline/in-memory realtime Module.
func NewMemoryModule(opts ...HubOption) *Module {
	return NewModule(nil, opts...)
}

// ID returns the canonical module identifier.
func (m *Module) ID() string {
	return "realtime"
}

// Hub returns the underlying realtime Hub.
func (m *Module) Hub() *Hub {
	return m.hub
}

// SetFogFilter configures competitive fog-of-war filtering on the underlying Hub.
func (m *Module) SetFogFilter(fn FogFilterFunc) {
	if m != nil && m.hub != nil {
		m.hub.SetFogFilter(fn)
	}
}

// StartPGListener starts the background PostgreSQL LISTEN loop when configured.
func (m *Module) StartPGListener(ctx context.Context) {
	if m.pgListener != nil {
		m.pgListener.Start(ctx)
	}
}

// Close stops background listeners cleanly.
func (m *Module) Close() {
	if m.pgListener != nil {
		m.pgListener.Stop()
	}
}

// BroadcastGalaxy implements contracts.RealtimeBroadcaster.
func (m *Module) BroadcastGalaxy(ctx context.Context, galaxyID string, msg contracts.RealtimeMessage) error {
	return m.hub.BroadcastGalaxy(ctx, galaxyID, msg)
}

// BroadcastOrg implements contracts.RealtimeBroadcaster.
func (m *Module) BroadcastOrg(ctx context.Context, orgID string, msg contracts.RealtimeMessage) error {
	return m.hub.BroadcastOrg(ctx, orgID, msg)
}

// SendUser implements contracts.RealtimeBroadcaster.
func (m *Module) SendUser(ctx context.Context, userID string, msg contracts.RealtimeMessage) error {
	return m.hub.SendUser(ctx, userID, msg)
}

// Subscribe attaches a wildcard `**` listener to bus so all domain events
// (`empire.*`, `sector.*`, `galaxy.*`, `lobby.*`, etc.) automatically fan out
// to connected multiplayer lobby clients.
func (m *Module) Subscribe(bus *eventbus.Bus) {
	if bus == nil {
		return
	}
	bus.Subscribe("**", func(ctx context.Context, evt eventbus.Event) {
		topic := evt.Type
		if idx := strings.IndexByte(evt.Type, '.'); idx > 0 {
			topic = evt.Type[:idx]
		}
		msg := contracts.RealtimeMessage{
			Topic:     topic,
			Event:     evt.Type,
			GalaxyID:  evt.GalaxyID,
			OrgID:     evt.OrgID,
			ActorID:   evt.ActorID,
			Payload:   evt.Payload,
			Timestamp: evt.Timestamp,
		}
		if strings.TrimSpace(evt.GalaxyID) != "" {
			_ = m.hub.BroadcastGalaxy(ctx, evt.GalaxyID, msg)
			return
		}
		if strings.TrimSpace(evt.OrgID) != "" {
			_ = m.hub.BroadcastOrg(ctx, evt.OrgID, msg)
		}
	})
}

// RegisterRoutes mounts SSE stream, RFC6455 WebSocket, and lobby presence routes onto mux.
func (m *Module) RegisterRoutes(mux *http.ServeMux, deps core.Deps) {
	requireAuth := func(fn func(http.ResponseWriter, *http.Request, contracts.Principal)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			p, ok := contracts.ResolvePrincipal(r.Context(), deps.Auth)
			if !ok || !p.IsAuthenticated() {
				writeErr(w, http.StatusUnauthorized, "unauthorized", "authentication required")
				return
			}
			fn(w, r, p)
		}
	}

	mux.HandleFunc("GET /api/realtime/galaxies/{galaxyId}/stream", requireAuth(m.serveSSE))
	mux.HandleFunc("GET /api/realtime/galaxies/{galaxyId}/ws", requireAuth(m.serveWS))

	mux.HandleFunc("GET /api/realtime/galaxies/{galaxyId}/presence", requireAuth(func(w http.ResponseWriter, r *http.Request, _ contracts.Principal) {
		galaxyID := strings.TrimSpace(r.PathValue("galaxyId"))
		if galaxyID == "" {
			writeErr(w, http.StatusBadRequest, "invalid_galaxy_id", "galaxyId is required")
			return
		}
		entries := m.hub.ListPresence(galaxyID)
		writeJSON(w, http.StatusOK, map[string]any{
			"galaxyId": galaxyID,
			"presence": entries,
			"count":    len(entries),
		})
	}))

	mux.HandleFunc("POST /api/realtime/galaxies/{galaxyId}/presence", requireAuth(func(w http.ResponseWriter, r *http.Request, p contracts.Principal) {
		galaxyID := strings.TrimSpace(r.PathValue("galaxyId"))
		if galaxyID == "" {
			writeErr(w, http.StatusBadRequest, "invalid_galaxy_id", "galaxyId is required")
			return
		}
		var in PresenceUpdateInput
		if err := decodeJSON(r, &in); err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_json", "invalid request payload")
			return
		}
		entry := m.hub.UpsertPresence(r.Context(), galaxyID, PresenceEntry{
			UserID:      p.UserID,
			DisplayName: firstNonEmpty(in.DisplayName, p.DisplayName),
			Status:      in.Status,
			ActiveView:  strings.TrimSpace(in.ActiveView),
			ActiveCoord: strings.TrimSpace(in.ActiveCoord),
		})
		writeJSON(w, http.StatusOK, map[string]any{"presence": entry})
	}))
}

func decodeJSON(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("empty body")
	}
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 256<<10)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

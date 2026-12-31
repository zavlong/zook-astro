package realtime

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// serveSSE handles GET /api/realtime/galaxies/{galaxyId}/stream with
// Last-Event-ID ring-buffer replay, live event streaming, and keepalive heartbeats.
func (m *Module) serveSSE(w http.ResponseWriter, r *http.Request, principal contracts.Principal) {
	galaxyID := strings.TrimSpace(r.PathValue("galaxyId"))
	if galaxyID == "" {
		writeErr(w, http.StatusBadRequest, "invalid_galaxy_id", "galaxyId is required")
		return
	}

	rc := http.NewResponseController(w)
	flusher, canFlush := w.(http.Flusher)

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-cache, no-store, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	flush := func() {
		if err := rc.Flush(); err != nil && canFlush {
			flusher.Flush()
		}
	}

	client, unsub := m.hub.SubscribeGalaxy(galaxyID, principal.UserID, principal.OrgID)
	defer unsub()

	// Track presence for connected user and clean up on disconnect.
	if principal.IsAuthenticated() {
		m.hub.UpsertPresence(r.Context(), galaxyID, PresenceEntry{
			UserID:      principal.UserID,
			DisplayName: principal.DisplayName,
			Status:      "online",
			ActiveView:  strings.TrimSpace(r.URL.Query().Get("view")),
			ActiveCoord: strings.TrimSpace(r.URL.Query().Get("coord")),
		})
		defer m.hub.RemovePresence(r.Context(), galaxyID, principal.UserID)
	}

	// Emit initial connected handshake event with live presence snapshot.
	initPayload, _ := json.Marshal(map[string]any{
		"galaxyId":  galaxyID,
		"clientId":  client.ID,
		"presence":  m.hub.ListPresence(galaxyID),
		"timestamp": time.Now().UTC(),
	})
	_, _ = fmt.Fprintf(w, "event: connected\ndata: %s\n\n", initPayload)
	flush()

	// Replay missed events if client supplied Last-Event-ID header or query param.
	lastEventID := strings.TrimSpace(r.Header.Get("Last-Event-ID"))
	if lastEventID == "" {
		lastEventID = strings.TrimSpace(r.URL.Query().Get("lastEventId"))
	}
	var lastSentSeq uint64
	if lastEventID != "" {
		for _, env := range m.hub.ReplayGalaxyForUser(r.Context(), galaxyID, principal.UserID, lastEventID) {
			if err := writeSSEEnvelope(w, env); err != nil {
				return
			}
			if env.Seq > lastSentSeq {
				lastSentSeq = env.Seq
			}
		}
		flush()
	}

	ticker := time.NewTicker(m.hub.HeartbeatInterval())
	defer ticker.Stop()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case env := <-client.Events():
			if env.Seq <= lastSentSeq {
				continue
			}
			if err := writeSSEEnvelope(w, env); err != nil {
				return
			}
			lastSentSeq = env.Seq
			flush()
		case ts := <-ticker.C:
			if _, err := fmt.Fprintf(w, ": heartbeat %d\n\n", ts.UTC().Unix()); err != nil {
				return
			}
			flush()
		}
	}
}

func writeSSEEnvelope(w http.ResponseWriter, env StreamEnvelope) error {
	raw, err := json.Marshal(env.Message)
	if err != nil {
		return err
	}
	evtType := strings.TrimSpace(env.Message.Event)
	if evtType == "" {
		evtType = "message"
	}
	_, err = fmt.Fprintf(w, "id: %s\nevent: %s\ndata: %s\n\n", env.EventID, evtType, raw)
	return err
}

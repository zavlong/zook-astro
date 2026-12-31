package realtime

import (
	"bufio"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

const (
	wsGUID            = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	wsMaxFramePayload = 64 * 1024

	wsOpContinuation = 0x0
	wsOpText         = 0x1
	wsOpBinary       = 0x2
	wsOpClose        = 0x8
	wsOpPing         = 0x9
	wsOpPong         = 0xA
)

// serveWS handles GET /api/realtime/galaxies/{galaxyId}/ws using a zero-dependency
// stdlib RFC6455 WebSocket upgrade. Non-upgrade requests receive a clean 426 JSON
// response directing clients to the SSE stream endpoint.
func (m *Module) serveWS(w http.ResponseWriter, r *http.Request, principal contracts.Principal) {
	galaxyID := strings.TrimSpace(r.PathValue("galaxyId"))
	if galaxyID == "" {
		writeErr(w, http.StatusBadRequest, "invalid_galaxy_id", "galaxyId is required")
		return
	}

	wsKey := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Key"))
	if !isWebSocketUpgrade(r) || wsKey == "" {
		w.Header().Set("Upgrade", "websocket")
		writeJSON(w, http.StatusUpgradeRequired, map[string]any{
			"error": map[string]string{
				"code":    "upgrade_required",
				"message": "WebSocket upgrade required (RFC6455); alternatively connect via SSE stream.",
			},
			"streamUrl": fmt.Sprintf("/api/realtime/galaxies/%s/stream", galaxyID),
		})
		return
	}

	rc := http.NewResponseController(w)
	conn, rw, err := rc.Hijack()
	if err != nil {
		writeJSON(w, http.StatusUpgradeRequired, map[string]any{
			"error": map[string]string{
				"code":    "hijack_unavailable",
				"message": "Underlying HTTP writer does not support WebSocket hijack; use SSE stream fallback.",
			},
			"streamUrl": fmt.Sprintf("/api/realtime/galaxies/%s/stream", galaxyID),
		})
		return
	}
	defer conn.Close()

	acceptKey := computeWebSocketAccept(wsKey)
	handshake := "HTTP/1.1 101 Switching Protocols\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Accept: " + acceptKey + "\r\n\r\n"
	if _, err := rw.WriteString(handshake); err != nil {
		return
	}
	if err := rw.Flush(); err != nil {
		return
	}

	ws := &wsConn{conn: conn, rw: rw}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	client, unsub := m.hub.SubscribeGalaxy(galaxyID, principal.UserID, principal.OrgID)
	defer unsub()

	if principal.IsAuthenticated() {
		m.hub.UpsertPresence(ctx, galaxyID, PresenceEntry{
			UserID:      principal.UserID,
			DisplayName: principal.DisplayName,
			Status:      "online",
			ActiveView:  strings.TrimSpace(r.URL.Query().Get("view")),
			ActiveCoord: strings.TrimSpace(r.URL.Query().Get("coord")),
		})
		defer m.hub.RemovePresence(context.Background(), galaxyID, principal.UserID)
	}

	// Send initial connected frame with current lobby presence snapshot.
	initBytes, _ := json.Marshal(map[string]any{
		"event":     "connected",
		"galaxyId":  galaxyID,
		"clientId":  client.ID,
		"presence":  m.hub.ListPresence(galaxyID),
		"timestamp": time.Now().UTC(),
	})
	if err := ws.writeFrame(wsOpText, initBytes); err != nil {
		return
	}

	// Replay missed events through the fog-of-war filter if Last-Event-ID was supplied.
	lastEventID := strings.TrimSpace(r.Header.Get("Last-Event-ID"))
	if lastEventID == "" {
		lastEventID = strings.TrimSpace(r.URL.Query().Get("lastEventId"))
	}
	var lastSentSeq uint64
	if lastEventID != "" {
		for _, env := range m.hub.ReplayGalaxyForUser(ctx, galaxyID, principal.UserID, lastEventID) {
			raw, err := json.Marshal(env)
			if err != nil {
				continue
			}
			if err := ws.writeFrame(wsOpText, raw); err != nil {
				return
			}
			if env.Seq > lastSentSeq {
				lastSentSeq = env.Seq
			}
		}
	}

	// Outbound writer goroutine (hub broadcasts + periodic RFC6455 pings).
	writerDone := make(chan struct{})
	go func() {
		defer close(writerDone)
		ticker := time.NewTicker(m.hub.HeartbeatInterval())
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case env := <-client.Events():
				if env.Seq <= lastSentSeq {
					continue
				}
				raw, err := json.Marshal(env)
				if err != nil {
					continue
				}
				if err := ws.writeFrame(wsOpText, raw); err != nil {
					cancel()
					return
				}
				lastSentSeq = env.Seq
			case <-ticker.C:
				if err := ws.writeFrame(wsOpPing, []byte("ping")); err != nil {
					cancel()
					return
				}
			}
		}
	}()

	// Inbound reader loop on current goroutine.
	for {
		op, payload, err := ws.readFrame()
		if err != nil {
			cancel()
			break
		}
		switch op {
		case wsOpClose:
			_ = ws.writeFrame(wsOpClose, payload)
			cancel()
			<-writerDone
			return
		case wsOpPing:
			_ = ws.writeFrame(wsOpPong, payload)
		case wsOpPong:
			if principal.IsAuthenticated() {
				m.hub.UpsertPresence(ctx, galaxyID, PresenceEntry{
					UserID: principal.UserID,
					Status: "online",
				})
			}
		case wsOpText:
			m.handleWSClientMessage(ctx, ws, galaxyID, principal, payload)
		}
	}

	<-writerDone
}

func (m *Module) handleWSClientMessage(ctx context.Context, ws *wsConn, galaxyID string, principal contracts.Principal, payload []byte) {
	var msg struct {
		Type        string `json:"type"`
		Status      string `json:"status,omitempty"`
		DisplayName string `json:"displayName,omitempty"`
		ActiveView  string `json:"activeView,omitempty"`
		ActiveCoord string `json:"activeCoord,omitempty"`
	}
	if err := json.Unmarshal(payload, &msg); err != nil {
		return
	}
	switch strings.ToLower(strings.TrimSpace(msg.Type)) {
	case "ping":
		pong, _ := json.Marshal(map[string]any{"event": "pong", "timestamp": time.Now().UTC()})
		_ = ws.writeFrame(wsOpText, pong)
	case "presence":
		if principal.IsAuthenticated() {
			m.hub.UpsertPresence(ctx, galaxyID, PresenceEntry{
				UserID:      principal.UserID,
				DisplayName: firstNonEmpty(msg.DisplayName, principal.DisplayName),
				Status:      msg.Status,
				ActiveView:  msg.ActiveView,
				ActiveCoord: msg.ActiveCoord,
			})
		}
	}
}

func isWebSocketUpgrade(r *http.Request) bool {
	if !strings.EqualFold(strings.TrimSpace(r.Header.Get("Upgrade")), "websocket") {
		return false
	}
	for _, token := range strings.Split(r.Header.Get("Connection"), ",") {
		if strings.EqualFold(strings.TrimSpace(token), "upgrade") {
			return true
		}
	}
	return false
}

// computeWebSocketAccept computes the RFC6455 Sec-WebSocket-Accept header value.
func computeWebSocketAccept(key string) string {
	sum := sha1.Sum([]byte(strings.TrimSpace(key) + wsGUID))
	return base64.StdEncoding.EncodeToString(sum[:])
}

type wsConn struct {
	conn    net.Conn
	rw      *bufio.ReadWriter
	writeMu sync.Mutex
}

func (w *wsConn) readFrame() (byte, []byte, error) {
	var hdr [2]byte
	if _, err := io.ReadFull(w.rw, hdr[:]); err != nil {
		return 0, nil, err
	}
	opcode := hdr[0] & 0x0F
	masked := (hdr[1] & 0x80) != 0
	length := uint64(hdr[1] & 0x7F)

	switch length {
	case 126:
		var ext [2]byte
		if _, err := io.ReadFull(w.rw, ext[:]); err != nil {
			return 0, nil, err
		}
		length = uint64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		if _, err := io.ReadFull(w.rw, ext[:]); err != nil {
			return 0, nil, err
		}
		length = binary.BigEndian.Uint64(ext[:])
	}

	if length > wsMaxFramePayload {
		return 0, nil, errors.New("realtime/ws: frame exceeds max payload")
	}

	var maskKey [4]byte
	if masked {
		if _, err := io.ReadFull(w.rw, maskKey[:]); err != nil {
			return 0, nil, err
		}
	}

	payload := make([]byte, length)
	if length > 0 {
		if _, err := io.ReadFull(w.rw, payload); err != nil {
			return 0, nil, err
		}
		if masked {
			for i := range payload {
				payload[i] ^= maskKey[i%4]
			}
		}
	}
	return opcode, payload, nil
}

func (w *wsConn) writeFrame(opcode byte, payload []byte) error {
	w.writeMu.Lock()
	defer w.writeMu.Unlock()

	header := make([]byte, 0, 10)
	header = append(header, 0x80|(opcode&0x0F))

	n := len(payload)
	switch {
	case n < 126:
		header = append(header, byte(n))
	case n <= 65535:
		header = append(header, 126, byte(n>>8), byte(n))
	default:
		var ext [8]byte
		binary.BigEndian.PutUint64(ext[:], uint64(n))
		header = append(header, 127)
		header = append(header, ext[:]...)
	}

	if _, err := w.rw.Write(header); err != nil {
		return err
	}
	if n > 0 {
		if _, err := w.rw.Write(payload); err != nil {
			return err
		}
	}
	return w.rw.Flush()
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return strings.TrimSpace(a)
	}
	return strings.TrimSpace(b)
}

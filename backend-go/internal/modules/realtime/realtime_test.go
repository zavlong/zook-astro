package realtime_test

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/core/eventbus"
	"github.com/zookastro/backend-go/internal/modules/realtime"
)

func setupRealtimeTest(t *testing.T, opts ...realtime.HubOption) (http.Handler, *eventbus.Bus, *realtime.Module) {
	t.Helper()
	bus := eventbus.New()
	mod := realtime.NewMemoryModule(opts...)
	reg := core.NewModuleRegistry()
	if err := reg.Register(mod); err != nil {
		t.Fatalf("register realtime module: %v", err)
	}
	rootMux := http.NewServeMux()
	reg.Mount(rootMux, core.Deps{
		Bus:       bus,
		Publisher: bus,
		Realtime:  mod,
		Auth:      contracts.PrincipalExtractorFunc(contracts.PrincipalFromContext),
	})
	return reg.KillSwitchMiddleware(rootMux), bus, mod
}

func TestRealtimeEventBusWildcardFanOut(t *testing.T) {
	_, bus, mod := setupRealtimeTest(t)
	if mod.ID() != "realtime" {
		t.Fatalf("ID() = %q, want realtime", mod.ID())
	}

	galA := uuid.NewString()
	galB := uuid.NewString()
	cA, unsubA := mod.Hub().SubscribeGalaxy(galA, "user-a", "")
	defer unsubA()
	cB, unsubB := mod.Hub().SubscribeGalaxy(galB, "user-b", "")
	defer unsubB()

	topics := []string{
		"empire.system_claimed",
		"sector.delta_applied",
		"galaxy.updated",
		"lobby.member_joined",
	}
	for _, topic := range topics {
		bus.Publish(context.Background(), eventbus.Event{
			Type:     topic,
			GalaxyID: galA,
			ActorID:  "user-a",
			Payload:  map[string]any{"topic": topic},
		})
	}

	for _, want := range topics {
		select {
		case env := <-cA.Events():
			if env.Message.Event != want || env.Message.GalaxyID != galA {
				t.Fatalf("got event %+v, want %s for %s", env.Message, want, galA)
			}
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for %s", want)
		}
	}

	// Galaxy B must receive zero leaked messages.
	select {
	case leaked := <-cB.Events():
		t.Fatalf("unexpected cross-galaxy leak on galB: %+v", leaked)
	case <-time.After(50 * time.Millisecond):
	}
}

func TestRealtimeSSEStreamHeartbeatAndLastEventIDReplay(t *testing.T) {
	h, bus, mod := setupRealtimeTest(t, realtime.WithHeartbeatInterval(40*time.Millisecond))
	user := contracts.Principal{UserID: uuid.NewString(), DisplayName: "Cmdr Vega", PlatformRole: contracts.RoleUser}
	galaxyID := uuid.NewString()

	// Wrap handler to inject test principal onto real HTTP requests.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r = r.WithContext(contracts.WithPrincipal(r.Context(), user))
		h.ServeHTTP(w, r)
	}))
	defer srv.Close()

	// Publish 2 events prior to connecting so we can test Last-Event-ID replay.
	_ = mod.BroadcastGalaxy(context.Background(), galaxyID, contracts.RealtimeMessage{
		Event: "sector.renamed", GalaxyID: galaxyID, Payload: map[string]any{"seq": 1},
	})
	_ = mod.BroadcastGalaxy(context.Background(), galaxyID, contracts.RealtimeMessage{
		Event: "empire.system_claimed", GalaxyID: galaxyID, Payload: map[string]any{"seq": 2},
	})

	// Connect with Last-Event-ID: 1 -> must replay event #2, then stream live event #3 + heartbeat.
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/realtime/galaxies/"+galaxyID+"/stream", nil)
	req.Header.Set("Last-Event-ID", "1")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("SSE request failed: %v", err)
	}
	defer resp.Body.Close()

	if ct := resp.Header.Get("Content-Type"); !strings.Contains(ct, "text/event-stream") {
		t.Fatalf("Content-Type = %q, want text/event-stream", ct)
	}

	// Trigger a live event via EventBus after short delay.
	go func() {
		time.Sleep(25 * time.Millisecond)
		bus.Publish(context.Background(), eventbus.Event{
			Type:     "lobby.rules_updated",
			GalaxyID: galaxyID,
			Payload:  map[string]any{"pvp": false},
		})
	}()

	reader := bufio.NewReader(resp.Body)
	var sawConnected, sawReplayed, sawLive, sawHeartbeat bool
	for !(sawConnected && sawReplayed && sawLive && sawHeartbeat) {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("SSE read ended early (connected=%v replayed=%v live=%v hb=%v): %v",
				sawConnected, sawReplayed, sawLive, sawHeartbeat, err)
		}
		if strings.HasPrefix(line, "event: connected") {
			sawConnected = true
		}
		if strings.HasPrefix(line, "event: empire.system_claimed") {
			sawReplayed = true
		}
		if strings.HasPrefix(line, "event: lobby.rules_updated") {
			sawLive = true
		}
		if strings.HasPrefix(line, ": heartbeat ") {
			sawHeartbeat = true
		}
	}
}

func TestRealtimeRFC6455WebSocketUpgradeAndFallback(t *testing.T) {
	h, bus, _ := setupRealtimeTest(t, realtime.WithHeartbeatInterval(5*time.Second))
	user := contracts.Principal{UserID: uuid.NewString(), DisplayName: "Pilot Lyra", PlatformRole: contracts.RoleUser}
	galaxyID := uuid.NewString()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r = r.WithContext(contracts.WithPrincipal(r.Context(), user))
		h.ServeHTTP(w, r)
	}))
	defer srv.Close()

	// 1. Plain HTTP GET without Upgrade header gets 426 Upgrade Required + SSE streamUrl.
	plainResp, err := http.Get(srv.URL + "/api/realtime/galaxies/" + galaxyID + "/ws")
	if err != nil {
		t.Fatalf("plain GET ws: %v", err)
	}
	plainResp.Body.Close()
	if plainResp.StatusCode != http.StatusUpgradeRequired {
		t.Fatalf("plain GET ws status = %d, want 426", plainResp.StatusCode)
	}

	// 2. Full RFC6455 upgrade over raw TCP connection.
	addr := strings.TrimPrefix(srv.URL, "http://")
	conn, err := net.DialTimeout("tcp", addr, time.Second)
	if err != nil {
		t.Fatalf("dial test server: %v", err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))

	wsKey := "dGhlIHNhbXBsZSBub25jZQ=="
	reqRaw := "GET /api/realtime/galaxies/" + galaxyID + "/ws HTTP/1.1\r\n" +
		"Host: " + addr + "\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Key: " + wsKey + "\r\n" +
		"Sec-WebSocket-Version: 13\r\n\r\n"
	if _, err := conn.Write([]byte(reqRaw)); err != nil {
		t.Fatalf("write upgrade request: %v", err)
	}

	br := bufio.NewReader(conn)
	statusLine, err := br.ReadString('\n')
	if err != nil || !strings.Contains(statusLine, "101 Switching Protocols") {
		t.Fatalf("handshake status = %q, err=%v", statusLine, err)
	}
	headers := map[string]string{}
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			t.Fatalf("read header: %v", err)
		}
		line = strings.TrimSpace(line)
		if line == "" {
			break
		}
		if k, v, ok := strings.Cut(line, ":"); ok {
			headers[strings.ToLower(strings.TrimSpace(k))] = strings.TrimSpace(v)
		}
	}
	sum := sha1.Sum([]byte(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	wantAccept := base64.StdEncoding.EncodeToString(sum[:])
	if headers["sec-websocket-accept"] != wantAccept {
		t.Fatalf("Sec-WebSocket-Accept = %q, want %q", headers["sec-websocket-accept"], wantAccept)
	}

	// Read initial connected text frame.
	op, payload := readTestWSFrame(t, br)
	if op != 0x1 || !strings.Contains(string(payload), `"event":"connected"`) {
		t.Fatalf("expected connected frame, got op=%x payload=%s", op, payload)
	}

	// Send masked client ping JSON text frame -> expect pong JSON frame.
	writeMaskedTestWSFrame(t, conn, 0x1, []byte(`{"type":"ping"}`))
	// Publish a domain event -> expect broadcast frame.
	bus.Publish(context.Background(), eventbus.Event{
		Type:     "sector.delta_applied",
		GalaxyID: galaxyID,
		Payload:  map[string]any{"targetKey": "sys_0101"},
	})

	var sawPong, sawDelta bool
	for !(sawPong && sawDelta) {
		op, payload = readTestWSFrame(t, br)
		if op == 0x1 {
			txt := string(payload)
			if strings.Contains(txt, `"event":"pong"`) {
				sawPong = true
			}
			if strings.Contains(txt, `"event":"sector.delta_applied"`) {
				sawDelta = true
			}
		}
	}

	// Send masked close frame cleanly.
	writeMaskedTestWSFrame(t, conn, 0x8, nil)
}

func TestRealtimePresenceAndRemoteDispatch(t *testing.T) {
	h, _, mod := setupRealtimeTest(t, realtime.WithPresenceTTL(60*time.Millisecond))
	user := contracts.Principal{UserID: uuid.NewString(), DisplayName: "Scout Kael", PlatformRole: contracts.RoleUser}
	galaxyID := uuid.NewString()

	// POST presence update.
	body, _ := json.Marshal(map[string]any{
		"status":      "online",
		"activeView":  "sector-hex",
		"activeCoord": "2525",
	})
	req := httptest.NewRequest(http.MethodPost, "/api/realtime/galaxies/"+galaxyID+"/presence", bytes.NewReader(body))
	req = req.WithContext(contracts.WithPrincipal(req.Context(), user))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST presence = %d: %s", rec.Code, rec.Body.String())
	}

	// GET presence returns active user.
	getReq := httptest.NewRequest(http.MethodGet, "/api/realtime/galaxies/"+galaxyID+"/presence", nil)
	getReq = getReq.WithContext(contracts.WithPrincipal(getReq.Context(), user))
	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET presence = %d", getRec.Code)
	}
	var presResp struct {
		Count    int                      `json:"count"`
		Presence []realtime.PresenceEntry `json:"presence"`
	}
	_ = json.Unmarshal(getRec.Body.Bytes(), &presResp)
	if presResp.Count != 1 || presResp.Presence[0].ActiveCoord != "2525" {
		t.Fatalf("unexpected presence response: %+v", presResp)
	}

	// Wait past PresenceTTL -> presence expires cleanly.
	time.Sleep(80 * time.Millisecond)
	if list := mod.Hub().ListPresence(galaxyID); len(list) != 0 {
		t.Fatalf("expected expired presence to prune, got %d entries", len(list))
	}

	// Multi-replica DispatchRemote deduplicates self-origin and forwards peer-origin.
	client, unsub := mod.Hub().SubscribeGalaxy(galaxyID, user.UserID, "")
	defer unsub()

	mod.Hub().DispatchRemote(realtime.StreamEnvelope{
		OriginNodeID: mod.Hub().NodeID(),
		Scope:        "galaxy",
		ScopeID:      galaxyID,
		Message:      contracts.RealtimeMessage{Event: "echo.ignored", GalaxyID: galaxyID},
	})
	mod.Hub().DispatchRemote(realtime.StreamEnvelope{
		OriginNodeID: "peer-replica-2",
		Scope:        "galaxy",
		ScopeID:      galaxyID,
		Message:      contracts.RealtimeMessage{Event: "empire.planet_claimed", GalaxyID: galaxyID},
	})

	select {
	case env := <-client.Events():
		if env.Message.Event != "empire.planet_claimed" {
			t.Fatalf("got %q, want empire.planet_claimed (self echo should be ignored)", env.Message.Event)
		}
	case <-time.After(time.Second):
		t.Fatalf("timed out waiting for peer-replica remote event")
	}

	// Offline PGListener gracefully no-ops.
	pgL := realtime.NewPGListener(nil, mod.Hub(), "")
	if pgL.Enabled() {
		t.Fatalf("nil-pool PGListener should not be enabled")
	}
	pgL.Start(context.Background())
	if err := pgL.Publish(context.Background(), realtime.StreamEnvelope{}); err != nil {
		t.Fatalf("offline PGListener.Publish error: %v", err)
	}
	pgL.Stop()
}

func readTestWSFrame(t *testing.T, br *bufio.Reader) (byte, []byte) {
	t.Helper()
	var hdr [2]byte
	if _, err := io.ReadFull(br, hdr[:]); err != nil {
		t.Fatalf("read ws frame header: %v", err)
	}
	op := hdr[0] & 0x0F
	length := uint64(hdr[1] & 0x7F)
	switch length {
	case 126:
		var ext [2]byte
		_, _ = io.ReadFull(br, ext[:])
		length = uint64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		_, _ = io.ReadFull(br, ext[:])
		length = binary.BigEndian.Uint64(ext[:])
	}
	payload := make([]byte, length)
	if length > 0 {
		if _, err := io.ReadFull(br, payload); err != nil {
			t.Fatalf("read ws payload: %v", err)
		}
	}
	return op, payload
}

func writeMaskedTestWSFrame(t *testing.T, conn net.Conn, op byte, payload []byte) {
	t.Helper()
	mask := [4]byte{0x12, 0x34, 0x56, 0x78}
	var buf bytes.Buffer
	buf.WriteByte(0x80 | op)
	buf.WriteByte(0x80 | byte(len(payload)))
	buf.Write(mask[:])
	for i, b := range payload {
		buf.WriteByte(b ^ mask[i%4])
	}
	if _, err := conn.Write(buf.Bytes()); err != nil {
		t.Fatalf("write masked ws frame: %v", err)
	}
}

func TestRealtimeFogFilterLiveAndSSEReplay(t *testing.T) {
	h, _, mod := setupRealtimeTest(t, realtime.WithHeartbeatInterval(40*time.Millisecond))
	galaxyID := uuid.NewString()
	alice := contracts.Principal{UserID: "user-alice", DisplayName: "Alice", PlatformRole: contracts.RoleUser}
	bob := contracts.Principal{UserID: "user-bob", DisplayName: "Bob", PlatformRole: contracts.RoleUser}

	// Only deliver empire.system_claimed if userID == ActorID or event is lobby.member_joined.
	mod.SetFogFilter(func(_ context.Context, _ string, userID string, msg contracts.RealtimeMessage) bool {
		if msg.Event == "lobby.member_joined" {
			return true
		}
		return msg.ActorID == userID
	})

	_ = mod.BroadcastGalaxy(context.Background(), galaxyID, contracts.RealtimeMessage{
		Event: "empire.system_claimed", GalaxyID: galaxyID, ActorID: alice.UserID,
		Payload: map[string]any{"systemId": "SYS-SECRET"},
	})
	_ = mod.BroadcastGalaxy(context.Background(), galaxyID, contracts.RealtimeMessage{
		Event: "lobby.member_joined", GalaxyID: galaxyID, ActorID: alice.UserID,
		Payload: map[string]any{"userId": alice.UserID},
	})

	// ReplayGalaxyForUser must filter fogged event from Bob while keeping it for Alice.
	bobReplay := mod.Hub().ReplayGalaxyForUser(context.Background(), galaxyID, bob.UserID, "0")
	if len(bobReplay) != 1 || bobReplay[0].Message.Event != "lobby.member_joined" {
		t.Fatalf("ReplayGalaxyForUser(bob) = %+v, want only lobby.member_joined", bobReplay)
	}
	aliceReplay := mod.Hub().ReplayGalaxyForUser(context.Background(), galaxyID, alice.UserID, "0")
	if len(aliceReplay) != 2 {
		t.Fatalf("ReplayGalaxyForUser(alice) len = %d, want 2", len(aliceReplay))
	}

	// Verify real HTTP SSE stream with Last-Event-ID=0 never leaks SYS-SECRET to Bob.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r = r.WithContext(contracts.WithPrincipal(r.Context(), bob))
		h.ServeHTTP(w, r)
	}))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/realtime/galaxies/"+galaxyID+"/stream", nil)
	req.Header.Set("Last-Event-ID", "0")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("SSE request failed: %v", err)
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(resp.Body)
	body := string(bodyBytes)
	if strings.Contains(body, "SYS-SECRET") || strings.Contains(body, "empire.system_claimed") {
		t.Fatalf("FOG LEAK over SSE replay: %s", body)
	}
	if !strings.Contains(body, "lobby.member_joined") {
		t.Fatalf("expected non-fogged lobby.member_joined in SSE replay, got: %s", body)
	}
}

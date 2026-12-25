package realtime

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	// DefaultPGChannel is the PostgreSQL LISTEN/NOTIFY channel for multi-replica fan-out.
	DefaultPGChannel = "zook_realtime"

	// maxNotifyPayloadBytes stays below PostgreSQL's 8000-byte NOTIFY payload limit.
	maxNotifyPayloadBytes = 7500
)

// PGListener bridges Hub events across multiple backend replicas using
// PostgreSQL LISTEN/NOTIFY. When pool is nil (memory/offline mode), all methods
// degrade cleanly to no-ops.
type PGListener struct {
	pool    *pgxpool.Pool
	channel string
	hub     *Hub

	mu      sync.Mutex
	cancel  context.CancelFunc
	running bool
}

var _ RemotePublisher = (*PGListener)(nil)

// NewPGListener creates a PostgreSQL LISTEN/NOTIFY bridge for hub.
func NewPGListener(pool *pgxpool.Pool, hub *Hub, channel string) *PGListener {
	ch := strings.TrimSpace(channel)
	if ch == "" {
		ch = DefaultPGChannel
	}
	return &PGListener{
		pool:    pool,
		channel: ch,
		hub:     hub,
	}
}

// Enabled reports whether a live PostgreSQL pool is configured.
func (l *PGListener) Enabled() bool {
	return l != nil && l.pool != nil
}

// Publish emits env via `SELECT pg_notify($1, $2)` so peer replicas fan out
// the message locally. Gracefully skipped when offline or payload exceeds PG's limit.
func (l *PGListener) Publish(ctx context.Context, env StreamEnvelope) error {
	if !l.Enabled() {
		return nil
	}
	raw, err := json.Marshal(env)
	if err != nil {
		return fmt.Errorf("realtime: marshal notify envelope: %w", err)
	}
	if len(raw) > maxNotifyPayloadBytes {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	_, err = l.pool.Exec(ctx, `SELECT pg_notify($1, $2)`, l.channel, string(raw))
	return err
}

// Start launches the background LISTEN loop. Safe to call when offline (no-op)
// and idempotent if already started.
func (l *PGListener) Start(parentCtx context.Context) {
	if !l.Enabled() || l.hub == nil {
		return
	}
	l.mu.Lock()
	if l.running {
		l.mu.Unlock()
		return
	}
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	ctx, cancel := context.WithCancel(parentCtx)
	l.cancel = cancel
	l.running = true
	l.mu.Unlock()

	go l.runLoop(ctx)
}

// Stop terminates the background LISTEN loop cleanly.
func (l *PGListener) Stop() {
	if l == nil {
		return
	}
	l.mu.Lock()
	cancel := l.cancel
	l.cancel = nil
	l.running = false
	l.mu.Unlock()

	if cancel != nil {
		cancel()
	}
}

func (l *PGListener) runLoop(ctx context.Context) {
	defer func() {
		l.mu.Lock()
		l.running = false
		l.mu.Unlock()
	}()

	backoff := 250 * time.Millisecond
	const maxBackoff = 10 * time.Second

	for {
		if ctx.Err() != nil {
			return
		}
		err := l.listenOnce(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			log.Printf("[realtime/pg_listener] listen error on %s: %v (retrying in %s)", l.channel, err, backoff)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		backoff *= 2
		if backoff > maxBackoff {
			backoff = maxBackoff
		}
	}
}

func (l *PGListener) listenOnce(ctx context.Context) error {
	conn, err := l.pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire listen conn: %w", err)
	}
	defer conn.Release()

	// Channel name is validated internally; quote identifier safely.
	listenSQL := fmt.Sprintf("LISTEN %s", sanitizePGIdent(l.channel))
	if _, err := conn.Exec(ctx, listenSQL); err != nil {
		return fmt.Errorf("execute LISTEN: %w", err)
	}

	for {
		note, err := conn.Conn().WaitForNotification(ctx)
		if err != nil {
			return err
		}
		if note == nil || note.Payload == "" {
			continue
		}
		var env StreamEnvelope
		if err := json.Unmarshal([]byte(note.Payload), &env); err != nil {
			continue
		}
		l.hub.DispatchRemote(env)
	}
}

func sanitizePGIdent(ident string) string {
	var b strings.Builder
	for _, r := range ident {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' {
			b.WriteRune(r)
		}
	}
	out := b.String()
	if out == "" {
		return DefaultPGChannel
	}
	return out
}

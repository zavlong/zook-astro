package tickets

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// MemoryStore is a thread-safe offline-testable Store for `support_tickets` and `ticket_messages`.
type MemoryStore struct {
	mu       sync.RWMutex
	seq      int64
	tickets  map[string]Ticket
	byNumber map[string]string
	messages map[string][]Message
}

var _ Store = (*MemoryStore)(nil)

// NewMemoryStore constructs an empty in-memory ticket Store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		seq:      1000,
		tickets:  make(map[string]Ticket),
		byNumber: make(map[string]string),
		messages: make(map[string][]Message),
	}
}

func cloneTicket(t Ticket) Ticket {
	cp := t
	if t.Context != nil {
		cp.Context = make(map[string]any, len(t.Context))
		for k, v := range t.Context {
			cp.Context[k] = v
		}
	}
	if t.ResolvedAt != nil {
		ts := *t.ResolvedAt
		cp.ResolvedAt = &ts
	}
	return cp
}

// NextSequence atomically increments and returns the next ticket sequence number.
func (m *MemoryStore) NextSequence(_ context.Context) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.seq++
	return m.seq, nil
}

// CreateTicket stores a newly created ticket and its initial user description message.
func (m *MemoryStore) CreateTicket(_ context.Context, t Ticket, initial Message) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	t.MessageCount = 1
	m.tickets[t.ID] = cloneTicket(t)
	m.byNumber[strings.ToUpper(t.TicketNumber)] = t.ID
	initial.IsInternalNote = false
	m.messages[t.ID] = []Message{initial}
	return nil
}

func (m *MemoryStore) resolveIDLocked(idOrNumber string) (string, bool) {
	raw := strings.TrimSpace(idOrNumber)
	if _, ok := m.tickets[raw]; ok {
		return raw, true
	}
	if id, ok := m.byNumber[strings.ToUpper(raw)]; ok {
		return id, true
	}
	return "", false
}

// GetTicket fetches a ticket by ID or ticket number (e.g. "ZK-1001").
func (m *MemoryStore) GetTicket(_ context.Context, idOrNumber string) (Ticket, bool, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	id, ok := m.resolveIDLocked(idOrNumber)
	if !ok {
		return Ticket{}, false, nil
	}
	return cloneTicket(m.tickets[id]), true, nil
}

func publicMsgCount(msgs []Message) int {
	n := 0
	for _, msg := range msgs {
		if !msg.IsInternalNote {
			n++
		}
	}
	return n
}

// ListUserTickets returns tickets owned by userID with public-only MessageCount.
func (m *MemoryStore) ListUserTickets(_ context.Context, userID string) ([]Ticket, error) {
	uid := strings.TrimSpace(userID)
	m.mu.RLock()
	defer m.mu.RUnlock()

	var out []Ticket
	for _, t := range m.tickets {
		if t.UserID != uid {
			continue
		}
		cp := cloneTicket(t)
		cp.MessageCount = publicMsgCount(m.messages[t.ID])
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

// ListAdminTickets returns all tickets matching filter for Admin HQ Kanban.
func (m *MemoryStore) ListAdminTickets(_ context.Context, filter contracts.TicketFilter) ([]Ticket, error) {
	st := strings.ToLower(strings.TrimSpace(filter.Status))
	pr := strings.ToLower(strings.TrimSpace(filter.Priority))
	cat := strings.ToLower(strings.TrimSpace(filter.Category))
	q := strings.ToLower(strings.TrimSpace(filter.Query))

	m.mu.RLock()
	defer m.mu.RUnlock()

	var out []Ticket
	for _, t := range m.tickets {
		if st != "" && t.Status != st {
			continue
		}
		if pr != "" && t.Priority != pr {
			continue
		}
		if cat != "" && t.Category != cat {
			continue
		}
		if q != "" {
			haystack := strings.ToLower(t.TicketNumber + " " + t.Subject + " " + t.UserEmail + " " + t.UserName)
			if !strings.Contains(haystack, q) {
				continue
			}
		}
		cp := cloneTicket(t)
		cp.MessageCount = len(m.messages[t.ID])
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	return out, nil
}

// UpdateTicket updates ticket triage metadata.
func (m *MemoryStore) UpdateTicket(_ context.Context, t Ticket) (Ticket, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if _, exists := m.tickets[t.ID]; !exists {
		return Ticket{}, ErrNotFound
	}
	t.MessageCount = len(m.messages[t.ID])
	m.tickets[t.ID] = cloneTicket(t)
	return cloneTicket(t), nil
}

// ListMessages returns chronological thread messages, filtering out IsInternalNote when !includeInternal.
func (m *MemoryStore) ListMessages(_ context.Context, ticketID string, includeInternal bool) ([]Message, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	id, ok := m.resolveIDLocked(ticketID)
	if !ok {
		return nil, ErrNotFound
	}
	raw := m.messages[id]
	out := make([]Message, 0, len(raw))
	for _, msg := range raw {
		if !includeInternal && msg.IsInternalNote {
			continue
		}
		out = append(out, msg)
	}
	return out, nil
}

// AppendMessage appends a threaded message and updates the parent ticket's status and timestamp.
func (m *MemoryStore) AppendMessage(_ context.Context, msg Message, nextStatus string, updatedAt time.Time) (Ticket, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	id, ok := m.resolveIDLocked(msg.TicketID)
	if !ok {
		return Ticket{}, ErrNotFound
	}
	msg.TicketID = id
	m.messages[id] = append(m.messages[id], msg)

	t := m.tickets[id]
	if nextStatus != "" {
		t.Status = nextStatus
		if nextStatus == StatusResolved || nextStatus == StatusClosed {
			if t.ResolvedAt == nil {
				ts := updatedAt
				t.ResolvedAt = &ts
			}
		} else {
			t.ResolvedAt = nil
		}
	}
	t.UpdatedAt = updatedAt
	t.MessageCount = len(m.messages[id])
	m.tickets[id] = cloneTicket(t)
	return cloneTicket(t), nil
}

package tickets

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Ticket categories supported by Zook Astro.
const (
	CategoryGalaxyBug   = "galaxy_bug"
	CategoryMultiplayer = "multiplayer"
	CategoryBilling     = "billing"
	CategoryAIMedia     = "ai_media"
	CategoryAccount     = "account"
	CategoryFeatureIdea = "feature_idea"
)

// Ticket priorities.
const (
	PriorityLow    = "low"
	PriorityMedium = "medium"
	PriorityHigh   = "high"
	PriorityUrgent = "urgent"
)

// Ticket statuses.
const (
	StatusOpen          = "open"
	StatusInProgress    = "in_progress"
	StatusWaitingOnUser = "waiting_on_user"
	StatusResolved      = "resolved"
	StatusClosed        = "closed"
)

var (
	// ErrUnauthorized indicates an unauthenticated caller.
	ErrUnauthorized = errors.New("tickets: authentication required")
	// ErrForbidden indicates a caller attempted to access another user's ticket.
	ErrForbidden = errors.New("tickets: access denied")
	// ErrNotFound indicates a ticket ID or ticket_number does not exist.
	ErrNotFound = errors.New("tickets: ticket not found")
	// ErrInvalidInput indicates a category, priority, status, or body validation error.
	ErrInvalidInput = errors.New("tickets: invalid ticket input")
	// ErrTicketClosed indicates a user attempted to reply to a closed ticket.
	ErrTicketClosed = errors.New("tickets: cannot reply to a closed ticket")
)

var validCategories = map[string]struct{}{
	CategoryGalaxyBug:   {},
	CategoryMultiplayer: {},
	CategoryBilling:     {},
	CategoryAIMedia:     {},
	CategoryAccount:     {},
	CategoryFeatureIdea: {},
}

var validPriorities = map[string]struct{}{
	PriorityLow:    {},
	PriorityMedium: {},
	PriorityHigh:   {},
	PriorityUrgent: {},
}

var validStatuses = map[string]struct{}{
	StatusOpen:          {},
	StatusInProgress:    {},
	StatusWaitingOnUser: {},
	StatusResolved:      {},
	StatusClosed:        {},
}

// IsValidCategory reports whether c is one of the 6 Zook Astro ticket categories.
func IsValidCategory(c string) bool {
	_, ok := validCategories[strings.ToLower(strings.TrimSpace(c))]
	return ok
}

// IsValidPriority reports whether p is low, medium, high, or urgent.
func IsValidPriority(p string) bool {
	_, ok := validPriorities[strings.ToLower(strings.TrimSpace(p))]
	return ok
}

// IsValidStatus reports whether s is open, in_progress, waiting_on_user, resolved, or closed.
func IsValidStatus(s string) bool {
	_, ok := validStatuses[strings.ToLower(strings.TrimSpace(s))]
	return ok
}

// Ticket aliases contracts.TicketRecord for zero-glue Admin HQ Kanban integration.
type Ticket = contracts.TicketRecord

// Message aliases contracts.TicketMessageRecord (only Admin HQ receives IsInternalNote=true).
type Message = contracts.TicketMessageRecord

// UserMessageView is the dedicated user-facing message serializer DTO.
// It intentionally omits `isInternalNote` and is strictly populated ONLY from
// public (`IsInternalNote == false`) messages so internal admin notes can never
// leak over `/api/tickets/*`.
type UserMessageView struct {
	ID          string    `json:"id"`
	TicketID    string    `json:"ticketId"`
	AuthorID    string    `json:"authorId"`
	AuthorEmail string    `json:"authorEmail,omitempty"`
	AuthorName  string    `json:"authorName"`
	AuthorRole  string    `json:"authorRole"` // user | admin | system
	Body        string    `json:"body"`
	CreatedAt   time.Time `json:"createdAt"`
}

// ToUserMessageViews strictly strips any `IsInternalNote == true` message and
// maps remaining public replies into UserMessageView records.
func ToUserMessageViews(msgs []Message) []UserMessageView {
	out := make([]UserMessageView, 0, len(msgs))
	for _, m := range msgs {
		if m.IsInternalNote {
			continue
		}
		out = append(out, UserMessageView{
			ID:          m.ID,
			TicketID:    m.TicketID,
			AuthorID:    m.AuthorID,
			AuthorEmail: m.AuthorEmail,
			AuthorName:  m.AuthorName,
			AuthorRole:  m.AuthorRole,
			Body:        m.Body,
			CreatedAt:   m.CreatedAt,
		})
	}
	return out
}

// CreateInput captures validated user ticket creation fields.
type CreateInput struct {
	OrgID       string         `json:"orgId,omitempty"`
	Category    string         `json:"category"`
	Priority    string         `json:"priority,omitempty"`
	Subject     string         `json:"subject"`
	Description string         `json:"description"`
	Context     map[string]any `json:"context,omitempty"`
}

// Store abstracts persistence for `support_tickets` and `ticket_messages`.
type Store interface {
	NextSequence(ctx context.Context) (int64, error)
	CreateTicket(ctx context.Context, t Ticket, initial Message) error
	GetTicket(ctx context.Context, idOrNumber string) (Ticket, bool, error)
	ListUserTickets(ctx context.Context, userID string) ([]Ticket, error)
	ListAdminTickets(ctx context.Context, filter contracts.TicketFilter) ([]Ticket, error)
	UpdateTicket(ctx context.Context, t Ticket) (Ticket, error)
	ListMessages(ctx context.Context, ticketID string, includeInternal bool) ([]Message, error)
	AppendMessage(ctx context.Context, msg Message, nextStatus string, updatedAt time.Time) (Ticket, error)
}

// ComputeKanbanCounts tallies ticket counts across all 5 Kanban statuses.
func ComputeKanbanCounts(list []Ticket) contracts.TicketKanbanCounts {
	var c contracts.TicketKanbanCounts
	for _, t := range list {
		c.Total++
		switch t.Status {
		case StatusOpen:
			c.Open++
		case StatusInProgress:
			c.InProgress++
		case StatusWaitingOnUser:
			c.WaitingOnUser++
		case StatusResolved:
			c.Resolved++
		case StatusClosed:
			c.Closed++
		}
	}
	return c
}

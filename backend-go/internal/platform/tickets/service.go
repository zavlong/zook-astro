package tickets

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Service orchestrates user support tickets (`/api/tickets/*`) and Admin HQ
// Kanban operations (`contracts.TicketAdminProvider`).
type Service struct {
	store     Store
	audit     contracts.AuditLogger
	publisher contracts.EventPublisher
	nowFn     func() time.Time
}

var _ contracts.TicketAdminProvider = (*Service)(nil)

// NewService creates a support ticketing Service.
func NewService(store Store, audit contracts.AuditLogger, publisher ...contracts.EventPublisher) *Service {
	if store == nil {
		store = NewMemoryStore()
	}
	var pub contracts.EventPublisher
	if len(publisher) > 0 {
		pub = publisher[0]
	}
	return &Service{
		store:     store,
		audit:     audit,
		publisher: pub,
		nowFn:     func() time.Time { return time.Now().UTC() },
	}
}

// CreateUserTicket creates a new support ticket for an authenticated user.
func (s *Service) CreateUserTicket(ctx context.Context, caller contracts.Principal, in CreateInput) (Ticket, error) {
	if !caller.IsAuthenticated() {
		return Ticket{}, ErrUnauthorized
	}
	subj := strings.TrimSpace(in.Subject)
	if len(subj) < 3 || len(subj) > 200 {
		return Ticket{}, fmt.Errorf("%w: subject must be between 3 and 200 characters", ErrInvalidInput)
	}
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = subj
	}
	cat := strings.ToLower(strings.TrimSpace(in.Category))
	if !IsValidCategory(cat) {
		return Ticket{}, fmt.Errorf("%w: invalid category %q", ErrInvalidInput, in.Category)
	}
	prio := strings.ToLower(strings.TrimSpace(in.Priority))
	if prio == "" {
		prio = PriorityMedium
	} else if !IsValidPriority(prio) {
		return Ticket{}, fmt.Errorf("%w: invalid priority %q", ErrInvalidInput, in.Priority)
	}

	seq, err := s.store.NextSequence(ctx)
	if err != nil {
		return Ticket{}, err
	}
	now := s.nowFn()
	id := "tkt-" + uuid.NewString()
	orgID := strings.TrimSpace(in.OrgID)
	if orgID == "" {
		orgID = strings.TrimSpace(caller.OrgID)
	}
	name := strings.TrimSpace(caller.DisplayName)
	if name == "" {
		name = strings.TrimSpace(caller.Email)
	}

	ticket := Ticket{
		ID:           id,
		TicketNumber: fmt.Sprintf("ZK-%d", seq),
		OrgID:        orgID,
		UserID:       strings.TrimSpace(caller.UserID),
		UserEmail:    strings.TrimSpace(caller.Email),
		UserName:     name,
		Category:     cat,
		Priority:     prio,
		Status:       StatusOpen,
		Subject:      subj,
		Description:  desc,
		Context:      in.Context,
		MessageCount: 1,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	openingMsg := Message{
		ID:             "msg-" + uuid.NewString(),
		TicketID:       id,
		AuthorID:       ticket.UserID,
		AuthorEmail:    ticket.UserEmail,
		AuthorName:     ticket.UserName,
		AuthorRole:     "user",
		IsInternalNote: false,
		Body:           desc,
		CreatedAt:      now,
	}
	if err := s.store.CreateTicket(ctx, ticket, openingMsg); err != nil {
		return Ticket{}, err
	}
	if s.publisher != nil {
		s.publisher.Publish(ctx, contracts.Event{
			Type:    "ticket.created",
			OrgID:   ticket.OrgID,
			ActorID: ticket.UserID,
			Payload: map[string]any{"ticketId": ticket.ID, "ticketNumber": ticket.TicketNumber, "category": ticket.Category},
		})
	}
	return ticket, nil
}

// ListUserTickets lists all tickets owned by caller.
func (s *Service) ListUserTickets(ctx context.Context, caller contracts.Principal) ([]Ticket, error) {
	if !caller.IsAuthenticated() {
		return nil, ErrUnauthorized
	}
	return s.store.ListUserTickets(ctx, caller.UserID)
}

// GetUserTicket fetches caller's ticket and strictly returns ONLY public messages (`IsInternalNote == false`).
func (s *Service) GetUserTicket(ctx context.Context, caller contracts.Principal, idOrNumber string) (Ticket, []UserMessageView, error) {
	if !caller.IsAuthenticated() {
		return Ticket{}, nil, ErrUnauthorized
	}
	t, ok, err := s.store.GetTicket(ctx, idOrNumber)
	if err != nil {
		return Ticket{}, nil, err
	}
	if !ok {
		return Ticket{}, nil, ErrNotFound
	}
	if t.UserID != strings.TrimSpace(caller.UserID) {
		return Ticket{}, nil, ErrForbidden
	}
	msgs, err := s.store.ListMessages(ctx, t.ID, false)
	if err != nil {
		return Ticket{}, nil, err
	}
	publicViews := ToUserMessageViews(msgs)
	t.MessageCount = len(publicViews)
	return t, publicViews, nil
}

// ReplyAsUser appends a public user reply (never internal) to caller's ticket.
func (s *Service) ReplyAsUser(ctx context.Context, caller contracts.Principal, idOrNumber, body string) (UserMessageView, Ticket, error) {
	if !caller.IsAuthenticated() {
		return UserMessageView{}, Ticket{}, ErrUnauthorized
	}
	cleanBody := strings.TrimSpace(body)
	if cleanBody == "" {
		return UserMessageView{}, Ticket{}, fmt.Errorf("%w: reply body is required", ErrInvalidInput)
	}
	t, ok, err := s.store.GetTicket(ctx, idOrNumber)
	if err != nil {
		return UserMessageView{}, Ticket{}, err
	}
	if !ok {
		return UserMessageView{}, Ticket{}, ErrNotFound
	}
	if t.UserID != strings.TrimSpace(caller.UserID) {
		return UserMessageView{}, Ticket{}, ErrForbidden
	}
	if t.Status == StatusClosed {
		return UserMessageView{}, Ticket{}, ErrTicketClosed
	}

	nextStatus := t.Status
	if t.Status == StatusWaitingOnUser || t.Status == StatusResolved {
		nextStatus = StatusOpen
	}
	now := s.nowFn()
	name := strings.TrimSpace(caller.DisplayName)
	if name == "" {
		name = strings.TrimSpace(caller.Email)
	}
	msg := Message{
		ID:             "msg-" + uuid.NewString(),
		TicketID:       t.ID,
		AuthorID:       strings.TrimSpace(caller.UserID),
		AuthorEmail:    strings.TrimSpace(caller.Email),
		AuthorName:     name,
		AuthorRole:     "user",
		IsInternalNote: false, // Hardcoded false: user routes can NEVER create internal notes.
		Body:           cleanBody,
		CreatedAt:      now,
	}
	updated, err := s.store.AppendMessage(ctx, msg, nextStatus, now)
	if err != nil {
		return UserMessageView{}, Ticket{}, err
	}
	publicMsgs, _ := s.store.ListMessages(ctx, t.ID, false)
	updated.MessageCount = len(ToUserMessageViews(publicMsgs))

	views := ToUserMessageViews([]Message{msg})
	return views[0], updated, nil
}

// AdminListTickets implements contracts.TicketAdminProvider.
func (s *Service) AdminListTickets(ctx context.Context, filter contracts.TicketFilter) ([]Ticket, contracts.TicketKanbanCounts, error) {
	all, err := s.store.ListAdminTickets(ctx, contracts.TicketFilter{})
	if err != nil {
		return nil, contracts.TicketKanbanCounts{}, err
	}
	counts := ComputeKanbanCounts(all)

	if filter.Status == "" && filter.Priority == "" && filter.Category == "" && filter.Query == "" {
		return all, counts, nil
	}
	filtered, err := s.store.ListAdminTickets(ctx, filter)
	if err != nil {
		return nil, contracts.TicketKanbanCounts{}, err
	}
	return filtered, counts, nil
}

// AdminGetTicket implements contracts.TicketAdminProvider (includes `is_internal_note=true` messages).
func (s *Service) AdminGetTicket(ctx context.Context, ticketID string) (Ticket, []Message, error) {
	t, ok, err := s.store.GetTicket(ctx, ticketID)
	if err != nil {
		return Ticket{}, nil, err
	}
	if !ok {
		return Ticket{}, nil, ErrNotFound
	}
	msgs, err := s.store.ListMessages(ctx, t.ID, true)
	if err != nil {
		return Ticket{}, nil, err
	}
	return t, msgs, nil
}

// AdminUpdateTicket implements contracts.TicketAdminProvider.
func (s *Service) AdminUpdateTicket(ctx context.Context, actor contracts.Principal, ticketID string, patch contracts.TicketPatch) (Ticket, error) {
	t, ok, err := s.store.GetTicket(ctx, ticketID)
	if err != nil {
		return Ticket{}, err
	}
	if !ok {
		return Ticket{}, ErrNotFound
	}
	now := s.nowFn()
	if patch.Status != nil {
		st := strings.ToLower(strings.TrimSpace(*patch.Status))
		if !IsValidStatus(st) {
			return Ticket{}, fmt.Errorf("%w: invalid status %q", ErrInvalidInput, *patch.Status)
		}
		t.Status = st
		if st == StatusResolved || st == StatusClosed {
			if t.ResolvedAt == nil {
				t.ResolvedAt = &now
			}
		} else {
			t.ResolvedAt = nil
		}
	}
	if patch.Priority != nil {
		pr := strings.ToLower(strings.TrimSpace(*patch.Priority))
		if !IsValidPriority(pr) {
			return Ticket{}, fmt.Errorf("%w: invalid priority %q", ErrInvalidInput, *patch.Priority)
		}
		t.Priority = pr
	}
	if patch.AssignedTo != nil {
		t.AssignedTo = strings.TrimSpace(*patch.AssignedTo)
	}
	t.UpdatedAt = now

	updated, err := s.store.UpdateTicket(ctx, t)
	if err != nil {
		return Ticket{}, err
	}
	if s.audit != nil {
		_ = s.audit.LogAudit(ctx, contracts.AuditEntry{
			ActorID:    actor.UserID,
			ActorEmail: actor.Email,
			ActorRole:  actor.PlatformRole,
			Action:     "ticket.updated",
			TargetType: "support_ticket",
			TargetID:   updated.TicketNumber,
			Details: map[string]any{
				"status":     updated.Status,
				"priority":   updated.Priority,
				"assignedTo": updated.AssignedTo,
			},
			CreatedAt: now,
		})
	}
	return updated, nil
}

// AdminReplyTicket implements contracts.TicketAdminProvider, supporting both public replies and internal notes.
func (s *Service) AdminReplyTicket(ctx context.Context, actor contracts.Principal, ticketID, body string, isInternalNote bool) (Message, Ticket, error) {
	cleanBody := strings.TrimSpace(body)
	if cleanBody == "" {
		return Message{}, Ticket{}, fmt.Errorf("%w: message body is required", ErrInvalidInput)
	}
	t, ok, err := s.store.GetTicket(ctx, ticketID)
	if err != nil {
		return Message{}, Ticket{}, err
	}
	if !ok {
		return Message{}, Ticket{}, ErrNotFound
	}

	nextStatus := t.Status
	if !isInternalNote && t.Status == StatusOpen {
		nextStatus = StatusInProgress
	}
	now := s.nowFn()
	name := strings.TrimSpace(actor.DisplayName)
	if name == "" {
		name = strings.TrimSpace(actor.Email)
	}
	msg := Message{
		ID:             "msg-" + uuid.NewString(),
		TicketID:       t.ID,
		AuthorID:       strings.TrimSpace(actor.UserID),
		AuthorEmail:    strings.TrimSpace(actor.Email),
		AuthorName:     name,
		AuthorRole:     "admin",
		IsInternalNote: isInternalNote,
		Body:           cleanBody,
		CreatedAt:      now,
	}
	updated, err := s.store.AppendMessage(ctx, msg, nextStatus, now)
	if err != nil {
		return Message{}, Ticket{}, err
	}
	if s.audit != nil {
		_ = s.audit.LogAudit(ctx, contracts.AuditEntry{
			ActorID:    actor.UserID,
			ActorEmail: actor.Email,
			ActorRole:  actor.PlatformRole,
			Action:     "ticket.replied",
			TargetType: "support_ticket",
			TargetID:   updated.TicketNumber,
			Details: map[string]any{
				"isInternalNote": isInternalNote,
				"status":         updated.Status,
			},
			CreatedAt: now,
		})
	}
	return msg, updated, nil
}

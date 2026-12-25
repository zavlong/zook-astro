package tickets

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/zookastro/backend-go/internal/core/contracts"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx cleanly.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Begin(ctx context.Context) (pgx.Tx, error)
}

// PGStore persists tickets and threaded messages in PostgreSQL `support_tickets`
// and `ticket_messages`.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore creates a PostgreSQL-backed support ticketing Store.
func NewPGStore(db Querier) *PGStore {
	return &PGStore{db: db}
}

// NextSequence obtains the next monotonic ticket number sequence value.
func (p *PGStore) NextSequence(ctx context.Context) (int64, error) {
	if p == nil || p.db == nil {
		return 0, errors.New("tickets: pg store db is nil")
	}
	var seq int64
	if err := p.db.QueryRow(ctx, `SELECT nextval('support_ticket_number_seq')`).Scan(&seq); err == nil {
		return seq, nil
	}
	// Fallback count+1001 if sequence name differs.
	if err := p.db.QueryRow(ctx, `SELECT COUNT(*) + 1001 FROM support_tickets`).Scan(&seq); err != nil {
		return 0, err
	}
	return seq, nil
}

// CreateTicket inserts a new row into `support_tickets` and its opening row in `ticket_messages`.
func (p *PGStore) CreateTicket(ctx context.Context, t Ticket, initial Message) error {
	if p == nil || p.db == nil {
		return errors.New("tickets: pg store db is nil")
	}
	ctxBytes := []byte("{}")
	if len(t.Context) > 0 {
		if b, err := json.Marshal(t.Context); err == nil {
			ctxBytes = b
		}
	}
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	_, err = tx.Exec(ctx, `
		INSERT INTO support_tickets (
			id, ticket_number, org_id, user_id, user_email, user_name,
			category, priority, status, subject, description, context_json,
			assigned_to, created_at, updated_at, resolved_at
		)
		VALUES (
			$1, $2, NULLIF($3, ''), $4, $5, $6,
			$7, $8, $9, $10, $11, $12::jsonb,
			$13, $14, $15, $16
		)
	`,
		t.ID, t.TicketNumber, strings.TrimSpace(t.OrgID), t.UserID, t.UserEmail, t.UserName,
		t.Category, t.Priority, t.Status, t.Subject, t.Description, string(ctxBytes),
		t.AssignedTo, t.CreatedAt, t.UpdatedAt, t.ResolvedAt,
	)
	if err != nil {
		return err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO ticket_messages (
			id, ticket_id, author_id, author_email, author_name, author_role,
			is_internal_note, body, created_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, false, $7, $8)
	`,
		initial.ID, t.ID, initial.AuthorID, initial.AuthorEmail, initial.AuthorName,
		initial.AuthorRole, initial.Body, initial.CreatedAt,
	)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func scanTicketRow(row pgx.Row) (Ticket, error) {
	var t Ticket
	var rawCtx []byte
	err := row.Scan(
		&t.ID, &t.TicketNumber, &t.OrgID, &t.UserID, &t.UserEmail, &t.UserName,
		&t.Category, &t.Priority, &t.Status, &t.Subject, &t.Description, &rawCtx,
		&t.AssignedTo, &t.MessageCount, &t.CreatedAt, &t.UpdatedAt, &t.ResolvedAt,
	)
	if err != nil {
		return Ticket{}, err
	}
	if len(rawCtx) > 0 {
		_ = json.Unmarshal(rawCtx, &t.Context)
	}
	return t, nil
}

// GetTicket fetches a ticket from `support_tickets` by ID or ticket_number.
func (p *PGStore) GetTicket(ctx context.Context, idOrNumber string) (Ticket, bool, error) {
	if p == nil || p.db == nil {
		return Ticket{}, false, errors.New("tickets: pg store db is nil")
	}
	key := strings.TrimSpace(idOrNumber)
	row := p.db.QueryRow(ctx, `
		SELECT
			t.id, t.ticket_number, COALESCE(t.org_id, ''), t.user_id,
			COALESCE(t.user_email, ''), COALESCE(t.user_name, ''),
			t.category, t.priority, t.status, t.subject, COALESCE(t.description, ''),
			COALESCE(t.context_json, '{}'::jsonb), COALESCE(t.assigned_to, ''),
			(SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id),
			t.created_at, t.updated_at, t.resolved_at
		FROM support_tickets t
		WHERE t.id = $1 OR UPPER(t.ticket_number) = UPPER($1)
		LIMIT 1
	`, key)
	t, err := scanTicketRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Ticket{}, false, nil
		}
		return Ticket{}, false, err
	}
	return t, true, nil
}

// ListUserTickets lists tickets owned by userID with public-only message counts (`is_internal_note = false`).
func (p *PGStore) ListUserTickets(ctx context.Context, userID string) ([]Ticket, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("tickets: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			t.id, t.ticket_number, COALESCE(t.org_id, ''), t.user_id,
			COALESCE(t.user_email, ''), COALESCE(t.user_name, ''),
			t.category, t.priority, t.status, t.subject, COALESCE(t.description, ''),
			COALESCE(t.context_json, '{}'::jsonb), COALESCE(t.assigned_to, ''),
			(SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = false),
			t.created_at, t.updated_at, t.resolved_at
		FROM support_tickets t
		WHERE t.user_id = $1
		ORDER BY t.updated_at DESC
	`, strings.TrimSpace(userID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Ticket
	for rows.Next() {
		t, err := scanTicketRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// ListAdminTickets lists tickets matching Admin HQ Kanban filters.
func (p *PGStore) ListAdminTickets(ctx context.Context, filter contracts.TicketFilter) ([]Ticket, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("tickets: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			t.id, t.ticket_number, COALESCE(t.org_id, ''), t.user_id,
			COALESCE(t.user_email, ''), COALESCE(t.user_name, ''),
			t.category, t.priority, t.status, t.subject, COALESCE(t.description, ''),
			COALESCE(t.context_json, '{}'::jsonb), COALESCE(t.assigned_to, ''),
			(SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id),
			t.created_at, t.updated_at, t.resolved_at
		FROM support_tickets t
		WHERE ($1 = '' OR t.status = $1)
		  AND ($2 = '' OR t.priority = $2)
		  AND ($3 = '' OR t.category = $3)
		  AND (
			$4 = ''
			OR LOWER(t.ticket_number) LIKE '%' || LOWER($4) || '%'
			OR LOWER(t.subject) LIKE '%' || LOWER($4) || '%'
			OR LOWER(COALESCE(t.user_email, '')) LIKE '%' || LOWER($4) || '%'
		  )
		ORDER BY t.updated_at DESC
	`,
		strings.ToLower(strings.TrimSpace(filter.Status)),
		strings.ToLower(strings.TrimSpace(filter.Priority)),
		strings.ToLower(strings.TrimSpace(filter.Category)),
		strings.TrimSpace(filter.Query),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Ticket
	for rows.Next() {
		t, err := scanTicketRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// UpdateTicket persists triage updates on `support_tickets`.
func (p *PGStore) UpdateTicket(ctx context.Context, t Ticket) (Ticket, error) {
	if p == nil || p.db == nil {
		return Ticket{}, errors.New("tickets: pg store db is nil")
	}
	tag, err := p.db.Exec(ctx, `
		UPDATE support_tickets
		SET status = $2, priority = $3, assigned_to = $4, updated_at = $5, resolved_at = $6
		WHERE id = $1
	`, t.ID, t.Status, t.Priority, t.AssignedTo, t.UpdatedAt, t.ResolvedAt)
	if err != nil {
		return Ticket{}, err
	}
	if tag.RowsAffected() == 0 {
		return Ticket{}, ErrNotFound
	}
	updated, _, err := p.GetTicket(ctx, t.ID)
	return updated, err
}

// ListMessages queries `ticket_messages`, strictly excluding `is_internal_note = true`
// at the SQL layer whenever includeInternal is false.
func (p *PGStore) ListMessages(ctx context.Context, ticketID string, includeInternal bool) ([]Message, error) {
	if p == nil || p.db == nil {
		return nil, errors.New("tickets: pg store db is nil")
	}
	rows, err := p.db.Query(ctx, `
		SELECT
			id, ticket_id, COALESCE(author_id, ''), COALESCE(author_email, ''),
			COALESCE(author_name, ''), author_role, is_internal_note, body, created_at
		FROM ticket_messages
		WHERE ticket_id = $1
		  AND ($2 OR is_internal_note = false)
		ORDER BY created_at ASC
	`, strings.TrimSpace(ticketID), includeInternal)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Message
	for rows.Next() {
		var m Message
		if err := rows.Scan(
			&m.ID, &m.TicketID, &m.AuthorID, &m.AuthorEmail,
			&m.AuthorName, &m.AuthorRole, &m.IsInternalNote, &m.Body, &m.CreatedAt,
		); err != nil {
			return nil, err
		}
		if !includeInternal && m.IsInternalNote {
			continue
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// AppendMessage inserts a row into `ticket_messages` and updates `support_tickets` inside a transaction.
func (p *PGStore) AppendMessage(ctx context.Context, msg Message, nextStatus string, updatedAt time.Time) (Ticket, error) {
	if p == nil || p.db == nil {
		return Ticket{}, errors.New("tickets: pg store db is nil")
	}
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return Ticket{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `
		INSERT INTO ticket_messages (
			id, ticket_id, author_id, author_email, author_name, author_role,
			is_internal_note, body, created_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`,
		msg.ID, msg.TicketID, msg.AuthorID, msg.AuthorEmail, msg.AuthorName,
		msg.AuthorRole, msg.IsInternalNote, msg.Body, msg.CreatedAt,
	); err != nil {
		return Ticket{}, err
	}

	var resolvedAt *time.Time
	if nextStatus == StatusResolved || nextStatus == StatusClosed {
		ts := updatedAt
		resolvedAt = &ts
	}
	if _, err := tx.Exec(ctx, `
		UPDATE support_tickets
		SET status = COALESCE(NULLIF($2, ''), status),
		    updated_at = $3,
		    resolved_at = CASE
		      WHEN $2 IN ('resolved', 'closed') THEN COALESCE(resolved_at, $4)
		      WHEN $2 <> '' THEN NULL
		      ELSE resolved_at
		    END
		WHERE id = $1
	`, msg.TicketID, nextStatus, updatedAt, resolvedAt); err != nil {
		return Ticket{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Ticket{}, err
	}
	updated, _, err := p.GetTicket(ctx, msg.TicketID)
	return updated, err
}

package tickets

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/zookastro/backend-go/internal/core/contracts"
	"github.com/zookastro/backend-go/internal/platform/db"
)

// Querier matches *pgxpool.Pool, *pgx.Conn, and pgx.Tx cleanly.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Begin(ctx context.Context) (pgx.Tx, error)
}

type queryRunner interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore persists tickets and threaded messages in PostgreSQL `support_tickets`
// and `ticket_messages` with transaction-local FORCE RLS context.
type PGStore struct {
	db Querier
}

var _ Store = (*PGStore)(nil)

// NewPGStore creates a PostgreSQL-backed support ticketing Store.
func NewPGStore(db Querier) *PGStore {
	return &PGStore{db: db}
}

func (p *PGStore) withTenantTx(ctx context.Context, userID, orgID string, isAdmin bool, fn func(q queryRunner) error) error {
	if p == nil || p.db == nil {
		return errors.New("tickets: pg store db is nil")
	}
	if pool, ok := p.db.(*pgxpool.Pool); ok {
		return db.WithTenantContext(ctx, pool, userID, orgID, isAdmin, func(tx pgx.Tx) error {
			return fn(tx)
		})
	}
	return fn(p.db)
}

func resolveContextScope(ctx context.Context) (userID, orgID string, isAdmin bool, ok bool) {
	principal, found := contracts.PrincipalFromContext(ctx)
	if !found {
		return "", "", false, false
	}
	return strings.TrimSpace(principal.UserID), strings.TrimSpace(principal.OrgID), principal.IsPlatformAdmin(), true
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
	err := p.withTenantTx(ctx, "", "", true, func(q queryRunner) error {
		return q.QueryRow(ctx, `SELECT COUNT(*) + 1001 FROM support_tickets`).Scan(&seq)
	})
	return seq, err
}

// CreateTicket inserts a new row into `support_tickets` and its opening row in `ticket_messages`.
func (p *PGStore) CreateTicket(ctx context.Context, t Ticket, initial Message) error {
	ctxBytes := []byte("{}")
	if len(t.Context) > 0 {
		if b, err := json.Marshal(t.Context); err == nil {
			ctxBytes = b
		}
	}
	return p.withTenantTx(ctx, t.UserID, t.OrgID, false, func(q queryRunner) error {
		_, err := q.Exec(ctx, `
			INSERT INTO support_tickets (
				id, ticket_number, user_id, org_id,
				category, priority, status, subject, description, context_json,
				assigned_to, created_at, updated_at, resolved_at
			)
			VALUES (
				$1, $2, $3::uuid, NULLIF($4, '')::uuid,
				$5, $6, $7, $8, $9, $10::jsonb,
				$11, $12, $13, $14
			)
		`,
			t.ID, t.TicketNumber, t.UserID, strings.TrimSpace(t.OrgID),
			t.Category, t.Priority, t.Status, t.Subject, t.Description, string(ctxBytes),
			t.AssignedTo, t.CreatedAt, t.UpdatedAt, t.ResolvedAt,
		)
		if err != nil {
			return err
		}

		_, err = q.Exec(ctx, `
			INSERT INTO ticket_messages (
				id, ticket_id, author_user_id, author_email, author_name, author_role,
				is_internal_note, body, created_at
			)
			VALUES ($1, $2, NULLIF($3, '')::uuid, $4, $5, $6, false, $7, $8)
		`,
			initial.ID, t.ID, strings.TrimSpace(initial.AuthorID), initial.AuthorEmail, initial.AuthorName,
			initial.AuthorRole, initial.Body, initial.CreatedAt,
		)
		return err
	})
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

func (p *PGStore) getTicketWithScope(ctx context.Context, idOrNumber, userID, orgID string, isAdmin bool) (Ticket, bool, error) {
	key := strings.TrimSpace(idOrNumber)
	var out Ticket
	var found bool
	err := p.withTenantTx(ctx, userID, orgID, isAdmin, func(q queryRunner) error {
		row := q.QueryRow(ctx, `
			SELECT
				t.id, t.ticket_number, COALESCE(t.org_id::text, ''), t.user_id::text,
				COALESCE(u.email, ''), COALESCE(u.display_name, ''),
				t.category, t.priority, t.status, t.subject, COALESCE(t.description, ''),
				COALESCE(t.context_json, '{}'::jsonb), COALESCE(t.assigned_to, ''),
				(SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id),
				t.created_at, t.updated_at, t.resolved_at
			FROM support_tickets t
			LEFT JOIN users u ON u.id = t.user_id
			WHERE t.id = $1 OR UPPER(t.ticket_number) = UPPER($1)
			LIMIT 1
		`, key)
		t, err := scanTicketRow(row)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = t
		found = true
		return nil
	})
	return out, found, err
}

// GetTicket fetches a ticket from `support_tickets` by ID or ticket_number under caller RLS scope.
func (p *PGStore) GetTicket(ctx context.Context, idOrNumber string) (Ticket, bool, error) {
	userID, orgID, isAdmin, ok := resolveContextScope(ctx)
	if !ok {
		return Ticket{}, false, ErrUnauthorized
	}
	return p.getTicketWithScope(ctx, idOrNumber, userID, orgID, isAdmin)
}

// ListUserTickets lists tickets owned by userID with public-only message counts (`is_internal_note = false`).
func (p *PGStore) ListUserTickets(ctx context.Context, userID string) ([]Ticket, error) {
	uid := strings.TrimSpace(userID)
	var out []Ticket
	err := p.withTenantTx(ctx, uid, "", false, func(q queryRunner) error {
		rows, err := q.Query(ctx, `
			SELECT
				t.id, t.ticket_number, COALESCE(t.org_id::text, ''), t.user_id::text,
				COALESCE(u.email, ''), COALESCE(u.display_name, ''),
				t.category, t.priority, t.status, t.subject, COALESCE(t.description, ''),
				COALESCE(t.context_json, '{}'::jsonb), COALESCE(t.assigned_to, ''),
				(SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = false),
				t.created_at, t.updated_at, t.resolved_at
			FROM support_tickets t
			LEFT JOIN users u ON u.id = t.user_id
			WHERE t.user_id = $1::uuid
			ORDER BY t.updated_at DESC
		`, uid)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			t, err := scanTicketRow(rows)
			if err != nil {
				return err
			}
			out = append(out, t)
		}
		return rows.Err()
	})
	return out, err
}

// ListAdminTickets lists tickets matching Admin HQ Kanban filters.
func (p *PGStore) ListAdminTickets(ctx context.Context, filter contracts.TicketFilter) ([]Ticket, error) {
	var out []Ticket
	err := p.withTenantTx(ctx, "", "", true, func(q queryRunner) error {
		rows, err := q.Query(ctx, `
			SELECT
				t.id, t.ticket_number, COALESCE(t.org_id::text, ''), t.user_id::text,
				COALESCE(u.email, ''), COALESCE(u.display_name, ''),
				t.category, t.priority, t.status, t.subject, COALESCE(t.description, ''),
				COALESCE(t.context_json, '{}'::jsonb), COALESCE(t.assigned_to, ''),
				(SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id),
				t.created_at, t.updated_at, t.resolved_at
			FROM support_tickets t
			LEFT JOIN users u ON u.id = t.user_id
			WHERE ($1 = '' OR t.status = $1)
			  AND ($2 = '' OR t.priority = $2)
			  AND ($3 = '' OR t.category = $3)
			  AND (
				$4 = ''
				OR LOWER(t.ticket_number) LIKE '%' || LOWER($4) || '%'
				OR LOWER(t.subject) LIKE '%' || LOWER($4) || '%'
				OR LOWER(COALESCE(u.email, '')) LIKE '%' || LOWER($4) || '%'
			  )
			ORDER BY t.updated_at DESC
		`,
			strings.ToLower(strings.TrimSpace(filter.Status)),
			strings.ToLower(strings.TrimSpace(filter.Priority)),
			strings.ToLower(strings.TrimSpace(filter.Category)),
			strings.TrimSpace(filter.Query),
		)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			t, err := scanTicketRow(rows)
			if err != nil {
				return err
			}
			out = append(out, t)
		}
		return rows.Err()
	})
	return out, err
}

// UpdateTicket persists triage updates on `support_tickets`.
func (p *PGStore) UpdateTicket(ctx context.Context, t Ticket) (Ticket, error) {
	err := p.withTenantTx(ctx, "", "", true, func(q queryRunner) error {
		tag, err := q.Exec(ctx, `
			UPDATE support_tickets
			SET status = $2, priority = $3, assigned_to = $4, updated_at = $5, resolved_at = $6
			WHERE id = $1
		`, t.ID, t.Status, t.Priority, t.AssignedTo, t.UpdatedAt, t.ResolvedAt)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		return Ticket{}, err
	}
	updated, _, err := p.getTicketWithScope(ctx, t.ID, "", "", true)
	return updated, err
}

// ListMessages queries `ticket_messages`, strictly excluding `is_internal_note = true`
// at both PostgreSQL RLS and SQL layers whenever includeInternal is false.
func (p *PGStore) ListMessages(ctx context.Context, ticketID string, includeInternal bool) ([]Message, error) {
	userID, orgID, _, ok := resolveContextScope(ctx)
	isAdmin := includeInternal
	if !includeInternal && !ok {
		return nil, ErrUnauthorized
	}
	var out []Message
	err := p.withTenantTx(ctx, userID, orgID, isAdmin, func(q queryRunner) error {
		rows, err := q.Query(ctx, `
			SELECT
				id, ticket_id, COALESCE(author_user_id::text, ''), COALESCE(author_email, ''),
				COALESCE(author_name, ''), author_role, is_internal_note, body, created_at
			FROM ticket_messages
			WHERE ticket_id = $1
			  AND ($2 OR is_internal_note = false)
			ORDER BY created_at ASC
		`, strings.TrimSpace(ticketID), includeInternal)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var m Message
			if err := rows.Scan(
				&m.ID, &m.TicketID, &m.AuthorID, &m.AuthorEmail,
				&m.AuthorName, &m.AuthorRole, &m.IsInternalNote, &m.Body, &m.CreatedAt,
			); err != nil {
				return err
			}
			if !includeInternal && m.IsInternalNote {
				continue
			}
			out = append(out, m)
		}
		return rows.Err()
	})
	return out, err
}

// AppendMessage inserts a row into `ticket_messages` and updates `support_tickets` inside a transaction.
func (p *PGStore) AppendMessage(ctx context.Context, msg Message, nextStatus string, updatedAt time.Time) (Ticket, error) {
	isAdmin := msg.AuthorRole == "admin" || msg.IsInternalNote
	userID := strings.TrimSpace(msg.AuthorID)
	err := p.withTenantTx(ctx, userID, "", isAdmin, func(q queryRunner) error {
		if _, err := q.Exec(ctx, `
			INSERT INTO ticket_messages (
				id, ticket_id, author_user_id, author_email, author_name, author_role,
				is_internal_note, body, created_at
			)
			VALUES ($1, $2, NULLIF($3, '')::uuid, $4, $5, $6, $7, $8, $9)
		`,
			msg.ID, msg.TicketID, userID, msg.AuthorEmail, msg.AuthorName,
			msg.AuthorRole, msg.IsInternalNote, msg.Body, msg.CreatedAt,
		); err != nil {
			return err
		}

		var resolvedAt *time.Time
		if nextStatus == StatusResolved || nextStatus == StatusClosed {
			ts := updatedAt
			resolvedAt = &ts
		}
		_, err := q.Exec(ctx, `
			UPDATE support_tickets
			SET status = COALESCE(NULLIF($2, ''), status),
			    updated_at = $3,
			    resolved_at = CASE
			      WHEN $2 IN ('resolved', 'closed') THEN COALESCE(resolved_at, $4)
			      WHEN $2 <> '' THEN NULL
			      ELSE resolved_at
			    END
			WHERE id = $1
		`, msg.TicketID, nextStatus, updatedAt, resolvedAt)
		return err
	})
	if err != nil {
		return Ticket{}, err
	}
	updated, _, err := p.getTicketWithScope(ctx, msg.TicketID, userID, "", isAdmin)
	return updated, err
}

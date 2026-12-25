import { apiClient } from './client';

export type TicketCategory =
  | 'galaxy_bug'
  | 'multiplayer'
  | 'billing'
  | 'ai_media'
  | 'account'
  | 'feature_idea';

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_on_user'
  | 'resolved'
  | 'closed';

export interface TicketRecord {
  id: string;
  ticketNumber: number;
  orgId?: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  assignedAdminId?: string;
  assignedAdminName?: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  subject: string;
  description: string;
  context?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export interface TicketMessageRecord {
  id: string;
  ticketId: string;
  authorId: string;
  authorEmail?: string;
  authorName: string;
  authorRole: 'user' | 'admin' | 'system';
  body: string;
  createdAt: string;
}

export interface CreateTicketInput {
  orgId?: string;
  category: TicketCategory;
  priority?: TicketPriority;
  subject: string;
  description: string;
  context?: Record<string, unknown>;
}

export const ticketsApi = {
  listTickets: async (): Promise<TicketRecord[]> => {
    const res = await apiClient.get<{ tickets: TicketRecord[] }>('/tickets');
    return res.tickets ?? [];
  },

  createTicket: async (input: CreateTicketInput): Promise<TicketRecord> => {
    const res = await apiClient.post<{ ticket: TicketRecord }>('/tickets', input);
    return res.ticket;
  },

  getTicket: (id: string): Promise<{ ticket: TicketRecord; messages: TicketMessageRecord[] }> =>
    apiClient.get<{ ticket: TicketRecord; messages: TicketMessageRecord[] }>(
      `/tickets/${encodeURIComponent(id)}`
    ),

  replyToTicket: (
    id: string,
    body: string
  ): Promise<{ message: TicketMessageRecord; ticket: TicketRecord }> =>
    apiClient.post<{ message: TicketMessageRecord; ticket: TicketRecord }>(
      `/tickets/${encodeURIComponent(id)}/messages`,
      { body }
    ),
};

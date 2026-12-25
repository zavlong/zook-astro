import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, Send, Inbox } from 'lucide-react';
import { GlassDrawer, Tabs, Select, TextField, Button, Badge, EmptyState, toast } from '../ui';
import {
  ticketsApi,
  isApiError,
  type TicketCategory,
  type TicketPriority,
  type TicketStatus,
} from '../../core/api';
import type { ActiveAppMode } from '../../types/astrophysics';

export interface SupportDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeApp: ActiveAppMode;
  workspaceId: string;
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
  /** Prefill for the subject (e.g. from shellCommands.openSupport). */
  initialSubject?: string;
  /** Distance from the stage top (e.g. clear the floating deck on Home). */
  offsetTop?: number | string;
}

const TICKETS_QUERY_KEY = ['tickets', 'mine'] as const;

const CATEGORIES: Array<{ value: TicketCategory; label: string }> = [
  { value: 'galaxy_bug', label: 'Simulation bug' },
  { value: 'multiplayer', label: 'Multiplayer / lobbies' },
  { value: 'ai_media', label: 'AI media' },
  { value: 'account', label: 'Account & sign-in' },
  { value: 'billing', label: 'Billing' },
  { value: 'feature_idea', label: 'Feature idea' },
];

const PRIORITIES: Array<{ value: TicketPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent — blocking' },
];

const STATUS_TONE: Record<TicketStatus, 'neutral' | 'signal' | 'warn' | 'ok'> = {
  open: 'signal',
  in_progress: 'signal',
  waiting_on_user: 'warn',
  resolved: 'ok',
  closed: 'neutral',
};

/** "Need help?" drawer — files tickets with automatic scene context. Non-blocking. */
export function SupportDrawer({
  open,
  onOpenChange,
  activeApp,
  workspaceId,
  isAuthenticated,
  onRequestSignIn,
  initialSubject,
  offsetTop,
}: SupportDrawerProps) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'new' | 'mine'>('new');
  const [category, setCategory] = useState<TicketCategory>('galaxy_bug');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (open && initialSubject) {
      setSubject(initialSubject);
      setTab('new');
    }
  }, [open, initialSubject]);

  const tickets = useQuery({
    queryKey: TICKETS_QUERY_KEY,
    queryFn: ticketsApi.listTickets,
    enabled: open && isAuthenticated && tab === 'mine',
  });

  const create = useMutation({
    mutationFn: () =>
      ticketsApi.createTicket({
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
        context: {
          module: activeApp,
          workspaceId,
          url: window.location.href,
          viewport: `${window.innerWidth}×${window.innerHeight}`,
          userAgent: navigator.userAgent,
        },
      }),
    onSuccess: (t) => {
      toast({ tone: 'ok', title: `Ticket #${t.ticketNumber} filed`, description: 'We usually reply within a day.' });
      setSubject('');
      setDescription('');
      void qc.invalidateQueries({ queryKey: TICKETS_QUERY_KEY });
      setTab('mine');
    },
    onError: (err) =>
      toast({ tone: 'danger', title: 'Could not file ticket', description: isApiError(err) ? err.message : undefined }),
  });

  return (
    <GlassDrawer
      open={open}
      onOpenChange={onOpenChange}
      side="right"
      eyebrow="Support"
      title="Need help?"
      dismissIcon="close"
      showHandle={false}
      width={360}
      offsetTop={offsetTop}
      className="z-40"
    >
      {!isAuthenticated ? (
        <EmptyState
          icon={<LifeBuoy />}
          title="Sign in to contact support"
          description="Tickets are linked to your account so we can follow up and see your scene context."
          action={
            <Button variant="primary" size="sm" onClick={onRequestSignIn}>
              Sign in
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <Tabs
            aria-label="Support"
            items={[
              { id: 'new', label: 'New ticket' },
              { id: 'mine', label: 'My tickets' },
            ]}
            value={tab}
            onChange={setTab}
            className="self-start"
          />
          {tab === 'new' ? (
            <form
              className="flex flex-col gap-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (subject.trim() && description.trim()) create.mutate();
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <Select label="Topic" options={CATEGORIES} value={category} onChange={setCategory} />
                <Select label="Priority" options={PRIORITIES} value={priority} onChange={setPriority} />
              </div>
              <TextField label="Subject" required value={subject} onChange={(e) => setSubject(e.target.value)} />
              <TextField
                label="What happened?"
                multiline
                rows={6}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value as string)}
                hint="Your current module, workspace and viewport are attached automatically."
              />
              <Button type="submit" variant="primary" icon={<Send />} loading={create.isPending}>
                Send ticket
              </Button>
            </form>
          ) : tickets.isLoading ? (
            <p className="text-xs text-ink-3">Loading tickets…</p>
          ) : (tickets.data ?? []).length === 0 ? (
            <EmptyState icon={<Inbox />} title="No tickets yet" description="Anything you file shows up here." />
          ) : (
            <ul className="flex flex-col divide-y divide-line -mx-1">
              {(tickets.data ?? []).map((t) => (
                <li key={t.id} className="px-1 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="zk-num text-[11px] text-ink-3">#{t.ticketNumber}</span>
                    <span className="flex-1 min-w-0 truncate text-[13px] text-ink">{t.subject}</span>
                    <Badge tone={STATUS_TONE[t.status]}>{t.status.replace(/_/g, ' ')}</Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-3 zk-num">
                    {new Date(t.updatedAt).toLocaleString()}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </GlassDrawer>
  );
}
